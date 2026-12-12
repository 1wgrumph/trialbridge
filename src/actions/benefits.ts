import { z } from "zod";
import { benefitSchema, type Benefit } from "../contracts/actions.ts";
import { centsSchema, type Evidence } from "../contracts/common.ts";

const costLineSchema = z.object({
  service: z.string().min(1),
  cents: centsSchema,
  payer: z.enum(["patient", "sponsor", "payer", "unknown"]),
});
export type BenefitCostLine = z.infer<typeof costLineSchema>;

function sourcedSection(
  benefit: Benefit,
  evidence: ReadonlyMap<string, Evidence>,
  sourceType: "payer" | "sponsor",
  fields: readonly string[],
  unknown: string[],
) {
  const sources = new Set<string>();
  let observedAt: string | undefined;
  for (const field of fields) {
    for (const id of benefit.evidenceByField[field] ?? []) {
      const source = evidence.get(id);
      if (source?.sourceType !== sourceType) continue;
      sources.add(id);
      if (!observedAt || Date.parse(source.retrievedAt) > Date.parse(observedAt)) observedAt = source.retrievedAt;
    }
  }
  return { observedAt: observedAt ?? benefit.observedAt, sources: [...sources], unknown };
}

export function benefitSummary(input: Benefit, lines: readonly BenefitCostLine[] = []) {
  const benefit = benefitSchema.parse(input);
  const evidence = new Map(benefit.evidence.map((source) => [source.id, source]));
  const sponsorLines = new Map<string, BenefitCostLine>();
  let patientTotalCents = 0;

  for (const raw of lines) {
    const line = costLineSchema.parse(raw);
    if (line.payer === "sponsor") sponsorLines.set(JSON.stringify([line.service, line.cents]), line);
    if (line.payer === "patient") patientTotalCents += line.cents;
  }

  const benefitUnknowns: string[] = [];
  if (benefit.planActivity === "unknown") benefitUnknowns.push("Confirm plan activity.");
  if (benefit.network === "unknown") benefitUnknowns.push("Verify facility and clinician network status.");
  if (benefit.patientShareCents === null) benefitUnknowns.push("Request a service-specific patient cost estimate.");

  const authorizationUnknowns: string[] = [];
  if (benefit.authorizationRequired === "unknown") authorizationUnknowns.push("Ask the payer whether authorization is required.");
  if (benefit.authorizationDecision === "unknown" || benefit.authorizationDecision === "pending") {
    authorizationUnknowns.push("Ask the clinician or payer for a dated authorization response.");
  }
  const authorization = sourcedSection(
    benefit, evidence, "payer", ["authorizationRequired", "authorizationDecision"], authorizationUnknowns,
  );
  const denialEvidence = benefit.authorizationDecision === "denied"
    ? (benefit.evidenceByField.authorizationDecision ?? [])
        .filter((id) => authorization.sources.includes(id))
        .map((id) => evidence.get(id)!.excerpt)
    : [];

  return {
    state: "pending_verification" as const,
    mode: "simulated" as const,
    sections: {
      benefits: {
        ...sourcedSection(benefit, evidence, "payer", ["planActivity", "network", "patientShareCents"], benefitUnknowns),
        service: benefit.service,
        payerResponseRef: benefit.payerResponseRef,
        planActivity: benefit.planActivity,
        network: benefit.network,
        patientShareCents: benefit.patientShareCents,
      },
      trialQuestions: sourcedSection(benefit, evidence, "payer", ["routineCare", "travelReimbursement"], [
        "Ask which routine trial services the plan will consider.",
        "Verify any travel reimbursement and its conditions.",
      ]),
      sponsor: {
        ...sourcedSection(
          benefit, evidence, "sponsor", ["sponsorResponsibility"],
          benefit.sponsorResponsibility === null ? ["Confirm which research costs the sponsor pays."] : [],
        ),
        responsibility: benefit.sponsorResponsibility,
        lines: [...sponsorLines.values()],
      },
      authorization: {
        ...authorization,
        required: benefit.authorizationRequired,
        decision: benefit.authorizationDecision,
        denialEvidence,
        reviewRequestSuggested: benefit.authorizationDecision === "denied",
      },
    },
    patientTotalCents: centsSchema.parse(patientTotalCents),
  };
}
