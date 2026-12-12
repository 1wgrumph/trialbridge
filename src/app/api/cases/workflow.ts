import { randomUUID } from "node:crypto";
import { z } from "zod";
import { actionReviewEvent } from "../../../../skills/action-review/manifest.ts";
import { actionReviewInputSchema, actionReviewResultSchema } from "../../../../skills/action-review/schema.ts";
import { inputSchema as travelInput, resultSchema as travelOutput } from "../../../../skills/travel-replan/schema.ts";
import {
  appendEvent, benefitSummary, createActionStore, createProposal, decide, getProposal, getTimeline,
  type ActionContext,
} from "../../../actions/index.ts";
import {
  actionKindSchema, decisionReceiptSchema, decisionRequestSchema, proposalRequestSchema, type Proposal, type Timeline,
} from "../../../contracts/actions.ts";
import { profileSchema, type DemoCase } from "../../../contracts/case.ts";
import { idSchema, versionSchema } from "../../../contracts/common.ts";
import { assessmentRequestSchema, scenarioRequestSchema } from "../../../contracts/reasoning.ts";
import { discoveryRequestSchema, resourcesRequestSchema, type Site } from "../../../contracts/research.ts";
import type { Scenario, TravelReplanResult } from "../../../contracts/travel.ts";
import { austinProfile } from "../../../fixtures/austin.ts";
import { publicCondition, publicOrigin, publicStage } from "../../../navigator/skills/patient-onboarding/conditions.ts";
import { planningQuotes, planningScenario } from "../../../navigator/skills/trip-planning/index.ts";
import { previewPatch } from "../../../reasoning/index.ts";
import type { NavigatorRole } from "../../../reasoning/navigator.ts";
import { compareSkillReplay, proposeSkillCorrection } from "../../../skills/propose.ts";
import { priceTrip, replanTrip } from "../../../travel/index.ts";
import type { ScenarioPreview, TrialBridgeViewState } from "../../../ui/types.ts";
import { findLodging, selectStay, type LodgingContext, type LodgingResult, type Stay } from "../assistance/index.ts";
import { criterionSchema } from "../review/provider.ts";
import { bindReviewContext, type ReviewContext } from "../review/route.ts";
import type { getSession } from "./session.ts";
import { skillForEvent } from "../skills.ts";
import { dateScenario, sampleQuotes, simulatedBenefit } from "./fixtures.ts";
import {
  clearRegistry, invalidateResearch, liveEvidence, newResearch, researchSite, researchSupport, reviewWorkers,
  runResearchJobs, searchRegistry, searchSupport, viewSites, viewSupport,
  type RecordSkill,
} from "./research.ts";

type Preview = { baseVersion: number; result: TravelReplanResult; display: ScenarioPreview };
type Trip = {
  scenario: Scenario;
  preview?: Preview;
  prior?: { caseVersion: number; scenario: Scenario; profile: DemoCase["profile"] };
};
type ProposalLink = { siteId: string; proposal: Proposal; visitIds: string[]; stayId?: string; invalidated: boolean; retired?: boolean };

export function newWorkflow({ faults = [] }: { faults?: readonly "timeout"[] } = {}) {
  return {
    research: newResearch(), trips: new Map<string, Trip>(), actions: createActionStore({ faults }),
    links: new Map<string, ProposalLink>(), skillEvents: [] as Timeline["events"],
    reviewVersion: 1,
    reviewBound: false,
    lodging: undefined as LodgingResult | undefined,
    selectedStayId: undefined as string | undefined,
    busy: false,
  };
}

export type Workflow = ReturnType<typeof newWorkflow>;
type ActiveCase = NonNullable<ReturnType<typeof getSession>>;

function refuse(status: 404 | 409 | 422) {
  return Object.assign(new Error("Case operation refused"), { status });
}

function ownedSite(workflow: Workflow, id: string) {
  const lookup = researchSite(workflow.research, id);
  if (!lookup) throw refuse(422);
  return lookup;
}

function tripFor(workflow: Workflow, demo: DemoCase, site: Site): Trip {
  let trip = workflow.trips.get(site.id);
  if (!trip) {
    const { budgetPerTripCents, caregiver } = demo.profile.preferences;
    const isLive = researchSite(workflow.research, site.id)?.source.mode === "live";
    trip = { scenario: isLive ? planningScenario(site, demo.version, budgetPerTripCents, caregiver) :
      dateScenario(site, demo.version, budgetPerTripCents) };
    workflow.trips.set(site.id, trip);
  }
  return trip;
}

