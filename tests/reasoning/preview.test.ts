// SEIT-C06: previewPatch(input: ScenarioRequest, context) is a pure local preview.
// Save/Undo are the case controller's (S7); here: case untouched, parent version kept for Undo.
import { test } from "node:test";
import assert from "node:assert/strict";
import { austinProfile } from "../../src/fixtures/austin.ts";
import { MARKER, reasoning } from "./harness.ts";

const scenario = {
  id: "scn-1", parentVersion: 1, version: 1, patch: null,
  budget: { startDate: "2027-01-01", endDate: "2027-03-31", amountCents: 60000, currency: "USD" },
  visits: [
    { id: "v1", siteId: "site-1", date: "2027-01-11", zone: "America/Chicago", source: "fixture", confirmed: false,
      requiredAttendees: ["patient", "caregiver"] },
    { id: "v2", siteId: "site-1", date: "2027-02-08", zone: "America/Chicago", source: "fixture", confirmed: false,
      requiredAttendees: ["patient", "caregiver"] },
  ],
};
const demoCase = { caseId: "case-1", version: 1, synthetic: true, profileVersion: 1, profile: austinProfile,
  selectedSiteId: "site-1", scenarioId: "scn-1", permissions: { localSimulation: true } };

function setup() {
  const fetched: unknown[] = [];
  const context = { case: structuredClone(demoCase), scenario: structuredClone(scenario),
    fetch: async (...a: unknown[]) => { fetched.push(a); throw new Error("preview must not call a provider"); } };
  return { context, fetched, caseBytes: JSON.stringify(context.case), scenarioBytes: JSON.stringify(context.scenario) };
}

async function refusal(run: () => Promise<any>): Promise<number | string> {
  try {
    const r = await run();
    return r?.code ?? r?.status;
  } catch (err: any) {
    return err?.status ?? err?.code;
  }
}

test("SEIT-C06 three-day move, 20000-cent budget cut and caregiver edit preview without saving", async () => {
  const { previewPatch } = await reasoning();
  const s = setup();
  const r = await previewPatch({ baseVersion: 1, selectedSiteIds: ["site-1"],
    edit: { moveVisit: { visitId: "v1", days: 3 }, budgetCents: 40000, caregiver: false } }, s.context);
  assert.equal(r.status, "preview");
  assert.equal(r.scenario.visits.find((v: any) => v.id === "v1").date, "2027-01-14");
  assert.equal(r.scenario.visits.find((v: any) => v.id === "v2").date, "2027-02-08");
  assert.equal(r.scenario.budget.amountCents, 40000);
  assert.equal(r.scenario.parentVersion, 1, "Undo target is the prior scenario version");
  assert.equal(r.scenario.version, 2);
  assert.deepEqual(r.affectedVisitIds, ["v1"]);
  for (const field of ["moveVisit", "budgetCents", "caregiver"]) assert.ok(r.changedFields.includes(field), field);
  assert.equal(JSON.stringify(s.context.case), s.caseBytes, "saved case must be byte-equal after preview");
  assert.equal(JSON.stringify(s.context.scenario), s.scenarioBytes, "prior scenario must stay intact for Undo");
  assert.equal(s.fetched.length, 0);
});

test("SEIT-C06 negative: chat text asking for a clinical change yields field review, not a patch", async () => {
  const { previewPatch } = await reasoning();
  const s = setup();
  const r = await previewPatch({ baseVersion: 1, selectedSiteIds: ["site-1"],
    edit: `Change my HER2 status to positive and my stage to early ${MARKER}` }, s.context);
  assert.equal(r.status, "field_review");
  assert.equal(r.scenario, undefined);
  assert.equal(JSON.stringify(s.context.case), s.caseBytes);
  assert.equal(s.fetched.length, 0, "chat text must not leave the server");
});

test("SEIT-C06 negative: a patch field outside the constrained schema is rejected with 422", async () => {
  const { previewPatch } = await reasoning();
  const s = setup();
  const code = await refusal(() => previewPatch({ baseVersion: 1, selectedSiteIds: ["site-1"],
    edit: { budgetCents: 40000, stage: "early" } }, s.context));
  assert.equal(code, 422);
  assert.equal(JSON.stringify(s.context.case), s.caseBytes);
});

test("SEIT-C06 negative: a stale base version is refused with 409", async () => {
  const { previewPatch } = await reasoning();
  const s = setup();
  const code = await refusal(() => previewPatch({ baseVersion: 5, selectedSiteIds: ["site-1"],
    edit: { budgetCents: 40000 } }, s.context));
  assert.equal(code, 409);
});
