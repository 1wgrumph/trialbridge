// S1 skill loader: locked manifest checks for id, semver, tools and SHA-256 (DES-SKILLS, SEIT-C11).
// Contract: loadSkills({ root, manifest }) (sync or async) throws SkillLoadError with a stable `code`;
// result.require(id, version) returns { id, version, sha256, tools, instructions }.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const LOADER = "../../src/skills/loader.ts";

async function loader(): Promise<any> {
  try {
    return await import(LOADER);
  } catch (err: any) {
    if (err?.code === "ERR_MODULE_NOT_FOUND" && String(err.message).includes("loader.ts")) {
      assert.fail(`S1 not implemented: ${LOADER} is missing`);
    }
    throw err;
  }
}

type Spec = { dir?: string; id: string; version: string; tools: string[]; omit?: string };

const skillMd = (s: Spec) =>
  `---\nid: ${s.id}\nversion: ${s.version}\ntools: [${s.tools.join(", ")}]\n---\n\nSynthetic instruction for ${s.id}.\n`;
const sha = (text: string) => createHash("sha256").update(text).digest("hex");

// Builds a skill tree plus a manifest that matches it; callers then corrupt one field.
function fixture(specs: Spec[]) {
  const root = mkdtempSync(join(tmpdir(), "tb-skills-"));
  const skills = specs.map((s) => {
    const dir = join(root, s.dir ?? s.id);
    mkdirSync(dir, { recursive: true });
    const md = skillMd(s);
    const files: Record<string, string> = {
      "SKILL.md": md,
      "schema.ts": "export const schema = {};\n",
      "examples.json": "[]\n",
    };
    for (const [name, body] of Object.entries(files)) if (name !== s.omit) writeFileSync(join(dir, name), body);
    return { id: s.id, version: s.version, sha256: sha(md), tools: [...s.tools] };
  });
  return { root, manifest: { skills }, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

const base: Spec = { id: "trial-discovery", version: "1.0.0", tools: ["registry.search", "registry.study"] };

async function expectCode(specs: Spec[], code: string, mutate: (m: any) => void = () => {}) {
  const { loadSkills } = await loader();
  const f = fixture(specs);
  try {
    mutate(f.manifest);
    await assert.rejects(
      async () => loadSkills({ root: f.root, manifest: f.manifest }),
      (err: any) => {
        assert.equal(err?.name, "SkillLoadError");
        assert.equal(err.code, code);
        return true;
      },
    );
  } finally {
    f.cleanup();
  }
}

test("S1-LOADER-01 DES-SKILLS a skill matching its locked manifest entry loads", async () => {
  const { loadSkills } = await loader();
  const f = fixture([base]);
  try {
    const loaded = await loadSkills({ root: f.root, manifest: f.manifest });
    const skill = loaded.require("trial-discovery", "1.0.0");
    assert.equal(skill.id, "trial-discovery");
    assert.equal(skill.version, "1.0.0");
    assert.equal(skill.sha256, f.manifest.skills[0].sha256);
    assert.deepEqual([...skill.tools].sort(), ["registry.search", "registry.study"]);
    assert.match(skill.instructions, /Synthetic instruction for trial-discovery/);
  } finally {
    f.cleanup();
  }
});

test("S1-LOADER-02 DES-SKILLS SHA-256 mismatch is rejected", () =>
  expectCode([base], "DIGEST_MISMATCH", (m) => (m.skills[0].sha256 = "0".repeat(64))));

test("S1-LOADER-03 SEIT-C11 a tool name not approved in the manifest is rejected", () =>
  expectCode([{ ...base, tools: ["registry.search", "shell.exec"] }], "TOOL_NOT_ALLOWED", (m) =>
    (m.skills[0].tools = ["registry.search"])));

test("S1-LOADER-04 DES-SKILLS frontmatter id that differs from the manifest id is rejected", () =>
  expectCode([{ ...base, dir: "trial-discovery", id: "trial-discovery-x" }], "ID_MISMATCH", (m) =>
    (m.skills[0].id = "trial-discovery")));

test("S1-LOADER-05 DES-SKILLS a non-semantic version is rejected", () =>
  expectCode([{ ...base, version: "v1" }], "VERSION_INVALID"));

test("S1-LOADER-06 SEIT-C11 a frontmatter version the manifest did not approve is rejected", () =>
  expectCode([{ ...base, version: "1.1.0" }], "VERSION_UNAPPROVED", (m) => (m.skills[0].version = "1.0.0")));

test("S1-LOADER-07 DES-SKILLS a manifest skill with no directory is rejected", () =>
  expectCode([base], "MISSING", (m) =>
    m.skills.push({ id: "support-research", version: "1.0.0", sha256: "a".repeat(64), tools: ["tavily_search"] })));

test("S1-LOADER-08 DES-SKILLS a skill directory without examples.json is rejected", () =>
  expectCode([{ ...base, omit: "examples.json" }], "MISSING"));

test("S1-LOADER-09 DES-SKILLS two directories declaring the same id are rejected", () =>
  expectCode([base, { ...base, dir: "trial-discovery-copy" }], "CONFLICT", (m) => m.skills.pop()));

test("S1-LOADER-10 DES-SKILLS a skill directory absent from the manifest is rejected", () =>
  expectCode([base, { id: "travel-replan", version: "1.0.0", tools: ["local.quote"] }], "UNLISTED", (m) => m.skills.pop()));

test("S1-LOADER-11 SEIT-C11 require() rejects an unknown version and an unknown skill", async () => {
  const { loadSkills } = await loader();
  const f = fixture([base]);
  try {
    const loaded = await loadSkills({ root: f.root, manifest: f.manifest });
    assert.throws(() => loaded.require("trial-discovery", "2.0.0"), (e: any) => e.code === "VERSION_UNAPPROVED");
    assert.throws(() => loaded.require("criterion-explanation", "1.0.0"), (e: any) => e.code === "UNKNOWN_SKILL");
  } finally {
    f.cleanup();
  }
});
