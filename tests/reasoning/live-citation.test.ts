// C05 live citation: the provider picks support sentences by bounded index; the server rebuilds the claim.
// Oracle: owner C05 correction; safe provider metadata in implementation-evidence/claude-diagnostic-result.jsonl
// (end_turn with one text block succeeds; high effort returned thinking + text with stop_reason max_tokens).
// Expected product interface (src/reasoning/support.ts, through structuredMessage):
//   provider reply JSON = { selections: Array<{ evidenceId: string, sentenceIndex: integer >= 0 }> } (strict)
//   sentenceIndex is zero-based over the candidate excerpt split on sentence ends (/(?<=[.!?])\s+/).
//   Each accepted selection becomes SupportClaim { evidenceId, excerpt: S, claim: S } where S is that exact
//   source sentence, verbatim. A selection that is malformed, outside the candidates or not an assistance
//   sentence yields no claim. A reply with stop_reason other than end_turn yields no claim and no second call.
// Remote transport double only; no provider call.
import { test } from "node:test";
import assert from "node:assert/strict";
import { synthesize } from "../../src/reasoning/support.ts";

const T0 = "2026-12-12T15:00:00.000Z";
const RUN = "run-live-1";
const SITE = "site-1";
const S0 = "Welcome to the Sample Cancer Center patient resources page.";
const S1 = "Our social work team offers free lodging at the Hope House for adult patients traveling more than 50 miles for treatment, subject to availability.";
const S2 = "Call the front desk to learn more.";
const LIVE_EXCERPT = `${S0} ${S1} ${S2}`;
const live = {
  id: "ev-live-1", sourceType: "support", url: "https://center.example.org/support", retrievedAt: T0,
  locator: "support", excerpt: LIVE_EXCERPT, mode: "live", runId: RUN, siteId: SITE,
} as const;
const FOREIGN_SENTENCE = "Other Center offers free parking for patients in treatment.";
const foreign = {
  ...live, id: "ev-other-site", url: "https://other.example.org/support", excerpt: FOREIGN_SENTENCE, siteId: "site-2",
} as const;

const reply = (body: object) => new Response(JSON.stringify(body), {
  status: 200, headers: { "content-type": "application/json" },
});
const endTurn = (value: unknown, extra: object[] = []) => reply({
  role: "assistant", stop_reason: "end_turn", content: [...extra, { type: "text", text: JSON.stringify(value) }],
});
const pick = (...selections: object[]) => ({ selections });

function run(replies: Array<() => Response>, opts: { message?: boolean; evidence?: object[] } = {}) {
  const calls: any[] = [];
  const fetch = (async (_url: string, init: RequestInit) => {
    calls.push(JSON.parse(String(init.body)));
    return (replies[calls.length - 1] ?? replies[replies.length - 1])();
  }) as unknown as typeof fetch;
  const context: any = {
    fetch, apiKey: "test-double-key", budget: { claudeCalls: 3 }, runId: RUN,
    evidence: opts.evidence ?? [live, foreign],
  };
  if (opts.message) context.message = {
    effort: "high", repairBudget: { claudeCalls: 1 },
    prepare: () => true, isCurrent: () => true, accepted: () => {},
  };
  return { calls, result: synthesize({ siteId: SITE, runId: RUN }, context) };
}

test("C05-01 a numeric sentence selection yields the exact full source sentence as the claim", async () => {
  const { calls, result } = run([() => endTurn(pick({ evidenceId: "ev-live-1", sentenceIndex: 1 }))]);
  const { claims, questions } = await result;
  assert.deepEqual(claims, [{ evidenceId: "ev-live-1", excerpt: S1, claim: S1 }]);
  assert.ok(LIVE_EXCERPT.includes(claims[0].claim));
  assert.deepEqual(questions, []);
  assert.equal(calls.length, 1);
  const schema = JSON.stringify(calls[0].output_config.format.schema);
  assert.match(schema, /"selections"/);
  assert.match(schema, /"sentenceIndex"/);
});

test("C05-02 a free-text claim reply in the old shape yields no claim", async () => {
  const { result } = run([() => endTurn({ claims: [{ evidenceId: "ev-live-1", excerpt: S1, claim: S1 }] })]);
  const { claims, questions } = await result;
  assert.deepEqual(claims, []);
  assert.equal(questions.length, 1);
});

