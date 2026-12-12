import { randomUUID } from "node:crypto";
import { inputSchema as discoveryInput, resultSchema as discoveryOutput } from "../../../../skills/trial-discovery/schema.ts";
import { resultSchema as assessmentOutput } from "../../../../skills/criterion-explanation/schema.ts";
import { inputSchema as supportInput, resultSchema as supportOutput } from "../../../../skills/support-research/schema.ts";
import type { DemoCase } from "../../../contracts/case.ts";
import type { Evidence } from "../../../contracts/common.ts";
import type { AssessmentResult, SupportClaim } from "../../../contracts/reasoning.ts";
import type { DiscoveryRequest, DiscoveryResult, Resource, ResourcesResult, Site, Study } from "../../../contracts/research.ts";
import { austinProfile } from "../../../fixtures/austin.ts";
import { publicCondition, publicOrigin } from "../../../navigator/skills/patient-onboarding/conditions.ts";
import { createNavigator, type NavigatorJob, type NavigatorRequest, type NavigatorRole } from "../../../reasoning/navigator.ts";
import { discover, findSupport } from "../../../research/index.ts";
import type { ClinicalFinding, SiteCandidate, SupportResource } from "../../../ui/types.ts";
import type { ReviewWorker } from "../review/provider.ts";
import { supportCacheKey } from "../assistance/index.ts";
import { skillForEvent } from "../skills.ts";
import { austinSnapshot, fixtureSupport } from "./fixtures.ts";

type Skill = ReturnType<typeof skillForEvent>;
export type RecordSkill = (skill: Skill, decision: string, sources?: string[]) => void;
type RegistryMode = "live" | "snapshot" | "unavailable";
type SiteLookup = { site: Site; study: Study; source: Evidence };
type CitedClaim = SupportClaim & { source: Evidence };
type Support = {
  result: ResourcesResult;
  claims: CitedClaim[];
  questions: string[];
};
type Criteria = AssessmentResult & { views: ClinicalFinding[] };

const requestUnavailable = { status: "unavailable", mode: "unavailable", retryable: true } as const;
const unanswered = ["What assistance is available at this destination, and who can use it?"];

export function newResearch() {
  return {
    runId: randomUUID(), navigatorRunId: randomUUID(), region: "us" as DiscoveryRequest["region"], radiusMiles: 50,
    liveRequested: process.env.TRIALBRIDGE_LIVE === "1",
    activeSupportRequests: 0,
    assessmentPending: false,
    activeJobRequests: 0,
    mode: "unavailable" as RegistryMode, partial: false, nextCursor: null as string | null,
    sites: new Map<string, Site>(),
    studies: new Map<string, Study>(),
    evidence: new Map<string, Evidence>(),
    details: new Set<string>(),
    support: new Map<string, Support>(),
    criteria: new Map<string, Criteria>(),
    navigator: undefined as ReturnType<typeof createNavigator> | undefined,
    jobs: new Map<NavigatorRole, NavigatorJob>(),
    tavilyBudget: { remaining: 2 },
    supportSearches: new Map<string, Promise<ResourcesResult>>(),
    unresolvedSearches: new Set<string>(),
  };
}

export type ResearchRun = ReturnType<typeof newResearch>;

export function invalidateResearch(run: ResearchRun) {
  run.navigator?.invalidate(run.navigatorRunId);
  run.jobs.clear();
}

export function researchSite(run: ResearchRun, id: string): SiteLookup | undefined {
  const site = run.sites.get(id);
  const study = site && run.studies.get(site.nctId);
  const source = site && run.evidence.get(site.evidenceIds[0]);
  if (site && study && source) return { site, study, source };
}

export function clearRegistry(run: ResearchRun) {
  run.sites.clear();
  run.studies.clear();
  run.evidence.clear();
  run.mode = "unavailable";
  run.partial = false;
  run.nextCursor = null;
}

