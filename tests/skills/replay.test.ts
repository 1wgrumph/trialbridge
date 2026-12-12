// S7 integration: improvement replay is deterministic, bound to the app's loaded support-research digest,
// and never promotes (SEIT-C05-N). Uses src/app/api/skills.ts skillForEvent (see tests/integration/skills-inventory.test.ts).
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { compareSkillReplay, proposeSkillCorrection, validateProposalApplication } from "../../src/skills/propose.ts";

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

const md = join(import.meta.dirname, "..", "..", "skills", "support-research", "SKILL.md");

test("SEIT-C05-N-R1 replay of the venue-only correction is identical twice and fixes only the failed row", async () => {
  const { skillForEvent } = await appSkills();
  const loaded = skillForEvent("destination-selected");
  assert.equal(loaded.id, "support-research");
  const runs = [0, 1].map(() => compareSkillReplay(proposeSkillCorrection({ baseDigest: loaded.sha256 })));
  assert.deepEqual(runs[0], runs[1]);
  assert.equal(runs[0].proposal.baseDigest, loaded.sha256);
  assert.equal(runs[0].afterPassed, runs[0].rows.length);
  assert.ok(runs[0].beforePassed < runs[0].afterPassed);
  const changed = runs[0].rows.filter((r) => r.before !== r.after).map((r) => r.id);
  assert.deepEqual(changed, ["venue-only"]);
  assert.equal(runs[0].rows.find((r) => r.id === "navigation")?.after, "supported");
  for (const id of ["venue-only", "wrong-city", "unsupported", "empty"]) {
    assert.equal(runs[0].rows.find((r) => r.id === id)?.after, "unknown");
  }
});

test("SEIT-C05-N-R2 negative: replay never promotes; unreviewed or stale proposals are not applicable", async () => {
  const { skillForEvent } = await appSkills();
  const before = readFileSync(md);
  const digest = skillForEvent("destination-selected").sha256;
  const proposal = proposeSkillCorrection({ baseDigest: digest });
  compareSkillReplay(proposal);
  assert.equal(validateProposalApplication(proposal, digest, false), false);
  assert.equal(validateProposalApplication(proposal, "0".repeat(64), true), false);
  assert.deepEqual(readFileSync(md), before);
  assert.equal(createHash("sha256").update(before).digest("hex"), digest);
  assert.equal(skillForEvent("destination-selected").sha256, digest);
});
