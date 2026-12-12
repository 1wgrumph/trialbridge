export type StepOutcome = "answered" | "unknown" | "skipped";
export interface JourneyMemory {
  readonly caseId: string;
  readonly steps: Readonly<Record<string, StepOutcome>>;
}

// Only the current, in-memory case can resume. No raw answers or external storage.
export function recallSteps(previous: JourneyMemory | null, caseId: string | null): string[] {
  return caseId && previous?.caseId === caseId ? Object.keys(previous.steps) : [];
}

export function rememberStep(
  previous: JourneyMemory | null, caseId: string, key: string, outcome: StepOutcome,
): JourneyMemory {
  if (!caseId) throw new Error("A current case is required");
  const steps = previous?.caseId === caseId ? previous.steps : {};
  return { caseId, steps: { ...steps, [key]: outcome } };
}
