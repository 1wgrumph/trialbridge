import type { Proposal } from "../contracts/actions.ts";
import {
  type Quote,
  type Scenario,
  type TravelReplanRequest,
  type TravelReplanResult,
  type TripPriceRequest,
  type TripTotal,
  travelReplanRequestSchema,
  travelReplanResultSchema,
  tripPriceRequestSchema,
  tripTotalSchema,
} from "../contracts/travel.ts";

export interface TravelReplanContext {
  readonly quote: (scenario: Scenario) => readonly Quote[];
  readonly proposals: readonly (Pick<Proposal, "id" | "kind" | "state"> & {
    readonly visitIds: readonly string[];
  })[];
}

export function priceTrip(input: TripPriceRequest): TripTotal {
  const { scenario, quotes } = tripPriceRequestSchema.parse(input);
  const { startDate, endDate, amountCents } = scenario.budget;
  if (startDate > endDate) {
    throw Object.assign(new RangeError("Budget start date follows its end date"), { status: 422 });
  }

  const visits = scenario.visits.filter(({ date }) => date >= startDate && date <= endDate);
  const visitIds = new Set(visits.map(({ id }) => id));
  const visitsWithQuotes = new Set<string>();
  const counted = new Set<string>();
  const missingPrices = new Set<string>();
  const remainingConstraints = new Set<string>();
  const cents = { cost: 0, confirmed_discount: 0, later_reimbursement: 0, pending_aid: 0 };

  for (const quote of quotes) {
    if (quote.visitId !== null && !visitIds.has(quote.visitId)) continue;
    for (const item of quote.missingItems) remainingConstraints.add(item);
    if (quote.mode === "unavailable") {
      missingPrices.add(`${quote.provider} quote unavailable`);
      continue;
    }
    if (quote.visitId !== null) visitsWithQuotes.add(quote.visitId);

    for (const line of quote.lines) {
      const visitId = line.visitId ?? quote.visitId;
      if (visitId !== null && !visitIds.has(visitId)) continue;
      if (visitId !== null) visitsWithQuotes.add(visitId);
      if (line.unitCents === null) {
        if (line.kind === "cost") missingPrices.add(line.label);
        continue;
      }

      const key = JSON.stringify([line.kind, line.basis, line.id, line.basis === "per_period" ? null : visitId]);
      if (counted.has(key)) continue;
      counted.add(key);
      cents[line.kind] += line.quantity * line.unitCents;
    }
  }

  for (const visit of visits) {
    if (!visitsWithQuotes.has(visit.id)) missingPrices.add(`Travel quote for ${visit.date} (${visit.zone})`);
  }
  const missingItems = [...new Set([...missingPrices, ...remainingConstraints])];
  if (visits.length === 0) remainingConstraints.add("A visit within the budget period is required");
  if (scenario.patch?.caregiver === false && visits.some((visit) => visit.requiredAttendees.includes("caregiver"))) {
    remainingConstraints.add("Caregiver attendance needs verification");
  }

  const completeness = missingPrices.size ? "lower_bound" : "complete";
  const budgetStatus = cents.cost > amountCents ? "over" : completeness === "lower_bound" ? "undetermined" : "within";
  return tripTotalSchema.parse({
    upfrontCents: cents.cost,
    discountCents: cents.confirmed_discount,
    reimbursementCents: cents.later_reimbursement,
    pendingAidCents: cents.pending_aid,
    completeness,
    budgetStatus,
    missingItems,
    remainingConstraints: [...remainingConstraints],
  });
}

export function replanTrip(input: TravelReplanRequest, context: TravelReplanContext): TravelReplanResult {
  const { scenario, patch, quotes } = travelReplanRequestSchema.parse(input);
  const move = patch.moveVisit;
  const changedVisitIds: string[] = [];
  const visits = scenario.visits.map((visit) => {
    if (visit.id !== move?.visitId) return visit;
    if (move.days === 0) return visit;

    // Shift the calendar date without applying the host's time zone or DST.
    const day = new Date(`${visit.date}T00:00:00Z`);
    day.setUTCDate(day.getUTCDate() + move.days);
    changedVisitIds.push(visit.id);
    return { ...visit, date: day.toISOString().split("T")[0], confirmed: false };
  });
  if (move && !visits.some(({ id }) => id === move.visitId)) {
    throw Object.assign(new RangeError("Unknown visit in scenario patch"), { status: 422 });
  }

  const nextScenario: Scenario = {
    ...scenario,
    parentVersion: scenario.version,
    version: scenario.version + 1,
    patch,
    budget: { ...scenario.budget, amountCents: patch.budgetCents ?? scenario.budget.amountCents },
    visits,
  };
  const before = priceTrip({ scenario, quotes });
  const after = priceTrip({ scenario: nextScenario, quotes: [...context.quote(nextScenario)] });
  const changed = new Set(changedVisitIds);
  const staleProposalIds = context.proposals
    .filter(({ state, visitIds }) => (state === "review" || state === "approved") && visitIds.some((id) => changed.has(id)))
    .map(({ id }) => id);

  return travelReplanResultSchema.parse({ scenario: nextScenario, before, after, changedVisitIds, staleProposalIds });
}
