import type { SkillManifest } from "./contract.ts";

// S1 ships no instruction packages. S7 supplies independent reviewed entries.
export const skillManifest = { skills: [] } satisfies SkillManifest;

export function combineSkillEntries(...skills: SkillManifest["skills"]): SkillManifest {
  return { skills };
}