function lodgingContext(demo: DemoCase, site: Site, trip: Trip): LodgingContext {
  const date = trip.scenario.visits[0]?.date;
  const shift = (days: number) => new Date(Date.parse(date) + days * 86_400_000).toISOString().slice(0, 10);
  return {
    caseId: demo.caseId, caseVersion: demo.version, scenarioVersion: trip.scenario.version, site,
    dates: date ? { checkIn: shift(-1), checkOut: shift(1) } : null,
  };
}

function actionContext(workflow: Workflow, demo: DemoCase, link?: ProposalLink): ActionContext {
  // An unaffected draft continues to use exactly its reviewed versions.
  const reviewed = link && !link.invalidated ? link.proposal : undefined;
  const activeSite = demo.selectedSiteId && researchSite(workflow.research, demo.selectedSiteId);
  const site = activeSite && !link?.invalidated ? activeSite.site : undefined;
  const trip = demo.selectedSiteId ? workflow.trips.get(demo.selectedSiteId) : undefined;
  let stay: Stay | undefined;
  if (site && trip && link?.stayId && workflow.lodging && workflow.selectedStayId === link.stayId) {
    try {
      stay = selectStay(workflow.lodging, link.stayId, lodgingContext(demo, site, trip));
    } catch {
      // S5 sees a missing stay and refuses a stale sourced proposal before execution.
    }
  }
  return {
    session: demo.caseId, caseId: demo.caseId, profile: demo.profile, now: new Date().toISOString(),
    caseVersion: stay?.caseVersion ?? reviewed?.caseVersion ?? demo.version,
    scenarioVersion: stay?.scenarioVersion ?? reviewed?.scenarioVersion ?? trip?.scenario.version ?? demo.version,
    site, stay, studyTitle: site && activeSite ? activeSite.study.title : undefined,
  };
}

function reviewContext(workflow: Workflow, demo: DemoCase, proposalId: string): ReviewContext | undefined {
  const link = workflow.links.get(proposalId);
  const siteId = demo.selectedSiteId;
  if (workflow.busy || !link || link.invalidated ||
      link.proposal.kind === "oncologist" || siteId === null || siteId !== link.siteId) return;
  const proposal = getProposal(workflow.actions, actionContext(workflow, demo, link), proposalId);
  if (proposal?.state !== "review") return;
  const assessment = workflow.research.criteria.get(siteId);
  const criteria = assessment?.views.flatMap((finding) => {
    const evidence = assessment.evidence.find(({ id, sourceType, excerpt }) =>
      (sourceType === "registry" || sourceType === "fixture") && finding.evidenceIds.includes(id) &&
      finding.sourcePassage && excerpt.includes(finding.sourcePassage));
    if (!evidence) return [];
    const parsed = criterionSchema.safeParse({ id: finding.criterionId, evidenceId: evidence.id, excerpt: finding.sourcePassage });
    return parsed.success ? [parsed.data] : [];
  }).slice(0, 12) ?? [];
  return { proposalId, digest: proposal.digest, siteId, profileVersion: demo.profileVersion,
    evidenceVersion: workflow.reviewVersion, criteria, workers: reviewWorkers(workflow.research) };
}

function workflowFor(session: ActiveCase) {
  session.workflow ??= newWorkflow();
  const workflow = session.workflow;
  if (!workflow.reviewBound) {
    bindReviewContext(session, (proposalId) => reviewContext(workflow, session.case, proposalId));
    session.release = () => {
      invalidateResearch(workflow.research);
      bindReviewContext(session, undefined);
    };
    workflow.reviewBound = true;
  }
  return workflow;
}

function clearLodging(workflow: Workflow) {
  workflow.lodging = undefined;
  workflow.selectedStayId = undefined;
}

function readTimeline(workflow: Workflow, demo: DemoCase): Timeline {
  const action = getTimeline(workflow.actions, actionContext(workflow, demo));
  const actionUnresolved = action.unresolved.filter((reason) => !reason.endsWith("Review the simulated proposal.") &&
    !workflow.links.get(reason.split(":", 1)[0])?.retired);
  for (const [id, link] of workflow.links) {
    if (!link.retired && link.proposal.kind !== "oncologist" &&
        getProposal(workflow.actions, actionContext(workflow, demo, link), id)?.state === "review") {
      actionUnresolved.push(`${id}: Review the simulated proposal.`);
    }
  }
  return {
    ...action, unresolved: actionUnresolved,
    events: [...workflow.skillEvents, ...action.events.filter(({ proposalId }) =>
      !proposalId || !workflow.links.get(proposalId)?.retired)].sort((left, right) => left.at.localeCompare(right.at)),
  };
}

