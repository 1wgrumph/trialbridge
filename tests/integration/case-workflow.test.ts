// S7 integration verification of the case workflow through the real App Router handlers
// (POST /api/cases/demo, GET|POST /api/cases/{id}/{operation}, POST /api/proposals/{id}/decisions).
// Fixture/snapshot mode only; the provider-unavailable case stubs global fetch at the outgoing boundary.
// SEIT-C02, C03, C06, C07, C08, C09, C10, C11.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import * as demoRoute from "../../src/app/api/cases/demo/route.ts";
import * as opRoute from "../../src/app/api/cases/[id]/[operation]/route.ts";
import * as decisionsRoute from "../../src/app/api/proposals/[id]/decisions/route.ts";

const BASE = "http://localhost";
const json = { "content-type": "application/json" };

async function open() {
  const res = await demoRoute.POST(new Request(`${BASE}/api/cases/demo`, { method: "POST", headers: json, body: '{"sampleId":"austin"}' }));
  assert.equal(res.status, 201);
  return { caseId: (await res.json()).caseId as string, cookie: res.headers.get("set-cookie")!.split(";")[0] };
}

type C = Awaited<ReturnType<typeof open>>;
const params = (id: string, operation: string) => ({ params: Promise.resolve({ id, operation }) });

async function post(c: C, operation: string, body: unknown, caseId = c.caseId) {
  return opRoute.POST(new Request(`${BASE}/api/cases/${caseId}/${operation}`, {
    method: "POST", headers: { ...json, cookie: c.cookie }, body: JSON.stringify(body),
  }), params(caseId, operation));
}
async function get(c: C, operation: string, caseId = c.caseId) {
  return opRoute.GET(new Request(`${BASE}/api/cases/${caseId}/${operation}`, { headers: { cookie: c.cookie } }), params(caseId, operation));
}
// The browser path for decisions (src/app/demo-journey.tsx) is POST /api/proposals/{id}/decisions.
async function decideVia(c: C, proposalId: string, body: unknown) {
  return decisionsRoute.POST(new Request(`${BASE}/api/proposals/${proposalId}/decisions`, {
    method: "POST", headers: { ...json, cookie: c.cookie }, body: JSON.stringify(body),
  }), { params: Promise.resolve({ id: proposalId }) });
}
async function ok(res: Response | Promise<Response>) {
  const r = await res;
  assert.equal(r.status, 200, `expected 200, got ${r.status}: ${await r.clone().text()}`);
  return r.json();
}
const discover = (c: C, region: string) => post(c, "discover", { condition: "Triple Negative Breast Cancer", region });

async function houstonCase() {
  const c = await open();
  await ok(discover(c, "texas"));
  const houston = (await ok(get(c, "view"))).sites.find((s: { city: string }) => s.city === "Houston");
  assert.ok(houston, "Texas fixture search must include the Houston site");
  const view = await ok(post(c, "selection", { siteId: houston.id }));
  return { c, siteId: houston.id as string, view };
}

test("SEIT-C02 fixture discovery: Texas holds Austin+Houston, US adds Boston, unknown local status, dated evidence", async () => {
  const c = await open();
  await ok(discover(c, "texas"));
  const tx = await ok(get(c, "view"));
  assert.equal(tx.geographyScope, "TX");
  assert.equal(tx.providerModes.registry, "snapshot");
  assert.deepEqual(tx.sites.map((s: { city: string }) => s.city).sort(), ["Austin", "Houston"]);
  assert.equal(tx.studyCount, 1);
  await ok(discover(c, "us"));
  const us = await ok(get(c, "view"));
  assert.deepEqual(us.sites.map((s: { city: string }) => s.city).sort(), ["Austin", "Boston", "Houston"]);
  const houston = us.sites.find((s: { city: string }) => s.city === "Houston");
  // Houston has no local status while the study recruits: shown as unknown (null), never inherited.
  assert.equal(houston.localStatus ?? null, null);
  assert.equal(houston.overallStatus, "RECRUITING");
  for (const s of us.sites) assert.ok(s.evidenceIds?.length > 0, `site ${s.id} lacks evidence`);
});

test("SEIT-C03 selection: missing imaging gives unknown + question, cited evidence, no verdict wording", async () => {
  const { siteId, view } = await houstonCase();
  const findings = view.findingsBySite[siteId] as { state: string; evidenceIds: string[]; question?: string }[];
  assert.ok(findings.length > 0);
  for (const f of findings) {
    assert.ok(["supports", "possible_conflict", "unknown", "needs_review"].includes(f.state));
    assert.ok(f.evidenceIds.length > 0);
  }
  assert.ok(findings.some((f) => f.state === "unknown" && f.question), "missing imaging must yield unknown with a question");
  assert.doesNotMatch(JSON.stringify(findings), /\b(eligible|ineligible|probability|likely to qualify)\b/i);
});

