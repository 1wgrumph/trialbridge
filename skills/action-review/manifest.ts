import { skillPolicy, type SkillManifestEntry } from "../../src/skills/contract.ts";

export const actionReviewEvent = skillPolicy["action-review"].event;

export const actionReviewEntry = {
  id: "action-review",
  version: "1.0.0",
  sha256: "ac0a91f74eff72eaf719779716978156f0e619fe08b385f6a86c25d678688792",
  tools: skillPolicy["action-review"].tools,
} satisfies SkillManifestEntry;