function recordSkill(workflow: Workflow): RecordSkill {
  return (skill, decision, sources = []) => {
    if (workflow.skillEvents.length >= 100) workflow.skillEvents.shift();
    workflow.skillEvents.push({
      id: randomUUID(), at: new Date().toISOString(), kind: "skill", proposalId: null,
      reason: [`${skill.id}@${skill.version}`, "synthetic", decision, ...(sources.length ? [`${sources.length} sources`] : [])].join(" · "),
    });
  };
}

function selectSite(workflow: Workflow, demo: DemoCase, id: string) {
  const lookup = ownedSite(workflow, id);
  if (!workflow.research.details.has(id) && workflow.research.details.size >= 3) throw refuse(422);
  workflow.research.details.add(id);
  if (demo.selectedSiteId !== id) {
    if (demo.selectedSiteId) {
      const previous = workflow.trips.get(demo.selectedSiteId);
      if (previous) previous.preview = undefined;
      invalidate(workflow, [...workflow.links].flatMap(([id, link]) =>
        link.siteId === demo.selectedSiteId &&
        (link.stayId || link.proposal.kind === "coordinator" || link.proposal.kind === "oncologist") ? [id] : []));
    }
    clearLodging(workflow);
    invalidateResearch(workflow.research);
    workflow.reviewVersion++;
  }
  demo.selectedSiteId = id;
  demo.scenarioId = tripFor(workflow, demo, lookup.site).scenario.id;
  return lookup;
}

function invalidate(workflow: Workflow, ids: readonly string[]) {
  for (const id of ids) {
    const link = workflow.links.get(id);
    if (link) link.invalidated = true;
  }
}

function quoteFor(workflow: Workflow, demo: DemoCase, site: Site, scenario: Scenario) {
  const accessible = demo.profile.preferences.accessibleRoomRequested;
  return researchSite(workflow.research, site.id)?.source.mode === "live"
    ? planningQuotes(scenario, accessible)
    : sampleQuotes(scenario, site, workflow.research.mode === "snapshot", accessible);
}

function scenarioPreview(workflow: Workflow, demo: DemoCase, input: unknown) {
  const request = scenarioRequestSchema.parse(input);
  const siteId = demo.selectedSiteId;
  if (!siteId) throw refuse(422);
  const { site } = ownedSite(workflow, siteId);
  const trip = tripFor(workflow, demo, site);
  const preview = previewPatch(request, { case: demo, scenario: trip.scenario });
  if (preview.status === 409 || preview.status === 422) throw refuse(preview.status);
  if (preview.status !== "preview") {
    trip.preview = undefined;
    return { status: "field_review" };
  }
  const skill = skillForEvent("constraints-edited");
  const quote = (scenario: Scenario) => quoteFor(workflow, demo, site, scenario);
  const proposals = [...workflow.links.values()].flatMap((link) => {
    const current = getProposal(workflow.actions, actionContext(workflow, demo, link), link.proposal.id);
    return current ? [{ ...current, visitIds: link.visitIds }] : [];
  });
  const result = travelOutput.parse(replanTrip(
    travelInput.parse({ scenario: trip.scenario, patch: preview.scenario.patch, quotes: quote(trip.scenario) }),
    { quote, proposals },
  ));
  const display = {
    changedFields: preview.changedFields,
    beforeCents: result.before.upfrontCents, afterCents: result.after.upfrontCents,
    beforePartial: result.before.completeness === "lower_bound", afterPartial: result.after.completeness === "lower_bound",
    affectedVisits: result.changedVisitIds, missingFacts: result.after.missingItems, clinicalReviewRequired: false,
    staleProposalIds: result.staleProposalIds, remainingConstraints: result.after.remainingConstraints,
    visits: result.scenario.visits, budgetCents: result.scenario.budget.amountCents || undefined,
  };
  trip.preview = { baseVersion: demo.version, result, display };
  recordSkill(workflow)(skill, "preview");
  return result;
}

const benefits = benefitSummary(simulatedBenefit, [{ service: "Research-only test", cents: 0, payer: "sponsor" }]);

