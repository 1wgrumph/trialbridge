// S5 action-review skill package (DES-SKILLS, SEIT-C07, SEIT-C11). Oracle: shared-contracts.md "Skill package
// handshake" and runtime-skills.md action-review row. Binds skills/action-review/{SKILL.md,schema.ts,examples.json,
// manifest.ts}; manifest.ts exports actionReviewEntry, loaded through the real S1 loader.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadSkills } from "../../src/skills/loader.ts";
import { combineSkillEntries } from "../../src/skills/manifest.ts";
import { skillPolicy } from "../../src/skills/contract.ts";

const ROOT = join(import.meta.dirname, "../../skills");
const DIR = join(ROOT, "action-review");

async function entry(): Promise<any> {
  for (const f of ["SKILL.md", "schema.ts", "examples.json", "manifest.ts"]) {
    if (!existsSync(join(DIR, f))) assert.fail(`S5 not implemented: skills/action-review/${f} is missing`);
  }
  return (await import(join(DIR, "manifest.ts"))).actionReviewEntry;
}

test("SEIT-C11: actionReviewEntry pins id, version, policy tools and the SKILL.md digest", async () => {
  const e = await entry();
  assert.equal(e.id, "action-review");
  assert.equal(e.version, "1.0.0");
  assert.deepEqual([...e.tools], [...skillPolicy["action-review"].tools]);
  const md = readFileSync(join(DIR, "SKILL.md"), "utf8");
  assert.equal(e.sha256, createHash("sha256").update(md).digest("hex"));
});

test("SEIT-C11: the S1 loader admits the reviewed package and rejects an unapproved tool", async () => {
  const e = await entry();
  // Single-skill root: the strict loader rejects sibling skills absent from this one-entry manifest (S7 owns the full inventory).
  const root = mkdtempSync(join(tmpdir(), "tb-action-review-"));
  try {
    cpSync(DIR, join(root, "action-review"), { recursive: true });
    const skill = await (await loadSkills({ root, manifest: combineSkillEntries(e) })).require("action-review", "1.0.0");
    assert.equal(skill.sha256, e.sha256);
    assert.match(skill.instructions, /simulat/i);
    const bad = { ...e, tools: [...e.tools, "tavily_search"] };
    await assert.rejects(async () =>
      (await loadSkills({ root, manifest: combineSkillEntries(bad) })).require("action-review", "1.0.0"));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("SEIT-C07: instructions are local-only, require exact review, and carry no contacts or keys", async () => {
  await entry();
  const md = readFileSync(join(DIR, "SKILL.md"), "utf8");
  assert.match(md, /^---\nid: action-review\nversion: 1\.0\.0\ntools: \[local\.draft, local\.simulate\]\n---/);
  assert.match(md, /digest/i, "approval binds the reviewed digest");
  assert.match(md, /disclos/i, "preview lists disclosures");
  assert.doesNotMatch(md, /https?:\/\//, "no endpoints");
  assert.doesNotMatch(md, /[\w.+-]+@[\w-]+\.[\w.]+/, "no real contacts");
  assert.doesNotMatch(md, /\b(sk|tvly|key)[-_][A-Za-z0-9]{12,}/, "no key-shaped strings");
});

test("SEIT-C07: examples are synthetic, uniquely named, and include a reply that must not approve", async () => {
  await entry();
  const ex = JSON.parse(readFileSync(join(DIR, "examples.json"), "utf8"));
  assert.ok(Array.isArray(ex) && ex.length > 0);
  for (const x of ex) assert.ok(x.id && "input" in x && "expected" in x, "example shape is {id,input,expected}");
  assert.equal(new Set(ex.map((x: any) => x.id)).size, ex.length);
  assert.ok(ex.some((x: any) => /reply/i.test(JSON.stringify(x.input)) && x.expected?.state !== "approved"),
    "a reply example stays unapproved");
});
