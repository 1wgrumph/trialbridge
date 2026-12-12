import { skillPolicy, type SkillEvent, type SkillManifestEntry } from "../../src/skills/contract.ts";

const id = "trial-discovery";
const { event, tools } = skillPolicy[id];

export const trialDiscoveryEntry = {
  id, version: "1.0.0", event, tools,
  sha256: "b6a34ae6494ec041b38e1d9ba1736d03c87c36fbc96072d70fa20d44e5bd25ab",
} as const satisfies SkillManifestEntry & { readonly event: SkillEvent };