const rejected: Array<[string, object]> = [
  ["negative index", pick({ evidenceId: "ev-live-1", sentenceIndex: -1 })],
  ["fractional index", pick({ evidenceId: "ev-live-1", sentenceIndex: 1.5 })],
  ["string index", pick({ evidenceId: "ev-live-1", sentenceIndex: "1" })],
  ["index past the last sentence", pick({ evidenceId: "ev-live-1", sentenceIndex: 3 })],
  ["missing index", pick({ evidenceId: "ev-live-1" })],
  ["missing evidence ID", pick({ sentenceIndex: 1 })],
  ["extra claim text", pick({ evidenceId: "ev-live-1", sentenceIndex: 1, claim: "Free lodging for everyone." })],
  ["unknown evidence ID", pick({ evidenceId: "ev-unknown", sentenceIndex: 0 })],
  ["foreign-site evidence ID", pick({ evidenceId: "ev-other-site", sentenceIndex: 0 })],
  ["non-assistance sentence", pick({ evidenceId: "ev-live-1", sentenceIndex: 0 })],
  ["empty selections", pick()],
];
for (const [name, body] of rejected) {
  test(`C05-03 ${name} yields no claim within the existing retry bound`, async () => {
    const { calls, result } = run([() => endTurn(body)]);
    const { claims, questions } = await result;
    assert.deepEqual(claims, []);
    assert.equal(questions.length, 1);
    assert.ok(calls.length >= 1 && calls.length <= 2, `calls=${calls.length}`);
  });
}

for (const message of [false, true]) {
  test(`C05-04 end_turn with thinking metadata and one text block succeeds (message options=${message})`, async () => {
    const thinking = { type: "thinking", thinking: "Sentence 1 states lodging.", signature: "sig-test-double" };
    const { calls, result } = run([() => endTurn(pick({ evidenceId: "ev-live-1", sentenceIndex: 1 }), [thinking])], { message });
    assert.deepEqual((await result).claims, [{ evidenceId: "ev-live-1", excerpt: S1, claim: S1 }]);
    assert.equal(calls.length, 1);
  });

  test(`C05-05 max_tokens is rejected with no paid repair call (message options=${message})`, async () => {
    const truncated = () => reply({
      role: "assistant", stop_reason: "max_tokens",
      content: [{ type: "thinking", thinking: "…", signature: "sig-test-double" },
        { type: "text", text: JSON.stringify(pick({ evidenceId: "ev-live-1", sentenceIndex: 1 })) }],
    });
    const { calls, result } = run([truncated, () => endTurn(pick({ evidenceId: "ev-live-1", sentenceIndex: 1 }))], { message });
    const { claims, questions } = await result;
    assert.deepEqual(claims, []);
    assert.equal(questions.length, 1);
    assert.equal(calls.length, 1);
  });
}

test("C05-06 provider input keeps foreign sources, run, site, URL and key out", async () => {
  const { calls, result } = run([() => endTurn(pick({ evidenceId: "ev-live-1", sentenceIndex: 1 }))]);
  await result;
  const sent = JSON.stringify(calls[0].messages);
  assert.ok(sent.includes("ev-live-1"));
  assert.ok(sent.includes(S1));
  for (const hidden of ["ev-other-site", FOREIGN_SENTENCE, RUN, SITE, live.url, "test-double-key"]) {
    assert.ok(!JSON.stringify(calls[0]).includes(hidden), `provider body leaked ${hidden}`);
  }
});

test("C05-07 a stale run makes no call and returns no claim", async () => {
  const calls: unknown[] = [];
  const fetch = (async () => { calls.push(1); return endTurn(pick({ evidenceId: "ev-live-1", sentenceIndex: 1 })); }) as unknown as typeof fetch;
  const out = await synthesize({ siteId: SITE, runId: "run-old" },
    { fetch, apiKey: "test-double-key", budget: { claudeCalls: 3 }, runId: RUN, evidence: [live] } as any);
  assert.deepEqual(out.claims, []);
  assert.equal(calls.length, 0);
});
