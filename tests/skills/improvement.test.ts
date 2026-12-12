import { describe, expect, it } from "vitest";
import {
  compareSkillReplay,
  DEFAULT_SUPPORT_EXAMPLES,
  evaluateSupportCandidate,
  proposeSkillCorrection,
  validateProposalApplication,
} from "../../src/skills/propose.ts";

const baseDigest = "ca".repeat(32);

describe("support research correction", () => {
  it("measures the same classified examples before and after the proposed change", () => {
    const proposal = proposeSkillCorrection({ baseDigest, fixtureId: "venue-only" });
    const comparison = compareSkillReplay(proposal);
    expect(comparison).toEqual(compareSkillReplay(proposal));
    expect(comparison.beforePassed).toBe(4);
    expect(comparison.afterPassed).toBe(5);
    expect(comparison.rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "navigation", before: "supported", after: "supported" }),
        expect.objectContaining({ id: "venue-only", before: "supported", after: "unknown" }),
        expect.objectContaining({ id: "wrong-city", before: "unknown", after: "unknown" }),
        expect.objectContaining({ id: "unsupported", before: "unknown", after: "unknown" }),
        expect.objectContaining({ id: "empty", before: "unknown", after: "unknown" }),
      ]),
    );
  });

  it("requires a relevant service page, a local match and a supported claim", () => {
    const positive = DEFAULT_SUPPORT_EXAMPLES[0];
    for (const change of [
      { page: "other" as const },
      { sameCity: false },
      { citationSupportsClaim: false },
      { relevant: false },
    ]) {
      expect(evaluateSupportCandidate("candidate", { ...positive, ...change })).toBe("unknown");
    }
  });

  it("requires review of the current digest and the exact allowed correction", () => {
    const proposal = proposeSkillCorrection({ baseDigest });
    expect(validateProposalApplication(proposal, baseDigest, true)).toBe(true);
    expect(validateProposalApplication(proposal, baseDigest, false)).toBe(false);
    expect(validateProposalApplication(proposal, "dd".repeat(32), true)).toBe(false);
    const changed = { ...proposal, extra: "out of scope" };
    expect(validateProposalApplication(changed, baseDigest, true)).toBe(false);
    expect(() => compareSkillReplay(changed)).toThrow();
    expect(() => proposeSkillCorrection({ baseDigest, fixtureId: "navigation" })).toThrow();
    expect(() => proposeSkillCorrection({ baseDigest: "missing" })).toThrow();
  });
});
