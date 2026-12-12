// Owner trial-purpose steering (trial-purpose-owner-steering.md, from-main.md 14:00/14:03): live registry study
// purpose, interventions and age range in the case view; copy-only doctor draft with the canonical study URL;
// truthful per-case activity. Real owned handlers; deterministic registry double at the outgoing fetch boundary.
// No network, no credentials: provider keys are removed from this process.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import * as demoRoute from "../../src/app/api/cases/demo/route.ts";
import * as caseRoute from "../../src/app/api/cases/[id]/route.ts";
import * as opRoute from "../../src/app/api/cases/[id]/[operation]/route.ts";
import * as decisionsRoute from "../../src/app/api/proposals/[id]/decisions/route.ts";

delete process.env.ANTHROPIC_API_KEY;
delete process.env.TAVILY_API_KEY;
process.env.TRIALBRIDGE_LIVE = "1";

const BASE = "http://localhost";
const json = { "content-type": "application/json" };
const REGISTRY = "https://clinicaltrials.gov/api/v2/studies";
const NCT = "NCT07654321";
const BARE = "NCT07654322";
const SUMMARY = `Double-only purpose ${randomUUID()}: compares two named approaches for this condition.`;
const INTERVENTIONS = ["Example agent XR-7", "Example imaging device Q"];

const registryConds: string[] = [];
const otherCalls: string[] = [];
// Provider doubles for STUDY-VIEW-04 only: Tavily is held on a promise barrier; Anthropic records its start.
const TAVILY = "https://mcp.tavily.com";
const ANTHROPIC = "https://api.anthropic.com";
let providers: { tavilyArrived: () => void; anthropicArrived: () => void; tavilyGate: Promise<void> } | undefined;
const location = (facility: string) => ({ facility, city: "Tulsa", state: "Oklahoma", country: "United States",
  status: "RECRUITING", geoPoint: { lat: 36.15, lon: -95.99 } });
globalThis.fetch = (async (input: RequestInfo | URL) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (providers && url.origin === TAVILY) {
    providers.tavilyArrived();
    await providers.tavilyGate;
    return new Response(null, { status: 503 });
  }
  if (providers && url.origin === ANTHROPIC) {
    providers.anthropicArrived();
    return new Response(null, { status: 503 });
  }
  if (`${url.origin}${url.pathname}` !== REGISTRY) {
    otherCalls.push(url.origin);
    return new Response(null, { status: 503 });
  }
  const cond = url.searchParams.get("query.cond") ?? "";
  registryConds.push(cond);
  const common = { statusModule: { overallStatus: "RECRUITING", lastUpdatePostDateStruct: { date: "2026-12-01" } },
    conditionsModule: { conditions: [cond] } };
  return Response.json({ studies: [
    { protocolSection: { ...common,
      identificationModule: { nctId: NCT, briefTitle: "Double study with purpose" },
      descriptionModule: { briefSummary: SUMMARY },
      armsInterventionsModule: { interventions: INTERVENTIONS.map((name) => ({ name, type: "DRUG" })) },
      eligibilityModule: { eligibilityCriteria: "Inclusion Criteria:\n- Imaging within 28 days.", minimumAge: "18 Years", maximumAge: "75 Years" },
      contactsLocationsModule: { locations: [location("Example Plains Cancer Center")] } } },
    { protocolSection: { ...common,
      identificationModule: { nctId: BARE, briefTitle: "Double study without optional modules" },
      eligibilityModule: { eligibilityCriteria: "Inclusion Criteria:\n- Adults." },
      contactsLocationsModule: { locations: [location("Example Prairie Oncology")] } } },
  ] });
}) as typeof fetch;

type C = { caseId: string; cookie: string };
const params = (id: string, operation: string) => ({ params: Promise.resolve({ id, operation }) });