test("SEIT-C06/C09 scenario preview keeps the saved case; save moves 49000 to 41000 with pending aid; undo restores", async () => {
  const { c, siteId, view } = await houstonCase();
  assert.equal(view.travelBySite[siteId].upfrontCents, 49000);
  const savedCase = await (await get(c, "view")).json();
  const preview = await ok(post(c, "scenarios", {
    baseVersion: view.version, selectedSiteIds: [siteId],
    edit: { moveVisit: { visitId: view.travelBySite[siteId].visits[0].id, days: 3 }, budgetCents: 40000 },
  }));
  assert.equal(preview.before.upfrontCents, 49000);
  assert.equal(preview.after.upfrontCents, 41000);
  assert.equal(preview.after.pendingAidCents, 10000);
  assert.equal(preview.after.budgetStatus, "over");
  const during = await ok(get(c, "view"));
  assert.deepEqual(during.profile, savedCase.profile);
  assert.equal(during.version, view.version);

  const saved = await ok(post(c, "scenario-save", { baseVersion: view.version }));
  assert.equal(saved.version, view.version + 1);
  assert.equal(saved.travelBySite[siteId].upfrontCents, 41000);
  assert.equal(saved.travelBySite[siteId].pendingAidCents, 10000);
  assert.deepEqual(saved.profile.biomarkers, savedCase.profile.biomarkers);
  assert.equal((await post(c, "scenario-save", { baseVersion: view.version })).status, 409);

  const undone = await ok(post(c, "scenario-undo", { baseVersion: saved.version }));
  assert.equal(undone.travelBySite[siteId].upfrontCents, 49000);
  assert.deepEqual(undone.profile, savedCase.profile);
});

test("SEIT-C08 benefits stay pending verification with a $0 sponsor-paid line", async () => {
  const { siteId, view } = await houstonCase();
  const b = view.benefitsBySite[siteId];
  assert.equal(b.overallState, "pending_verification");
  assert.equal(b.sponsorObligations.filter((l: string) => /\$0 patient share/.test(l)).length, 1);
  assert.doesNotMatch(JSON.stringify(b.benefitInfo), /\bcovered\b/i);
});

test("SEIT-C07/C10 three distinct local drafts; decline, approve, duplicate, conflicting key, refused and stale transitions", async () => {
  const { c, siteId } = await houstonCase();
  const drafts = [];
  for (const kind of ["coordinator", "oncologist", "payer"]) drafts.push(await ok(post(c, "draft", { siteId, kind })));
  assert.equal(new Set(drafts.map((d) => d.id)).size, 3);
  assert.equal(new Set(drafts.map((d) => d.digest)).size, 3);
  assert.equal(new Set(drafts.map((d) => d.payload.body)).size, 3);
  for (const d of drafts) {
    assert.equal(d.mode, "simulated");
    assert.ok(d.disclosures.length > 0);
    assert.doesNotMatch(JSON.stringify(d.payload), /austin-demo-01/);
  }
  const decide = (d: { id: string; digest: string; caseVersion: number }, decision: string, key = randomUUID()) =>
    decideVia(c, d.id, { decision, expectedVersion: d.caseVersion, digest: d.digest, idempotencyKey: key });

  const [coord, onc, payer] = drafts;
  assert.equal((await ok(decide(onc, "decline"))).state, "declined");
  assert.equal((await decide(onc, "approve")).status, 409, "a declined draft cannot be approved");

  const key = randomUUID();
  const receipt = await ok(decide(coord, "approve", key));
  const replay = await ok(decide(coord, "approve", key));
  assert.equal(replay.id, receipt.id);
  assert.equal((await decide(coord, "decline", key)).status, 409, "same key with different payload conflicts");

  const tl = await ok(get(c, "timeline"));
  const executions = tl.events.filter((e: { proposalId: string | null; kind: string }) => e.proposalId === coord.id && e.kind === "reply");
  assert.equal(executions.length, 1, "approval executes exactly once");
  assert.equal(tl.events.filter((e: { proposalId: string | null; kind: string }) => e.proposalId === onc.id && e.kind === "reply").length, 0);

  // A stale expected version is refused without executing.
  assert.equal((await decideVia(c, payer.id, {
    decision: "approve", expectedVersion: payer.caseVersion + 7, digest: payer.digest, idempotencyKey: randomUUID() })).status, 409);
});

test("SEIT-C10 scenario save stales an affected reservation draft and its approval is refused", async () => {
  const { c, siteId, view } = await houstonCase();
  const reservation = await ok(post(c, "draft", { siteId, kind: "reservation" }));
  await ok(post(c, "scenarios", { baseVersion: view.version, selectedSiteIds: [siteId],
    edit: { moveVisit: { visitId: view.travelBySite[siteId].visits[0].id, days: 3 } } }));
  await ok(post(c, "scenario-save", { baseVersion: view.version }));
  const res = await decideVia(c, reservation.id, {
    decision: "approve", expectedVersion: reservation.caseVersion, digest: reservation.digest, idempotencyKey: randomUUID() });
  assert.equal(res.status, 409);
  const after = await ok(get(c, "view"));
  assert.equal(after.proposals.find((p: { id: string }) => p.id === reservation.id).status, "stale");
});

