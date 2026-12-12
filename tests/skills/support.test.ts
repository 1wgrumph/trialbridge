// S2 support-research skill package (DES-SKILLS, TB-05, SEIT-C05-N, SEIT-C11).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { skillPackageTests } from "./skill-package.ts";

skillPackageTests({
  tag: "S2-SKILL-SUP", id: "support-research", entry: "supportResearchEntry",
  tools: ["tavily_search", "claude.explain"],
  links: ["https://docs.tavily.com/documentation/mcp", "https://github.com/tavily-ai/tavily-mcp"],
});

test("S2-SKILL-SUP-06 SEIT-C05-N frozen examples: one retained navigation page plus venue, city and citation rejections", async () => {
  const schema = await import("../../skills/support-research/schema.ts").catch(() => assert.fail("S2 not implemented: support-research schema.ts"));
  const file = join(import.meta.dirname, "..", "..", "skills", "support-research", "examples.json");
  const examples = JSON.parse(readFileSync(file, "utf8"));
  assert.ok(examples.length >= 4, "need positive navigation plus venue-only, unrelated-city and unsupported-citation cases");
  for (const ex of examples) schema.resultSchema.parse(ex.expected);
});
