import type { PatientProfile } from "../../../ui/types.ts";

export interface Question {
  key: string;
  prompt: string;
  why: string;
  type: "choice";
  options: readonly string[];
}

const questions = [
  {
    key: "imagingDate",
    prompt: "When was the sample patient’s most recent scan?",
    why: "Some studies ask how recent a scan is. If you’re unsure, we can ask the care team.",
    options: ["2026-11-02", "2026-10-01"],
  },
  {
    key: "treatmentLine",
    prompt: "Which line of treatment was the most recent therapy?",
    why: "A study may specify how many treatments came before it. Use the care team’s wording or leave this open.",
    options: ["First line", "Second line", "Third line"],
  },
  {
    key: "foodAllergies",
    prompt: "Are there any food allergies to plan around?",
    why: "This helps plan meals on the trip. Allergies and meal preferences are separate.",
    options: ["No known food allergies", "Peanuts", "Milk"],
  },
  {
    key: "currentTherapy",
    prompt: "What does the sample record say about current treatment?",
    why: "The selected study asks about current therapy. The coordinator can confirm how that rule applies.",
    options: ["Paclitaxel", "No current therapy reported"],
  },
  {
    key: "medicationLastDose",
    prompt: "When was the last dose of the listed medicine?",
    why: "This study asks about medication timing. Ask the care team about restrictions before making any changes.",
    options: ["2026-12-01", "2026-11-15"],
  },
  {
    key: "supplements",
    prompt: "Does the sample patient take supplements?",
    why: "The selected study mentions supplements. The trial team can check any restrictions.",
    options: ["None reported", "Multivitamin"],
  },
  ...["BRCA", "PD-L1"].map((key) => ({
    key,
    prompt: "Is there a reported " + key + " result in the sample record?",
    why: "This study mentions " + key + ". The trial team still needs to check the exact test and result.",
    options: ["Reported positive", "Reported negative"],
  })),
].map((item): Question => ({ ...item, type: "choice" }));

const initial = ["imagingDate", "treatmentLine", "foodAllergies"];
function missing(p: PatientProfile, key: string): boolean {
  switch (key) {
    case "imagingDate": return p.imagingDate.status === "unknown";
    case "treatmentLine": return p.priorTreatment.length === 1 && p.priorTreatment[0].line === null;
    case "foodAllergies": return p.preferences.foodAllergies === null;
    case "currentTherapy": return p.currentTherapy === null;
    case "medicationLastDose": return p.medications.length === 1 && p.medications[0].lastDose === null;
    case "supplements": return p.supplements === null;
    case "BRCA":
    case "PD-L1": return p.biomarkers[key] == null;
    default: return false;
  }
}

export function nextQuestion(
  profile: PatientProfile, skippedKeys: readonly string[], requestedKeys: readonly string[] = initial,
): Question | null {
  if (profile.synthetic !== true) return null;
  for (const key of requestedKeys) {
    if (skippedKeys.includes(key) || !missing(profile, key)) continue;
    const item = questions.find((q) => q.key === key);
    if (item) return item;
  }
  return null;
}

// Return a preview only. The caller commits it after explicit confirmation.
export function answerPatch(p: PatientProfile, key: string, value: string | null): Partial<PatientProfile> {
  const q = nextQuestion(p, [], [key]);
  if (!q || value === null || !q.options.includes(value)) return {};
  switch (key) {
    case "imagingDate": return { imagingDate: { status: "known", value } };
    case "treatmentLine": return { priorTreatment: [{ ...p.priorTreatment[0], line: q.options.indexOf(value) + 1 }] };
    case "foodAllergies":
      return { preferences: { ...p.preferences, foodAllergies: value === q.options[0] ? [] : [value] } };
    case "currentTherapy": return { currentTherapy: value };
    case "medicationLastDose": return { medications: [{ ...p.medications[0], lastDose: value }] };
    case "supplements": return { supplements: value === q.options[0] ? [] : [value] };
    case "BRCA":
    case "PD-L1": return { biomarkers: { ...p.biomarkers, [key]: value === q.options[0] ? "positive" : "negative" } };
    default: return {};
  }
}
