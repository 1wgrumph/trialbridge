// S2 trial-discovery skill package (DES-SKILLS, TB-02, SEIT-C11).
import "node:test"; // routes this file to the node:test runner (vitest.config.ts)
import { skillPackageTests } from "./skill-package.ts";

skillPackageTests({
  tag: "S2-SKILL-DISC", id: "trial-discovery", entry: "trialDiscoveryEntry",
  tools: ["registry.search", "registry.study"],
  links: ["https://clinicaltrials.gov/data-api/api", "https://clinicaltrials.gov/data-api/about-api/study-data-structure"],
});
