// S3 test harness: intended-red module loading, synthetic fixtures and a recording fake fetch
// (remote boundary only; real network is refused). Oracle: SEIT-C03/C05/C06/C11, design.md DES-REASONING.
import assert from "node:assert/strict";
import { austinProfile } from "../../src/fixtures/austin.ts";

export async function reasoning(): Promise<any> {
  const path = "../../src/reasoning/index.ts";
  try {
    return await import(path);
  } catch (err: any) {
    if (err?.code === "ERR_MODULE_NOT_FOUND" && String(err.message).includes("src/reasoning/index.ts")) {
      assert.fail(`S3 not implemented: ${path} is missing`);
    }
    throw err;
  }
}

export const MARKER = "MARKER-7f3c9e";
export const API_KEY = "test-key-not-a-real-credential";
export const MESSAGES_URL = "https://api.anthropic.com/v1/messages";
export const STATES = ["supports", "possible_conflict", "unknown", "needs_review"];
export const VERDICT = /\b(eligible|ineligible|qualif(?:y|ies|ied)|probabilit\w*|likel(?:y|ihood)|recommend\w*|chance)\b|\d+\s*%/i;

const at = "2026-12-12T18:00:00Z";
export const evidence = [
  { id: "ev-crit-1", sourceType: "registry", url: "https://clinicaltrials.gov/study/NCT09000001", retrievedAt: at,
    locator: "eligibilityModule.inclusion[0]", mode: "snapshot",
    excerpt: "Inclusion: HER2-negative breast cancer (ER-negative, PR-negative, HER2-negative)." },
  { id: "ev-crit-2", sourceType: "registry", url: "https://clinicaltrials.gov/study/NCT09000001", retrievedAt: at,
    locator: "eligibilityModule.inclusion[1]", mode: "snapshot",
    excerpt: "Inclusion: measurable disease on imaging performed within 28 days before enrollment." },
  { id: "ev-sup-1", sourceType: "support", url: "https://example.org/austin/patient-navigation", retrievedAt: at,
    locator: "result[0]", mode: "snapshot",
    excerpt: "The cancer center offers free patient navigation and lodging assistance for patients traveling for treatment." },
];

export const criteria = [
  { id: "inc-1", text: "HER2-negative breast cancer (ER-negative, PR-negative, HER2-negative)", evidenceId: "ev-crit-1" },
  { id: "inc-2", text: "Measurable disease on imaging performed within 28 days before enrollment", evidenceId: "ev-crit-2" },
];

export const study = {
  nctId: "NCT09000001", title: "Synthetic TNBC study", phase: "PHASE2", condition: "Triple Negative Breast Cancer",
  overallStatus: "RECRUITING", criteriaText: criteria.map((c) => `- ${c.text}`).join("\n"), lastUpdated: "2026-11-30",
  centralContacts: [], evidenceIds: ["ev-crit-1", "ev-crit-2"],
};
export const site = {
  id: "site-1", nctId: "NCT09000001", facility: "Synthetic Cancer Center", city: "Houston", state: "TX",
  country: "United States", localStatus: "RECRUITING", contacts: [], coordinates: null, evidenceIds: ["ev-crit-1"],
};

// Non-allowlisted fields carry the marker; it must never reach an outbound body.
export function profile(her2 = "negative") {
  const p = structuredClone(austinProfile) as any;
  p.biomarkers.HER2 = her2;
  p.origin = `Austin, TX ${MARKER}`;
  p.preferences.diet = `vegetarian ${MARKER}`;
  return p;
}

export const validFindings = {
  findings: [
    { criterionId: "inc-1", criterionRef: "NCT09000001#inclusion-1", factRef: "biomarkers.HER2", state: "supports",
      explanation: "The synthetic profile lists HER2 as negative and the criterion names HER2-negative disease.",
      question: null, evidenceIds: ["ev-crit-1"] },
    { criterionId: "inc-2", criterionRef: "NCT09000001#inclusion-2", factRef: "imagingDate", state: "unknown",
      explanation: "The synthetic profile has no imaging date.",
      question: "When was the most recent imaging scan performed?", evidenceIds: ["ev-crit-2"] },
  ],
  questions: ["When was the most recent imaging scan performed?"],
};

export function textMessage(payload: unknown) {
  return { id: "msg_fixture", type: "message", role: "assistant", model: "claude-sonnet-5-5",
    content: [{ type: "text", text: JSON.stringify(payload) }], stop_reason: "end_turn",
    usage: { input_tokens: 1, output_tokens: 1 } };
}

export function fakeFetch(responses: unknown[]) {
  const calls: { url: string; init: any; body: string }[] = [];
  const fn = async (url: any, init: any = {}) => {
    const body = typeof init.body === "string" ? init.body : String(init.body ?? "");
    calls.push({ url: String(url), init, body });
    const next = responses[Math.min(calls.length - 1, responses.length - 1)];
    return new Response(JSON.stringify(next), { status: 200, headers: { "content-type": "application/json" } });
  };
  return { fn, calls };
}

export function assessContext(fetch: any, over: Record<string, unknown> = {}) {
  return { profile: profile(), study, site, criteria, evidence, fetch, apiKey: API_KEY, runId: "run-1",
    budget: { claudeCalls: 2 }, ...over };
}

export function header(init: any, name: string): string | null {
  const h = init?.headers;
  if (!h) return null;
  if (typeof h.get === "function") return h.get(name);
  const key = Object.keys(h).find((k) => k.toLowerCase() === name);
  return key ? h[key] : null;
}

// No test in this slice may reach a real provider.
globalThis.fetch = (async () => { throw new Error("real network disabled in S3 tests"); }) as any;
