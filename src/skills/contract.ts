export const skillPolicy = {
  "trial-discovery": { event: "profile-or-scope-changed", tools: ["registry.search", "registry.study"] },
  "criterion-explanation": { event: "site-selected", tools: ["claude.explain"] },
  "support-research": { event: "destination-selected", tools: ["tavily_search", "claude.explain"] },
  "travel-replan": { event: "constraints-edited", tools: ["local.quote", "local.impact"] },
  "action-review": { event: "inquiry-requested", tools: ["local.draft", "local.simulate"] },
} as const;

export type SkillId = keyof typeof skillPolicy;
export type SkillEvent = (typeof skillPolicy)[SkillId]["event"];
export type SkillTool = (typeof skillPolicy)[SkillId]["tools"][number];

export interface SkillManifestEntry {
  readonly id: SkillId;
  readonly version: string;
  readonly sha256: string;
  readonly tools: readonly SkillTool[];
}

export interface SkillManifest {
  readonly skills: readonly SkillManifestEntry[];
}

export interface LoadedSkill extends SkillManifestEntry {
  readonly instructions: string;
}

export interface SkillExample<Input, Result> {
  readonly id: string;
  readonly input: Input;
  readonly expected: Result;
}

export interface SkillReplayProposal {
  readonly skillId: SkillId;
  readonly baseDigest: string;
  readonly failedAssertion: string;
  readonly correction: "require-relevant-service-page";
  readonly fixtureId: string;
}
