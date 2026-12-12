import { z } from "zod";
import { centsSchema, idSchema, utcSchema, versionSchema } from "./common.ts";
import { scenarioPatchSchema } from "./reasoning.ts";

export const budgetSchema = z.object({
  startDate: z.iso.date(), endDate: z.iso.date(), amountCents: centsSchema, currency: z.literal("USD"),
});
export const visitSchema = z.object({
  id: idSchema, siteId: idSchema, date: z.iso.date(), zone: z.string(), source: z.string(),
  confirmed: z.boolean(), requiredAttendees: z.array(z.enum(["patient", "caregiver"])),
});
export const scenarioSchema = z.object({
  id: idSchema, parentVersion: versionSchema, version: versionSchema,
  patch: scenarioPatchSchema.nullable(), budget: budgetSchema, visits: z.array(visitSchema),
});
export const quoteLineSchema = z.object({
  id: idSchema, label: z.string(), visitId: idSchema.nullable(), quantity: z.number().int().nonnegative(),
  unitCents: centsSchema.nullable(), basis: z.enum(["per_visit", "per_period"]),
  kind: z.enum(["cost", "confirmed_discount", "later_reimbursement", "pending_aid"]),
});
export const quoteSchema = z.object({
  provider: z.string(), mode: z.enum(["snapshot", "simulated", "unavailable"]),
  visitId: idSchema.nullable(), lines: z.array(quoteLineSchema), cancellationTerms: z.string().nullable(),
  expiresAt: utcSchema.nullable(), assistanceStatus: z.enum(["unknown", "pending", "confirmed"]),
  missingItems: z.array(z.string()),
});
export const tripTotalSchema = z.object({
  upfrontCents: centsSchema, discountCents: centsSchema, reimbursementCents: centsSchema, pendingAidCents: centsSchema,
  completeness: z.enum(["complete", "lower_bound"]), budgetStatus: z.enum(["within", "over", "undetermined"]),
  missingItems: z.array(z.string()), remainingConstraints: z.array(z.string()),
});
export const tripPriceRequestSchema = z.object({ scenario: scenarioSchema, quotes: z.array(quoteSchema) });
export const travelReplanRequestSchema = z.object({
  scenario: scenarioSchema, patch: scenarioPatchSchema, quotes: z.array(quoteSchema),
});
export const travelReplanResultSchema = z.object({
  scenario: scenarioSchema, before: tripTotalSchema, after: tripTotalSchema, staleProposalIds: z.array(idSchema),
  changedVisitIds: z.array(idSchema),
});

export type Scenario = z.infer<typeof scenarioSchema>;
export type Visit = z.infer<typeof visitSchema>;
export type Quote = z.infer<typeof quoteSchema>;
export type QuoteLine = z.infer<typeof quoteLineSchema>;
export type TripTotal = z.infer<typeof tripTotalSchema>;
export type TripPriceRequest = z.infer<typeof tripPriceRequestSchema>;
export type TravelReplanRequest = z.infer<typeof travelReplanRequestSchema>;
export type TravelReplanResult = z.infer<typeof travelReplanResultSchema>;
