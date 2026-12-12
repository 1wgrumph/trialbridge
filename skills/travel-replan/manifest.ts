import { skillPolicy, type SkillManifestEntry } from "../../src/skills/contract.ts";

export const travelReplanEntry = {
  id: "travel-replan",
  version: "1.0.0",
  sha256: "df17e00852f4b6f3f22c344a4f601c68043f23e145cd2e7587e09f216eda4cbd",
  ...skillPolicy["travel-replan"],
} satisfies SkillManifestEntry;
