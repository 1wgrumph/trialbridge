// Owner live correction (live-profile-owner-steering.md): an edited synthetic profile drives live public discovery.
// Real owned case handlers (create -> profile save -> discover, the onOpenCustomProfile server sequence) with a mocked
// public registry fetch at the outgoing boundary. No network, no credentials: provider keys are removed from this process.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as demoRoute from "../../src/app/api/cases/demo/route.ts";
import * as caseRoute from "../../src/app/api/cases/[id]/route.ts";
import * as opRoute from "../../src/app/api/cases/[id]/[operation]/route.ts";
import { austinSnapshot } from "../../src/app/api/cases/fixtures.ts";
import { reviewEvidence } from "../../src/app/api/review/provider.ts";

delete process.env.ANTHROPIC_API_KEY;
delete process.env.TAVILY_API_KEY;

const BASE = "http://localhost";
const json = { "content-type": "application/json" };
const REGISTRY = "https://clinicaltrials.gov/api/v2/studies";
const PUBLIC_PARAMS = new Set(["query.cond", "query.locn", "filter.overallStatus", "pageSize", "pageToken"]);
const PERSONAL = "Jane Doe 512-555-0100 my mom's cough since June";
const EXACT_PHRASE = "What if I move my first visit three days later and travel without a caregiver?";

// Owner normalization (patient-onboarding/conditions.ts) decides the public term once it lands; until then the
// raw allowlisted input stands in, so the red below is the app's refusal, not a missing module.
type Owner = { publicCondition?: (raw: string) => unknown };
const owner: Owner | undefined = await import("../../src/navigator/skills/patient-onboarding/conditions.ts")
  .catch((error: { code?: string }) => { if (error?.code === "ERR_MODULE_NOT_FOUND") return undefined; throw error; });
function publicTerm(raw: string): string {
  if (!owner?.publicCondition) return raw;
  const term = owner.publicCondition(raw);
  assert.equal(typeof term, "string", `owner publicCondition(${raw}) must accept an allowlisted condition`);
  return term as string;
}

// Mocked public registry: one study per queried term, distinct NCT IDs so stale results are visible.
const registryCalls: URL[] = [];
const otherCalls: string[] = [];
const nct = new Map<string, string>();
let geoLocations: object[] | undefined; // set by the ZIP/radius tests to a small exact near/far site set
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (`${url.origin}${url.pathname}` !== REGISTRY) {
    otherCalls.push(url.href);
    return new Response(null, { status: 503 });
  }
  assert.equal(init?.body ?? null, null, "registry request must carry no body");
  registryCalls.push(url);
  const cond = url.searchParams.get("query.cond") ?? "";
  if (!nct.has(cond)) nct.set(cond, `NCT${String(90000001 + nct.size)}`);
  const page = structuredClone(austinSnapshot.page) as { studies: { protocolSection: Record<string, any> }[] };
  for (const study of page.studies) {
    study.protocolSection.identificationModule.nctId = nct.get(cond);
    study.protocolSection.conditionsModule = { conditions: [cond] };
  }
  if (geoLocations) {
    page.studies = page.studies.slice(0, 1);
    page.studies[0].protocolSection.contactsLocationsModule = { locations: structuredClone(geoLocations) };
  }
  return Response.json(page);
}) as typeof fetch;

async function open() {
  const res = await demoRoute.POST(new Request(`${BASE}/api/cases/demo`, { method: "POST", headers: json, body: '{"sampleId":"austin"}' }));
  assert.equal(res.status, 201);
  return { caseId: (await res.json()).caseId as string, cookie: res.headers.get("set-cookie")!.split(";")[0] };
}
type C = Awaited<ReturnType<typeof open>>;
const params = (id: string, operation: string) => ({ params: Promise.resolve({ id, operation }) });
const post = (c: C, operation: string, body: unknown, caseId = c.caseId) => opRoute.POST(new Request(
  `${BASE}/api/cases/${caseId}/${operation}`, { method: "POST", headers: { ...json, cookie: c.cookie }, body: JSON.stringify(body) },
), params(caseId, operation));
const get = (c: C, operation: string, caseId = c.caseId) => opRoute.GET(
  new Request(`${BASE}/api/cases/${caseId}/${operation}`, { headers: { cookie: c.cookie } }), params(caseId, operation));