async function open(): Promise<C> {
  const res = await demoRoute.POST(new Request(`${BASE}/api/cases/demo`, { method: "POST", headers: json, body: '{"sampleId":"austin"}' }));
  assert.equal(res.status, 201);
  return { caseId: (await res.json()).caseId, cookie: res.headers.get("set-cookie")!.split(";")[0] };
}
const post = (c: C, operation: string, body: unknown) => opRoute.POST(new Request(`${BASE}/api/cases/${c.caseId}/${operation}`, {
  method: "POST", headers: { ...json, cookie: c.cookie }, body: JSON.stringify(body) }), params(c.caseId, operation));
const get = (c: C, operation: string, caseId = c.caseId) =>
  opRoute.GET(new Request(`${BASE}/api/cases/${caseId}/${operation}`, { headers: { cookie: c.cookie } }), params(caseId, operation));
const decide = (c: C, p: { id: string; digest: string; caseVersion: number }, decision: "approve" | "decline") =>
  decisionsRoute.POST(new Request(`${BASE}/api/proposals/${p.id}/decisions`, { method: "POST", headers: { ...json, cookie: c.cookie },
    body: JSON.stringify({ decision, expectedVersion: p.caseVersion, digest: p.digest, idempotencyKey: randomUUID() }) }),
  { params: Promise.resolve({ id: p.id }) });
async function ok(res: Response | Promise<Response>) {
  const r = await res;
  assert.equal(r.status, 200, `expected 200, got ${r.status}: ${await r.clone().text()}`);
  return r.json();
}

// create -> profile save -> discover -> view -> selection, as the browser adapter sequences it.
async function liveCase() {
  const c = await open();
  const current = await ok(caseRoute.GET(new Request(`${BASE}/api/cases/${c.caseId}`, { headers: { cookie: c.cookie } }),
    { params: Promise.resolve({ id: c.caseId }) }));
  const saved = await ok(post(c, "profile", { baseVersion: current.version, profile: current.profile }));
  await ok(post(c, "discover", { condition: saved.profile.condition, region: "us" }));
  const view = await ok(get(c, "view"));
  const site = view.sites.find((s: { nctId: string }) => s.nctId === NCT);
  const bare = view.sites.find((s: { nctId: string }) => s.nctId === BARE);
  assert.ok(site && bare, "view must list the double's registry sites");
  return { c, view, site, bare, condition: saved.profile.condition as string };
}

test("STUDY-VIEW-01 view projects registry purpose, interventions, age range and the real study link; absent modules stay absent", async () => {
  const { site, bare, condition } = await liveCase();
  assert.ok(registryConds.includes(condition), "registry query uses the case's saved condition");
  assert.equal(site.mode, "live");
  assert.equal(site.sourceUrl, `https://clinicaltrials.gov/study/${NCT}`);
  assert.equal(site.briefSummary, SUMMARY);
  assert.deepEqual(site.interventions, INTERVENTIONS);
  assert.equal(site.minimumAge, "18 Years");
  assert.equal(site.maximumAge, "75 Years");
  assert.equal(site.city, "Tulsa");
  for (const key of ["briefSummary", "interventions", "minimumAge", "maximumAge"]) {
    assert.equal(key in bare, false, `${key} must not be invented when the registry omits it`);
  }
  assert.doesNotMatch(JSON.stringify(site), /\b(eligible|ineligible|probability)\b/i);
});

