import type { DemoCase } from "../contracts/case.ts";
import { scenarioPatchSchema, scenarioRequestSchema, type ScenarioPatch, type ScenarioRequest } from "../contracts/reasoning.ts";
import { scenarioSchema, type Scenario, type Visit, visitSchema } from "../contracts/travel.ts";

export interface PreviewContext {
  case: Pick<DemoCase, "version" | "scenarioId" | "selectedSiteId" | "synthetic">;
  scenario: Scenario;
}

export type PreviewResult =
  | { status: "preview"; scenario: Scenario; affectedVisitIds: string[]; changedFields: (keyof ScenarioPatch)[] }
  | { status: "field_review" }
  | { status: 409 | 422 };

function parseChat(text: string, scenario: Scenario, selected: Set<string>): ScenarioPatch | undefined {
  const patch: ScenarioPatch = {};
  const request = text.trim().replace(/[.!?]$/, "")
    .replace(/^what if i (?=move my (?:first )?visit )/i, "")
    .replace(/^(move my (?:first )?visit (?:three|\d{1,2}) days? (?:earlier|later)) and travel without a caregiver$/i,
      "$1. my caregiver cannot come");
  for (const sentence of request.split(/[.!?]\s+/)) {
    const move = /^move my (?:first )?visit (?:(three|\d{1,2}) days? (earlier|later)|to (\d{4}-\d{2}-\d{2}))$/i.exec(sentence);
    const budget = /^(cut my trip budget by|what if i can spend only|set my trip budget to) \$(\d{1,12})(?:\.(\d{2}))?$/i.exec(sentence);
    const caregiver = /^my caregiver (can|can['’]t|cannot) come$/i.exec(sentence);
    if (move && patch.moveVisit === undefined) {
      if (selected.size !== 1) return;
      let next: Visit | undefined;
      let tie = false;
      for (const visit of scenario.visits) {
        if (!selected.has(visit.siteId)) continue;
        if (!next || visit.date < next.date) {
          next = visit;
          tie = false;
        } else if (visit.date === next.date) {
          tie = true;
        }
      }
      if (!next || tie) return;
      let days: number;
      if (move[3]) {
        if (!visitSchema.shape.date.safeParse(move[3]).success) return;
        days = (Date.parse(move[3]) - Date.parse(next.date)) / 86_400_000;
      } else {
        days = move[1].toLowerCase() === "three" ? 3 : Number(move[1]);
        if (move[2].toLowerCase() === "earlier") days = -days;
      }
      patch.moveVisit = { visitId: next.id, days };
    } else if (budget && patch.budgetCents === undefined) {
      const amount = Number(budget[2]) * 100 + Number(budget[3] ?? 0);
      patch.budgetCents = /^cut/i.test(budget[1]) ? scenario.budget.amountCents - amount : amount;
    } else if (caregiver && patch.caregiver === undefined) {
      patch.caregiver = caregiver[1].toLowerCase() === "can";
    } else {
      return;
    }
  }
  return patch;
}

export function previewPatch(input: ScenarioRequest, context: PreviewContext): PreviewResult {
  const request = scenarioRequestSchema.safeParse(input);
  if (!request.success) return { status: 422 };

  const { data: { baseVersion, selectedSiteIds, edit } } = request;
  const currentCase = context.case;
  const current = scenarioSchema.safeParse(context.scenario);
  if (!currentCase.synthetic || !current.success || currentCase.scenarioId !== current.data.id) return { status: 422 };
  if (baseVersion !== currentCase.version) return { status: 409 };

  const scenario = current.data;
  const knownSiteIds = new Set([currentCase.selectedSiteId, ...scenario.visits.map(({ siteId }) => siteId)]);
  if (selectedSiteIds.some((id) => !knownSiteIds.has(id))) return { status: 422 };
  const selected = new Set(selectedSiteIds);
  const desired = typeof edit === "string" ? parseChat(edit, scenario, selected) : edit;
  if (!desired) return { status: "field_review" };
  const parsed = scenarioPatchSchema.safeParse(desired);
  if (!parsed.success) return { status: 422 };
  const patch = parsed.data;
  const move = patch.moveVisit;
  const affectedVisitIds: string[] = [];
  if (move) {
    const target = scenario.visits.filter(({ id }) => id === move.visitId);
    if (target.length !== 1 || !selected.has(target[0].siteId)) return { status: 422 };
  }

  const visits = scenario.visits.map((visit) => {
    if (move?.visitId !== visit.id || move.days === 0) return visit;
    // Move the local calendar date without applying the process time zone.
    const date = new Date(`${visit.date}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + move.days);
    if (!Number.isFinite(date.getTime())) return visit;
    affectedVisitIds.push(visit.id);
    return { ...visit, date: date.toISOString().split("T")[0], confirmed: false };
  });
  if (move?.days && !affectedVisitIds.length) return { status: 422 };
  const preview = scenarioSchema.safeParse({
    ...scenario,
    version: scenario.version + 1,
    parentVersion: scenario.version,
    patch,
    budget: { ...scenario.budget, amountCents: patch.budgetCents ?? scenario.budget.amountCents },
    visits,
  });
  if (!preview.success) return { status: 422 };

  const changedFields: (keyof ScenarioPatch)[] = [];
  if (affectedVisitIds.length) changedFields.push("moveVisit");
  if (patch.budgetCents !== undefined && patch.budgetCents !== scenario.budget.amountCents) changedFields.push("budgetCents");
  // Availability belongs to the patch. It does not change who a visit requires.
  if (patch.caregiver !== undefined && patch.caregiver !== scenario.patch?.caregiver) changedFields.push("caregiver");
  return { status: "preview", scenario: preview.data, affectedVisitIds, changedFields };
}