const scope = { us: "US", texas: "TX", regional: "REGIONAL", local: "AUSTIN_RADIUS" } as const;

function view(workflow: Workflow, demo: DemoCase) {
  const run = workflow.research;
  const id = demo.selectedSiteId;
  const lookup = id ? researchSite(run, id) : undefined;
  const trip = id ? workflow.trips.get(id) : undefined;
  const support = id ? run.support.get(id) : undefined;
  const criteria = id ? run.criteria.get(id) : undefined;
  const benefit = benefits.sections;
  const timeline = readTimeline(workflow, demo);
  const proposals: TrialBridgeViewState["proposals"] = [...workflow.links.values()].flatMap((link) => {
    if (link.retired) return [];
    const current = getProposal(workflow.actions, actionContext(workflow, demo, link), link.proposal.id);
    return current ? [{
      id: current.id, kind: current.kind === "payer" ? "insurer" : current.kind,
      status: current.state, recipient: current.recipient, mode: current.mode,
      disclosures: current.disclosures, payloadPreview: `${current.payload.subject}\n\n${current.payload.body}`,
      digest: current.digest, expiry: current.expiresAt, costCents: current.costCents, conditions: current.conditions,
      caseVersion: current.caseVersion, scenarioVersion: current.scenarioVersion,
      reference: current.state === "confirmed" ? `sim-${current.id}` : undefined,
      reply: timeline.events.find((event) => event.proposalId === current.id && event.kind === "reply")?.reason,
      questions: timeline.unresolved.filter((reason) => reason.startsWith(`${current.id}: `)).map((reason) => reason.slice(current.id.length + 2)),
    }] : [];
  });

  const travelBySite: TrialBridgeViewState["travelBySite"] = {};
  if (id && lookup && trip) {
    const quotes = quoteFor(workflow, demo, lookup.site, trip.scenario);
    const total = priceTrip({ scenario: trip.scenario, quotes });
    travelBySite[id] = {
      ...total, partial: total.completeness === "lower_bound", budgetFit: trip.scenario.budget.amountCents ? total.budgetStatus : "undetermined",
      accessibilityVerified: false, budgetCents: trip.scenario.budget.amountCents || undefined,
      budgetPeriod: `${trip.scenario.budget.startDate} to ${trip.scenario.budget.endDate}`,
      lines: quotes.flatMap(({ lines }) => lines), visits: trip.scenario.visits,
      mode: quotes[0].mode, provider: quotes[0].provider, expiresAt: quotes[0].expiresAt,
      cancellationTerms: quotes[0].cancellationTerms,
    };
  }
  const supportNeedsClaim = support?.result.status === "ok" && support.result.mode === "live" &&
    support.result.evidence.length > 0;
  const claudeMode = supportNeedsClaim ? (support.claims.length ? "live" : "unavailable") :
    criteria?.mode ?? (run.liveRequested ? "unavailable" : "snapshot");
  const supportResourcesBySite = viewSupport(run);
  const lodging = workflow.lodging;
  if (id && lodging?.siteId === id) {
    const urls = new Set(lodging.options.map(({ source }) => source.url));
    supportResourcesBySite[id] = [
      ...(supportResourcesBySite[id] ?? []).filter(({ url }) => !urls.has(url)),
      ...lodging.options.map((option) => ({
        id: option.id, siteId: id, category: option.category, title: option.title,
        priceCents: option.priceCents, travelMinutes: option.travelMinutes, evidenceIds: option.evidenceIds,
        caregiver: option.caregiver === null ? undefined : option.caregiver ? "Allowed" : "Unavailable",
        accessibility: option.accessibility ?? undefined, cancellationTerms: option.cancellationTerms ?? undefined,
        availability: option.availability ?? undefined, ...option.source,
      })),
    ];
  }
  const care = run.jobs.get("care");
  const careQuestions = care?.role === "care" && care.status !== "stale" ? care.output.questions : [];
  const unresolved = [...timeline.unresolved, ...(criteria?.questions ?? []), ...(support?.questions ?? []), ...careQuestions];
  if (id && run.liveRequested && !run.tavilyBudget.remaining) {
    unresolved.push("Tavily reached this sample’s search limit. Reset the demo to begin a new run.");
  }
  return {
    caseId: demo.caseId, profile: demo.profile, version: demo.version, synthetic: true as const,
    geographyScope: scope[run.region], radiusMiles: run.radiusMiles, sites: viewSites(run, demo.profile.origin),
    studyCount: run.studies.size, sitesPartial: run.partial, nextCursor: run.nextCursor, selectedSiteId: id,
    findingsBySite: Object.fromEntries([...run.criteria].map(([siteId, assessment]) => [siteId, assessment.views])),
    supportResourcesBySite,
    benefitsBySite: id && run.mode === "snapshot" ? { [id]: {
      overallState: benefits.state, observedAt: benefit.benefits.observedAt, source: "Sample payer and sponsor evidence",
      benefitInfo: ["Sample plan active.", ...benefit.benefits.unknown],
      trialQuestions: benefit.trialQuestions.unknown,
      sponsorObligations: benefit.sponsor.lines.map(({ service }) => `${service} · $0 patient share`),
      outstandingAuthorization: benefit.authorization.unknown, patientShareCents: benefit.benefits.patientShareCents,
    } } : {},
    travelBySite, canUndo: trip?.prior?.caseVersion === demo.version, scenarioPreview: trip?.preview?.display ?? null,
    proposals, timeline: timeline.events.map((item) => ({ ...item, mode: item.kind === "skill" ? undefined : "simulated" as const })),
    providerModes: {
      registry: run.mode, tavily: support?.result.mode ?? (run.liveRequested ? "unavailable" : "snapshot"),
      claude: claudeMode,
      outreach: "simulated", benefits: run.liveRequested ? "unavailable" : "simulated",
      travel: run.liveRequested ? "unavailable" : "simulated",
    },
    unresolved, reviewVersion: workflow.reviewVersion,
  } satisfies Omit<TrialBridgeViewState, "comparedSiteIds" | "sortBy" | "skillReplay"> & { reviewVersion: number };
}

