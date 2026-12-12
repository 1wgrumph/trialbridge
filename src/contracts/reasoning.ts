import { z } from "zod";
import { centsSchema, evidenceSchema, idSchema, providerModeSchema, versionSchema } from "./common.ts";

export const findingSchema = z.object({
  criterionId: idSchema, criterionRef: idSchema, factRef: idSchema.nullable(),
  state: z.enum(["supports", "possible_conflict", "unknown", "needs_review"]),
  explanation: z.string(), question: z.string().nullable(), evidenceIds: z.array(idSchema),
}).strict();
export const assessmentRequestSchema = z.object({ siteId: idSchema, profileVersion: versionSchema }).strict();
export const assessmentResultSchema = z.object({
  findings: z.array(findingSchema), questions: z.array(z.string()),
  evidence: z.array(evidenceSchema), mode: providerModeSchema,
});
export const scenarioPatchSchema = z.object({
  moveVisit: z.object({ visitId: idSchema, days: z.number().int().min(-30).max(30) }).strict().optional(),
  budgetCents: centsSchema.optional(), caregiver: z.boolean().optional(),
}).strict().refine((patch) => Object.values(patch).some((value) => value !== undefined), "Provide a change");
export const scenarioRequestSchema = z.object({
  baseVersion: versionSchema, selectedSiteIds: z.array(idSchema).max(3),
  edit: z.union([scenarioPatchSchema, z.string().min(1).max(400)]),
}).strict();
export const supportClaimSchema = z.object({
  evidenceId: idSchema, excerpt: z.string().min(1), claim: z.string().min(1),
}).strict();

export type Finding = z.infer<typeof findingSchema>;
export type AssessmentRequest = z.infer<typeof assessmentRequestSchema>;
export type AssessmentResult = z.infer<typeof assessmentResultSchema>;
export type ScenarioPatch = z.infer<typeof scenarioPatchSchema>;
export type ScenarioRequest = z.infer<typeof scenarioRequestSchema>;
export type SupportClaim = z.infer<typeof supportClaimSchema>;