test("STUDY-VIEW-02 doctor draft is copy-only: canonical study URL in the reviewed payload, simulated, approval refused; coordinator still approves", async () => {
  const { c, site } = await liveCase();
  await ok(post(c, "selection", { siteId: site.id }));
  const doctor = await ok(post(c, "draft", { siteId: site.id, kind: "oncologist" }));
  assert.equal(doctor.mode, "simulated");
  assert.ok(doctor.payload.body.includes(`https://clinicaltrials.gov/study/${NCT}`), "doctor body must carry the canonical study URL");
  assert.ok(doctor.disclosures.includes("synthetic"));
  const shown = (await ok(get(c, "view"))).proposals.find((p: { id: string }) => p.id === doctor.id);
  assert.equal(shown.digest, doctor.digest);
  assert.ok(shown.payloadPreview.includes(`https://clinicaltrials.gov/study/${NCT}`), "the previewed (copyable) text is the digested text");

  const refused = await decide(c, doctor, "approve");
  assert.notEqual(refused.status, 200, "approving the copy-only doctor draft must be refused");
  const coordinator = await ok(post(c, "draft", { siteId: site.id, kind: "coordinator" }));
  assert.equal((await ok(decide(c, coordinator, "approve"))).state, "confirmed");

  const after = await ok(get(c, "view"));
  assert.notEqual(after.proposals.find((p: { id: string }) => p.id === doctor.id).status, "confirmed");
  const timeline = await ok(get(c, "timeline"));
  const replies = (id: string) => timeline.events.filter((e: { proposalId: string | null; kind: string }) => e.proposalId === id && e.kind === "reply");
  assert.equal(replies(doctor.id).length, 0, "no simulated outbox effect for the doctor draft");
  // Live mode: the local simulator confirms without a canned reply or follow-up task (fixture tests cover those).
  const canned = timeline.events.filter((e: { proposalId: string | null; kind: string; reason: string }) =>
    e.proposalId === coordinator.id && ((e.kind === "reply" && e.reason.startsWith("Simulated reply")) || e.kind === "task"));
  assert.equal(canned.length, 0);
  assert.deepEqual(otherCalls, [], "no provider other than the registry double was called");
});

test("STUDY-VIEW-03 activity is idle around selection, owned by the case session and cleaned up after completion", async () => {
  const { c, site } = await liveCase();
  assert.deepEqual(await ok(get(c, "activity")), { stage: "idle" });
  const other = await open();
  const foreign = await get(other, "activity", c.caseId);
  assert.equal(foreign.status, 404);
  assert.equal(await foreign.text(), "");
  await ok(post(c, "selection", { siteId: site.id }));
  assert.deepEqual(await ok(get(c, "activity")), { stage: "idle" }, "stage returns to idle after the selection request completes");
});

test("STUDY-VIEW-04 selection runs the clinical Sonnet job while Tavily is pending; owned activity, then idle", async (t) => {
  const { c, site } = await liveCase();
  const other = await open();
  // Fake, non-secret values so live provider paths run against the doubles above; removed after the test.
  process.env.TAVILY_API_KEY = "test-double-tavily";
  process.env.ANTHROPIC_API_KEY = "test-double-anthropic";
  let release!: () => void;
  let tavilyArrived!: () => void;
  let anthropicStarted = false;
  const tavilyPending = new Promise<void>((resolve) => { tavilyArrived = resolve; });
  providers = {
    tavilyArrived, anthropicArrived: () => { anthropicStarted = true; },
    tavilyGate: new Promise<void>((resolve) => { release = resolve; }),
  };
  t.after(() => {
    release();
    providers = undefined;
    delete process.env.TAVILY_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
  });

  const selection = post(c, "selection", { siteId: site.id });
  try {
    await tavilyPending;
    // Bounded by event-loop turns, not wall-clock time: a concurrent clinical job reaches its fetch first.
    for (let turn = 0; turn < 500 && !anthropicStarted; turn++) await new Promise((resolve) => setImmediate(resolve));
    const during = await ok(get(c, "activity"));
    assert.ok(["support", "assessment"].includes(during.stage), `stage while providers are pending: ${during.stage}`);
    const foreign = await get(other, "activity", c.caseId);
    assert.equal(foreign.status, 404);
    assert.equal(await foreign.text(), "");
    assert.equal(anthropicStarted, true, "the clinical Sonnet job must start while Tavily is still pending");
  } finally {
    release();
  }
  assert.equal((await selection).status, 200);
  assert.deepEqual(await ok(get(c, "activity")), { stage: "idle" });
});
