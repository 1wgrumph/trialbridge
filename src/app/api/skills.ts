import { join } from "node:path";
import { actionReviewEntry } from "../../../skills/action-review/manifest.ts";
import { criterionExplanationEntry } from "../../../skills/criterion-explanation/manifest.ts";
import { supportResearchEntry } from "../../../skills/support-research/manifest.ts";
import { travelReplanEntry } from "../../../skills/travel-replan/manifest.ts";
import { trialDiscoveryEntry } from "../../../skills/trial-discovery/manifest.ts";
import { skillPolicy, type SkillEvent } from "../../skills/contract.ts";
import { loadSkills } from "../../skills/loader.ts";
import { combineSkillEntries } from "../../skills/manifest.ts";

const entries = [
  trialDiscoveryEntry, criterionExplanationEntry, supportResearchEntry, travelReplanEntry, actionReviewEntry,
] as const;

export const appSkillManifest = combineSkillEntries(...entries);
const byEvent = new Map<SkillEvent, typeof entries[number]>(
  entries.map((entry) => [skillPolicy[entry.id].event, entry]),
);
let loader: ReturnType<typeof loadSkills> | undefined;

export function skillForEvent(event: SkillEvent) {
  const entry = byEvent.get(event);
  if (!entry) throw new Error("Unapproved skill event");
  loader ??= loadSkills({ root: join(process.cwd(), "skills"), manifest: appSkillManifest });
  return loader.require(entry.id, entry.version);
}