export async function searchRegistry(
  run: ResearchRun, { condition, region, radiusMiles = 50, cursor }: DiscoveryRequest,
  profile: Pick<DemoCase["profile"], "id" | "condition" | "origin">, record: RecordSkill,
): Promise<DiscoveryResult> {
  const term = publicCondition(condition);
  const origin = publicOrigin(profile.origin);
  if (!term || term !== publicCondition(profile.condition) || !origin ||
      (cursor !== undefined && (cursor !== run.nextCursor || region !== run.region || radiusMiles !== run.radiusMiles))) {
    throw Object.assign(new Error("Registry search is outside the saved profile or cursor"), { status: 422 });
  }
  const skill = skillForEvent("profile-or-scope-changed");
  const isAustinExample = profile.id === austinProfile.id && term === austinProfile.condition && origin.label === austinProfile.origin;
  if (cursor === undefined) {
    clearRegistry(run);
    run.region = region;
    run.radiusMiles = radiusMiles;
  }
  const result = discoveryOutput.parse(await discover(
    discoveryInput.parse({ condition: term, region, radiusMiles: region === "local" ? radiusMiles : undefined, cursor }),
    {
      origin: region === "local" ? { city: origin.state ? origin.city : "", state: origin.state, coordinates: origin.coordinates } : undefined,
      mode: run.liveRequested ? "live" : "snapshot",
      snapshot: !run.liveRequested && isAustinExample ? austinSnapshot : undefined,
    },
  ));
  if (cursor === undefined) run.mode = result.mode;
  if (result.status === "ok") {
    for (const site of result.sites) if (run.sites.size < 500) run.sites.set(site.id, site);
    for (const study of result.studies) if (run.studies.size < 500) run.studies.set(study.nctId, study);
    for (const item of result.evidence) if (run.evidence.size < 1000) run.evidence.set(item.id, item);
    run.partial = result.partial || run.sites.size >= 500;
    run.nextCursor = run.sites.size < 500 ? result.nextCursor : null;
  } else {
    run.partial = cursor !== undefined;
    run.nextCursor = cursor ?? null;
  }
  record(skill, result.mode, result.status === "ok" ? result.evidence.map(({ id }) => id) : []);
  return result;
}

export async function searchSupport(
  run: ResearchRun, input: Parameters<typeof findSupport>[0], { site }: { site: Site },
): Promise<ResourcesResult> {
  skillForEvent("destination-selected");
  if (!run.liveRequested) return fixtureSupport(input, site);
  if (run.mode !== "live") return requestUnavailable;
  const apiKey = process.env.TAVILY_API_KEY;
  if (!apiKey) return requestUnavailable;
  return supportOutput.parse(await findSupport(supportInput.parse(input), { apiKey, site }).catch(() => requestUnavailable));
}

export async function researchSupport(
  run: ResearchRun, caseId: string, lookup: SiteLookup, record: RecordSkill, stillOwned: () => boolean,
) {
  const { site, source } = lookup;
  const scope = { caseId, site };
  const key = supportCacheKey(scope, "navigation");
  const cachedLodging = run.supportSearches.has(supportCacheKey(scope, "lodging"));
  const input = supportInput.parse({
    siteId: site.id, facility: site.facility, city: site.city, state: site.state ?? "",
    categories: cachedLodging
      ? ["navigation", "transport", "financial-assistance"]
      : ["navigation", "lodging", "transport", "financial-assistance"],
  });
  let result: ResourcesResult = requestUnavailable;

  if (source.mode === "snapshot" && !run.liveRequested) {
    result = await searchSupport(run, input, { site });
  } else if (run.unresolvedSearches.has(site.id)) {
    result = { ...requestUnavailable, retryable: false };
  } else if (source.mode === "live" && run.tavilyBudget.remaining > 0 && process.env.TAVILY_API_KEY) {
    run.tavilyBudget.remaining--;
    run.activeSupportRequests++;
    try {
      const pending = searchSupport(run, input, { site });
      run.supportSearches.set(key, pending);
      result = await pending;
      if (result.status === "unavailable" && !result.retryable) run.unresolvedSearches.add(site.id);
    } finally {
      run.activeSupportRequests--;
    }
  }
  if (!stillOwned()) throw Object.assign(new Error("Sample session expired"), { status: 404 });
  const support: Support = { result, claims: [], questions: unanswered };
  run.support.set(site.id, support);
  record(skillForEvent("destination-selected"), result.mode, result.status === "ok" ? result.evidence.map(({ id }) => id) : []);
  return support;
}

