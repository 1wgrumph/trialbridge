import type { SyntheticProfile } from "../contracts/case.ts";

export const austinProfile = {
  id: "austin-demo-01", synthetic: true, ageYears: 52,
  origin: "Austin, TX", scope: "US", condition: "Triple Negative Breast Cancer",
  stage: "metastatic", biomarkers: { ER: "negative", PR: "negative", HER2: "negative", "PD-L1": null, BRCA: null },
  priorTreatment: [{ agent: "paclitaxel", lastDose: "2026-10-09", line: null, reasonStopped: null }],
  currentTherapy: null, medications: [{ name: "loratadine", frequency: "as needed", lastDose: null }],
  supplements: null, imagingDate: { status: "unknown" }, performanceStatus: null, labResults: null,
  preferences: {
    diet: "vegetarian", foodAllergies: null, caregiver: true, accessibleRoomRequested: true, language: "English",
    budgetPerTripCents: 60000, currency: "USD",
  },
  visitConfirmed: false,
} satisfies SyntheticProfile;
