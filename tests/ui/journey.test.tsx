import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Criteria } from "../../src/ui/SiteDetailTabs.tsx";
import { CustomProfileStart, ProfileSetup } from "../../src/ui/ProfileSetup.tsx";
import {
  oncologyConditions,
  originOptions,
} from "../../src/navigator/skills/patient-onboarding/conditions.ts";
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
  onOpenCustomProfile: unexpectedAction,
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
    expect(page).toContain("What can I help you find?");
    expect(page).toContain("Enter details instead");
    expect(page).toContain("Dictate your question");
    expect(page).toContain("Use Claude for this conversation");
    expect(page).not.toContain('checked=""');
    expect(render(createAustinDemoViewState())).toContain("My details");
    expect(page).not.toContain("Age in years");
    expect(page).not.toContain('value="' + state.profile.condition + '"');
    expect(page).not.toContain(state.sites[0].facility);
  });

  it("offers a blank diagnosis, a fictional age and an approved origin before custom search", () => {
    const form = renderToStaticMarkup(
      <CustomProfileStart onBack={unexpectedAction} onSearch={unexpectedAction} />,
    );
    expect(form).toContain("Choose a cancer type");
    expect(form).toContain("Age in years");
    expect(form).toContain("Starting location");
    expect(form).toContain("Choose a starting city");
    expect(form).toContain("How far could you travel?");
    expect(form).toContain("Use a ZIP code");
    expect(form).toContain("Search for trials");
    expect(form).not.toContain("paclitaxel");
    expect(form).not.toContain("most recent scan");
    const state = createAustinDemoViewState();
    const editor = renderToStaticMarkup(
      <ProfileSetup state={state} actions={actions} onClose={unexpectedAction} />,
    );
    expect(form).toContain("What stage were you told?");
    expect(editor).toContain(state.profile.condition);
    for (const diagnosis of oncologyConditions) expect(form).toContain(diagnosis);
    for (const choice of originOptions) {
      expect(form).toContain(choice);
      expect(editor).toContain(choice);
    }
  });

  it("keeps provider diagnostics and retries out of patient views", () => {
    const state = createAustinDemoViewState();
    state.providerModes = {
      registry: "live",
      tavily: "unavailable",
      claude: "unavailable",
      travel: "unavailable",
      benefits: "unavailable",
      outreach: "unavailable",
    };
    state.profile.stage = "Stage III";
    const page = render(state);
    expect(page).toContain("Stage III");
    expect(page).toContain("TrialBridge home");
    expect(page).not.toContain("Synthetic demo");
    expect(page).not.toContain("Unavailable");
    expect(page).not.toContain("Retry");
    state.selectedSiteId = state.sites[0].id;
    expect(render(state)).not.toContain("Provider modes");
    expect(render(state)).not.toContain("Retry");
    expect(render(state)).toContain("Demo only. Nothing is sent or booked.");
  });

  it("shows study evidence and offers a separate copy of the doctor draft", () => {
    const state = createAustinDemoViewState();
    const site = state.sites[0];
    state.selectedSiteId = site.id;
    state.profile.stage = "Stage III";
    state.profile.condition = "Melanoma";
    site.title = "A trial for metastatic melanoma";
    site.briefSummary = "The team compares two visit schedules.";
    site.interventions = ["Sample intervention"];
    site.minimumAge = "72 Months";
    site.maximumAge = "65 Years";
    state.findingsBySite[site.id] = [
      {
        criterionId: "question",
        factRef: null,
        state: "unknown",
        explanation: "Scan date missing.",
        question: "When was your scan?",
        sourcePassage: "Recent scan required",
        evidenceIds: ["record"],
      },
    ];
    state.proposals = [
      {
        id: "request",
        kind: "oncologist",
        recipient: "Local care team simulator",
        disclosures: [],
        status: "review",
        mode: "simulated",
        digest: "a".repeat(64),
        expiry: "2099-01-01T00:00:00Z",
        payloadPreview: "Can we discuss this study?",
      },
    ];
    const page = render(state);
    for (const item of [
      "What this study is testing",
      site.briefSummary,
      site.interventions[0],
      site.minimumAge,
      site.maximumAge,
      "Why it came up",
      "Given my Stage III melanoma and treatment history, is it worth asking the study team about screening?",
      "Copy question",
      "When was your scan?",
      "Email your doctor",
      "Editable copy",
      "Copy draft",
    ])
      expect(page).toContain(item);
    expect(page.split(state.proposals[0].payloadPreview)).toHaveLength(2);
    expect(page).toContain("Doctor draft");
    for (const hidden of [
      "Local care team simulator",
      "Attachments",
      "Details shared",
      "Review before confirming",
      "Expires",
    ])
      expect(page).not.toContain(hidden);
    expect(page).not.toContain("mailto:");
  });
  it("labels the local search using the active starting city", () => {
    const state = createAustinDemoViewState();
    const origin = originOptions.find((value) => value !== state.profile.origin);
    if (!origin) throw Error("A second sample origin is required.");
    state.profile.origin = origin;
    state.profile.preferences.budgetPerTripCents = 0;
    const page = render(state);
    expect(page).toContain(origin.split(",")[0] + " area");
    expect(page).not.toContain("Austin area");
    expect(page).not.toContain(">Texas<");
    expect(page).not.toContain(">Regional<");
    expect(page).toContain("Trip budget not set");
  });

  it("distinguishes reported absence of allergies from an unanswered question", () => {
    const state = createAustinDemoViewState();
    state.selectedSiteId = state.sites[0].id;
    expect(render(state)).toContain("Allergies unknown");
    state.profile.preferences.foodAllergies = [];
    expect(render(state)).toContain("Allergies none reported");
  });

  it("shows public study links and modes without exposing internal provider traces", () => {
    const state = createAustinDemoViewState();
    const site = state.sites[0];
    site.id = "registry-site-714fdd95";
    site.sourceUrl = "https://clinicaltrials.gov/study/" + site.nctId;
    site.mode = "live";
    state.selectedSiteId = site.id;
    const evidenceId = "registry-" + site.nctId;
    const digest = "da".repeat(32);
    state.timeline = [
      {
        id: "event-1",
        kind: "skill",
        at: "2026-12-12T16:00:00Z",
        reason: `trial-discovery@1.0.0 · synthetic · live · ${site.id} · ${evidenceId}`,
      },
    ];
    state.supportResourcesBySite[site.id] = [
      {
        siteId: site.id,
        evidenceIds: [evidenceId],
        mode: "live",
        title: "Patient navigation",
        claim: "The center offers navigation.",
        excerpt: "Find a patient navigator.",
        url: "https://example.org/support",
        retrievedAt: "2026-12-12T16:00:00Z",
      },
    ];
    state.proposals = [
      {
        id: "internal-request",
        kind: "coordinator",
        recipient: "Site coordinator",
        status: "review",
        mode: "simulated",
        digest,
        disclosures: [],
        payloadPreview: "Are visits available?",
        expiry: "2099-01-01T00:00:00Z",
      },
    ];
    state.unresolved = ["internal-request: Review the simulated proposal."];
    state.skillReplay = compareSkillReplay(proposeSkillCorrection({ baseDigest: digest }));
    const page = render(state);
    for (const hidden of ["trial-discovery@1.0.0", site.id, evidenceId, digest, "internal-request"])
      expect(page).not.toContain(hidden);
    for (const visible of [
      "Trial site search",
      site.nctId,
      site.sourceUrl,
      "https://example.org/support",
      "Live",
      "Review the simulated proposal.",
    ])
      expect(page).toContain(visible);
  });
  it("groups repeated guidance and keeps long excerpts behind the cited source", () => {
    const page = renderToStaticMarkup(
      <Criteria
        findings={Array.from({ length: 12 }, (_, i) => ({
          criterionId: String(i),
          factRef: null,
          state: "needs_review" as const,
          explanation: "Check the study requirements.",
          question: "What records are needed?",
          sourcePassage: "Rule " + i,
          evidenceIds: ["record"],
        }))}
      />,
    );
    expect(page.split("What records are needed?")).toHaveLength(2);
    expect(page).toContain("Rule 11");
    expect(page).toContain("12 study criteria");
    const state = createAustinDemoViewState();
    const site = state.sites[0];
    state.selectedSiteId = site.id;
    state.supportResourcesBySite[site.id] = [
      {
        url: "https://example.org/support",
        title: "Service",
        excerpt: "#### [Assistance](https://example.org) " + "Ask about transport. ".repeat(24),
        retrievedAt: "2026-12-01",
        mode: "live",
      },
    ];
    state.travelBySite[site.id] = {
      upfrontCents: 0,
      partial: true,
      pendingAidCents: 0,
      accessibilityVerified: false,
      budgetFit: "undetermined",
    };
    const listing = render(state);
    expect(listing).toContain("Read the full excerpt");
    expect(listing).toContain("https://example.org/support");
    expect(listing).not.toContain("####");
    expect(listing).not.toContain("[Assistance]");
    expect(listing).not.toContain("At least $0.00");
  });
  it("keeps list-only sites, independent site status and partial counts", () => {
    const state = createAustinDemoViewState();
    state.sites[1].coordinates = null;
    state.sites[1].title = "Sample trial of two care schedules";
    state.sites[1].travelMinutes = null;
    const list = render(state);
    expect(list).toContain(state.sites[1].title);
    expect(list).not.toContain("Unknown travel");
    expect(list).not.toContain("Estimated cost · Unknown");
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
      "Show map",
    ]) {
      expect(page).toContain(text);
    }
    expect(page).not.toContain("Select Sample Research Center");
    for (const choice of ["Why this trial?", "What should I ask the coordinator?", "Can I get travel help?"])
      expect(page).toContain(choice);
  });

  it("limits the first page to six results and preserves the total count", () => {
    const state = createAustinDemoViewState();
    state.sites = Array.from({ length: 101 }, (_, i) => ({
      ...state.sites[0],
      id: String(i),
      facility: "Clinic " + i,
    }));
    const page = render(state);
    expect(page).toContain("1–6 of 101 sites");
    expect(page).toContain("Clinic 5");
    expect(page).not.toContain("Clinic 6");
    expect(page).toContain("Show more");
    expect(page).not.toContain('aria-label="Site map"');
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
    expect(page).toContain("Retry search");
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
