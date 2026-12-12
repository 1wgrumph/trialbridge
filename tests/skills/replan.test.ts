// S6 travel-replan skill package (DES-SKILLS, runtime-skills.md, shared-contracts.md skill handshake).
// Loads the package through the real S1 loader from an isolated copy so other slices' packages do not interfere.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const repo = join(dirname(fileURLToPath(import.meta.url)), "../..");
const pkg = join(repo, "skills/travel-replan");

function requirePackage() {
  if (!existsSync(join(pkg, "SKILL.md"))) assert.fail("S6 not implemented: skills/travel-replan/SKILL.md is missing");
}

test("S6-SKILL-01 DES-SKILLS travel-replan entry matches its SKILL.md digest, version and policy tools", async () => {
  requirePackage();
  const md = readFileSync(join(pkg, "SKILL.md"));
  const { travelReplanEntry } = await import("../../skills/travel-replan/manifest.ts");
  assert.equal(travelReplanEntry.id, "travel-replan");
  assert.equal(travelReplanEntry.version, "1.0.0");
  assert.equal(travelReplanEntry.sha256, createHash("sha256").update(md).digest("hex"));
  assert.deepEqual([...travelReplanEntry.tools].sort(), ["local.impact", "local.quote"]);
  assert.match(md.toString("utf8"), /^---\nid: travel-replan\nversion: 1\.0\.0\ntools: \[/);
});

test("S6-SKILL-02 DES-SKILLS the S1 loader loads travel-replan 1.0.0 from its package", async () => {
  requirePackage();
  const { travelReplanEntry } = await import("../../skills/travel-replan/manifest.ts");
  const { loadSkills } = await import("../../src/skills/loader.ts");
  const { combineSkillEntries } = await import("../../src/skills/manifest.ts");
  const root = mkdtempSync(join(tmpdir(), "tb-replan-"));
  try {
    cpSync(pkg, join(root, "travel-replan"), { recursive: true });
    const skill = loadSkills({ root, manifest: combineSkillEntries(travelReplanEntry) }).require("travel-replan", "1.0.0");
    assert.equal(skill.sha256, travelReplanEntry.sha256);
    assert.match(skill.instructions, /no transactions|simulated/i);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("S6-SKILL-03 SEIT-C09 examples.json replays through priceTrip and covers the 49000 and 41000 oracles", async () => {
  requirePackage();
  const examples = JSON.parse(readFileSync(join(pkg, "examples.json"), "utf8"));
  assert.ok(Array.isArray(examples) && examples.length >= 2, "at least two examples");
  const { priceTrip } = await import("../../src/travel/index.ts");
  for (const ex of examples) {
    assert.equal(typeof ex.id, "string");
    assert.deepEqual(await priceTrip(ex.input), ex.expected, `example ${ex.id}`);
  }
  const totals = examples.map((ex: any) => ex.expected.upfrontCents);
  assert.ok(totals.includes(49000) && totals.includes(41000), `oracle totals present: ${totals}`);
});
