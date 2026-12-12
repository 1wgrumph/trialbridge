// S6 test fixture: synthetic Houston trip from the rehearsal baseline (TrialBridge-Architecture.md section 8).
// Oracle (SEIT-C09, hand arithmetic, integer USD cents): Jan 11 = 12000 + 2x12000 + 10000 + 3000 = 49000;
// Jan 14 = 12000 + 2x10500 + 5000 + 3000 = 41000, 1000 over a 40000 cap; pending 10000 aid is never deducted.
// Plain objects shaped to src/contracts/travel.ts; illustrative values, not offers.
export const VISIT = "visit-houston-1";
export const ZONE = "America/Chicago";

export function scenario(over: { date?: string; budgetCents?: number; visits?: any[] } = {}) {
  return {
    id: "scn-houston", parentVersion: 1, version: 1, patch: null,
    budget: { startDate: "2027-01-01", endDate: "2027-01-31", amountCents: over.budgetCents ?? 60000, currency: "USD" },
    visits: over.visits ?? [{
      id: VISIT, siteId: "site-houston", date: over.date ?? "2027-01-11", zone: ZONE,
      source: "fixture:austin-rehearsal", confirmed: false, requiredAttendees: ["patient", "caregiver"],
    }],
  };
}

const line = (id: string, label: string, unitCents: number | null, extra: Record<string, unknown> = {}) => ({
  id, label, visitId: VISIT, quantity: 1, unitCents, basis: "per_visit", kind: "cost", ...extra,
});

type QuoteOpts = { hotelUnit: number | null; meals: number; pendingAid?: number; accessibilityVerified?: boolean; visitId?: string };

export function quote(o: QuoteOpts) {
  const visitId = o.visitId ?? VISIT;
  const lines: any[] = [
    line("line-travel", "Travel Austin to Houston", 12000),
    line("line-hotel", "Hotel", o.hotelUnit, { quantity: 2 }),
    line("line-meals", "Meals", o.meals),
    line("line-parking", "Parking", 3000, { basis: "per_period" }),
  ];
  if (o.pendingAid) lines.push(line("line-grant", "Travel grant (pending)", o.pendingAid, { kind: "pending_aid" }));
  for (const l of lines) l.visitId = visitId;
  return {
    provider: "fixture", mode: "snapshot", visitId, lines, cancellationTerms: null, expiresAt: null,
    assistanceStatus: o.pendingAid ? "pending" : "unknown",
    missingItems: o.accessibilityVerified === false ? ["accessible room verification"] : [],
  };
}

export const jan11 = () => quote({ hotelUnit: 12000, meals: 10000, accessibilityVerified: true });
export const jan14 = () => quote({ hotelUnit: 10500, meals: 5000, pendingAid: 10000, accessibilityVerified: true });

const TRAVEL = "../../src/travel/index.ts";

export async function travel(): Promise<any> {
  try {
    return await import(TRAVEL);
  } catch (err: any) {
    if (err?.code === "ERR_MODULE_NOT_FOUND" && String(err.message).includes("travel/index.ts")) {
      throw new Error(`S6 not implemented: ${TRAVEL} is missing`);
    }
    throw err;
  }
}
