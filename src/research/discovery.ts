import { createHash } from "node:crypto";
import { z } from "zod";
import type { Evidence } from "../contracts/common.ts";
import {
  discoveryRequestSchema, publicContactSchema, studySchema,
  type DiscoveryRequest, type DiscoveryResult, type Site, type Study,
} from "../contracts/research.ts";
import { normalized, stateName } from "./regions.ts";
import { readResponse, unavailable } from "./transport.ts";

const registryUrl = "https://clinicaltrials.gov/api/v2/studies";
const pageSize = 25;
const siteLimit = 500;
const texasRegion = new Set(["texas", "arkansas", "louisiana", "new mexico", "oklahoma"]);

type Coordinates = NonNullable<Site["coordinates"]>;

export interface DiscoveryOptions {
  fetch?: typeof fetch;
  now?: () => Date;
  origin?: { city: string; state: string; coordinates?: Coordinates };
  mode?: "live" | "snapshot";
  snapshot?: { condition: string; retrievedAt: string; page: unknown };
}

const pageSchema = z.object({
  studies: z.array(z.unknown()).max(pageSize),
  nextPageToken: z.string().min(1).max(2048).optional(),
});
const optionalText = z.string().trim().min(1).optional().catch(undefined);
const recordSchema = z.object({
  protocolSection: z.object({
    identificationModule: z.object({ nctId: studySchema.shape.nctId, briefTitle: z.string().min(1) }),
    statusModule: z.object({
      overallStatus: z.string().min(1),
      lastUpdatePostDateStruct: z.object({ date: z.string().optional() }).nullish(),
    }),
    conditionsModule: z.object({ conditions: z.array(z.string()) }).optional(),
    designModule: z.object({ phases: z.array(z.string()) }).optional(),
    descriptionModule: z.object({ briefSummary: optionalText }).nullish(),
    armsInterventionsModule: z.object({
      interventions: z.array(z.object({ name: optionalText }).nullable().catch(null)).nullish(),
    }).nullish(),
    eligibilityModule: z.object({
      eligibilityCriteria: z.string().nullish(), minimumAge: optionalText, maximumAge: optionalText,
    }).nullish(),
    contactsLocationsModule: z.object({
      locations: z.array(z.unknown()).optional(),
      centralContacts: z.array(z.unknown()).optional(),
    }).optional(),
  }),
});
const locationSchema = z.object({
  facility: z.string().trim().min(1),
  city: z.string().trim().min(1),
  country: z.string(),
  state: z.string().nullish(),
  status: z.string().nullish(),
  contacts: z.array(z.unknown()).nullish(),
  geoPoint: z.unknown().optional(),
});
const coordinatesSchema = z.object({
  lat: z.number().min(-90).max(90), lon: z.number().min(-180).max(180),
});
const registryContactSchema = z.object({
  name: z.string().nullish(),
  phone: z.string().nullish(),
  phoneExt: z.string().nullish(),
  email: z.string().nullish(),
  role: z.string().nullish(),
});

function contacts(entries: unknown[] | null | undefined) {
  return (entries ?? []).flatMap((entry) => {
    const parsed = registryContactSchema.safeParse(entry);
    if (!parsed.success) return [];
    const { name, phone, phoneExt, email, role } = parsed.data;
    const address = publicContactSchema.shape.email.safeParse(email?.trim());
    const contact = {
      name: name?.trim() || null,
      phone: phone?.trim() ? [phone.trim(), phoneExt?.trim()].filter(Boolean).join(" ext. ") : null,
      email: address.success ? address.data : null,
    };
    return contact.name || contact.phone || contact.email ? [{ contact, role: role?.trim() }] : [];
  });
}

function distanceMiles(from: Coordinates, to: Coordinates): number {
  const radians = Math.PI / 180;
  const deltaLat = (to.latitude - from.latitude) * radians;
  const deltaLon = (to.longitude - from.longitude) * radians;
  const a = Math.sin(deltaLat / 2) ** 2 +
    Math.cos(from.latitude * radians) * Math.cos(to.latitude * radians) * Math.sin(deltaLon / 2) ** 2;
  return 3958.76 * 2 * Math.asin(Math.sqrt(Math.min(a, 1)));
}

function inScope(site: Site, input: DiscoveryRequest, origin: DiscoveryOptions["origin"]): boolean {
  const state = stateName(site.state);
  switch (input.region) {
    case "us": return true;
    case "texas": return state === "texas";
    case "regional": return texasRegion.has(state);
    case "local":
      if (!origin) return false;
      if (input.radiusMiles && origin.coordinates && site.coordinates) {
        return distanceMiles(origin.coordinates, site.coordinates) <= input.radiusMiles;
      }
      return state === stateName(origin.state) && normalized(site.city) === normalized(origin.city);
  }
}

