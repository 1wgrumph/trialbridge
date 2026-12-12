import type { Benefit } from "../../../contracts/actions.ts";
import type { ResourcesRequest, ResourcesResult, Site } from "../../../contracts/research.ts";
import type { Quote, QuoteLine, Scenario } from "../../../contracts/travel.ts";
import { austinProfile } from "../../../fixtures/austin.ts";
import { fixtureSite } from "../../../fixtures/site.ts";

export const fixtureDate = "2026-12-12T16:00:00.000Z";
const conditions = [austinProfile.condition];
const criteria = "Inclusion Criteria:\n- Imaging within the past 28 days.\n- HER2 negative disease.";
const statusModule = { overallStatus: "RECRUITING", lastUpdatePostDateStruct: { date: "2026-12-12" } };

export const austinSnapshot = {
  condition: austinProfile.condition,
  retrievedAt: fixtureDate,
  page: {
    studies: [
      {
        protocolSection: {
          identificationModule: { nctId: "NCT00000001", briefTitle: "Sample treatment study" },
          statusModule, conditionsModule: { conditions },
          eligibilityModule: { eligibilityCriteria: criteria },
          designModule: { phases: ["Phase 2"] },
          contactsLocationsModule: { locations: [
            { facility: "Sample Cancer Institute", city: "Austin", state: "Texas", status: "RECRUITING",
              country: "United States", geoPoint: { lat: 30.27, lon: -97.74 } },
            { facility: fixtureSite.facility, city: "Houston", state: "Texas",
              country: "United States", geoPoint: { lat: 29.76, lon: -95.37 } },
          ] },
        },
      },
      {
        protocolSection: {
          identificationModule: { nctId: "NCT00000002", briefTitle: "Sample oncology study" },
          statusModule, conditionsModule: { conditions },
          eligibilityModule: { eligibilityCriteria: criteria },
          contactsLocationsModule: { locations: [
            { facility: "Sample Oncology Center", city: "Boston", state: "Massachusetts", status: "RECRUITING",
              country: "United States", geoPoint: { lat: 42.36, lon: -71.06 } },
          ] },
        },
      },
    ],
  },
};

export const simulatedBenefit: Benefit = {
  payerResponseRef: "sample-payer-response", observedAt: fixtureDate, service: "Routine trial care",
  planActivity: "active", network: "unknown", authorizationRequired: "unknown",
  authorizationDecision: "unknown", patientShareCents: null, sponsorResponsibility: "Research-only test",
  evidenceByField: {
    planActivity: ["sample-payer"], sponsorResponsibility: ["sample-sponsor"],
  },
  evidence: [
    { id: "sample-payer", sourceType: "payer", fixture: "sample-payer-response", retrievedAt: fixtureDate,
      locator: "Sample payer response", excerpt: "Plan active. Network and authorization are unknown.", mode: "simulated" },
    { id: "sample-sponsor", sourceType: "sponsor", fixture: "sample-sponsor-obligation", retrievedAt: fixtureDate,
      locator: "Sample sponsor obligations", excerpt: "The sponsor pays for the research-only test.", mode: "simulated" },
  ],
};

export function dateScenario(site: Site, version: number, budgetCents: number): Scenario {
  const houston = site.city === "Houston";
  return {
    id: `scenario-${site.id}`, parentVersion: version, version, patch: null,
    budget: { startDate: "2027-01-01", endDate: "2027-01-31", amountCents: budgetCents, currency: "USD" },
    visits: [{
      id: houston ? "visit-houston-1" : `visit-${site.id}`, siteId: site.id, date: "2027-01-11",
      zone: houston || site.city === "Austin" ? "America/Chicago" : "America/New_York",
      source: "Synthetic planning date", confirmed: false, requiredAttendees: ["patient", "caregiver"],
    }],
  };
}

export function sampleQuotes(scenario: Scenario, site: Site, snapshot: boolean, accessible: boolean): Quote[] {
  const visit = scenario.visits[0];
  const houston = snapshot && site.city === "Houston";
  const revised = visit.date === "2027-01-14";
  const base = { visitId: visit.id, basis: "per_visit", kind: "cost", quantity: 1 } as const;
  const lines: QuoteLine[] = [
    { ...base, id: "travel", label: "Travel", unitCents: houston ? 12000 : null },
    { ...base, id: "lodging", label: "Lodging", quantity: 2, unitCents: houston ? (revised ? 10500 : 12000) : null },
    { ...base, id: "meals", label: "Meals", unitCents: houston ? (revised ? 5000 : 10000) : null },
    { ...base, id: "parking", label: "Parking", basis: "per_period", unitCents: houston ? 3000 : null },
  ];
  if (houston && revised) lines.push({
    ...base, id: "aid", label: "Travel grant (pending)", kind: "pending_aid", unitCents: 10000,
  });
  return [{
    provider: "Synthetic planning assumptions", mode: houston ? "snapshot" : "simulated",
    visitId: visit.id, lines, cancellationTerms: null, expiresAt: null,
    assistanceStatus: houston && revised ? "pending" : "unknown",
    missingItems: accessible ? ["Accessible room verification"] : [],
  }];
}

export function fixtureSupport(input: ResourcesRequest, site: Site): ResourcesResult {
  const id = `fixture-support-${site.id}`;
  const lodging = input.categories.length === 1 && input.categories[0] === "lodging";
  const title = lodging ? "Sample lodging question" : "Sample patient navigation question";
  const excerpt = "Ask the sample study coordinator whether patient navigation, lodging or transportation assistance is available.";
  return {
    status: "ok", mode: "snapshot", transport: "fixture",
    resources: [{ id, category: lodging ? "lodging" : "navigation", title, claim: excerpt,
      restrictions: [], evidenceIds: [id] }],
    evidence: [{ id, sourceType: "support", fixture: "synthetic-assistance", locator: title, excerpt,
      retrievedAt: fixtureDate, mode: "snapshot" }],
  };
}
