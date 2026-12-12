// S6 priceTrip(input: TripPriceRequest): TripTotal (DES-TRAVEL, SEIT-C09). Fixture-only, no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { jan11, jan14, quote, scenario, travel, VISIT } from "./fixture.ts";

test("S6-C09-01 SEIT-C09 Jan 11 Houston trip totals 49000 cents, complete and within the 60000 budget", async () => {
  const { priceTrip } = await travel();
  const t = await priceTrip({ scenario: scenario(), quotes: [jan11()] });
  assert.equal(t.upfrontCents, 49000);
  assert.equal(t.pendingAidCents, 0);
  assert.equal(t.completeness, "complete");
  assert.equal(t.budgetStatus, "within");
  assert.deepEqual(t.missingItems, []);
  assert.deepEqual(t.remainingConstraints, []);
});

test("S6-C09-02 SEIT-C09 Jan 14 totals 41000, 1000 over 40000, pending 10000 aid not deducted", async () => {
  const { priceTrip } = await travel();
  const s = scenario({ date: "2027-01-14", budgetCents: 40000 });
  const t = await priceTrip({ scenario: s, quotes: [jan14()] });
  assert.equal(t.upfrontCents, 41000);
  assert.equal(t.upfrontCents - s.budget.amountCents, 1000);
  assert.equal(t.pendingAidCents, 10000);
  assert.equal(t.completeness, "complete");
  assert.equal(t.budgetStatus, "over");
});

test("S6-C09-03 SEIT-C09 negative: missing hotel price is a lower bound, never zero, and budget fit is undetermined", async () => {
  const { priceTrip } = await travel();
  const s = scenario({ date: "2027-01-14", budgetCents: 40000 });
  const t = await priceTrip({ scenario: s, quotes: [quote({ hotelUnit: null, meals: 5000, pendingAid: 10000 })] });
  assert.equal(t.upfrontCents, 20000); // 12000 + 5000 + 3000 known lines only
  assert.equal(t.completeness, "lower_bound");
  assert.equal(t.budgetStatus, "undetermined"); // 20000 < 40000 must not read as within
  assert.ok(t.missingItems.some((m: string) => /hotel/i.test(m)), `missingItems names the hotel: ${t.missingItems}`);
});

test("S6-C09-04 SEIT-C09 unverified accessible room blocks ready-to-book via remainingConstraints", async () => {
  const { priceTrip } = await travel();
  const t = await priceTrip({
    scenario: scenario(), quotes: [quote({ hotelUnit: 12000, meals: 10000, accessibilityVerified: false })],
  });
  assert.equal(t.upfrontCents, 49000);
  assert.ok(t.remainingConstraints.some((c: string) => /accessib/i.test(c)), `got ${t.remainingConstraints}`);
  const readyToBook = t.completeness === "complete" && t.budgetStatus === "within" && t.remainingConstraints.length === 0;
  assert.equal(readyToBook, false);
});

test("S6-C09-05 DES-TRAVEL a per_period line is charged once per budget period across visits", async () => {
  const { priceTrip } = await travel();
  const visit = (id: string, date: string) => ({
    id, siteId: "site-houston", date, zone: "America/Chicago", source: "fixture", confirmed: false, requiredAttendees: ["patient"],
  });
  const s = scenario({ visits: [visit(VISIT, "2027-01-11"), visit("visit-houston-2", "2027-01-13")] });
  const q2 = quote({ hotelUnit: 12000, meals: 10000, accessibilityVerified: true, visitId: "visit-houston-2" });
  const t = await priceTrip({ scenario: s, quotes: [jan11(), q2] });
  assert.equal(t.upfrontCents, 2 * (12000 + 24000 + 10000) + 3000);
});

test("S6-C09-06 SEIT-C09 property: total equals independent sum, pending aid never lowers it, unknown forces lower_bound", async () => {
  const { priceTrip } = await travel();
  let seed = 0x5eed;
  const rnd = (n: number) => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n);
  for (let i = 0; i < 200; i++) {
    const lines = Array.from({ length: 1 + rnd(6) }, (_, j) => ({
      id: `l${j}`, label: `item ${j}`, visitId: VISIT, quantity: rnd(4),
      unitCents: rnd(5) === 0 ? null : rnd(400) * 50, basis: "per_visit",
      kind: rnd(4) === 0 ? "pending_aid" : "cost",
    }));
    const q = { ...jan11(), lines };
    const budget = rnd(200) * 500;
    const cost = lines.filter((l) => l.kind === "cost");
    const known = cost.reduce((sum, l) => sum + (l.unitCents ?? 0) * l.quantity, 0);
    const partial = cost.some((l) => l.unitCents === null);
    const s = scenario({ budgetCents: budget });
    const t = await priceTrip({ scenario: s, quotes: [q] });
    const noAid = await priceTrip({ scenario: s, quotes: [{ ...q, lines: cost }] });
    const ctx = JSON.stringify(lines);
    assert.equal(t.upfrontCents, known, ctx);
    assert.equal(t.upfrontCents, noAid.upfrontCents, `pending aid changed upfront: ${ctx}`);
    assert.equal(t.completeness, partial ? "lower_bound" : "complete", ctx);
    const status = known > budget ? "over" : partial ? "undetermined" : "within";
    assert.equal(t.budgetStatus, status, `budget ${budget} ${ctx}`);
  }
});
