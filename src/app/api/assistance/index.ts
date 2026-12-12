import { createHash } from "node:crypto";
import { isIP } from "node:net";
import { z } from "zod";
import { centsSchema, evidenceSchema } from "../../../contracts/common.ts";
import type { ResourcesRequest, ResourcesResult, Site } from "../../../contracts/research.ts";
import { stateCode, stateName } from "../../../research/regions.ts";
import { unavailable } from "../../../research/transport.ts";

type StayDates = { checkIn: string; checkOut: string };

export type LodgingContext = {
  caseId: string;
  caseVersion: number;
  scenarioVersion: number;
  site: Site;
  dates: StayDates | null;
};

export type LodgingDependencies = {
  search: (input: ResourcesRequest, options: { site: Site }) => Promise<ResourcesResult>;
  budget: { remaining: number };
  prior?: readonly { siteId: string; result: ResourcesResult }[];
  inflight?: Map<string, Promise<ResourcesResult>>;
};

type SourcedMode = "live" | "snapshot";

export type LodgingOption = {
  id: string;
  siteId: string;
  category: "lodging";
  title: string;
  priceCents: number | null;
  travelMinutes: number | null;
  caregiver: boolean | null;
  accessibility: string | null;
  cancellationTerms: string | null;
  availability: string | null;
  evidenceIds: string[];
  source: {
    url: string;
    excerpt: string;
    retrievedAt: string;
    mode: SourcedMode;
    transport: Extract<ResourcesResult, { status: "ok" }>["transport"];
  };
  unknowns: string[];
};

export type LodgingResult = {
  status: "ok" | "unavailable";
  mode: SourcedMode | "unavailable";
  siteId: string;
  options: LodgingOption[];
  contextKey: string;
};

export type Stay = StayDates & Pick<LodgingContext, "caseId" | "caseVersion" | "scenarioVersion"> & {
  siteId: string;
  optionId: string;
  option: LodgingOption;
};

type SearchScope = Pick<LodgingContext, "caseId" | "site">;
const caseCaches = new WeakMap<LodgingDependencies["budget"], NonNullable<LodgingDependencies["inflight"]>>();
const isoDate = z.iso.date();
const words = (value: string) => value.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const caseSearchPrefix = (caseId: string, kind: "navigation" | "lodging") => JSON.stringify([kind, caseId]).slice(0, -1);
const siteScope = (site: Site) => [site.id, site.nctId, site.facility, site.city, site.state, site.country];

export function supportCacheKey(current: SearchScope, kind: "navigation" | "lodging"): string {
  return JSON.stringify([kind, current.caseId, ...siteScope(current.site)]);
}

function contextKey({ caseId, caseVersion, scenarioVersion, site, dates }: LodgingContext) {
  return JSON.stringify([caseId, caseVersion, scenarioVersion, ...siteScope(site), dates?.checkIn, dates?.checkOut]);
}

export function stayNights({ checkIn, checkOut }: StayDates): number | null {
  if (!isoDate.safeParse(checkIn).success || !isoDate.safeParse(checkOut).success || checkOut <= checkIn) return null;
  return (Date.parse(checkOut) - Date.parse(checkIn)) / 86_400_000;
}

function sourceUrl(value: string | undefined) {
  const url = value && URL.parse(value);
  if (!url || url.protocol !== "https:" || url.username || url.password || url.port) return null;
  const host = url.hostname.replace(/\.$/, "");
  const privateParam = /^(?:api[_-]?key|access[_-]?token|auth|password|secret|signature|token|key)$/i;
  if (!host.includes(".") || isIP(host) || /\.(?:local|internal|localhost)$/.test(host) ||
      [...url.searchParams.keys()].some((name) => privateParam.test(name))) return null;
  return url.href;
}

function inDestination(site: Site, title: string, excerpt: string) {
  const location = ` ${words(`${title} ${excerpt}`)} `;
  const city = words(site.city);
  const state = words(stateName(site.state));
  const postal = stateCode(site.state);
  const facility = words(site.facility);
  return Boolean(city && location.includes(` ${city} `) &&
    (!state || location.includes(` ${city} ${state} `) ||
      (postal && location.includes(` ${city} ${postal} `)) || (facility && location.includes(` ${facility} `))));
}

