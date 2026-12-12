import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { createAustinDemoViewState } from "../../src/ui/fixtures.ts";
import {
  TrialBridgeApp,
  ScenarioChat,
  type TrialBridgeActions,
  type TrialBridgeViewState,
} from "../../src/ui/index.ts";
import { compareSkillReplay, proposeSkillCorrection } from "../../src/skills/propose.ts";

function unexpectedAction(): never {
  throw new Error("Rendering must not execute a patient action.");
}
const actions: TrialBridgeActions = {
  onOpenAustinExample: unexpectedAction,
  onResetDemo: unexpectedAction,
  onChangeScope: unexpectedAction,
  onLoadMoreSites: unexpectedAction,
  onUpdateProfile: unexpectedAction,
  onSelectSite: unexpectedAction,
  onToggleCompareSite: unexpectedAction,
  onChangeSort: unexpectedAction,
  onPreviewScenario: unexpectedAction,
  onSaveScenario: unexpectedAction,
  onUndoScenario: unexpectedAction,
  onCreateProposal: unexpectedAction,
  onReview: unexpectedAction,
  onFindLodging: unexpectedAction,
  onDecideProposal: unexpectedAction,
  onRetryProvider: unexpectedAction,
  onRunSkillReplay: unexpectedAction,
};
function render(state: TrialBridgeViewState) {
  return renderToStaticMarkup(<TrialBridgeApp actions={actions} state={state} />);
}

describe("controlled patient journey", () => {
  it("offers both starts without revealing case details after a reset", () => {
    const state = createAustinDemoViewState();
    state.caseId = null;
    const page = render(state);
    expect(page).toContain("Try an Austin example");
    expect(page).toContain("Build a sample profile");
    expect(page).toContain("Start my journey");
    expect(page).not.toContain(state.profile.condition);
    expect(page).not.toContain(state.sites[0].facility);
  });

  it("distinguishes reported absence of allergies from an unanswered question", () => {
    const state = createAustinDemoViewState();
    state.selectedSiteId = state.sites[0].id;
    expect(render(state)).toContain("Allergies unknown");
    state.profile.preferences.foodAllergies = [];
    expect(render(state)).toContain("Allergies none reported");
  });

  it("keeps list-only sites, independent site status and partial counts", () => {
    const state = createAustinDemoViewState();
    state.sites[1].coordinates = null;
    state.sitesPartial = true;
    state.nextCursor = "next";
    state.selectedSiteId = state.sites[1].id;
    const page = render(state);
    for (const text of [
      "Site · Unknown",
      "Study status Recruiting",
      "List only",
      "3 sites shown",
      "2 studies",
      "Partial results",
      "Load more",
      "Ask my doctor",
      "Ask the coordinator",
      "Site map",
    ]) {
      expect(page).toContain(text);
    }
    expect(page).not.toContain("Select Sample Research Center");
  });

  it("keeps over-budget sites and partial estimates discoverable when sorted", () => {
    const state = createAustinDemoViewState();
    const [first, second] = state.sites;
    state.comparedSiteIds = [first.id, second.id];
    state.sortBy = "estimated_cost";
    const quote = { pendingAidCents: 10000, accessibilityVerified: false };
    state.travelBySite[first.id] = { ...quote, upfrontCents: 72000, partial: false, budgetFit: "over" };
    state.travelBySite[second.id] = {
      ...quote,
      upfrontCents: 27000,
      partial: true,
      budgetFit: "undetermined",
    };
    const page = render(state);
    expect(page).toContain("At least $270.00");
    expect(page).toContain("$720.00");
    expect(page.indexOf(second.facility)).toBeLessThan(page.indexOf(first.facility));
    expect(page).toContain("Clinical evidence");
    expect(page).toContain("Practical fit");
  });

  it("does not substitute rehearsed sites for unavailable search or stale destination evidence", () => {
    const state = createAustinDemoViewState();
    const site = state.sites[0];
    state.selectedSiteId = site.id;
    const source = {
      url: "https://example.org/resource",
      title: "Support program",
      excerpt: "Service details",
      retrievedAt: "2026-12-01T00:00:00Z",
      mode: "live" as const,
    };
    state.supportResourcesBySite[site.id] = [
      { ...source, siteId: state.sites[1].id },
      { ...source, stale: true },
    ];
    expect(render(state)).not.toContain(source.excerpt);
    state.supportResourcesBySite[site.id] = [{ ...source, siteId: site.id }];
    expect(render(state)).toContain(source.excerpt);
    state.sites = [];
    state.studyCount = 0;
    state.providerModes.registry = "unavailable";
    const page = render(state);
    expect(page).toContain("Retry ClinicalTrials.gov");
    expect(page).not.toContain("Show map");
    expect(page).not.toContain("Hide map");
    expect(page).not.toContain(site.facility);
    expect(page).not.toContain(source.excerpt);
  });

  it("keeps patient confirmation separate from a draft, replay and stale evidence review", () => {
    const state = createAustinDemoViewState();
    const digest = "a".repeat(64);
    state.proposals = [
      {
        id: "review",
        kind: "coordinator",
        recipient: "Site team",
        disclosures: ["Synthetic case"],
        status: "review",
        mode: "simulated",
        digest,
        expiry: "2099-01-01T00:00:00Z",
        payloadPreview: "Can you confirm the next visit?",
      },
    ];
    state.review = {
      status: "reviewed",
      digest: "b".repeat(64),
      questions: [],
      conflicts: [],
      supported: ["Unrelated evidence"],
    };
    state.skillReplay = compareSkillReplay(proposeSkillCorrection({ baseDigest: digest }));
    const page = render(state);
    expect(page).toContain("Review before confirming");
    expect(page).toContain("Decline");
    expect(page).not.toContain(">Approve<");
    expect(page).not.toContain("Unrelated evidence");
    expect(page).toContain("4/5 passed");
    expect(page).toContain("5/5 passed");
    state.proposals[0].status = "uncertain";
    expect(render(state)).toContain("Reconcile the result by reference");
    expect(render(state)).not.toContain("Review before confirming");
  });

  it("requires field review for clinical edits and keeps a partial scenario visible", () => {
    const state = createAustinDemoViewState();
    state.selectedSiteId = state.sites[1].id;
    state.scenarioPreview = {
      changedFields: ["Budget per visit"],
      beforeCents: 49000,
      afterCents: 41000,
      afterPartial: true,
      affectedVisits: ["Visit one"],
      missingFacts: ["Lodging"],
      clinicalReviewRequired: false,
    };
    function preview() {
      return renderToStaticMarkup(<ScenarioChat state={state} actions={actions} />);
    }
    expect(preview()).toContain("At least $410.00");
    expect(preview()).toContain("Save preferences");
    state.scenarioPreview.clinicalReviewRequired = true;
    expect(preview()).toContain("Review profile fields");
    expect(preview()).not.toContain("$410.00");
    expect(preview()).not.toContain("Save preferences");
  });
});