const readCase = async (c: C) => (await caseRoute.GET(
  new Request(`${BASE}/api/cases/${c.caseId}`, { headers: { cookie: c.cookie } }), { params: Promise.resolve({ id: c.caseId }) })).json();
async function ok(res: Response | Promise<Response>) {
  const r = await res;
  assert.equal(r.status, 200, `expected 200, got ${r.status}: ${await r.clone().text()}`);
  return r.json();
}
async function liveCase() {
  process.env.TRIALBRIDGE_LIVE = "1";
  return open();
}
async function saveProfile(c: C, edit: { condition: string; ageYears: number; origin: string }) {
  const current = await readCase(c);
  return post(c, "profile", { baseVersion: current.version, profile: { ...current.profile, ...edit } });
}

for (const raw of ["Lung cancer", "Colorectal cancer", "Breast cancer"]) {
  test(`LIVE-EP-01 edited non-Austin diagnosis "${raw}" saves, then live discovery queries exactly its public term`, async () => {
    const term = publicTerm(raw);
    const c = await liveCase();
    const before = (await readCase(c)).version as number;
    const saved = await ok(saveProfile(c, { condition: term, ageYears: 58, origin: "Denver, CO" }));
    assert.equal(saved.version, before + 1, "profile save must return the next case version");
    assert.equal((await readCase(c)).profile.condition, term);

    const from = registryCalls.length;
    const result = await ok(post(c, "discover", { condition: term, region: "us" }));
    const calls = registryCalls.slice(from);
    assert.equal(calls.length, 1, `live discovery must query the registry once for "${term}", got ${calls.length}`);
    assert.equal(calls[0].searchParams.get("query.cond"), term, "registry must receive the exact selected public term");
    assert.equal(result.status, "ok");
    const view = await ok(get(c, "view"));
    assert.equal(view.providerModes.registry, "live");
    assert.ok(view.sites.length > 0, "edited-profile discovery must show the public sites returned");
    assert.ok(!view.unresolved.some((line: string) => /austin sample condition/i.test(line)), "must not ask for the Austin condition");
  });
}

test("LIVE-EP-02 personal free text never reaches any provider", async () => {
  if (owner?.publicCondition) assert.equal(owner.publicCondition(PERSONAL), null, "owner allowlist must reject free text");
  const c = await liveCase();
  const from = registryCalls.length;
  const others = otherCalls.length;
  const save = await saveProfile(c, { condition: PERSONAL, ageYears: 58, origin: "12 Elm St, Denver" });
  await post(c, "discover", { condition: PERSONAL, region: "us" });
  if (save.status === 200) await post(c, "discover", { condition: (await readCase(c)).profile.condition, region: "us" });
  const sent = [...registryCalls.slice(from).map((url) => url.href), ...otherCalls.slice(others)].join("\n");
  assert.doesNotMatch(sent, /Jane|555|cough|Elm/i, "personal free text must never be sent to a provider");
});

test("LIVE-EP-03 registry payload holds only public search parameters", async () => {
  const term = publicTerm("Lung cancer");
  const c = await liveCase();
  await ok(saveProfile(c, { condition: term, ageYears: 58, origin: "Denver, CO" }));
  const profile = (await readCase(c)).profile;
  const from = registryCalls.length;
  await ok(post(c, "discover", { condition: term, region: "us" }));
  const calls = registryCalls.slice(from);
  assert.ok(calls.length > 0, "live discovery made no registry request");
  for (const url of calls) {
    for (const key of url.searchParams.keys()) assert.ok(PUBLIC_PARAMS.has(key), `unexpected registry parameter ${key}`);
    for (const value of [profile.id, profile.origin, "Denver", ...profile.medications.map((m: { name: string }) => m.name)]) {
      assert.ok(!url.href.includes(encodeURIComponent(value)) && !url.href.includes(value), `registry URL leaks ${value}`);
    }
  }
});

