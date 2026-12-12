// S7 integration: the app's strict loader on the real five-skill root, plus event routing (SEIT-C05-N, DES-SKILLS).
// App contract: src/app/api/skills.ts exports appSkillManifest (five pinned entries) and
// skillForEvent(event) -> LoadedSkill via loadSkills({ root: <cwd>/skills, manifest }).
import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { skillPolicy, type SkillId } from "../../src/skills/contract.ts";
import { SkillLoadError, loadSkills } from "../../src/skills/loader.ts";
import { combineSkillEntries } from "../../src/skills/manifest.ts";
import { actionReviewEntry } from "../../skills/action-review/manifest.ts";
import { criterionExplanationEntry } from "../../skills/criterion-explanation/manifest.ts";
import { supportResearchEntry } from "../../skills/support-research/manifest.ts";
import { travelReplanEntry } from "../../skills/travel-replan/manifest.ts";
import { trialDiscoveryEntry } from "../../skills/trial-discovery/manifest.ts";

async function appSkills(): Promise<any> {
  try {
    return await import("../../src/app/api/skills.ts");
  } catch (err: any) {
    if (err?.code === "ERR_MODULE_NOT_FOUND" && String(err.message).includes("app/api/skills.ts")) {
      assert.fail("S7 not implemented: src/app/api/skills.ts (appSkillManifest, skillForEvent) is missing");
    }
    throw err;
  }
}

const ROOT = join(import.meta.dirname, "..", "..");
const SKILLS = join(ROOT, "skills");
const entries = [trialDiscoveryEntry, criterionExplanationEntry, supportResearchEntry, travelReplanEntry, actionReviewEntry];
const manifest = combineSkillEntries(...entries);
const code = (c: string) => (e: unknown) => e instanceof SkillLoadError && e.code === c;

function withRoot(ids: readonly SkillId[], fn: (root: string) => void) {
  const root = mkdtempSync(join(tmpdir(), "tb-s7-skills-"));
  try {
    for (const id of ids) cpSync(join(SKILLS, id), join(root, id), { recursive: true });
    fn(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test("SEIT-S7-SK-01 strict loader accepts the full real root with all five pinned entries", () => {
  assert.deepEqual(entries.map((e) => e.id).sort(), Object.keys(skillPolicy).sort());
  const skills = loadSkills({ root: SKILLS, manifest });
  for (const e of entries) {
    const s = skills.require(e.id, "1.0.0");
    assert.equal(s.sha256, e.sha256);
    assert.deepEqual([...s.tools], [...skillPolicy[e.id].tools]);
    assert.match(s.instructions, new RegExp(`^---[\\s\\S]*id: ${e.id}`));
  }
});

test("SEIT-S7-SK-02 each skill loads alone from a root holding exactly that skill", () => {
  for (const e of entries) withRoot([e.id], (root) => {
    assert.equal(loadSkills({ root, manifest: combineSkillEntries(e) }).require(e.id, "1.0.0").id, e.id);
  });
});

test("SEIT-S7-SK-03 negative: unlisted directory, unknown version and unapproved manifest version are refused", () => {
  withRoot(entries.map((e) => e.id), (root) => {
    mkdirSync(join(root, "rogue-skill"));
    writeFileSync(join(root, "rogue-skill", "SKILL.md"), "---\nid: rogue-skill\nversion: 1.0.0\ntools: [tavily_search]\n---\n");
    assert.throws(() => loadSkills({ root, manifest }), code("UNLISTED"));
  });
  const skills = loadSkills({ root: SKILLS, manifest });
  assert.throws(() => skills.require("support-research", "9.9.9"), code("VERSION_UNAPPROVED"));
  assert.throws(() => skills.require("rogue-skill", "1.0.0"), code("UNKNOWN_SKILL"));
  const bumped = combineSkillEntries(...entries.map((e) => (e.id === "support-research" ? { ...e, version: "2.0.0" } : e)));
  assert.throws(() => loadSkills({ root: SKILLS, manifest: bumped }), code("VERSION_UNAPPROVED"));
});

test("SEIT-S7-SK-04 app manifest pins exactly the five entries and routes each allowlisted event through the loader", async () => {
  const app = await appSkills();
  assert.deepEqual(
    app.appSkillManifest.skills.map((e: { id: string; version: string; sha256: string }) => [e.id, e.version, e.sha256]).sort(),
    entries.map((e) => [e.id, e.version, e.sha256]).sort(),
  );
  for (const [id, { event, tools }] of Object.entries(skillPolicy)) {
    const s = app.skillForEvent(event);
    assert.equal(s.id, id);
    assert.deepEqual([...s.tools], [...tools]);
    assert.equal(s.sha256, entries.find((e) => e.id === id)?.sha256);
  }
  assert.throws(() => app.skillForEvent("approve-everything"));
});
