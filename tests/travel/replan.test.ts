// S6 replanTrip(input: TravelReplanRequest, context): TravelReplanResult (DES-TRAVEL, DES-ACTIONS, SEIT-C06/C09/C10).
// context = { quote(scenario) => Quote[] (local.quote snapshot), proposals: { id, kind, state, visitIds }[] }.
import { test } from "node:test";
import assert from "node:assert/strict";
import { jan11, jan14, scenario, travel, VISIT, ZONE } from "./fixture.ts";

const proposals = () => [
  { id: "prop-hotel", kind: "reservation", state: "review", visitIds: [VISIT] },
  { id: "prop-booked", kind: "reservation", state: "confirmed", visitIds: [VISIT] },
  { id: "prop-coordinator", kind: "coordinator", state: "approved", visitIds: [] },
  { id: "prop-boston", kind: "reservation", state: "approved", visitIds: ["visit-boston-1"] },
];

function setup(patch: any) {
  const input = { scenario: scenario(), patch, quotes: [jan11()] };
  const context = { quote: (s: any) => (s.visits[0].date === "2027-01-14" ? [jan14()] : [jan11()]), proposals: proposals() };
  return { input, context, snapshot: structuredClone({ input, proposals: context.proposals }) };
}

test("S6-C09-07 SEIT-C09 SEIT-C06 move visit +3 days and cut budget to 40000 returns before 49000 and after 41000", async () => {
  const { replanTrip } = await travel();
  const patch = { moveVisit: { visitId: VISIT, days: 3 }, budgetCents: 40000 };
  const { input, context } = setup(patch);
  const r = await replanTrip(input, context);
  assert.equal(r.before.upfrontCents, 49000);
  assert.equal(r.before.budgetStatus, "within");
  assert.equal(r.after.upfrontCents, 41000);
  assert.equal(r.after.budgetStatus, "over");
  assert.equal(r.after.pendingAidCents, 10000);
  assert.deepEqual(r.changedVisitIds, [VISIT]);
  const v = r.scenario.visits[0];
  assert.equal(v.date, "2027-01-14");
  assert.equal(v.zone, ZONE);
  assert.equal(r.scenario.budget.amountCents, 40000);
  assert.deepEqual(r.scenario.patch, patch);
  assert.equal(r.scenario.parentVersion, 1);
  assert.equal(r.scenario.version, 2);
});

test("S6-C10-01 SEIT-C10 negative: only unconfirmed proposals on the moved visit go stale; confirmed reservations untouched", async () => {
  const { replanTrip } = await travel();
  const { input, context, snapshot } = setup({ moveVisit: { visitId: VISIT, days: 3 } });
  const r = await replanTrip(input, context);
  assert.deepEqual(r.staleProposalIds, ["prop-hotel"]);
  // Preview only: no input, quote or proposal object is mutated (no cancellations, no state writes).
  assert.deepEqual({ input, proposals: context.proposals }, snapshot);
});

test("S6-C10-02 SEIT-C10 budget-only edit moves no visit and stales no proposal", async () => {
  const { replanTrip } = await travel();
  const { input, context } = setup({ budgetCents: 40000 });
  const r = await replanTrip(input, context);
  assert.deepEqual(r.changedVisitIds, []);
  assert.deepEqual(r.staleProposalIds, []);
  assert.equal(r.scenario.visits[0].date, "2027-01-11");
  assert.equal(r.before.upfrontCents, 49000);
  assert.equal(r.after.upfrontCents, 49000);
  assert.equal(r.after.budgetStatus, "over");
});
