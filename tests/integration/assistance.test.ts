// D21 Care Coordinator / Travel Concierge / Booking Assistant: sourced same-site lodging, shared Tavily
// budget and cache, trusted stay binding into the S5 simulated reservation, site-scoped outreach drafts.
// Oracle: implementation-evidence/d21-contract.md and d20-d21-source.md (D21). No network, no model calls.
//
// Interface this file binds (src/app/api/assistance/index.ts, plus optional ActionContext fields in src/actions):
//   findLodging(current, deps) -> Promise<LodgingResult>
//     current = { caseId, caseVersion, scenarioVersion, site: Site, dates: { checkIn, checkOut } }  (server-owned)
//     deps = {
//       search: (req: ResourcesRequest, { site }) => Promise<ResourcesResult>   // findSupport-compatible
//       budget: { remaining: number }                                          // case-scoped, shared with navigation
//       prior?: { siteId, result: ResourcesResult }[]                          // results already retrieved this case
//       inflight?: Map<string, Promise<ResourcesResult>>                       // shared in-flight cache
//     }
//     LodgingResult = { status: "ok" | "unavailable", siteId, mode, options: LodgingOption[] }
//     LodgingOption = { id, siteId, category: "lodging", title, priceCents: number | null,
//       travelMinutes: number | null, caregiver: boolean | null, accessibility: string | null,
//       cancellationTerms: string | null, availability: string | null, evidenceIds: string[],
//       source: { url, retrievedAt, mode }, unknowns: string[] }   // unknowns names each unsupported field
//   selectStay(result: LodgingResult, optionId, current) -> Stay  (throws on wrong site or unknown option)
//     Stay = { siteId, optionId, checkIn, checkOut, option: LodgingOption }
//   ActionContext gains optional trusted { site?: Site; stay?: Stay }.
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { austinProfile } from "../../src/fixtures/austin.ts";
import * as actions from "../../src/actions/index.ts";

const ASSISTANCE = "../../src/app/api/assistance/index.ts";

async function assistance(): Promise<any> {
  try {
    return await import(ASSISTANCE);
  } catch (err: any) {
    if (err?.code === "ERR_MODULE_NOT_FOUND" && String(err.message).includes("assistance/index.ts")) {
      assert.fail(`D21 not implemented: ${ASSISTANCE} is missing`);
    }
    throw err;
  }
}

