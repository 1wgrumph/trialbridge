// D22 runtime navigator: three Sonnet 5.5 workers under one case-run scheduler.
// Oracle: implementation-evidence/d22-source.md and d22-contract.md. Remote transport doubles only.
// Expected product interface (src/reasoning/navigator.ts):
//   navigatorRoles: { clinical: { model: "claude-sonnet-5-5", effort: "high" },
//                     care: { model: "claude-sonnet-5-5", effort: "medium" },
//                     travel: { model: "claude-sonnet-5-5", effort: "medium" } }
//   createNavigator({ fetch, apiKey }) -> navigator
//   navigator.run(scope, requests) -> Promise<{ jobs: NavigatorJob[] }>
//     scope = { caseRunId, siteId, profileVersion, scenarioVersion }   (server-bound)
//     requests = Array<{ role: "clinical", profile, study, site, criteria, evidence }
//                    | { role: "care", study, site, evidence }
//                    | { role: "travel", site, evidence }>
//     Unknown role -> rejects. Independent requests start together and settle independently.
//   navigator.invalidate(caseRunId) -> void; a result that settles afterwards is not exposed.
//   NavigatorJob = { role, model, effort,
//     scope: { siteId, profileVersion, scenarioVersion, evidenceIds: string[] (sorted) },
//     status: "ok" | "source_only" | "stale",
//     mode: "live" | "snapshot" | "simulated" | "unavailable",
//     evidenceIds: string[], input: object (provider-bound, sanitized), output: object | null }
//   clinical output = assess() result; travel output = synthesize() result; care output = { questions: string[] }.
//   Cap: three distinct (role, scope) jobs per caseRunId; beyond that a job is source_only/unavailable with no call.
import { test } from "node:test";
import assert from "node:assert/strict";
import { austinProfile } from "../../src/fixtures/austin.ts";

const NAVIGATOR = "../../src/reasoning/navigator.ts";

async function navigatorModule(): Promise<any> {
  try {
    return await import(NAVIGATOR);
  } catch (err: any) {
    if (err?.code === "ERR_MODULE_NOT_FOUND" && String(err.message).includes("navigator.ts")) {
      assert.fail(`D22 not implemented: ${NAVIGATOR} is missing`);
    }
    throw err;
  }
}

const T0 = "2026-12-12T15:00:00.000Z";
const SUPPORT_SENTENCE = "The center offers free lodging for patients traveling for treatment.";
const criteriaEvidence = {
  id: "ev-crit-1", sourceType: "registry", fixture: "nct.json", retrievedAt: T0, locator: "criteria",
  excerpt: "Inclusion Criteria:\n- HER2-negative breast cancer", mode: "snapshot",
} as const;
const supportEvidence = {
  id: "ev-sup-1", sourceType: "support", fixture: "support.json", retrievedAt: T0, locator: "lodging",
  excerpt: SUPPORT_SENTENCE, mode: "snapshot",
} as const;
const study = {
  nctId: "NCT00000001", title: "Synthetic study", phase: null, condition: "Breast cancer", overallStatus: "RECRUITING",
  criteriaText: criteriaEvidence.excerpt, lastUpdated: null, centralContacts: [], evidenceIds: ["ev-crit-1"],
};
const site = {
  id: "site-1", nctId: study.nctId, facility: "Sample Research Center", city: "Houston", state: "TX",
  country: "United States", localStatus: null, contacts: [], coordinates: null, evidenceIds: ["ev-sup-1"],
};
const clinical = {
  role: "clinical", profile: austinProfile, study, site, evidence: [criteriaEvidence],
  criteria: [{ id: "inc-1", text: "HER2-negative breast cancer", evidenceId: "ev-crit-1" }],
};
const care = { role: "care", study, site, evidence: [criteriaEvidence, supportEvidence] };
const travel = { role: "travel", site, evidence: [supportEvidence] };
const scope = (over: Record<string, unknown> = {}) => ({
  caseRunId: "run-A", siteId: "site-1", profileVersion: 1, scenarioVersion: 1, ...over,
});

// C05: the provider selects sentence 0 of ev-sup-1; the server rebuilds SUPPORT_SENTENCE as the claim.
const claimText = JSON.stringify({ selections: [{ evidenceId: "ev-sup-1", sentenceIndex: 0 }] });
const ok = (text: string) => new Response(JSON.stringify({
  role: "assistant", stop_reason: "end_turn", content: [{ type: "text", text }],
}), { status: 200, headers: { "content-type": "application/json" } });

