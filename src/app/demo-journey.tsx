"use client";

import { useRef, useState } from "react";
import { z } from "zod";
import { digestSchema } from "../contracts/actions";
import { caseSchema, caseVersionSchema } from "../contracts/case";
import { austinProfile } from "../fixtures/austin";
import { newSyntheticProfile } from "../navigator/skills/patient-onboarding/conditions";
import { TrialBridgeApp, type GeographyScope, type TrialBridgeViewState } from "../ui";

const activitySchema = z.object({ stage: z.enum(["support", "assessment", "idle"]) }).strict();

type JourneyState = TrialBridgeViewState & {
  reviewVersion?: number;
  activityStage?: z.infer<typeof activitySchema>["stage"] | "discovering";
  pendingSiteId?: string | null;
};

const initialState: JourneyState = {
  caseId: null, version: 0, synthetic: true, profile: austinProfile,
  geographyScope: "US", radiusMiles: 50, sites: [], studyCount: 0,
  sitesPartial: false, nextCursor: null, selectedSiteId: null, comparedSiteIds: [], sortBy: "distance",
  findingsBySite: {}, supportResourcesBySite: {}, benefitsBySite: {}, travelBySite: {},
  scenarioPreview: null, proposals: [], timeline: [],
  providerModes: {
    registry: "unavailable", tavily: "unavailable", claude: "unavailable",
    outreach: "simulated", benefits: "simulated", travel: "simulated",
  },
  skillReplay: null, activityStage: "idle", pendingSiteId: null,
};

const reviewSchema = z.object({
  status: z.enum(["reviewed", "unavailable"]), digest: digestSchema,
  supported: z.array(z.string()), conflicts: z.array(z.string()), questions: z.array(z.string()),
});

const navigatorAnswerSchema = z.object({
  answer: z.string().min(1), sourceUrl: z.url().refine((url) => url.startsWith("https://")).optional(),
});

const regions = { US: "us", TX: "texas", REGIONAL: "regional", AUSTIN_RADIUS: "local" } as const;

