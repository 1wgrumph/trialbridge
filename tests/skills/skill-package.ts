// Shared checks for an S2 skill package: manifest entry, digest, loader path, docs links, public-asset hygiene.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cpSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const ROOT = join(import.meta.dirname, "..", "..");

async function load(rel: string): Promise<any> {
  try {
    return await import(rel);
  } catch (err: any) {
    if (err?.code === "ERR_MODULE_NOT_FOUND" && String(err.message).includes(rel.split("/").slice(-2).join("/"))) {
      assert.fail(`S2 not implemented: ${rel} is missing`);
    }
    throw err;
  }
}

export function skillPackageTests(o: { tag: string; id: string; entry: string; tools: string[]; links: string[] }) {
  const dir = join(ROOT, "skills", o.id);
  const manifest = `../../skills/${o.id}/manifest.ts`;
  const md = () => readFileSync(join(dir, "SKILL.md"));

  test(`${o.tag}-01 manifest entry ${o.entry} pins id, 1.0.0, policy tools and SKILL.md digest`, async () => {
    const entry = (await load(manifest))[o.entry];
    assert.ok(entry, `${o.entry} not exported`);
    assert.equal(entry.id, o.id);
    assert.equal(entry.version, "1.0.0");
    assert.deepEqual([...entry.tools], o.tools);
    assert.equal(entry.sha256, createHash("sha256").update(md()).digest("hex"));
  });

  test(`${o.tag}-02 S1 loader accepts the package through combineSkillEntries`, async () => {
    const entry = (await load(manifest))[o.entry];
    const { combineSkillEntries } = await import("../../src/skills/manifest.ts");
    const { loadSkills } = await import("../../src/skills/loader.ts");
    const root = mkdtempSync(join(tmpdir(), "tb-s2-skill-"));
    try {
      cpSync(dir, join(root, o.id), { recursive: true });
      const loaded = await loadSkills({ root, manifest: combineSkillEntries(entry) });
      const skill = loaded.require(o.id, "1.0.0");
      assert.deepEqual([...skill.tools], o.tools);
      assert.ok(skill.instructions.trim().length > 0);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test(`${o.tag}-03 SKILL.md links the official provider docs`, async () => {
    await load(manifest);
    const text = md().toString("utf8");
    for (const link of o.links) assert.ok(text.includes(link), `missing ${link}`);
  });

  test(`${o.tag}-04 negative: public skill assets carry no keys, key names with values or private paths`, async () => {
    await load(manifest);
    for (const f of ["SKILL.md", "schema.ts", "examples.json", "manifest.ts"]) {
      const text = readFileSync(join(dir, f), "utf8");
      assert.doesNotMatch(text, /tvly-[A-Za-z0-9_-]{8,}|sk-ant-[A-Za-z0-9_-]{8,}/, `${f} has a key-shaped string`);
      assert.doesNotMatch(text, /[A-Z_]*API_KEY\s*[=:]\s*\S/, `${f} assigns a credential`);
      assert.doesNotMatch(text, /\/home\/[a-z]|\/Users\/[A-Za-z]|server\.env/, `${f} has a private path`);
    }
  });

  test(`${o.tag}-05 examples.json inputs and expected results parse with schema.ts inputSchema/resultSchema`, async () => {
    const schema = await load(`../../skills/${o.id}/schema.ts`);
    const examples = JSON.parse(readFileSync(join(dir, "examples.json"), "utf8"));
    assert.ok(Array.isArray(examples) && examples.length > 0);
    const ids = new Set<string>();
    for (const ex of examples) {
      assert.equal(typeof ex.id, "string");
      assert.ok(!ids.has(ex.id), `duplicate example ${ex.id}`);
      ids.add(ex.id);
      schema.inputSchema.parse(ex.input);
      schema.resultSchema.parse(ex.expected);
    }
  });
}
