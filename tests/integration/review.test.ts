// D20 evidence review route. Oracle: implementation-evidence/d20-contract.md and d20-d21-source.md. In-process only:
// real S0 session store and a provider double; no network. D21 is covered by tests/integration/assistance.test.ts.
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { createSession, getSession } from "../../src/app/api/cases/session.ts";
import { austinProfile } from "../../src/fixtures/austin.ts";

const ORIGIN = "http://127.0.0.1:3000";
const DIGEST = "a".repeat(64);
const CRITERIA = [
  { id: "c1", evidenceId: "ev-c1", excerpt: "Inclusion: HER2-negative breast cancer confirmed by local testing." },
  { id: "c2", evidenceId: "ev-c2", excerpt: "Exclusion: prior treatment with a PD-1 inhibitor." },
];
const VALID_OUTPUT = {
  supported: [{ text: "HER2-negative status is recorded in the synthetic profile.", evidenceId: "ev-c1", span: "HER2-negative" }],
  conflicts: [],
  questions: ["When was the most recent imaging scan performed?"],
};

async function load(path: string): Promise<any> {
  try {
    return await import(path);
  } catch (err: any) {
    if (err?.code === "ERR_MODULE_NOT_FOUND") assert.fail(`not implemented: ${path} is missing`);
    throw err;
  }
}
const review = () => load("../../src/app/api/review/route.ts");

// Provider double: records each Anthropic call; `gate` lets a test hold the response open.
type Call = { url: string; body: any; raw: string };
let calls: Call[];
let otherFetches: string[];
let reply: () => Response;
let gate: Promise<void> | undefined;
const realFetch = globalThis.fetch;
const envelope = (output: unknown) => new Response(JSON.stringify({
  role: "assistant", stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(output) }],
}), { status: 200, headers: { "content-type": "application/json" } });
const provider = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input);
  if (url !== "https://api.anthropic.com/v1/messages") {
    otherFetches.push(url);
    throw new Error("unexpected outbound URL");
  }
  const raw = String(init?.body);
  calls.push({ url, body: JSON.parse(raw), raw });
  if (gate) await gate;
  return reply();
}) as typeof fetch;

beforeEach(() => {
  calls = [];
  otherFetches = [];
  gate = undefined;
  reply = () => envelope(VALID_OUTPUT);
  globalThis.fetch = (async () => { throw new Error("network disabled in D20/D21 tests"); }) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
  assert.deepEqual(otherFetches, [], "no non-provider outbound calls");
});

function owned() {
  const created = createSession(new Request(`${ORIGIN}/api/cases`, { method: "POST" }))!;
  const cookie = created.cookie.split(";")[0];
  const session = getSession(new Request(ORIGIN, { headers: { cookie } }))!;
  return { cookie, session, caseId: created.demoCase.caseId };
}

function binding(over: Record<string, unknown> = {}) {
  return { proposalId: "prop-1", digest: DIGEST, siteId: "site-houston", profileVersion: 1, evidenceVersion: 1, criteria: CRITERIA, ...over };
}

function post(cookie: string | undefined, body: unknown, headers: Record<string, string> = {}) {
  return new Request(`${ORIGIN}/api/review`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: ORIGIN, ...(cookie ? { cookie } : {}), ...headers },
    body: JSON.stringify(body),
  });
}

async function setup(deps: Record<string, unknown> = {}) {
  const mod = await review();
  const s = owned();
  mod.bindReviewContext(s.session, binding());
  const handler = mod.createReviewHandler({ fetch: provider, apiKey: "test-key-not-real", budget: { claudeCalls: 5 }, ...deps });
  const body = { caseId: s.caseId, proposalId: "prop-1", digest: DIGEST, siteId: "site-houston" };
  return { mod, handler, body, ...s };
}

// ---------- D20: strict binding, zero outbound on rejection ----------

test("D20-R01: wrong site, wrong digest, unknown proposal, no session, cross-site and extra fields reject with zero calls", async () => {
  const { handler, body, cookie } = await setup();
  const cases: [string, Request, number[]][] = [
    ["wrong site", post(cookie, { ...body, siteId: "site-dallas" }), [404, 409]],
    ["wrong digest", post(cookie, { ...body, digest: "b".repeat(64) }), [409]],
    ["unknown proposal", post(cookie, { ...body, proposalId: "prop-x" }), [404, 409]],
    ["no session", post(undefined, body), [401, 403, 404]],
    ["other case id", post(cookie, { ...body, caseId: "not-my-case" }), [401, 403, 404]],
    ["cross-site", post(cookie, body, { "sec-fetch-site": "cross-site" }), [403]],
    ["client-supplied model", post(cookie, { ...body, model: "claude-haiku-5-5" }), [400, 422]],
    ["client-supplied facts", post(cookie, { ...body, facts: { HER2: "positive" } }), [400, 422]],
  ];
  for (const [name, request, allowed] of cases) {
    const res = await handler(request);
    assert.ok(allowed.includes(res.status), `${name}: got ${res.status}`);
  }
  assert.equal(calls.length, 0, "no provider call for any rejected request");
});

test("D20-R02: a stale profile version invalidates the binding with zero calls", async () => {
  const { handler, body, cookie, session } = await setup();
  session.case.profileVersion = 2;
  const res = await handler(post(cookie, body));
  assert.equal(res.status, 409);
  assert.equal(calls.length, 0);
});

// ---------- D20: exact route, allowlisted outbound content ----------