async function send(path: string, method = "GET", body?: unknown, signal?: AbortSignal) {
  const response = await fetch(path, {
    method, signal,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) throw Object.assign(new Error("Demo request failed"), { status: response.status });
  return response.status === 204 ? undefined : response.json();
}

export function DemoJourney() {
  const [state, setState] = useState(initialState);
  const busy = useRef(false);
  const decisions = useRef(new Map<string, string>());

  async function run(operation: () => Promise<void>, message: string, reportFailure = false) {
    if (busy.current) {
      if (reportFailure) throw new Error("Wait for the current operation");
      return;
    }
    busy.current = true;
    setState((current) => ({ ...current, busy: true, error: null }));
    try {
      await operation();
    } catch (error) {
      const expired = error instanceof Error && "status" in error && error.status === 404;
      const changed = error instanceof Error && "status" in error && error.status === 409;
      setState((current) => ({
        ...current, error: expired ? "The sample is no longer available. Reset the demo to begin again." :
          changed ? "The sample changed. Review the current details and try again." : message,
      }));
      if (reportFailure) throw error;
    } finally {
      busy.current = false;
      setState((current) => ({ ...current, busy: false }));
    }
  }

  function merge(view: Partial<JourneyState>, clearCompare = false) {
    setState((current) => {
      const next = { ...current, ...view, comparedSiteIds: clearCompare ? [] : current.comparedSiteIds };
      const review = next.review;
      if (current.caseId !== next.caseId || current.selectedSiteId !== next.selectedSiteId ||
          current.version !== next.version || current.reviewVersion !== next.reviewVersion ||
          (review && !next.proposals.some((item) => item.digest === review.digest && item.status === "review"))) {
        next.review = undefined;
      }
      return next;
    });
  }

  function path(caseId = state.caseId) {
    if (!caseId) throw new Error("Open a sample profile first");
    return `/api/cases/${encodeURIComponent(caseId)}`;
  }

  async function refresh(base = path()) {
    merge(await send(`${base}/view`));
  }

  async function discover(base: string, scope: GeographyScope, radiusMiles: number | undefined, condition: string, cursor?: string) {
    merge({ activityStage: "discovering" });
    try {
      await send(`${base}/discover`, "POST", {
        condition, region: regions[scope], ...(scope === "AUSTIN_RADIUS" ? { radiusMiles } : {}), cursor,
      });
      merge(await send(`${base}/view`), cursor === undefined);
    } finally {
      merge({ activityStage: "idle" });
    }
  }

  function changeCase(operation: string, input: unknown) {
    return run(async () => {
      const view = await send(`${path()}/${operation}`, "POST", input);
      merge(view);
    }, "We couldn't update the sample. Please try again.");
  }

  const actions = {
    onOpenAustinExample: () => run(async () => {
      const created = await send("/api/cases/demo", "POST", { sampleId: "austin" });
      const { caseId } = caseVersionSchema.parse(created);
      const base = path(caseId);
      const demo = caseSchema.parse(await send(base));
      decisions.current.clear();
      merge({ ...initialState, busy: true, caseId, version: demo.version, profile: demo.profile }, true);
      await discover(base, "US", undefined, demo.profile.condition);
    }, "We couldn't open the example. Please try again."),
    onOpenCustomProfile: (input: Parameters<typeof newSyntheticProfile>[0]) => run(async () => {
      const radiusMiles = z.literal([25, 50, 100, 150, 250]).optional().parse(input.radiusMiles);
      const profile = newSyntheticProfile(input);
      let base: string | undefined;
      try {
        const { caseId, version } = caseVersionSchema.parse(await send("/api/cases/demo", "POST", { sampleId: "austin" }));
        base = path(caseId);
        const saved = caseSchema.parse(await send(`${base}/profile`, "POST", { baseVersion: version, profile }));
        if (saved.caseId !== caseId || saved.version !== version + 1) throw new Error("Profile confirmation changed");
        decisions.current.clear();
        merge({ ...initialState, busy: true, caseId, version: saved.version, profile: saved.profile }, true);
        await discover(base, radiusMiles === undefined ? "US" : "AUSTIN_RADIUS", radiusMiles, saved.profile.condition);
      } catch (error) {
        if (base) await send(base, "DELETE").catch(() => {});
        decisions.current.clear();
        setState(initialState);
        throw error;
      }
    }, "We couldn't open the sample profile. Check your choices and try again.", true),
    onResetDemo: () => run(async () => {
      if (state.caseId) {
        try {
          await send(path(), "DELETE");
        } catch (error) {
          if (!(error instanceof Error && "status" in error && error.status === 404)) throw error;
        }
      }
      decisions.current.clear();
      setState(initialState);
    }, "We couldn't reset the demo. Please try again."),
    onUpdateProfile: (patch: Partial<TrialBridgeViewState["profile"]>) => run(async () => {
      const profile = { ...state.profile, ...patch };
      const saved = caseSchema.parse(await send(`${path()}/profile`, "POST", { baseVersion: state.version, profile }).catch(async (error) => {
        if (error instanceof Error && "status" in error && error.status === 409) await refresh().catch(() => {});
        throw error;
      }));
      merge({ profile: saved.profile, version: saved.version, selectedSiteId: saved.selectedSiteId });
      if (saved.profile.condition !== state.profile.condition || saved.profile.origin !== state.profile.origin) {
        merge(await send(`${path()}/view`), true);
        await discover(path(), state.geographyScope, state.radiusMiles, saved.profile.condition);
      } else {
        await refresh();
      }
    }, "We couldn't save the sample profile. Please try again.", true),
    onChangeScope: (scope: GeographyScope, radiusMiles = state.radiusMiles) =>
      run(() => discover(path(), scope, radiusMiles, state.profile.condition), "We couldn't search this area. Please try again."),
    onLoadMoreSites: () => run(async () => {
      if (state.nextCursor) await discover(path(), state.geographyScope, state.radiusMiles, state.profile.condition, state.nextCursor);
    }, "We couldn't load more sites. Please try again."),
    onSelectSite: (siteId: string) => {
      void run(async () => {
        const base = path();
        const { caseId, version } = state;
        const poll = new AbortController();
        let timer: ReturnType<typeof setTimeout>;
        merge({ pendingSiteId: siteId, activityStage: "idle" });

        async function readActivity() {
          if (poll.signal.aborted) return;
          try {
            const { stage } = activitySchema.parse(await send(`${base}/activity`, "GET", undefined, poll.signal));
            setState((current) => !poll.signal.aborted && current.caseId === caseId &&
              current.version === version && current.pendingSiteId === siteId ? { ...current, activityStage: stage } : current);
          } catch {
            // A failed progress read leaves the selection request in charge of its result.
          } finally {
            if (!poll.signal.aborted) timer = setTimeout(readActivity, 250);
          }
        }

        timer = setTimeout(readActivity, 250);
        try {
          merge(await send(`${base}/selection`, "POST", { siteId }));
        } finally {
          poll.abort();
          clearTimeout(timer);
          merge({ pendingSiteId: null, activityStage: "idle" });
        }
      }, "We couldn't load this site. Please try again.");
    },
    onToggleCompareSite: (siteId: string) => setState((current) => {
      const ids = current.comparedSiteIds;
      return { ...current, comparedSiteIds: ids.includes(siteId) ? ids.filter((id) => id !== siteId) : [...ids, siteId].slice(0, 3) };
    }),
    onChangeSort: (sortBy: TrialBridgeViewState["sortBy"]) => merge({ sortBy }),
    onPreviewScenario: (edit: Parameters<import("../ui").TrialBridgeActions["onPreviewScenario"]>[0]) => run(async () => {
      const selectedSiteIds = state.selectedSiteId ? [state.selectedSiteId] : [];
      const result = await send(`${path()}/scenarios`, "POST", { baseVersion: state.version, selectedSiteIds, edit });
      await refresh();
      if (result.status === "field_review") merge({ scenarioPreview: {
        changedFields: [], beforeCents: 0, afterCents: 0, affectedVisits: [], missingFacts: [],
        clinicalReviewRequired: true, answer: "Review clinical changes in the sample profile before saving.",
      } });
    }, "We couldn't preview that change. Check the visit and budget, then try again."),
    onSaveScenario: () => changeCase("scenario-save", { baseVersion: state.version }),
    onUndoScenario: () => changeCase("scenario-undo", { baseVersion: state.version }),
    onCreateProposal: (kind: TrialBridgeViewState["proposals"][number]["kind"], siteId: string, stayId?: string) =>
      run(async () => {
        merge({ review: undefined });
        await send(`${path()}/draft`, "POST", { kind: kind === "insurer" ? "payer" : kind, siteId, stayId });
        await refresh();
      }, "We couldn't make a simulated draft for this selection.", true),
    onFindLodging: (siteId: string) => run(async () => {
      merge(await send(`${path()}/lodging`, "POST", { siteId }));
    }, "We couldn't load lodging for this site. Please try again.", true),
    onReview: (proposalId: string) => run(async () => {
      const { caseId, selectedSiteId: siteId, reviewVersion } = state;
      const proposal = state.proposals.find(({ id, status }) => id === proposalId && status === "review");
      if (!caseId || !siteId || !proposal) throw new Error("Open a current draft");
      if (proposal.kind === "oncologist") throw new Error("Doctor drafts are copy only");
      merge({ review: undefined });
      const result = reviewSchema.parse(await send("/api/review", "POST", { caseId, proposalId, siteId, digest: proposal.digest }));
      if (result.digest !== proposal.digest) throw new Error("Review digest changed");
      setState((current) => {
        if (current.caseId !== caseId || current.selectedSiteId !== siteId || current.reviewVersion !== reviewVersion ||
            !current.proposals.some(({ id, digest, status }) => id === proposalId && digest === result.digest && status === "review")) {
          return current;
        }
        return { ...current, review: result };
      });
    }, "We couldn't review this draft. Refresh the case and try again.", true),
    onDecideProposal: (proposalId: string, decision: "approve" | "decline") => run(async () => {
      const proposal = state.proposals.find(({ id }) => id === proposalId);
      if (!proposal?.caseVersion) throw new Error("Open a current draft");
      if (proposal.kind === "oncologist" && decision === "approve") throw new Error("Doctor drafts are copy only");
      const key = `${proposalId}/${decision}`;
      const idempotencyKey = decisions.current.get(key) ?? crypto.randomUUID();
      decisions.current.set(key, idempotencyKey);
      try {
        await send(`/api/proposals/${encodeURIComponent(proposalId)}/decisions`, "POST", {
          decision, expectedVersion: proposal.caseVersion, digest: proposal.digest, idempotencyKey,
        });
      } catch (error) {
        await refresh().catch(() => {});
        throw error;
      }
      await refresh();
    }, "We couldn't record the simulated decision. Please try again.", true),
    onRetryProvider: (provider: keyof TrialBridgeViewState["providerModes"]) => {
      if (provider === "registry") {
        return run(() => discover(path(), state.geographyScope, state.radiusMiles, state.profile.condition), "Registry retry failed.");
      }
      if (provider === "claude" || provider === "tavily") return changeCase("retry", { provider });
    },
    onAskNavigator: async (topic: "trial" | "care" | "travel") => {
      let result: z.infer<typeof navigatorAnswerSchema> | undefined;
      await run(async () => {
        result = navigatorAnswerSchema.parse(await send(`${path()}/navigator`, "POST", { topic }));
        await refresh();
      }, "We couldn't answer from the selected site evidence. Please try again.", true);
      if (!result) throw new Error("The Navigator response is unavailable");
      return result;
    },
    onRunSkillReplay: () => {
      void run(async () => {
        const skillReplay = await send(`${path()}/replay`, "POST", {});
        await refresh();
        merge({ skillReplay });
      }, "We couldn't run the synthetic comparison. Please try again.");
    },
  };

  return <TrialBridgeApp state={state} actions={actions} />;
}
