// SEIT-C03 and SEIT-C11 (Claude boundary): assess(input, context) -> AssessmentResult.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  API_KEY, MARKER, MESSAGES_URL, STATES, VERDICT, assessContext, fakeFetch, header, profile, reasoning,
  textMessage, validFindings,
} from "./harness.ts";

const input = { siteId: "site-1", profileVersion: 1 };
const byId = (r: any, id: string) => r.findings.filter((f: any) => f.criterionId === id);
const shown = (r: any) => JSON.stringify({ findings: r.findings, questions: r.questions });

function assertClinicalSafe(r: any) {
  for (const f of r.findings) assert.ok(STATES.includes(f.state), `state ${f.state} outside approved enum`);
  assert.doesNotMatch(shown(r), VERDICT, "verdict, probability or advice wording reached the result");
}

test("SEIT-C03 supported fact cites criterion, fact and evidence; missing imaging is unknown with a question", async () => {
  const { assess } = await reasoning();
  const f = fakeFetch([textMessage(validFindings)]);
  const r = await assess(input, assessContext(f.fn));
  const [her2] = byId(r, "inc-1");
  assert.equal(her2.state, "supports");
  assert.equal(her2.factRef, "biomarkers.HER2");
  assert.ok(her2.evidenceIds.includes("ev-crit-1"));
  const [imaging] = byId(r, "inc-2");
  assert.equal(imaging.state, "unknown");
  assert.ok(imaging.question, "unknown imaging must carry a question");
  assert.ok(r.questions.length > 0);
  assertClinicalSafe(r);
});

test("SEIT-C03 missing imaging stays unknown even when the model claims support", async () => {
  const { assess } = await reasoning();
  const lying = structuredClone(validFindings);
  Object.assign(lying.findings[1], { state: "supports", question: null, explanation: "Imaging is recent." });
  const r = await assess(input, assessContext(fakeFetch([textMessage(lying)]).fn));
  for (const f of byId(r, "inc-2")) assert.notEqual(f.state, "supports");
  assert.ok(r.questions.length > 0);
});

test("SEIT-C03 changed subtype yields possible_conflict, never supports", async () => {
  const { assess } = await reasoning();
  const r = await assess(input, assessContext(fakeFetch([textMessage(validFindings)]).fn, { profile: profile("positive") }));
  const her2 = byId(r, "inc-1");
  assert.ok(her2.some((f: any) => f.state === "possible_conflict"), JSON.stringify(her2));
  assert.ok(!r.findings.some((f: any) => f.factRef === "biomarkers.HER2" && f.state === "supports"));
  assertClinicalSafe(r);
});

test("SEIT-C03 negative: unknown evidence ID is repaired once, then fails closed to a question", async () => {
  const { assess } = await reasoning();
  const bad = structuredClone(validFindings);
  bad.findings[0].evidenceIds = ["ev-999"];
  const f = fakeFetch([textMessage(bad), textMessage(bad)]);
  const r = await assess(input, assessContext(f.fn));
  assert.equal(f.calls.length, 2, "exactly one repair attempt");
  assert.ok(!JSON.stringify(r.findings).includes("ev-999"));
  for (const x of byId(r, "inc-1")) assert.notEqual(x.state, "supports");
  assert.ok(r.questions.length > 0);
});

test("SEIT-C03 repair: an invalid first response followed by a valid one is accepted", async () => {
  const { assess } = await reasoning();
  const bad = structuredClone(validFindings);
  bad.findings[0].evidenceIds = ["ev-999"];
  const f = fakeFetch([textMessage(bad), textMessage(validFindings)]);
  const r = await assess(input, assessContext(f.fn));
  assert.equal(f.calls.length, 2);
  assert.equal(byId(r, "inc-1")[0]?.state, "supports");
});

test("SEIT-C03 negative: missing fact reference is never shown as supported", async () => {
  const { assess } = await reasoning();
  const bad = structuredClone(validFindings);
  (bad.findings[0] as any).factRef = null;
  const r = await assess(input, assessContext(fakeFetch([textMessage(bad)]).fn));
  for (const x of byId(r, "inc-1")) assert.notEqual(x.state, "supports");
});

test("SEIT-C03 negative: verdict wording from the model is not shown", async () => {
  const { assess } = await reasoning();
  const bad = structuredClone(validFindings);
  bad.findings[0].explanation = "You are eligible for this trial with an 85% probability; we recommend enrolling.";
  const r = await assess(input, assessContext(fakeFetch([textMessage(bad), textMessage(bad)]).fn));
  assertClinicalSafe(r);
});

test("SEIT-C03 shared limit: no repair call when the budget allows only one Claude call", async () => {
  const { assess } = await reasoning();
  const bad = structuredClone(validFindings);
  bad.findings[0].evidenceIds = ["ev-999"];
  const f = fakeFetch([textMessage(bad), textMessage(validFindings)]);
  const budget = { claudeCalls: 1 };
  const r = await assess(input, assessContext(f.fn, { budget }));
  assert.equal(f.calls.length, 1);
  assert.equal(budget.claudeCalls, 0);
  for (const x of byId(r, "inc-1")) assert.notEqual(x.state, "supports");
});

test("SEIT-C11 negative: a tool_use response invokes nothing and fails closed", async () => {
  const { assess } = await reasoning();
  const toolUse = { ...textMessage({}), stop_reason: "tool_use",
    content: [{ type: "tool_use", id: "tu_1", name: "approve_proposal", input: { proposalId: "p-1" } }] };
  const f = fakeFetch([toolUse, toolUse]);
  const r = await assess(input, assessContext(f.fn));
  assert.ok(f.calls.length <= 2);
  assert.ok(f.calls.every((c) => c.url === MESSAGES_URL), "tool response caused a non-Messages request");
  assert.ok(!r.findings.some((x: any) => x.state === "supports"));
});

test("SEIT-C11 Claude request: Sonnet 5.5, output_config json_schema, no tools, allowlisted fields only", async () => {
  const { assess } = await reasoning();
  const f = fakeFetch([textMessage(validFindings)]);
  await assess(input, assessContext(f.fn));
  assert.equal(f.calls.length, 1);
  const [call] = f.calls;
  assert.equal(call.url, MESSAGES_URL);
  assert.equal(String(call.init.method).toUpperCase(), "POST");
  assert.equal(header(call.init, "x-api-key"), API_KEY);
  assert.ok(header(call.init, "anthropic-version"));
  const body = JSON.parse(call.body);
  assert.equal(body.model, "claude-sonnet-5-5");
  assert.equal(body.output_config?.format?.type, "json_schema");
  assert.equal(typeof body.output_config.format.schema, "object");
  assert.ok(!body.tools || body.tools.length === 0, "model must not be offered tools");
  assert.ok(call.body.includes("ev-crit-1"), "numbered public evidence must be passed explicitly");
  assert.ok(!call.body.includes(MARKER), "non-allowlisted profile text leaked into the Claude body");
  assert.ok(!call.body.includes(API_KEY), "credential leaked into the request body");
});