test("LIVE-EP-04 saving an edited profile drops the old diagnosis results and refuses stale versions", async () => {
  const c = await liveCase();
  const original = await readCase(c);
  await ok(post(c, "discover", { condition: original.profile.condition, region: "us" }));
  const oldSites = (await ok(get(c, "view"))).sites.map((s: { id: string }) => s.id);
  assert.ok(oldSites.length > 0, "precondition: the original diagnosis has live results");

  const term = publicTerm("Lung cancer");
  await ok(saveProfile(c, { condition: term, ageYears: 58, origin: "Denver, CO" }));
  const afterSave = await ok(get(c, "view"));
  assert.deepEqual(afterSave.sites, [], "results for the previous diagnosis must not be shown after the profile changes");

  const stale = await post(c, "profile", { baseVersion: original.version, profile: { ...original.profile, condition: term } });
  assert.equal(stale.status, 409, "a save on the old case version must be refused");
  assert.equal((await post(c, "discover", { condition: original.profile.condition, region: "us" })).status, 422,
    "discovery for the previous diagnosis must be refused");
  await ok(post(c, "discover", { condition: term, region: "us" }));
  const fresh = (await ok(get(c, "view"))).sites.map((s: { id: string }) => s.id);
  assert.ok(fresh.length > 0 && fresh.every((id: string) => !oldSites.includes(id)), "new results must replace the old ones");
});

test("LIVE-EP-05 another session cannot edit or discover on this case", async () => {
  const term = publicTerm("Lung cancer");
  const mine = await liveCase();
  const theirs = await liveCase();
  const original = await readCase(mine);
  const intruder = { caseId: mine.caseId, cookie: theirs.cookie };
  const from = registryCalls.length;
  assert.equal((await post(intruder, "profile", { baseVersion: original.version, profile: { ...original.profile, condition: term } })).status, 404);
  assert.equal((await post(intruder, "discover", { condition: original.profile.condition, region: "us" })).status, 404);
  assert.equal(registryCalls.length, from, "a foreign session must not trigger a registry query");
  assert.deepEqual(await readCase(mine), original, "the owned case must be unchanged");
});

test("LIVE-EP-06 the exact first-visit/no-caregiver question previews a +3 day move and no caregiver", async () => {
  delete process.env.TRIALBRIDGE_LIVE;
  const c = await open();
  await ok(post(c, "discover", { condition: (await readCase(c)).profile.condition, region: "texas" }));
  const houston = (await ok(get(c, "view"))).sites.find((s: { city: string }) => s.city === "Houston");
  assert.ok(houston, "fixture search must include the Houston site");
  const view = await ok(post(c, "selection", { siteId: houston.id }));
  const visits = [...view.travelBySite[houston.id].visits].sort((a: { date: string }, b: { date: string }) => a.date.localeCompare(b.date));
  const result = await ok(post(c, "scenarios", { baseVersion: view.version, selectedSiteIds: [houston.id], edit: EXACT_PHRASE }));
  assert.notEqual(result.status, "field_review", "the exact owner phrase must yield a preview, not field review");
  assert.deepEqual(result.scenario.patch.moveVisit, { visitId: visits[0].id, days: 3 });
  assert.equal(result.scenario.patch.caregiver, false);
  const preview = (await ok(get(c, "view"))).scenarioPreview;
  assert.ok(preview.changedFields.includes("moveVisit") && preview.changedFields.includes("caregiver"));
  assert.equal((await readCase(c)).version, view.version, "a preview must not change the saved case");
});

test("LIVE-EP-07 evidence review sends the validated edited condition and no personal fields", async () => {
  const term = publicTerm("Lung cancer");
  const c = await liveCase();
  await ok(saveProfile(c, { condition: term, ageYears: 58, origin: "Denver, CO" }));
  const profile = (await readCase(c)).profile;
  let sent: { facts: Record<string, unknown> } | undefined;
  const deps = {
    apiKey: "test-only-not-a-key", budget: { claudeCalls: 1 },
    fetch: (async (_url: unknown, init?: RequestInit) => {
      sent = JSON.parse(JSON.parse(String(init?.body)).messages[0].content);
      return new Response(null, { status: 500 });
    }) as typeof fetch,
  };
  await reviewEvidence(deps as never, profile, "a".repeat(64), [{ id: "c1", evidenceId: "ev-c1", excerpt: "Inclusion: lung cancer." }], []);
  assert.ok(sent, "review must call the provider for a valid edited profile");
  assert.equal(sent.facts.condition, term, "a validated edited condition must reach review, not be nulled for non-Austin");
  const body = JSON.stringify(sent);
  for (const value of [profile.id, profile.origin, ...profile.medications.map((m: { name: string }) => m.name)]) {
    assert.ok(!body.includes(value), `review payload leaks ${value}`);
  }
});