test("SEIT-C11 cross-case: another session cannot read, mutate or decide on this case", async () => {
  const { c, siteId } = await houstonCase();
  const draft = await ok(post(c, "draft", { siteId, kind: "coordinator" }));
  const b = await open();
  const asB = { ...b, caseId: c.caseId };
  for (const res of [await get(asB, "view"), await post(asB, "selection", { siteId })]) {
    assert.equal(res.status, 404);
    assert.equal(await res.text(), "");
  }
  const viaProposal = await decisionsRoute.POST(new Request(`${BASE}/api/proposals/${draft.id}/decisions`, {
    method: "POST", headers: { ...json, cookie: b.cookie },
    body: JSON.stringify({ decision: "approve", expectedVersion: draft.caseVersion, digest: draft.digest, idempotencyKey: randomUUID() }),
  }), { params: Promise.resolve({ id: draft.id }) });
  assert.equal(viaProposal.status, 404);
  assert.equal((await ok(get(c, "view"))).proposals[0].status, "review");
});

test("SEIT-C11 negative: injected callback/approval fields are rejected without echoing input or case fields", async () => {
  const { c, siteId } = await houstonCase();
  const draft = await ok(post(c, "draft", { siteId, kind: "coordinator" }));
  const marker = `MARKER-${randomUUID()}`;
  const injected = await decideVia(c, draft.id, { decision: "approve", expectedVersion: draft.caseVersion, digest: draft.digest,
    idempotencyKey: randomUUID(), approvedBy: marker, callbackUrl: `https://attacker.example/${marker}` });
  assert.equal(injected.status, 422);
  assert.deepEqual(await injected.json(), { error: "case_operation_failed" });
  const cross = await decisionsRoute.POST(new Request(`${BASE}/api/proposals/${draft.id}/decisions`, {
    method: "POST", headers: { ...json, cookie: c.cookie, origin: "https://attacker.example", "sec-fetch-site": "cross-site" },
    body: JSON.stringify({ decision: "approve", expectedVersion: draft.caseVersion, digest: draft.digest, idempotencyKey: randomUUID() }) }),
    { params: Promise.resolve({ id: draft.id }) });
  assert.equal(cross.status, 403);
  assert.equal((await ok(get(c, "view"))).proposals[0].status, "review");
  assert.doesNotMatch(JSON.stringify(await ok(get(c, "timeline"))), new RegExp(marker));
});

test("SEIT-C12/C11 registry unavailable shows its real mode and a retry path; outbound calls carry no private fields", async (t) => {
  const calls: string[] = [];
  const realFetch = globalThis.fetch;
  const saved = { live: process.env.TRIALBRIDGE_LIVE, tavily: process.env.TAVILY_API_KEY, claude: process.env.ANTHROPIC_API_KEY };
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push(`${String(input instanceof Request ? input.url : input)} ${String(init?.body ?? "")}`);
    throw new TypeError("fetch failed (test double: provider unavailable)");
  }) as typeof fetch;
  process.env.TRIALBRIDGE_LIVE = "1";
  delete process.env.TAVILY_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  t.after(() => {
    globalThis.fetch = realFetch;
    for (const [k, v] of [["TRIALBRIDGE_LIVE", saved.live], ["TAVILY_API_KEY", saved.tavily], ["ANTHROPIC_API_KEY", saved.claude]] as const) {
      if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
  });
  const c = await open();
  assert.equal((await discover(c, "texas")).status, 200);
  const listed = await ok(get(c, "view"));
  assert.ok(["snapshot", "unavailable"].includes(listed.providerModes.registry), `registry mode ${listed.providerModes.registry}`);
  assert.notEqual(listed.providerModes.registry, "live");
  if (listed.providerModes.registry === "unavailable") return assert.deepEqual(listed.sites, []);
  // Registry fell back to its snapshot: the journey continues, and Tavily reports unavailable with a retry path.
  const houston = listed.sites.find((s: { city: string }) => s.city === "Houston");
  const selected = await ok(post(c, "selection", { siteId: houston.id }));
  assert.equal(selected.providerModes.tavily, "unavailable");
  assert.notEqual(selected.providerModes.claude, "live");
  assert.ok(selected.travelBySite[houston.id], "remaining journey still prices the trip");
  const retried = await ok(post(c, "retry", { provider: "tavily" }));
  assert.equal(retried.providerModes.tavily, "unavailable");
  assert.equal((await post(c, "retry", { provider: "registry-override" })).status, 422);
  for (const call of calls) assert.doesNotMatch(call, /austin-demo-01|loratadine|paclitaxel|vegetarian|ageYears/);
});

test("S7 route parity: POST /api/cases/{id}/decision records a decision like the proposals route", async () => {
  const { c, siteId } = await houstonCase();
  const draft = await ok(post(c, "draft", { siteId, kind: "coordinator" }));
  const receipt = await ok(post(c, "decision", { proposalId: draft.id, decision: {
    decision: "decline", expectedVersion: draft.caseVersion, digest: draft.digest, idempotencyKey: randomUUID() } }));
  assert.equal(receipt.state, "declined");
});
