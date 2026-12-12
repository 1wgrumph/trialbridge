// S3 criterion-explanation skill package (DES-SKILLS, SEIT-C11 unknown version/tool rejection, runtime-skills.md).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const pkg = join(import.meta.dirname, "../../skills/criterion-explanation");
const STATES = ["supports", "possible_conflict", "unknown", "needs_review"];

async function entry(): Promise<any> {
  assert.ok(existsSync(join(pkg, "manifest.ts")), "S3 not implemented: skills/criterion-explanation/manifest.ts is missing");
  return (await import("../../skills/criterion-explanation/manifest.ts")).criterionExplanationEntry;
}

test("criteria skill entry is version 1.0.0, claude.explain only, digest-bound to SKILL.md", async () => {
  const e = await entry();
  assert.equal(e.id, "criterion-explanation");
  assert.equal(e.version, "1.0.0");
  assert.deepEqual([...e.tools], ["claude.explain"]);
  assert.equal(e.sha256, createHash("sha256").update(readFileSync(join(pkg, "SKILL.md"))).digest("hex"));
});

test("criteria skill loads through the S1 loader and forbids eligibility decisions", async () => {
  const e = await entry();
  const { loadSkills } = await import("../../src/skills/loader.ts");
  const { combineSkillEntries } = await import("../../src/skills/manifest.ts");
  const root = mkdtempSync(join(tmpdir(), "tb-criteria-"));
  try {
    cpSync(pkg, join(root, "criterion-explanation"), { recursive: true });
    const skills = await loadSkills({ root, manifest: combineSkillEntries(e) });
    const loaded = skills.require("criterion-explanation", "1.0.0");
    assert.match(loaded.instructions, /(never|do not|don't)[^.\n]{0,60}eligib/i);
    assert.throws(() => skills.require("criterion-explanation", "1.0.1"), "unknown skill version must be rejected");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("criteria examples use only approved states and include missing imaging as unknown with a question", async () => {
  await entry();
  const examples = JSON.parse(readFileSync(join(pkg, "examples.json"), "utf8"));
  assert.ok(Array.isArray(examples) && examples.length > 0);
  const findings = examples.flatMap((x: any) => {
    assert.ok(x.id && x.input && x.expected, "example needs id, input and expected");
    return x.expected.findings ?? [];
  });
  assert.ok(findings.length > 0);
  for (const f of findings) assert.ok(STATES.includes(f.state), f.state);
  assert.ok(findings.some((f: any) => f.factRef === "imagingDate" && f.state === "unknown" && f.question));
});
