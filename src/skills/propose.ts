// A replay compares frozen synthetic pages. Neither rule set is a live search tool.
type Result = "supported" | "unknown";
type RuleSet = "baseline" | "candidate";
export interface SupportExample {
  readonly id: string;
  readonly label: string;
  readonly page: "service" | "event" | "other" | null;
  readonly sameCity: boolean;
  readonly relevant: boolean;
  readonly citationSupportsClaim: boolean;
  readonly expected: Result;
}

export const DEFAULT_SUPPORT_EXAMPLES: readonly SupportExample[] = Object.freeze([
  {
    id: "navigation",
    label: "Patient navigation program",
    page: "service",
    sameCity: true,
    relevant: true,
    citationSupportsClaim: true,
    expected: "supported",
  },
  {
    id: "venue-only",
    label: "Event venue only",
    page: "event",
    sameCity: true,
    relevant: true,
    citationSupportsClaim: true,
    expected: "unknown",
  },
  {
    id: "wrong-city",
    label: "Different city",
    page: "service",
    sameCity: false,
    relevant: true,
    citationSupportsClaim: true,
    expected: "unknown",
  },
  {
    id: "unsupported",
    label: "Citation misses the claim",
    page: "service",
    sameCity: true,
    relevant: true,
    citationSupportsClaim: false,
    expected: "unknown",
  },
  {
    id: "empty",
    label: "No valid page",
    page: null,
    sameCity: false,
    relevant: false,
    citationSupportsClaim: false,
    expected: "unknown",
  },
] satisfies SupportExample[]).map((example) => Object.freeze(example));
Object.freeze(DEFAULT_SUPPORT_EXAMPLES);

export function evaluateSupportCandidate(ruleSet: RuleSet, example: SupportExample): Result {
  if (!example.page || !example.sameCity || !example.relevant || !example.citationSupportsClaim)
    return "unknown";
  if (ruleSet === "baseline" || (ruleSet === "candidate" && example.page === "service")) return "supported";
  return "unknown";
}

const correction = {
  skillId: "support-research",
  failedAssertion: "An event venue alone must return unknown.",
  correction: "require-relevant-service-page",
  fixtureId: "venue-only",
} as const;
export type ImprovementProposal = typeof correction & { readonly baseDigest: string };
export interface SkillReplayComparison {
  proposal: ImprovementProposal;
  rows: { id: string; label: string; expected: Result; before: Result; after: Result }[];
  beforePassed: number;
  afterPassed: number;
}

export function proposeSkillCorrection(input: {
  baseDigest: string;
  fixtureId?: string;
}): ImprovementProposal {
  const example = DEFAULT_SUPPORT_EXAMPLES.find(
    (item) => item.id === (input.fixtureId ?? correction.fixtureId),
  );
  if (
    !example ||
    example.id !== correction.fixtureId ||
    evaluateSupportCandidate("baseline", example) === example.expected
  ) {
    throw new Error("No supported failure for this example.");
  }
  if (!/^[a-f0-9]{64}$/.test(input.baseDigest)) throw new Error("Invalid skill digest.");
  return Object.freeze({ ...correction, baseDigest: input.baseDigest });
}

function matchesCorrection(proposal: ImprovementProposal) {
  return (
    Object.keys(proposal).length === 5 &&
    /^[a-f0-9]{64}$/.test(proposal.baseDigest) &&
    Object.entries(correction).every(([key, value]) => proposal[key as keyof ImprovementProposal] === value)
  );
}

export function compareSkillReplay(
  proposal: ImprovementProposal,
  examples = DEFAULT_SUPPORT_EXAMPLES,
): SkillReplayComparison {
  if (!matchesCorrection(proposal)) throw new Error("Unrecognized replay proposal.");
  const rows = examples.map((example) => ({
    id: example.id,
    label: example.label,
    expected: example.expected,
    before: evaluateSupportCandidate("baseline", example),
    after: evaluateSupportCandidate("candidate", example),
  }));
  return {
    proposal,
    rows,
    beforePassed: rows.filter((row) => row.before === row.expected).length,
    afterPassed: rows.filter((row) => row.after === row.expected).length,
  };
}

// This checks review eligibility only. Publishing requires a separate versioned change.
export function validateProposalApplication(
  proposal: ImprovementProposal,
  currentBaseDigest: string,
  approvedByReview: boolean,
) {
  return (
    approvedByReview === true && matchesCorrection(proposal) && currentBaseDigest === proposal.baseDigest
  );
}

export { proposeSkillCorrection as proposeImprovement, compareSkillReplay as replayImprovement };