// Owner ZIP/radius steering: ZIP 80202 is a Census ZCTA center (downtown Denver). Sites by great-circle distance from it.
const ZIP = "80202";
const site = (facility: string, city: string, state: string, lat: number, lon: number) =>
  ({ facility, city, state, country: "United States", status: "RECRUITING", geoPoint: { lat, lon } });
const GEO = [
  site("Aurora Oncology", "Aurora", "Colorado", 39.7294, -104.8319), // ~9 mi
  site("Boulder Oncology", "Boulder", "Colorado", 40.015, -105.2705), // ~23 mi
  site("Springs Oncology", "Colorado Springs", "Colorado", 38.8339, -104.8214), // ~64 mi
  site("Boston Oncology", "Boston", "Massachusetts", 42.36, -71.06), // ~1,750 mi
];

async function zipCase(radiusEdit = {}) {
  const term = publicTerm("Pancreatic cancer");
  const c = await liveCase();
  await ok(saveProfile(c, { condition: term, ageYears: 58, origin: ZIP, ...radiusEdit }));
  return { c, term };
}
async function withGeo<T>(run: () => Promise<T>) {
  geoLocations = GEO;
  try { return await run(); } finally { geoLocations = undefined; }
}
function assertBroadOnly(calls: URL[], term: string) {
  assert.ok(calls.length > 0, "discovery made no registry request");
  for (const url of calls) {
    assert.equal(url.searchParams.get("query.cond"), term, "provider must receive the selected public condition");
    assert.equal(url.searchParams.get("query.locn"), "United States", "provider must receive only the broad country scope");
    assert.ok(!url.href.includes(ZIP), "the ZIP must never reach a provider");
    for (const key of url.searchParams.keys()) assert.ok(PUBLIC_PARAMS.has(key), `unexpected registry parameter ${key}`);
  }
}
const cities = (view: { sites: { city: string }[] }) => view.sites.map((s) => s.city).sort();

test("LIVE-ZIP-01 a saved five-digit ZIP stays the exact local origin with the selected diagnosis", async () => {
  const { c, term } = await zipCase();
  const saved = (await readCase(c)).profile;
  assert.equal(saved.origin, ZIP, "the saved case must keep the five-digit ZIP as its origin");
  assert.equal(saved.condition, term);
});

for (const [radiusMiles, expected] of [
  [25, ["Aurora", "Boulder"]],
  [100, ["Aurora", "Boulder", "Colorado Springs"]],
] as const) {
  test(`LIVE-ZIP-02 local discover within ${radiusMiles} mi filters by the ZIP center; provider gets only US + condition`, () => withGeo(async () => {
    const { c, term } = await zipCase();
    const from = registryCalls.length;
    await ok(post(c, "discover", { condition: term, region: "local", radiusMiles }));
    assertBroadOnly(registryCalls.slice(from), term);
    assert.deepEqual(cities(await ok(get(c, "view"))), [...expected]);
  }));
}

test("LIVE-ZIP-03 no radius stays nationwide from a ZIP origin", () => withGeo(async () => {
  const { c, term } = await zipCase();
  const from = registryCalls.length;
  await ok(post(c, "discover", { condition: term, region: "us" }));
  assertBroadOnly(registryCalls.slice(from), term);
  assert.deepEqual(cities(await ok(get(c, "view"))), ["Aurora", "Boston", "Boulder", "Colorado Springs"]);
}));

test("LIVE-ZIP-04 unsupported raw location input is refused locally and never reaches a provider", async () => {
  const term = publicTerm("Pancreatic cancer");
  for (const raw of ["99999", "00000", "8020", "80202-1234", "Denver CO 80202 apt 4"]) {
    const c = await liveCase();
    const from = registryCalls.length;
    const others = otherCalls.length;
    assert.equal((await saveProfile(c, { condition: term, ageYears: 58, origin: raw })).status, 422, `origin "${raw}" must be refused`);
    await post(c, "discover", { condition: term, region: "local", radiusMiles: 25 });
    const sent = [...registryCalls.slice(from).map((url) => url.href), ...otherCalls.slice(others)].join("\n");
    assert.ok(!sent.includes(raw) && !sent.includes(encodeURIComponent(raw)), `raw origin "${raw}" reached a provider`);
  }
});