let fetchCalls = 0;
const realFetch = globalThis.fetch;
beforeEach(() => {
  fetchCalls = 0;
  globalThis.fetch = (async () => {
    fetchCalls++;
    throw new Error("network disabled in D21 tests");
  }) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

const T0 = "2026-12-12T15:00:00.000Z";
const RETRIEVED = "2026-12-12T14:00:00.000Z";
const site = {
  id: "site-houston-1", nctId: "NCT01234567", facility: "Sample Research Center", city: "Houston", state: "Texas",
  country: "United States", localStatus: "Recruiting", contacts: [], coordinates: null, evidenceIds: ["reg-1"],
};
const otherSite = { ...site, id: "site-dallas-1", facility: "Other Cancer Institute", city: "Dallas" };
const current = (over: Record<string, unknown> = {}) => ({
  caseId: "case-1", caseVersion: 1, scenarioVersion: 1, site,
  dates: { checkIn: "2027-01-10", checkOut: "2027-01-12" }, ...over,
});

const lodging = (n: number, excerpt: string, title = `Hope Lodge ${n}`) => ({
  resource: {
    id: `resource-${n}`, category: "lodging", title, claim: excerpt, restrictions: [], evidenceIds: [`support-${n}`],
  },
  evidence: {
    id: `support-${n}`, sourceType: "support", url: `https://lodging${n}.example.org/houston`, excerpt,
    locator: title, retrievedAt: RETRIEVED, mode: "live",
  },
});
const result = (items: ReturnType<typeof lodging>[], extra: any[] = []) => ({
  status: "ok", mode: "live", transport: "mcp",
  resources: [...items.map((i) => i.resource), ...extra], evidence: items.map((i) => i.evidence),
});
const priced = lodging(1, "Hope Lodge Houston Texas patient lodging near Sample Research Center. $129 per night. " +
  "Free cancellation up to 24 hours before arrival.");
const bare = lodging(2, "Guest house for patients in Houston Texas offering lodging for families.");
const navigation = {
  id: "resource-nav", category: "navigation", title: "Navigator", claim: "Patient navigators in Houston Texas.",
  restrictions: [], evidenceIds: ["support-nav"],
};

function searchDouble(response: any = result([priced, bare]), delayMs = 0) {
  const calls: any[] = [];
  const search = async (req: any, opts: any) => {
    calls.push({ req, opts });
    if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
    return structuredClone(response);
  };
  return { calls, search };
}

const ctxFor = (over: Record<string, unknown> = {}) => ({
  session: "sess-A", caseId: "case-1", caseVersion: 1, scenarioVersion: 1, now: T0, profile: austinProfile, ...over,
});
const req = (kind: string, recipient: string) => ({ caseVersion: 1, scenarioVersion: 1, kind, recipient });
let keySeq = 0;
const approve = (p: any, key = `d21-key-${++keySeq}`) => ({
  decision: "approve", expectedVersion: p.caseVersion, digest: p.digest, idempotencyKey: key,
});

async function stayFor(over: Record<string, unknown> = {}) {
  const a = await assistance();
  const { search } = searchDouble();
  const found = await a.findLodging(current(over), { search, budget: { remaining: 1 } });
  const option = found.options.find((o: any) => o.title === "Hope Lodge 1");
  return { a, found, stay: a.selectStay(found, option.id, current(over)) };
}

test("D21-A01: lodging search uses the current case site, one basic lodging query, and one shared budget slot", async () => {
  const a = await assistance();
  const { calls, search } = searchDouble();
  const budget = { remaining: 2 };
  const found = await a.findLodging(current(), { search, budget });
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].req, {
    siteId: site.id, facility: site.facility, city: site.city, state: site.state, categories: ["lodging"],
  });
  assert.equal(calls[0].opts.site.id, site.id);
  assert.equal(budget.remaining, 1, "one paid query drawn from the case budget");
  assert.equal(found.status, "ok");
  assert.equal(found.siteId, site.id);
  assert.equal(found.options.length, 2);
  for (const o of found.options) {
    assert.equal(o.siteId, site.id);
    assert.equal(o.category, "lodging");
    assert.ok(o.evidenceIds.length > 0, "each option is source-backed");
    assert.equal(o.source.mode, "live");
    assert.equal(o.source.retrievedAt, RETRIEVED);
    assert.match(o.source.url, /^https:\/\/lodging\d\.example\.org\//);
  }
  assert.equal(fetchCalls, 0, "no direct URL requests or model calls");
});

test("D21-A02: sourced price and cancellation are kept; unsupported fields stay explicitly unknown", async () => {
  const a = await assistance();
  const { search } = searchDouble();
  const { options } = await a.findLodging(current(), { search, budget: { remaining: 1 } });
  const hope = options.find((o: any) => o.title === "Hope Lodge 1");
  const guest = options.find((o: any) => o.title === "Hope Lodge 2");
  assert.equal(hope.priceCents, 12900);
  assert.match(hope.cancellationTerms, /Free cancellation up to 24 hours/);
  assert.ok(!hope.unknowns.includes("price") && !hope.unknowns.includes("cancellation"));
  for (const field of ["price", "availability", "accessibility", "transit", "cancellation"]) {
    assert.ok(guest.unknowns.includes(field), `missing explicit unknown: ${field}`);
  }
  assert.equal(guest.priceCents, null);
  assert.equal(guest.cancellationTerms, null);
  assert.equal(guest.availability, null);
  assert.equal(guest.accessibility, null);
  assert.equal(guest.travelMinutes, null);
});

test("D21-A03: options without matching evidence are dropped and order is deterministic", async () => {
  const a = await assistance();
  const orphan = { ...lodging(3, "Lodging in Houston Texas.").resource, evidenceIds: ["support-missing"] };
  const one = await a.findLodging(current(), {
    search: searchDouble(result([priced, bare], [orphan])).search, budget: { remaining: 1 },
  });
  const two = await a.findLodging(current(), {
    search: searchDouble(result([bare, priced], [orphan])).search, budget: { remaining: 1 },
  });
  assert.ok(!one.options.some((o: any) => o.evidenceIds.includes("support-missing")), "unsourced option dropped");
  assert.deepEqual(one.options.map((o: any) => o.id), two.options.map((o: any) => o.id));
});

test("D21-A04: prior same-site lodging results are reused with no paid query; other-site results are not", async () => {
  const a = await assistance();
  const { calls, search } = searchDouble();
  const budget = { remaining: 2 };
  const prior = [{ siteId: site.id, result: result([priced], [navigation]) }];
  const reused = await a.findLodging(current(), { search, budget, prior });
  assert.equal(calls.length, 0, "prior lodging reused for free");
  assert.equal(budget.remaining, 2);
  assert.deepEqual(reused.options.map((o: any) => o.title), ["Hope Lodge 1"]);
  assert.ok(reused.options.every((o: any) => o.category === "lodging"), "navigation resources not offered as stays");

  const otherPrior = [{ siteId: otherSite.id, result: result([priced]) }];
  await a.findLodging(current(), { search, budget, prior: otherPrior });
  assert.equal(calls.length, 1, "another site's results are never reused");
});

test("D21-A05: concurrent and repeated lodging requests share one paid query", async () => {
  const a = await assistance();
  const { calls, search } = searchDouble(result([priced, bare]), 20);
  const deps = { search, budget: { remaining: 3 }, inflight: new Map() };
  const [x, y] = await Promise.all([a.findLodging(current(), deps), a.findLodging(current(), deps)]);
  const z = await a.findLodging(current(), deps);
  assert.equal(calls.length, 1);
  assert.equal(deps.budget.remaining, 2);
  assert.deepEqual(x.options, y.options);
  assert.deepEqual(z.options, x.options);
});

test("D21-A06: an exhausted shared budget makes no query and reports lodging unavailable", async () => {
  const a = await assistance();
  const { calls, search } = searchDouble();
  const found = await a.findLodging(current(), { search, budget: { remaining: 0 } });
  assert.equal(calls.length, 0);
  assert.equal(found.status, "unavailable");
  assert.deepEqual(found.options, []);
});

test("D21-B01: selectStay rejects a wrong site or an option not in the current result", async () => {
  const { a, found } = await stayFor();
  assert.throws(() => a.selectStay(found, "resource-unknown", current()));
  assert.throws(() => a.selectStay(found, found.options[0].id, current({ site: otherSite })));
});

test("D21-B02: the selected stay, dates and sourced terms are bound into the exact reservation preview and digest", async () => {
  const { stay } = await stayFor();
  const store = actions.createActionStore();
  const p = actions.createProposal(store, ctxFor({ site, stay }) as any, req("reservation", "lodging simulator"));
  const shown = `${p.payload.subject}\n${p.payload.body}\n${p.conditions.join("\n")}`;
  for (const fact of [stay.option.source.url, "2027-01-10", "2027-01-12", "Free cancellation up to 24 hours", "Hope Lodge 1"]) {
    assert.ok(shown.includes(fact), `preview lacks ${fact}`);
  }
  // Owner display rule: no raw internal stay or evidence IDs in the patient-facing review text.
  for (const raw of [stay.optionId, stay.option.id, ...stay.option.evidenceIds]) {
    assert.ok(!shown.includes(raw), `preview exposes raw internal ID ${raw}`);
  }
  assert.equal(p.costCents, 12900 * 2, "two sourced nights");
  assert.equal(p.mode, "simulated");

  // Same visible terms, different immutable binding: the old approval must go stale.
  const swappedId = "stay-swapped";
  const variants = {
    optionId: { ...stay, optionId: swappedId, option: { ...stay.option, id: swappedId } },
    evidence: { ...stay, option: { ...stay.option, evidenceIds: ["support-other"] } },
  };
  for (const [name, swapped] of Object.entries(variants)) {
    const reviewed = actions.createProposal(store, ctxFor({ site, stay }) as any, req("reservation", "lodging simulator"));
    const swappedCtx = ctxFor({ site, stay: swapped }) as any;
    const r = actions.decide(store, swappedCtx, reviewed.id, approve(reviewed));
    assert.equal(r.status, 409, `changed ${name} must not approve the reviewed preview`);
    assert.equal(actions.getProposal(store, swappedCtx, reviewed.id)?.state, "stale", `changed ${name} marks it stale`);
  }
  assert.equal(store.outbox.length, 0, "no local effect for a swapped stay");

  const later = await stayFor({ dates: { checkIn: "2027-01-11", checkOut: "2027-01-13" } });
  const q = actions.createProposal(store, ctxFor({ site, stay: later.stay }) as any, req("reservation", "lodging simulator"));
  assert.notEqual(q.digest, p.digest, "digest covers the bound dates");
});

test("D21-B03: unknown cancellation stays explicit in the reservation preview", async () => {
  const a = await assistance();
  const found = await a.findLodging(current(), { search: searchDouble().search, budget: { remaining: 1 } });
  const guest = found.options.find((o: any) => o.title === "Hope Lodge 2");
  const stay = a.selectStay(found, guest.id, current());
  const p = actions.createProposal(actions.createActionStore(), ctxFor({ site, stay }) as any,
    req("reservation", "lodging simulator"));
  assert.match(`${p.payload.body}\n${p.conditions.join("\n")}`, /cancellation[^\n]*unknown/i);
  assert.equal(p.costCents, null, "no invented price");
});

test("D21-B04: approval goes stale after edited dates or a different stay; identical retry replays", async () => {
  const { stay } = await stayFor();
  const store = actions.createActionStore();
  const ctx = ctxFor({ site, stay }) as any;
  const p = actions.createProposal(store, ctx, req("reservation", "lodging simulator"));

  const edited = { ...stay, checkOut: "2027-01-14" };
  const stale = actions.decide(store, ctxFor({ site, stay: edited }) as any, p.id, approve(p));
  assert.equal(stale.status, 409, "edited dates invalidate the reviewed preview");
  assert.equal(store.outbox.length, 0);

  const q = actions.createProposal(store, ctx, req("reservation", "lodging simulator"));
  const decision = approve(q);
  const first = actions.decide(store, ctx, q.id, decision);
  const again = actions.decide(store, ctx, q.id, decision);
  assert.equal(first.status, 200);
  assert.deepEqual(again, first, "identical retry replays the receipt");
  assert.equal(store.outbox.length, 1);
  assert.equal(store.outbox[0].sink, "local");
  assert.deepEqual(store.outbox[0].payload, q.payload);
  assert.equal(fetchCalls, 0, "no external transaction");
});

test("D21-B05: a stay for another site is rejected by createProposal", async () => {
  const { stay } = await stayFor();
  const store = actions.createActionStore();
  assert.throws(
    () => actions.createProposal(store, ctxFor({ site: otherSite, stay }) as any, req("reservation", "lodging simulator")),
    (err: any) => err instanceof actions.ProposalError && err.status === 422,
  );
  const forged = { ...stay, option: { ...stay.option, evidenceIds: [] } };
  assert.throws(
    () => actions.createProposal(store, ctxFor({ site, stay: forged }) as any, req("reservation", "lodging simulator")),
    (err: any) => err instanceof actions.ProposalError && err.status === 422,
    "unsourced stay rejected",
  );
});

test("D21-C01: coordinator and oncologist drafts are site-specific, distinct and carry no lodging details", async () => {
  const { stay } = await stayFor();
  const store = actions.createActionStore();
  const ctx = ctxFor({ site, stay }) as any;
  const coord = actions.createProposal(store, ctx, req("coordinator", "site coordinator"));
  const onc = actions.createProposal(store, ctx, req("oncologist", "treating oncologist"));
  for (const p of [coord, onc]) {
    assert.ok(p.payload.body.startsWith("This is a synthetic demo case."), "clear disclosure");
    assert.ok(p.payload.body.includes(site.facility), `${p.kind} draft names the selected site`);
    for (const leak of ["Hope Lodge", "12900", "$129", "2027-01-10"]) {
      assert.ok(!p.payload.body.includes(leak), `${p.kind} draft leaks lodging detail ${leak}`);
    }
  }
  assert.notEqual(coord.payload.body, onc.payload.body);
  assert.notEqual(coord.payload.subject, onc.payload.subject);
  assert.match(coord.payload.body, /screening|intake/i, "coordinator draft asks site screening questions");
  assert.match(onc.payload.body, /referral|records/i, "oncologist draft asks care-team questions");
});

test("D21-A07: a mixed provider response keeps selected-destination lodging and drops other city/state evidence", async () => {
  const a = await assistance();
  const dallas = lodging(4, "Patient lodging in Dallas Texas near the medical district.", "Dallas Stay");
  const houstonMo = lodging(5, "Patient lodging in Houston Missouri for visiting families.", "Missouri Stay");
  const { calls, search } = searchDouble(result([dallas, priced, houstonMo]));
  const found = await a.findLodging(current(), { search, budget: { remaining: 1 } });
  assert.equal(calls.length, 1);
  assert.deepEqual(found.options.map((o: any) => o.title), ["Hope Lodge 1"]);
  assert.deepEqual(found.options.flatMap((o: any) => o.evidenceIds), ["support-1"]);
  assert.equal(found.options[0].siteId, site.id);
});

test("D21-C02: a draft for an independently chosen site carries only that site's facts", async () => {
  const { stay } = await stayFor();
  const store = actions.createActionStore();
  actions.createProposal(store, ctxFor({ site, stay }) as any, req("coordinator", "site coordinator"));
  const second = { ...otherSite, nctId: "NCT07654321", state: "Oklahoma", city: "Tulsa" };
  const ctx = ctxFor({ site: second }) as any;
  for (const kind of ["coordinator", "oncologist"]) {
    const p = actions.createProposal(store, ctx, req(kind, `${kind} recipient`));
    const shown = `${p.payload.subject}\n${p.payload.body}\n${p.conditions.join("\n")}\n${p.disclosures.join("\n")}`;
    assert.ok(p.payload.body.startsWith("This is a synthetic demo case."), "clear disclosure");
    assert.ok(p.payload.body.includes(second.facility) && p.payload.body.includes(second.nctId), `${kind} names its own site`);
    for (const leak of [site.facility, site.nctId, "Houston", "Hope Lodge", "2027-01-10", "selected lodging"]) {
      assert.ok(!shown.includes(leak), `${kind} draft inherits first-site detail ${leak}`);
    }
  }
});