const caseDecisionSchema = z.object({ proposalId: idSchema, decision: decisionRequestSchema }).strict();

export function decideCaseProposal(session: ActiveCase, input: unknown) {
  const { proposalId, decision } = caseDecisionSchema.parse(input);
  return decideProposal(session, proposalId, decision);
}

export function decideProposal(session: ActiveCase, id: string, input: unknown) {
  const workflow = session.workflow;
  const link = workflow?.links.get(id);
  if (!workflow || !link) throw refuse(404);
  if (workflow.busy) throw refuse(409);
  const request = decisionRequestSchema.parse(input);
  const { case: demo } = session;
  const context = actionContext(workflow, demo, link);
  skillForEvent("inquiry-requested");
  const result = decide(workflow.actions, context, id, request);
  if (result.status === 200 && result.receipt.state === "confirmed" && demo.permissions.localSimulation &&
      !workflow.research.liveRequested) {
    appendEvent(workflow.actions, context, { kind: "reply", proposalId: id, body: "Synthetic simulator reply." });
  }
  return result.status === 200 ? { ...result, receipt: decisionReceiptSchema.parse(result.receipt) } : result;
}

export function readWorkflow(session: ActiveCase, operation: string) {
  const workflow = workflowFor(session);
  switch (operation) {
    case "view": return view(workflow, session.case);
    case "activity": return {
      stage: workflow.research.activeSupportRequests > 0 ? "support" : workflow.research.assessmentPending ? "assessment" : "idle",
    };
    case "timeline": return readTimeline(workflow, session.case);
    case "proof": return liveEvidence(workflow.research, session.case.selectedSiteId);
    default: throw refuse(404);
  }
}

const versionInput = z.object({ baseVersion: versionSchema }).strict();
const siteInput = z.object({ siteId: idSchema }).strict();
const discoveryInput = discoveryRequestSchema.extend({ radiusMiles: z.literal([25, 50, 100, 150, 250]).optional() }).strip();