function publicCriteria(run: ResearchRun, study: Study) {
  const evidence = study.evidenceIds.flatMap((id) => run.evidence.get(id) ?? []);
  const criteria = evidence.flatMap(({ id: evidenceId, excerpt }) => excerpt.split(/\r?\n/).flatMap((line, index) => {
    const text = line.trim().replace(/^(?:[-*•]|\d+[.)])\s+/, "");
    return text && text !== line.trim() ? [{ id: `criterion-${index + 1}`, text, evidenceId }] : [];
  })).slice(0, 12);
  return { evidence, criteria };
}

export async function runResearchJobs(
  run: ResearchRun, demo: DemoCase, lookup: SiteLookup, scenarioVersion: number,
  roles: readonly NavigatorRole[], record: RecordSkill, stillCurrent: () => boolean,
) {
  const { site, study, source } = lookup;
  const { evidence, criteria } = publicCriteria(run, study);
  const support = run.support.get(site.id);
  const scoped = support?.result.status === "ok"
    ? support.result.evidence.map((item) => ({ ...item, runId: run.navigatorRunId, siteId: site.id })) : [];
  const requests = roles.flatMap((role): NavigatorRequest[] => {
    if (role === "travel") return scoped.length ? [{ role, site, evidence: scoped }] : [];
    if (role === "care") return [{ role, site, study, evidence: [...evidence, ...scoped] }];
    return [{ role, site, study, evidence, criteria, profile: demo.profile }];
  });
  if (!requests.length) return;
  if (requests.some(({ role }) => role === "clinical")) skillForEvent("site-selected");
  if (requests.some(({ role }) => role === "travel")) skillForEvent("destination-selected");
  const scope = {
    caseRunId: run.navigatorRunId, siteId: site.id, profileVersion: demo.profileVersion, scenarioVersion,
  };
  run.navigator ??= createNavigator({
    fetch: (input, init) => {
      run.assessmentPending = true;
      return fetch(input, init);
    },
    apiKey: source.mode === "live" && run.liveRequested ? process.env.ANTHROPIC_API_KEY : undefined,
  });
  run.activeJobRequests++;
  const { jobs } = await run.navigator.run(scope, requests).finally(() => {
    run.activeJobRequests--;
    if (!run.activeJobRequests) run.assessmentPending = false;
  });
  if (!stillCurrent()) throw Object.assign(new Error("Sample session changed"), { status: 409 });
  for (const job of jobs) {
    if (job.status === "stale") continue;
    run.jobs.set(job.role, job);
    if (job.role === "clinical") {
      const result = assessmentOutput.parse(job.output);
      if (source.mode === "snapshot" && !run.liveRequested) result.mode = "snapshot";
      const views: ClinicalFinding[] = result.findings.map((finding) => {
        const item = result.evidence.find(({ id }) => finding.evidenceIds.includes(id));
        const criterion = criteria.find(({ id }) => id === finding.criterionId);
        const passage = item?.excerpt.split(/\r?\n/).find((line) => criterion && line.includes(criterion.text));
        return {
          ...finding, mode: result.mode, sourcePassage: passage ?? "",
          sourceUrl: item?.mode === "live" ? item.url : undefined, retrievedAt: item?.retrievedAt,
        };
      });
      run.criteria.set(site.id, { ...result, views });
      record(skillForEvent("site-selected"), result.mode, job.evidenceIds);
    } else if (job.role === "travel" && support) {
      const sources = new Map(scoped.map((item) => [item.id, item]));
      support.claims = job.output.claims.flatMap((claim) => {
        const original = sources.get(claim.evidenceId);
        if (job.mode !== "live" || original?.mode !== "live" || !original.url ||
            !original.excerpt.includes(claim.excerpt)) return [];
        const { runId: _, siteId: _site, ...source } = original;
        return [{ ...claim, source }];
      });
      support.questions = job.output.questions;
      record(skillForEvent("destination-selected"), support.claims.length ? "cited" : job.mode, job.evidenceIds);
    }
  }
}

