// SEIT-C05 (fixture form) and SEIT-C05-N citation rule: synthesize(input, context) keeps only
// support claims quoting an exact same-run support excerpt.
import { test } from "node:test";
import assert from "node:assert/strict";
import { API_KEY, MARKER, MESSAGES_URL, evidence, fakeFetch, reasoning, textMessage } from "./harness.ts";

const valid = { evidenceId: "ev-sup-1", excerpt: "offers free patient navigation and lodging assistance",
  claim: "The center offers free patient navigation and lodging assistance." };
const input = { siteId: "site-1", runId: "run-1" };
const ctx = (fetch: any, budget = { claudeCalls: 2 }) => ({ evidence, fetch, apiKey: API_KEY, runId: "run-1", budget });

test("SEIT-C05 support claim grounded in an exact same-run excerpt is kept", async () => {
  const { synthesize } = await reasoning();
  const f = fakeFetch([textMessage({ claims: [valid] })]);
  const r = await synthesize(input, ctx(f.fn));
  assert.deepEqual(r.claims, [valid]);
  assert.equal(f.calls[0].url, MESSAGES_URL);
  const body = JSON.parse(f.calls[0].body);
  assert.equal(body.model, "claude-sonnet-5-5");
  assert.equal(body.output_config?.format?.type, "json_schema");
  assert.ok(f.calls[0].body.includes(evidence[2].excerpt), "same-run excerpt must be passed");
  assert.ok(!f.calls[0].body.includes(MARKER) && !f.calls[0].body.includes(API_KEY));
});

test("SEIT-C05-N negative: paraphrase, foreign citation and non-support evidence are rejected", async () => {
  const { synthesize } = await reasoning();
  const claims = [
    valid,
    { evidenceId: "ev-sup-1", excerpt: "provides navigation at no cost", claim: "Navigation is free." },
    { evidenceId: "ev-sup-other", excerpt: "free shuttle service", claim: "A free shuttle exists." },
    { evidenceId: "ev-crit-1", excerpt: "HER2-negative breast cancer", claim: "Support exists." },
  ];
  const r = await synthesize(input, ctx(fakeFetch([textMessage({ claims }), textMessage({ claims })]).fn));
  assert.deepEqual(r.claims, [valid]);
});

test("SEIT-C05-N negative: no valid claim yields questions, not an unsupported claim", async () => {
  const { synthesize } = await reasoning();
  const bad = { claims: [{ evidenceId: "ev-sup-1", excerpt: "invented passage", claim: "Free flights." }] };
  const f = fakeFetch([textMessage(bad), textMessage(bad)]);
  const r = await synthesize(input, ctx(f.fn));
  assert.ok(f.calls.length <= 2);
  assert.deepEqual(r.claims, []);
  assert.ok(r.questions.length > 0);
});