function observedTerms(excerpt: string, site: Site) {
  // Accept explicit nightly rates. Starting rates, ranges and conditional prices stay unknown.
  const sentences = excerpt.split(/(?<=[.!?])\s+|\n+/).map((sentence) => sentence.trim());
  const rates = sentences.flatMap((sentence) => {
    const amount = /^(nightly rate(?: of|:)?\s+)?\$(\d+|\d{1,3}(?:,\d{3})+)(?:\.(\d{2}))?(\s+per night|\s*\/\s*night)?[.!]?$/i.exec(sentence);
    if (!amount || (!amount[1] && !amount[4])) return [];
    const parsed = centsSchema.safeParse(100 * Number(amount[2].replaceAll(",", "")) + Number(amount[3] ?? 0));
    return parsed.success ? [parsed.data] : [];
  });
  const priceCents = rates.length && rates.every((rate) => rate === rates[0]) ? rates[0] : null;
  const cancellationTerms = sentences.filter((sentence) =>
    !sentence.endsWith("?") && /\b(?:free cancellation|cancellation fee|non[ -]?refundable|no cancellations?|cancel(?:lation)?\s+.{0,70}\b(?:hours?|days?)\s+before)\b/i.test(sentence),
  ).join(" ") || null;
  const accessibility = sentences.find((sentence) => !sentence.endsWith("?") &&
    /\b(?:wheelchair[ -]accessible|step[ -]free access|accessible (?:rooms?|entrance)|roll[ -]in showers?)\b/i.test(sentence)) ?? null;
  const availability = sentences.find((sentence) => !sentence.endsWith("?") &&
    /\b(?:waitlist only|availability is limited|subject to availability|fully booked|no rooms currently available)\b/i.test(sentence)) ?? null;
  const caregiver = sentences.some((sentence) => /^caregivers? (?:may|can) stay[.!]?$/i.test(sentence)) ? true
    : sentences.some((sentence) => /^no caregivers? allowed[.!]?$/i.test(sentence)) ? false : null;
  const transit = /^(?:a )?(\d{1,3})[ -]minute (?:shuttle|bus|train) ride to (.+?)[.!]?$/i;
  const trip = sentences.map((sentence) => transit.exec(sentence)).find((match) =>
    match && !match[2].endsWith("?") && words(match[2]) === words(site.facility));
  const travelMinutes = trip ? Number(trip[1]) : null;
  const unknowns = [
    ...(priceCents === null ? ["price"] : []),
    ...(availability === null ? ["availability"] : []),
    ...(accessibility === null ? ["accessibility"] : []),
    ...(travelMinutes === null ? ["transit"] : []),
    ...(cancellationTerms === null ? ["cancellation"] : []),
  ];
  return { priceCents, travelMinutes, caregiver, accessibility, cancellationTerms, availability, unknowns };
}

function shortlist(result: ResourcesResult, site: Site): LodgingOption[] {
  if (result.status !== "ok") return [];
  const { mode } = result;
  const evidence = new Map(result.evidence.map((entry) => [entry.id, entry]));
  const options = new Map<string, LodgingOption>();

  for (const resource of result.resources) {
    if (resource.category !== "lodging") continue;
    // S2 emits one normalized support source for each resource. Match the claim to that source.
    const parsed = evidenceSchema.safeParse(evidence.get(resource.evidenceIds[0]));
    if (!parsed.success) continue;
    const source = parsed.data;
    const href = sourceUrl(source.url);
    if (!href || !source.url || source.sourceType !== "support" || source.mode !== mode ||
        source.locator !== resource.title || source.excerpt !== resource.claim ||
        !inDestination(site, resource.title, source.excerpt)) continue;

    const id = `stay-${createHash("sha256").update(JSON.stringify([site.id, href])).digest("hex")}`;
    options.set(id, {
      id, siteId: site.id, category: "lodging", title: resource.title,
      ...observedTerms(source.excerpt, site), evidenceIds: [source.id],
      source: { url: source.url, excerpt: source.excerpt, mode, transport: result.transport, retrievedAt: source.retrievedAt },
    });
  }
  return [...options.values()].sort((a, b) =>
    (a.priceCents ?? Infinity) - (b.priceCents ?? Infinity) ||
    (a.travelMinutes ?? Infinity) - (b.travelMinutes ?? Infinity) ||
    a.title.localeCompare(b.title, "en") || a.id.localeCompare(b.id, "en"));
}

export async function findLodging(current: LodgingContext, deps: LodgingDependencies): Promise<LodgingResult> {
  const { caseId, site } = current;
  const binding = { siteId: site.id, contextKey: contextKey(current) };
  const noLodging: LodgingResult = { ...binding, status: "unavailable", mode: "unavailable", options: [] };
  const view = (result: ResourcesResult): LodgingResult => result.status === "ok"
    ? { ...binding, status: "ok", mode: result.mode, options: shortlist(result, site) } : noLodging;
  if (site.country.trim().toLowerCase() !== "united states") return noLodging;

  for (const prior of deps.prior ?? []) {
    if (prior.siteId !== site.id) continue;
    const found = view(prior.result);
    if (found.options.length) return found;
  }

  const cache = deps.inflight ?? caseCaches.get(deps.budget) ?? new Map<string, Promise<ResourcesResult>>();
  if (!deps.inflight) caseCaches.set(deps.budget, cache);
  const navigation = cache.get(supportCacheKey(current, "navigation"));
  if (navigation) {
    const found = view(await navigation.catch(() => unavailable(false)));
    if (found.options.length) return found;
  }

  const key = supportCacheKey(current, "lodging");
  let pending = cache.get(key);
  if (!pending) {
    const prefix = caseSearchPrefix(caseId, "lodging");
    if (!(deps.budget.remaining > 0) || [...cache.keys()].some((entry) => entry.startsWith(`${prefix},`))) {
      return noLodging;
    }
    deps.budget.remaining--;
    pending = Promise.resolve().then(() => deps.search({
      siteId: site.id, facility: site.facility, city: site.city, state: site.state ?? "", categories: ["lodging"],
    }, { site })).catch(() => unavailable(false));
    cache.set(key, pending);
  }
  return view(await pending);
}

export function selectStay(result: LodgingResult, optionId: string, current: LodgingContext): Stay {
  if (result.siteId !== current.site.id || result.contextKey !== contextKey(current)) {
    throw Object.assign(new Error("Lodging results are stale. Review the current destination and dates."), { status: 409 });
  }
  const option = result.options.find((entry) => entry.id === optionId && entry.siteId === current.site.id);
  const { dates, caseId, caseVersion, scenarioVersion } = current;
  if (result.status !== "ok" || !option || !dates || stayNights(dates) === null) {
    throw Object.assign(new Error("Choose a sourced stay and valid dates for this destination."), { status: 422 });
  }
  return { caseId, caseVersion, scenarioVersion, siteId: current.site.id, optionId, ...dates, option: structuredClone(option) };
}