export function reviewWorkers(run: ResearchRun): ReviewWorker[] {
  return [...run.jobs.values()].flatMap((job): ReviewWorker[] => {
    if (job.status === "stale") return [];
    const { role, mode } = job;
    const evidenceIds = [...new Set(job.evidenceIds)].slice(0, 12);
    if (job.role === "clinical") return [{ role, mode, evidenceIds, facts: {
      findingCount: job.output.findings.length, unresolvedCount: job.output.questions.length,
    } }];
    if (job.role === "care") return [{ role, mode, evidenceIds, facts: { unresolvedCount: job.output.questions.length } }];
    const verifiedClaim = run.support.get(job.scope.siteId)?.claims.find(({ evidenceId }) => evidenceIds.includes(evidenceId));
    return [{
      role, mode, evidenceIds,
      facts: { claimCount: job.output.claims.length, unresolvedCount: job.output.questions.length },
      output: verifiedClaim && { evidenceId: verifiedClaim.evidenceId, excerpt: verifiedClaim.excerpt },
    }];
  });
}

function resourceViews(resource: Resource, result: Extract<ResourcesResult, { status: "ok" }>, support: Support, siteId: string) {
  return resource.evidenceIds.flatMap((evidenceId): SupportResource[] => {
    const source = result.evidence.find(({ id }) => id === evidenceId);
    if (!source) return [];
    const claim = support.claims.find((item) => item.evidenceId === evidenceId);
    return [{
      id: resource.id, category: resource.category === "lodging" ? undefined : resource.category, title: resource.title, siteId,
      url: source.url ?? "", excerpt: claim?.excerpt ?? source.excerpt, claim: claim?.claim,
      retrievedAt: source.retrievedAt, mode: result.mode, transport: result.transport,
      evidenceIds: [evidenceId], restrictions: resource.restrictions,
    } as SupportResource];
  });
}

export function viewSupport(run: ResearchRun) {
  return Object.fromEntries([...run.support].map(([id, support]) => {
    const { result } = support;
    return [id, result.status === "ok" ? result.resources.flatMap((resource) => resourceViews(resource, result, support, id)) : []];
  }));
}

function greatCircleMiles(from: NonNullable<Site["coordinates"]>, to: NonNullable<Site["coordinates"]>) {
  const radians = Math.PI / 180;
  const latitudeDelta = (to.latitude - from.latitude) * radians;
  const longitudeDelta = (to.longitude - from.longitude) * radians;
  const arc = Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(from.latitude * radians) * Math.cos(to.latitude * radians) * Math.sin(longitudeDelta / 2) ** 2;
  return 3958.76 * 2 * Math.asin(Math.sqrt(Math.min(arc, 1)));
}

export function viewSites(run: ResearchRun, savedOrigin: string): SiteCandidate[] {
  const origin = publicOrigin(savedOrigin)?.coordinates;
  return [...run.sites.keys()].flatMap((id) => {
    const lookup = researchSite(run, id);
    if (!lookup) return [];
    const { site, study, source } = lookup;
    const distanceMiles = site.coordinates && origin ? Math.round(greatCircleMiles(origin, site.coordinates)) : null;
    const minutes = source.mode === "snapshot" && distanceMiles !== null ? Math.round(distanceMiles * 1.25) : null;
    return [{
      ...site, status: site.localStatus ?? "unknown", title: study.title, phase: study.phase, overallStatus: study.overallStatus,
      briefSummary: study.briefSummary, interventions: study.interventions,
      minimumAge: study.minimumAge, maximumAge: study.maximumAge,
      lastUpdated: study.lastUpdated, centralContacts: study.centralContacts, distanceMiles, travelMinutes: minutes,
      sourceUrl: source.mode === "live" ? source.url : undefined, mode: source.mode, retrievedAt: source.retrievedAt,
    }];
  });
}

export function liveEvidence(run: ResearchRun, selectedSiteId: string | null) {
  if (!selectedSiteId) return { runId: run.runId };
  const lookup = researchSite(run, selectedSiteId);
  const support = run.support.get(selectedSiteId);
  return {
    runId: run.runId, siteId: selectedSiteId,
    registry: lookup && {
      runId: run.runId, mode: lookup.source.mode, nctId: lookup.site.nctId,
      localStatus: lookup.site.localStatus, source: lookup.source,
    },
    tavily: support?.result.status === "ok" && {
      runId: run.runId, mode: support.result.mode, transport: support.result.transport,
      tool: support.result.transport === "mcp" ? "tavily_search" : undefined,
      evidence: support.result.evidence,
    },
    claude: support && {
      runId: run.runId, mode: support.claims.length ? "live" : "unavailable", claims: support.claims,
    },
  };
}