function normalizeSites(
  page: z.infer<typeof pageSchema>, input: DiscoveryRequest, origin: DiscoveryOptions["origin"],
  retrievedAt: string, mode: "live" | "snapshot",
): DiscoveryResult {
  const studies = new Map<string, Study>();
  const sites = new Map<string, Site>();
  const evidence = new Map<string, Evidence>();
  let partial = mode === "snapshot" || Boolean(page.nextPageToken);
  for (const entry of page.studies) {
    const record = recordSchema.safeParse(entry);
    if (!record.success) {
      partial = true;
      continue;
    }
    const {
      identificationModule: { nctId, briefTitle }, statusModule, contactsLocationsModule,
      conditionsModule, designModule, eligibilityModule, descriptionModule, armsInterventionsModule,
    } = record.data.protocolSection;
    const lastUpdated = statusModule.lastUpdatePostDateStruct?.date || null;
    const criteriaText = eligibilityModule?.eligibilityCriteria ?? "";
    const url = `https://clinicaltrials.gov/study/${nctId}`;
    const studyEvidenceId = `registry-${nctId}`;
    for (const entry of contactsLocationsModule?.locations ?? []) {
      const location = locationSchema.safeParse(entry);
      if (!location.success) {
        partial = true;
        continue;
      }
      const { country, facility, city, state, status, geoPoint } = location.data;
      if (normalized(country) !== "united states") continue;
      const key = JSON.stringify([nctId, normalized(facility), normalized(city), stateName(state)]);
      if (sites.has(key)) continue;
      const id = `site-${createHash("sha256").update(key).digest("hex")}`;
      const coordinate = coordinatesSchema.safeParse(geoPoint);
      const evidenceId = `registry-${id}`;
      const localContacts = contacts(location.data.contacts);
      const site: Site = {
        id, nctId, facility, city, state: state?.trim() || null, country,
        localStatus: status?.trim() || null, contacts: localContacts.map(({ contact }) => contact),
        coordinates: coordinate.success ? { latitude: coordinate.data.lat, longitude: coordinate.data.lon } : null,
        evidenceIds: [evidenceId],
      };
      if (!inScope(site, input, origin)) continue;
      if (sites.size >= siteLimit) {
        partial = true;
        continue;
      }
      sites.set(key, site);
      const statusNote = site.localStatus ?? "Local recruitment status is unpublished.";
      const roleNotes = localContacts.filter(({ role }) => role)
        .map(({ contact, role }) => `Site contact role${contact.name ? ` for ${contact.name}` : ""}: ${role}`);
      evidence.set(evidenceId, {
        id: evidenceId, sourceType: "registry", url, retrievedAt, mode,
        ...(lastUpdated ? { sourceUpdatedAt: lastUpdated } : {}),
        locator: `Contacts and Locations / ${[facility, city, site.state].filter(Boolean).join(", ")}`,
        excerpt: [statusNote, ...roleNotes].join("\n"),
      });
      if (studies.has(nctId)) continue;
      const interventions = [...new Set(armsInterventionsModule?.interventions?.flatMap(
        (entry) => entry?.name ? [entry.name] : [],
      ))];
      studies.set(nctId, {
        ...(descriptionModule?.briefSummary ? { briefSummary: descriptionModule.briefSummary } : {}),
        ...(interventions.length ? { interventions } : {}),
        ...(eligibilityModule?.minimumAge ? { minimumAge: eligibilityModule.minimumAge } : {}),
        ...(eligibilityModule?.maximumAge ? { maximumAge: eligibilityModule.maximumAge } : {}),
        nctId, title: briefTitle, phase: designModule?.phases?.join(", ") || null,
        condition: conditionsModule?.conditions?.join(", ") || input.condition,
        overallStatus: statusModule.overallStatus, criteriaText, lastUpdated,
        centralContacts: contacts(contactsLocationsModule?.centralContacts).map(({ contact }) => contact),
        evidenceIds: [studyEvidenceId],
      });
      evidence.set(studyEvidenceId, {
        id: studyEvidenceId, sourceType: "registry", url, retrievedAt, mode,
        ...(lastUpdated ? { sourceUpdatedAt: lastUpdated } : {}),
        locator: criteriaText ? "Eligibility Criteria" : "Study Overview",
        excerpt: criteriaText.trim() ? criteriaText : briefTitle,
      });
    }
  }
  return {
    status: "ok", mode, studies: [...studies.values()], sites: [...sites.values()],
    evidence: [...evidence.values()], partial, retrievedAt,
    nextCursor: mode === "live" ? page.nextPageToken ?? null : null,
  };
}

export async function discover(input: DiscoveryRequest, options: DiscoveryOptions = {}): Promise<DiscoveryResult> {
  const request = discoveryRequestSchema.parse(input);
  if (!request.condition.trim()) throw new Error("Missing public condition");
  if (request.region === "local" && !options.origin) throw new Error("Missing local search origin");

  function readSnapshot(): DiscoveryResult {
    const snapshot = options.snapshot;
    const retryable = options.mode !== "snapshot";
    if (!snapshot || request.cursor !== undefined || normalized(snapshot.condition) !== normalized(request.condition)) {
      return unavailable(retryable);
    }
    const page = pageSchema.safeParse(snapshot.page);
    if (!page.success || !z.iso.datetime().safeParse(snapshot.retrievedAt).success) return unavailable(retryable);
    return normalizeSites(page.data, request, options.origin, snapshot.retrievedAt, "snapshot");
  }

  if (options.mode === "snapshot") return readSnapshot();

  const url = new URL(registryUrl);
  url.searchParams.set("query.cond", request.condition);
  url.searchParams.set("query.locn", "United States");
  url.searchParams.set("filter.overallStatus", "RECRUITING");
  url.searchParams.set("pageSize", String(pageSize));
  if (request.cursor !== undefined) url.searchParams.set("pageToken", request.cursor);

  try {
    const response = await (options.fetch ?? fetch)(url, {
      method: "GET", headers: { accept: "application/json" }, redirect: "error",
      signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) throw new Error("Registry request failed");
    const page = await readResponse(response, 5_000_000, (text, done) =>
      done ? pageSchema.parse(JSON.parse(text)) : undefined);
    return normalizeSites(page, request, options.origin, (options.now ?? (() => new Date()))().toISOString(), "live");
  } catch {
    return readSnapshot();
  }
}
