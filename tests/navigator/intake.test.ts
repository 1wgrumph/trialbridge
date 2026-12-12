import assert from "node:assert/strict";
import { test } from "node:test";
import { austinProfile } from "../../src/fixtures/austin.ts";
import { profileSchema } from "../../src/contracts/case.ts";
import { answerPatch, nextQuestion, recallSteps, rememberStep } from "../../src/navigator/skills/index.ts";

test("skipping an unknown scan leaves the profile unchanged and advances only this journey", () => {
  const sample = structuredClone(austinProfile);
  const first = nextQuestion(sample, []);
  assert.equal(first?.key, "imagingDate");
  assert.deepEqual(answerPatch(sample, "imagingDate", null), {});
  const m = rememberStep(null, "case-a", "imagingDate", "unknown");
  assert.equal(nextQuestion(sample, recallSteps(m, "case-a"))?.key, "treatmentLine");
  assert.deepEqual(recallSteps(m, "case-b"), []);
  assert.deepEqual(recallSteps(m, null), []);
  assert.deepEqual(recallSteps(null, "case-a"), []);
  assert.deepEqual(sample, austinProfile);
});

test("preview one whitelisted edit, never silently replace an existing answer", () => {
  const preview = answerPatch(austinProfile, "imagingDate", "2026-11-02");
  assert.deepEqual(austinProfile.imagingDate, { status: "unknown" });
  const confirmed = profileSchema.parse({ ...austinProfile, ...preview });
  assert.deepEqual(confirmed.imagingDate, { status: "known", value: "2026-11-02" });
  assert.deepEqual(answerPatch(confirmed, "imagingDate", "2026-10-01"), {});
  assert.deepEqual(answerPatch(austinProfile, "imagingDate", "not a date"), {});
  assert.deepEqual(answerPatch(austinProfile, "unlisted", "anything"), {});
  assert.equal(nextQuestion(confirmed, [])?.key, "treatmentLine");
});

test("study-driven prompts require a requested, unanswered and supported key", () => {
  assert.equal(nextQuestion(austinProfile, [], []), null);
  assert.equal(nextQuestion(austinProfile, [], ["HER2", "unlisted", "BRCA"])?.key, "BRCA");
  const updated = answerPatch(austinProfile, "BRCA", "Reported negative");
  assert.deepEqual(updated.biomarkers, { ...austinProfile.biomarkers, BRCA: "negative" });
  assert.equal(nextQuestion({ ...austinProfile, ...updated }, [], ["BRCA"]), null);
  assert.equal(nextQuestion(austinProfile, ["BRCA"], ["BRCA"]), null);
});

test("an explicit absence of allergies differs from an unanswered question", () => {
  const p = answerPatch(austinProfile, "foodAllergies", "No known food allergies");
  assert.deepEqual(p.preferences, { ...austinProfile.preferences, foodAllergies: [] });
  assert.equal(austinProfile.preferences.foodAllergies, null);
  assert.deepEqual(answerPatch(austinProfile, "foodAllergies", null), {});
});

test("all offered answers fit the server schema and make progress", () => {
  for (const key of ["imagingDate", "treatmentLine", "foodAllergies", "BRCA", "PD-L1",
    "supplements", "currentTherapy", "medicationLastDose"]) {
    const prompt = nextQuestion(austinProfile, [], [key]);
    assert.ok(prompt);
    for (const option of prompt.options) {
      const changed = profileSchema.parse({ ...austinProfile, ...answerPatch(austinProfile, key, option) });
      assert.equal(nextQuestion(changed, [], [key]), null);
    }
  }
});

test("ambiguous treatments or medications cannot be updated by guessing a row", () => {
  const ambiguous = { ...austinProfile, medications: [...austinProfile.medications, ...austinProfile.medications],
    priorTreatment: [...austinProfile.priorTreatment, ...austinProfile.priorTreatment] };
  assert.equal(nextQuestion(ambiguous, [], ["medicationLastDose", "treatmentLine"]), null);
  assert.deepEqual(answerPatch(ambiguous, "treatmentLine", "First line"), {});
});

test("memory stores only outcomes and replacing a case clears old progress", () => {
  const one = rememberStep(null, "demo-1", "imagingDate", "unknown");
  const two = rememberStep(one, "demo-1", "treatmentLine", "answered");
  assert.deepEqual(recallSteps(one, "demo-1"), ["imagingDate"]);
  assert.deepEqual(rememberStep(two, "demo-2", "foodAllergies", "skipped"),
    { caseId: "demo-2", steps: { foodAllergies: "skipped" } });
  assert.throws(() => rememberStep(two, "", "BRCA", "answered"));
});