// Remote transport double: records each provider body; each call waits for an explicit release.
function transport(reply: (body: any) => Response | Promise<Response> = () => new Response("{}", { status: 500 })) {
  const calls: any[] = [];
  const gates: Array<() => void> = [];
  let held = false;
  const fetch = (async (url: string, init: RequestInit) => {
    assert.equal(url, "https://api.anthropic.com/v1/messages");
    const body = JSON.parse(String(init.body));
    calls.push(body);
    if (held) await new Promise<void>((resolve) => gates.push(resolve));
    return reply(body);
  }) as unknown as typeof fetch;
  return {
    fetch, calls,
    hold() { held = true; },
    release() { held = false; for (const open of gates.splice(0)) open(); },
  };
}
const tick = () => new Promise((resolve) => setImmediate(resolve));
const roleOf = (body: any) => body.output_config?.effort === "high" ? "clinical" :
  JSON.stringify(body).includes("ev-crit-1") ? "care" : "travel";

async function setup(reply?: Parameters<typeof transport>[0]) {
  const mod = await navigatorModule();
  const net = transport(reply);
  return { mod, net, nav: mod.createNavigator({ fetch: net.fetch, apiKey: "test-double-key" }) };
}

test("D22-01 role table is exactly three Sonnet 5.5 workers with High clinical and Medium care/travel", async () => {
  const { navigatorRoles } = await navigatorModule();
  assert.deepEqual(navigatorRoles, {
    clinical: { model: "claude-sonnet-5-5", effort: "high" },
    care: { model: "claude-sonnet-5-5", effort: "medium" },
    travel: { model: "claude-sonnet-5-5", effort: "medium" },
  });
});

test("D22-02 an explicit role subset sends only those requests with their actual model and effort", async () => {
  const { nav, net } = await setup();
  const { jobs } = await nav.run(scope(), [clinical, travel]);
  assert.deepEqual(jobs.map((job: any) => job.role).sort(), ["clinical", "travel"]);
  assert.equal(net.calls.length, 2);
  const byRole = Object.fromEntries(net.calls.map((body) => [roleOf(body), body]));
  assert.deepEqual(Object.keys(byRole).sort(), ["clinical", "travel"]);
  assert.equal(byRole.clinical.model, "claude-sonnet-5-5");
  assert.equal(byRole.clinical.output_config.effort, "high");
  assert.equal(byRole.travel.model, "claude-sonnet-5-5");
  assert.equal(byRole.travel.output_config.effort, "medium");
  for (const job of jobs) assert.equal(job.effort, job.role === "clinical" ? "high" : "medium");
});

test("D22-03 care alone runs one Medium request and no other role (no fanout)", async () => {
  const { nav, net } = await setup();
  const { jobs } = await nav.run(scope(), [care]);
  assert.equal(net.calls.length, 1);
  assert.equal(net.calls[0].model, "claude-sonnet-5-5");
  assert.equal(net.calls[0].output_config.effort, "medium");
  assert.deepEqual(jobs.map((job: any) => job.role), ["care"]);
});

test("D22-04 independent requests launch concurrently and settle independently", async () => {
  const { nav, net } = await setup((body) =>
    roleOf(body) === "travel" ? ok(claimText) : new Response("{}", { status: 500 }));
  net.hold();
  const pending = nav.run(scope(), [clinical, care, travel]);
  for (let i = 0; i < 20 && net.calls.length < 3; i++) await tick();
  assert.equal(net.calls.length, 3, "all three requested jobs are in flight before any settles");
  net.release();
  const { jobs } = await pending;
  const byRole = Object.fromEntries(jobs.map((job: any) => [job.role, job]));
  assert.equal(byRole.travel.status, "ok");
  assert.equal(byRole.travel.mode, "snapshot");
  assert.deepEqual(byRole.travel.output.claims.map((c: any) => c.claim), [SUPPORT_SENTENCE]);
  assert.deepEqual(byRole.travel.evidenceIds, ["ev-sup-1"]);
  assert.equal(byRole.clinical.status, "source_only");
  assert.equal(byRole.care.status, "source_only");
});

test("D22-05 each job carries the exact current server-bound scope key", async () => {
  const { nav } = await setup();
  const { jobs } = await nav.run(scope({ profileVersion: 4, scenarioVersion: 7 }), [clinical, care, travel]);
  const byRole = Object.fromEntries(jobs.map((job: any) => [job.role, job.scope]));
  assert.deepEqual(byRole.clinical, { siteId: "site-1", profileVersion: 4, scenarioVersion: 7, evidenceIds: ["ev-crit-1"] });
  assert.deepEqual(byRole.care, { siteId: "site-1", profileVersion: 4, scenarioVersion: 7, evidenceIds: ["ev-crit-1", "ev-sup-1"] });
  assert.deepEqual(byRole.travel, { siteId: "site-1", profileVersion: 4, scenarioVersion: 7, evidenceIds: ["ev-sup-1"] });
});

