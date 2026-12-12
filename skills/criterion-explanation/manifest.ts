import { skillPolicy, type SkillManifestEntry } from "../../src/skills/contract.ts";

export const criterionExplanationEntry = {
  id: "criterion-explanation",
  version: "1.0.0",
  sha256: "70e294a7eabdd275c5c053cdff8bac664979e925686b7ebbd46f72c439dd1a43",
  ...skillPolicy["criterion-explanation"],
} satisfies SkillManifestEntry;