test("D20-R03: one call to claude-opus-5-5 at medium effort, structured output, no tools", async () => {
  const { handler, body, cookie } = await setup();
  const res = await handler(post(cookie, body));
  assert.equal(res.status, 200);
  assert.equal(calls.length, 1);
  const sent = calls[0].body;
  assert.equal(sent.model, "claude-opus-5-5");
  assert.equal(sent.output_config?.effort, "medium");
  assert.equal(sent.output_config?.format?.type, "json_schema");
  assert.equal(sent.tools, undefined, "no tool execution");
  assert.ok(calls[0].raw.length < 32_000, "bounded prompt");
});

test("D20-R04: provider input holds allowlisted facts and public excerpts only", async () => {
  const { handler, body, cookie, session, caseId } = await setup();
  session.case.profile.preferences.diet = "SENTINEL-PRIVATE-PREFERENCE";
  const res = await handler(post(cookie, body));
  assert.equal(res.status, 200);
  const raw = calls[0].raw;
  for (const secret of [caseId, "prop-1", DIGEST, cookie.split("=")[1], "test-key-not-real",
    austinProfile.id, austinProfile.origin, "SENTINEL-PRIVATE-PREFERENCE", "localSimulation"]) {
    assert.ok(!raw.includes(secret), `provider input leaked ${secret}`);
  }
  assert.ok(raw.includes("ev-c1") && raw.includes(CRITERIA[0].excerpt), "public evidence ID and excerpt sent");
  assert.ok(raw.includes(austinProfile.condition), "typed synthetic clinical fact sent");
});

test("D20-R05: a verified review returns the strict public shape with exact evidence excerpts", async () => {
  const { handler, body, cookie } = await setup();
  const res = await handler(post(cookie, body));
  const json = await res.json();
  assert.equal(json.status, "reviewed");
  assert.equal(json.digest, DIGEST);
  assert.deepEqual(json.supported, [VALID_OUTPUT.supported[0].text]);
  assert.deepEqual(json.conflicts, []);
  assert.deepEqual(json.questions, VALID_OUTPUT.questions);
  for (const link of json.evidence ?? []) {
    const source = CRITERIA.find((c) => c.evidenceId === link.evidenceId);
    assert.ok(source, `unknown evidence id ${link.evidenceId}`);
    assert.equal(link.excerpt, source.excerpt);
  }
  assert.match(res.headers.get("cache-control") ?? "", /no-store/);
});

// ---------- D20: degrade to source-only, never a paid retry ----------

async function expectSourceOnly(res: Response) {
  assert.equal(res.status, 200);
  const json = await res.json();
  assert.equal(json.status, "unavailable");
  assert.equal(json.digest, DIGEST);
  assert.deepEqual(json.supported, []);
  assert.deepEqual(json.conflicts, []);
  assert.ok(json.questions.length > 0, "source-only questions present");
}

test("D20-R06: no API key and exhausted budget give source-only questions with zero calls", async () => {
  const noKey = await setup({ apiKey: undefined });
  await expectSourceOnly(await noKey.handler(post(noKey.cookie, noKey.body)));
  const noBudget = await setup({ budget: { claudeCalls: 0 } });
  await expectSourceOnly(await noBudget.handler(post(noBudget.cookie, noBudget.body)));
  assert.equal(calls.length, 0);
});

test("D20-R07: unverified span, unknown evidence, verdict text and non-200 degrade without retry", async () => {
  const bad: [string, () => Response][] = [
    ["span not in excerpt", () => envelope({ ...VALID_OUTPUT, supported: [{ ...VALID_OUTPUT.supported[0], span: "HER2-positive" }] })],
    ["unknown evidence", () => envelope({ ...VALID_OUTPUT, supported: [{ ...VALID_OUTPUT.supported[0], evidenceId: "ev-zz" }] })],
    ["eligibility verdict", () => envelope({ ...VALID_OUTPUT, supported: [{ ...VALID_OUTPUT.supported[0], text: "The patient is eligible for this trial." }] })],
    ["http 500", () => new Response("{}", { status: 500 })],
  ];
  for (const [name, r] of bad) {
    calls = [];
    reply = r;
    const { handler, body, cookie } = await setup();
    await expectSourceOnly(await handler(post(cookie, body)));
    await expectSourceOnly(await handler(post(cookie, body)));
    assert.equal(calls.length, 1, `${name}: one call, no retry for the same binding`);
  }
});

// ---------- D20: dedupe, cache, stale ----------

test("D20-R08: identical sequential and concurrent requests make exactly one call", async () => {
  const { handler, body, cookie } = await setup();
  let release!: () => void;
  gate = new Promise((r) => { release = r; });
  const pending = [handler(post(cookie, body)), handler(post(cookie, body))];
  await new Promise((r) => setTimeout(r, 10));
  release();
  const [a, b] = await Promise.all(pending);
  const c = await handler(post(cookie, body));
  for (const res of [a, b, c]) assert.equal((await res.json()).status, "reviewed");
  assert.equal(calls.length, 1);
});

test("D20-R09: a binding changed during the call drops the result; the new binding gets its own call", async () => {
  const { mod, handler, body, cookie, session } = await setup();
  let release!: () => void;
  gate = new Promise((r) => { release = r; });
  const pending = handler(post(cookie, body));
  while (calls.length === 0) await new Promise((r) => setTimeout(r, 1));
  const next = "c".repeat(64);
  mod.bindReviewContext(session, binding({ digest: next }));
  release();
  const res = await pending;
  if (res.status === 200) assert.notEqual((await res.json()).status, "reviewed", "stale result displayed");
  else assert.equal(res.status, 409);
  gate = undefined;
  const fresh = await handler(post(cookie, { ...body, digest: next }));
  const json = await fresh.json();
  assert.equal(json.status, "reviewed");
  assert.equal(json.digest, next);
  assert.equal(calls.length, 2);
});