export async function mutateWorkflow(
  session: ActiveCase, operation: string, input: unknown, stillOwned: () => boolean,
) {
  const workflow = workflowFor(session);
  const { case: demo } = session;
  const run = workflow.research;
  const record = recordSkill(workflow);
  const runJobs = async (lookup: NonNullable<ReturnType<typeof researchSite>>, roles: readonly NavigatorRole[]) => {
    const trip = tripFor(workflow, demo, lookup.site);
    const { version } = trip.scenario;
    const { profileVersion } = demo;
    const prior = JSON.stringify(reviewWorkers(run));
    await runResearchJobs(run, demo, lookup, version, roles, record, () => stillOwned() &&
      demo.selectedSiteId === lookup.site.id && demo.profileVersion === profileVersion && trip.scenario.version === version);
    if (prior !== JSON.stringify(reviewWorkers(run))) workflow.reviewVersion++;
  };
  if (workflow.busy) throw refuse(409);
  workflow.busy = true;
  try {
    switch (operation) {
      case "discover": {
        // Mode hints from the browser cannot select server configuration.
        const request = discoveryInput.parse(input);
        const term = publicCondition(request.condition);
        if (!term || term !== publicCondition(demo.profile.condition) || !publicOrigin(demo.profile.origin)) throw refuse(422);
        if (request.cursor === undefined) {
          clearLodging(workflow);
          invalidateResearch(run);
          invalidate(workflow, [...workflow.links].flatMap(([id, link]) =>
            link.stayId || link.proposal.kind === "coordinator" || link.proposal.kind === "oncologist" ? [id] : []));
          for (const key of run.supportSearches.keys()) if (key.startsWith('["navigation",')) run.supportSearches.delete(key);
          demo.selectedSiteId = null;
          demo.scenarioId = null;
          run.runId = randomUUID();
          run.support.clear();
          run.criteria.clear();
          run.details.clear();
          for (const trip of workflow.trips.values()) trip.preview = undefined;
        }
        const result = await searchRegistry(run, request, demo.profile, record);
        workflow.reviewVersion++;
        return result;
      }
      case "profile": {
        const data = z.object({ baseVersion: versionSchema, profile: profileSchema }).strict().parse(input);
        if (data.baseVersion !== demo.version) throw refuse(409);
        const condition = publicCondition(data.profile.condition);
        const publicCity = publicOrigin(data.profile.origin);
        if (!condition || !publicCity || data.profile.ageYears < 1 || data.profile.ageYears > 120) throw refuse(422);
        const origin = publicCity.label;
        const customBootstrap = demo.profile.id === austinProfile.id && data.profile.id === "custom-demo";
        const scopeChanged = demo.profile.condition !== condition || demo.profile.origin !== origin || customBootstrap;
        const profileId = demo.profile.id === austinProfile.id && scopeChanged ? `synthetic-${randomUUID()}` : demo.profile.id;
        demo.profile = {
          ...data.profile, condition, origin, stage: publicStage(data.profile.stage) ?? "",
          id: profileId, synthetic: true, visitConfirmed: false,
        };
        demo.version++;
        demo.profileVersion++;
        clearLodging(workflow);
        workflow.reviewVersion++;
        demo.scenarioId = null;
        demo.selectedSiteId = null;
        workflow.trips.clear();
        invalidate(workflow, [...workflow.links.keys()]);
        run.criteria.clear();
        invalidateResearch(run);
        if (scopeChanged) {
          clearRegistry(run);
          run.details.clear();
          run.support.clear();
          run.supportSearches.clear();
          workflow.skillEvents.length = 0;
          for (const link of workflow.links.values()) link.retired = true;
        }
        return demo;
      }
      case "selection": {
        const lookup = selectSite(workflow, demo, siteInput.parse(input).siteId);
        const collectTravel = async () => {
          if (!run.support.has(lookup.site.id)) await researchSupport(run, demo.caseId, lookup, record, stillOwned);
          if (!stillOwned()) throw refuse(404);
          if (!run.jobs.has("travel")) await runJobs(lookup, ["travel"]);
        };
        // Clinical assessment already has registry evidence. Travel needs Tavily's result.
        const results = await Promise.allSettled([
          collectTravel(),
          run.jobs.has("clinical") ? undefined : runJobs(lookup, ["clinical"]),
        ]);
        for (const result of results) if (result.status === "rejected") throw result.reason;
        return view(workflow, demo);
      }
      case "assess": {
        const assessment = assessmentRequestSchema.parse(input);
        if (assessment.profileVersion !== demo.profileVersion) throw refuse(409);
        const lookup = selectSite(workflow, demo, assessment.siteId);
        await runJobs(lookup, ["clinical"]);
        return run.criteria.get(assessment.siteId);
      }
      case "resources": {
        const request = resourcesRequestSchema.parse(input);
        const lookup = ownedSite(workflow, request.siteId);
        const { site } = lookup;
        if (demo.selectedSiteId !== site.id || request.facility !== site.facility ||
            request.city !== site.city || request.state !== (site.state ?? "")) throw refuse(422);
        const prior = run.support.get(site.id);
        if (prior) return prior.result;
        const { result } = await researchSupport(run, demo.caseId, lookup, record, stillOwned);
        await runJobs(lookup, ["travel"]);
        return result;
      }
      case "retry": {
        const { provider } = z.object({ provider: z.enum(["tavily", "claude"]) }).strict().parse(input);
        if (!demo.selectedSiteId) throw refuse(422);
        const lookup = ownedSite(workflow, demo.selectedSiteId);
        if (provider === "claude") {
          await runJobs(lookup, ["clinical", "travel"]);
        } else {
          const prior = run.support.get(demo.selectedSiteId);
          if (run.unresolvedSearches.has(demo.selectedSiteId) || (run.liveRequested && !run.tavilyBudget.remaining)) {
            return { ...view(workflow, demo), error: "Tavily cannot repeat this request in the current sample. Reset the demo to retry." };
          }
          if (!prior || (prior.result.status === "unavailable" && prior.result.retryable)) {
            await researchSupport(run, demo.caseId, lookup, record, stillOwned);
            await runJobs(lookup, ["travel"]);
          }
        }
        return view(workflow, demo);
      }
      case "navigator": {
        const { topic } = z.object({ topic: z.enum(["trial", "care", "travel"]) }).strict().parse(input);
        const siteId = demo.selectedSiteId;
        if (!siteId) return { answer: "Select a trial site so we can look at its public information." };
        const lookup = ownedSite(workflow, siteId);
        const role = topic === "trial" ? "clinical" : topic;
        if (!run.jobs.has(role)) await runJobs(lookup, [role]);
        const job = run.jobs.get(role);
        if (job?.role === "clinical" && job.status !== "stale") {
          const finding = job.output.findings.find(({ state }) => state === "supports" || state === "possible_conflict");
          const source = finding && job.output.evidence.find(({ id }) => finding.evidenceIds.includes(id));
          if (finding && source?.url) return { answer: finding.explanation, sourceUrl: source.url };
          return { answer: job.output.questions[0] ?? "Which published criteria should the study team review?" };
        }
        if (job?.role === "care" && job.status !== "stale") {
          return { answer: job.output.questions[0] ?? "Who can explain the steps and support for this study?" };
        }
        const support = run.support.get(siteId);
        const claim = support?.claims[0];
        return claim?.source.url ? { answer: claim.claim, sourceUrl: claim.source.url } :
          { answer: support?.questions[0] ?? "What travel assistance is available at this destination?" };
      }
      case "scenarios":
        return scenarioPreview(workflow, demo, input);
      case "scenario-save":
      case "scenario-undo": {
        const { baseVersion } = versionInput.parse(input);
        if (demo.version !== baseVersion) throw refuse(409);
        const trip = demo.selectedSiteId ? workflow.trips.get(demo.selectedSiteId) : undefined;
        if (!trip) throw refuse(422);
        if (operation === "scenario-save") {
          const preview = trip.preview;
          if (!preview || preview.baseVersion !== demo.version) throw refuse(409);
          trip.prior = { caseVersion: demo.version + 1, scenario: trip.scenario, profile: demo.profile };
          trip.scenario = preview.result.scenario;
          invalidate(workflow, preview.result.staleProposalIds);
          const patch = trip.scenario.patch;
          demo.profile = { ...demo.profile, preferences: {
            ...demo.profile.preferences, budgetPerTripCents: trip.scenario.budget.amountCents,
            caregiver: patch?.caregiver ?? demo.profile.preferences.caregiver,
          } };
        } else {
          if (trip.prior?.caseVersion !== demo.version) throw refuse(409);
          const restored = new Map(trip.prior.scenario.visits.map(({ id, date }) => [id, date]));
          const affected = new Set(trip.scenario.visits.filter(({ id, date }) => restored.get(id) !== date).map(({ id }) => id));
          invalidate(workflow, [...workflow.links].filter(([, link]) => link.visitIds.some((id) => affected.has(id))).map(([id]) => id));
          trip.scenario = { ...trip.prior.scenario, parentVersion: trip.scenario.version, version: trip.scenario.version + 1 };
          demo.profile = trip.prior.profile;
          trip.prior = undefined;
        }
        for (const other of workflow.trips.values()) {
          other.preview = undefined;
          const amountCents = demo.profile.preferences.budgetPerTripCents;
          if (other !== trip && other.scenario.budget.amountCents !== amountCents) {
            const { scenario } = other;
            other.scenario = {
              ...scenario, version: scenario.version + 1, parentVersion: scenario.version,
              budget: { ...scenario.budget, amountCents },
            };
          }
        }
        clearLodging(workflow);
        invalidateResearch(run);
        workflow.reviewVersion++;
        demo.version++;
        return view(workflow, demo);
      }
      case "draft":
      case "proposals": {
        const requested = operation === "draft"
          ? z.object({ siteId: idSchema, kind: actionKindSchema, stayId: idSchema.optional() }).strict().parse(input)
          : { ...proposalRequestSchema.parse(input), siteId: demo.selectedSiteId };
        if (!requested.siteId || requested.siteId !== demo.selectedSiteId || workflow.links.size >= 64 ||
            !demo.permissions.localSimulation) throw refuse(422);
        const { site } = ownedSite(workflow, requested.siteId);
        const trip = tripFor(workflow, demo, site);
        const stayId = "stayId" in requested ? requested.stayId : undefined;
        const lodging = workflow.lodging;
        if (stayId && (requested.kind !== "reservation" || !lodging)) throw refuse(422);
        const stay = stayId && lodging ? selectStay(lodging, stayId, lodgingContext(demo, site, trip)) : undefined;
        const context = { ...actionContext(workflow, demo), site, stay };
        const skill = skillForEvent("inquiry-requested");
        const recipients = {
          coordinator: `Local coordinator simulator · ${site.facility}`,
          oncologist: "Your oncologist", payer: "Local payer simulator", reservation: "Local lodging simulator",
        };
        const request = actionReviewInputSchema.parse({ event: actionReviewEvent, request: {
          caseVersion: "caseVersion" in requested ? requested.caseVersion : context.caseVersion,
          scenarioVersion: "scenarioVersion" in requested ? requested.scenarioVersion : context.scenarioVersion,
          kind: requested.kind, recipient: recipients[requested.kind],
        } }).request;
        if (request.caseVersion !== context.caseVersion || request.scenarioVersion !== context.scenarioVersion) throw refuse(409);
        if ((requested.kind === "coordinator" || requested.kind === "payer") && !run.jobs.has("care")) {
          await runJobs(ownedSite(workflow, site.id), ["care"]);
        }
        const proposal = actionReviewResultSchema.parse(createProposal(workflow.actions, context, request));
        if (requested.kind === "reservation" && workflow.selectedStayId !== stayId) {
          invalidate(workflow, [...workflow.links].flatMap(([id, link]) => link.siteId === site.id && link.stayId ? [id] : []));
          workflow.selectedStayId = stayId;
          workflow.reviewVersion++;
        }
        workflow.links.set(proposal.id, {
          siteId: site.id, proposal, stayId, visitIds: requested.kind === "reservation" ? trip.scenario.visits.map(({ id }) => id) : [],
          invalidated: false,
        });
        record(skill, "review");
        return proposal;
      }
      case "lodging": {
        const { siteId } = siteInput.parse(input);
        if (demo.selectedSiteId !== siteId) throw refuse(422);
        const { site } = ownedSite(workflow, siteId);
        const trip = tripFor(workflow, demo, site);
        const context = lodgingContext(demo, site, trip);
        const prior = run.support.get(siteId);
        const result = await findLodging(context, {
          search: (request, options) => searchSupport(run, request, options),
          budget: run.tavilyBudget,
          prior: prior ? [{ siteId, result: prior.result }] : [],
          inflight: run.supportSearches,
        });
        if (!stillOwned()) throw refuse(404);
        if (demo.selectedSiteId !== siteId || demo.version !== context.caseVersion ||
            trip.scenario.version !== context.scenarioVersion) throw refuse(409);
        if (JSON.stringify(workflow.lodging) !== JSON.stringify(result)) workflow.reviewVersion++;
        workflow.lodging = result;
        return result.status === "unavailable"
          ? { ...view(workflow, demo), error: "Lodging search is unavailable for this destination." }
          : view(workflow, demo);
      }
      case "replay": {
        const skill = skillForEvent("destination-selected");
        const replay = compareSkillReplay(proposeSkillCorrection({ baseDigest: skill.sha256 }));
        record(skill, "fixture-replay");
        return replay;
      }
      default: throw refuse(404);
    }
  } finally {
    workflow.busy = false;
  }
}