test("D22-06 concurrent identical requests share one in-flight call", async () => {
  const { nav, net } = await setup(() => ok(claimText));
  net.hold();
  const first = nav.run(scope(), [travel]);
  const second = nav.run(scope(), [travel]);
  for (let i = 0; i < 20; i++) await tick();
  assert.equal(net.calls.length, 1);
  net.release();
  const [a, b] = await Promise.all([first, second]);
  assert.deepEqual(a.jobs, b.jobs);
  assert.equal(a.jobs[0].status, "ok");
});

test("D22-07 completed results are reused, including a validated unavailable fallback", async () => {
  const { nav, net } = await setup();
  const first = await nav.run(scope(), [travel]);
  assert.equal(first.jobs[0].mode, "unavailable");
  const again = await nav.run(scope(), [travel]);
  assert.equal(net.calls.length, 1, "no repeat paid call for an identical completed key");
  assert.deepEqual(again.jobs, first.jobs);
  // A changed version is a new key and is not served from the old result.
  await nav.run(scope({ profileVersion: 2 }), [travel]);
  assert.equal(net.calls.length, 2);
});

test("D22-08 a fourth distinct job in one case run makes no call and returns source facts only", async () => {
  const { nav, net } = await setup();
  await nav.run(scope(), [clinical, care, travel]);
  assert.equal(net.calls.length, 3);
  const otherSite = { ...site, id: "site-2" };
  const { jobs } = await nav.run(scope({ siteId: "site-2" }), [{ ...travel, site: otherSite }]);
  assert.equal(net.calls.length, 3, "three distinct jobs is the per-case-run cap");
  assert.equal(jobs[0].status, "source_only");
  assert.equal(jobs[0].mode, "unavailable");
  assert.deepEqual(jobs[0].output.claims, []);
  assert.ok(jobs[0].output.questions.length > 0);
  // The cap is per case run, not global.
  await nav.run(scope({ caseRunId: "run-B" }), [travel]);
  assert.equal(net.calls.length, 4);
});

test("D22-09 no fourth worker role and no Opus request", async () => {
  const { nav, net } = await setup();
  await assert.rejects(nav.run(scope(), [{ role: "lead", site, evidence: [supportEvidence] }]));
  await assert.rejects(nav.run(scope(), [{ role: "reviewer", site, evidence: [supportEvidence] }]));
  await nav.run(scope(), [clinical, care, travel]);
  assert.equal(net.calls.length, 3);
  assert.ok(net.calls.every((body) => body.model === "claude-sonnet-5-5"));
  assert.ok(!JSON.stringify(net.calls).includes("opus"));
});

test("D22-10 a provider failure fails closed per job with one call and source questions", async () => {
  const { nav, net } = await setup();
  const { jobs } = await nav.run(scope(), [clinical]);
  assert.equal(net.calls.length, 1, "an HTTP failure is ambiguous and is never retried");
  const [job] = jobs;
  assert.equal(job.status, "source_only");
  assert.equal(job.mode, "unavailable");
  assert.ok(job.output.findings.every((f: any) => f.state !== "supports"));
  assert.ok(job.output.questions.length > 0);
  assert.deepEqual(job.evidenceIds, ["ev-crit-1"]);
});

test("D22-11 malformed model output stays within the existing retry bound", async () => {
  const { nav, net } = await setup(() => ok("not json"));
  const { jobs } = await nav.run(scope(), [travel]);
  assert.equal(net.calls.length, 2);
  assert.equal(jobs[0].status, "source_only");
  assert.deepEqual(jobs[0].output.claims, []);
});

test("D22-12 a result that settles after invalidation is not exposed or reused", async () => {
  const { nav, net } = await setup(() => ok(claimText));
  net.hold();
  const pending = nav.run(scope(), [travel]);
  for (let i = 0; i < 20 && !net.calls.length; i++) await tick();
  nav.invalidate("run-A");
  net.release();
  const { jobs } = await pending;
  assert.equal(jobs[0].status, "stale");
  assert.equal(jobs[0].output, null);
  assert.ok(!JSON.stringify(jobs).includes(SUPPORT_SENTENCE.slice(0, 30)));
});

test("D22-13 provider-bound inputs carry no case, run, session or private identifiers", async () => {
  const { nav, net } = await setup();
  const { jobs } = await nav.run(scope({ caseRunId: "run-secret-77" }), [clinical, care, travel]);
  const sent = JSON.stringify(net.calls);
  for (const forbidden of ["run-secret-77", austinProfile.id, "test-double-key", "sess-"]) {
    assert.ok(!sent.includes(forbidden), `provider body leaked ${forbidden}`);
  }
  for (const job of jobs) assert.ok(!JSON.stringify(job.input).includes("run-secret-77"));
});
