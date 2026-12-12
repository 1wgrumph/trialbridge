import { skillPolicy, type SkillEvent, type SkillManifestEntry } from "../../src/skills/contract.ts";

const id = "support-research";
const { event, tools } = skillPolicy[id];

export const supportResearchEntry = {
  id, version: "1.0.0", event, tools,
  sha256: "e2541492168604a40c39b83c9eeaa49554c2dd7ed2f9ca80b6f1fcaced583a31",
} as const satisfies SkillManifestEntry & { readonly event: SkillEvent };
