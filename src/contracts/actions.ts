import { z } from "zod";
import { centsSchema, evidenceSchema, idSchema, utcSchema, versionSchema } from "./common.ts";

export const digestSchema = z.string().regex(/^[a-f0-9]{64}$/);
export const actionKindSchema = z.enum(["coordinator", "oncologist", "payer", "reservation"]);
export const actionStateSchema = z.enum([
  "draft", "review", "declined", "approved", "stale", "executing", "confirmed", "failed", "uncertain",
]);
export const proposalRequestSchema = z.object({
  caseVersion: versionSchema, scenarioVersion: versionSchema, kind: actionKindSchema, recipient: z.string().min(1),
}).strict();
export const proposalSchema = proposalRequestSchema.extend({
  id: idSchema, digest: digestSchema, disclosures: z.array(z.string()),
  payload: z.object({ subject: z.string(), body: z.string() }).strict(),
  costCents: centsSchema.nullable(), conditions: z.array(z.string()), expiresAt: utcSchema,
  mode: z.literal("simulated"), state: actionStateSchema,
});
export const decisionRequestSchema = z.object({
  decision: z.enum(["approve", "decline"]), expectedVersion: versionSchema, digest: digestSchema,
  idempotencyKey: idSchema,
}).strict();
export const decisionReceiptSchema = decisionRequestSchema.extend({
  id: idSchema, proposalId: idSchema, actor: z.literal("session"),
  at: utcSchema, state: actionStateSchema, mode: z.literal("simulated"),
  externalReference: z.string().nullable(),
});
export const eventSchema = z.object({
  id: idSchema, at: utcSchema, kind: z.string(), proposalId: idSchema.nullable(), reason: z.string(),
});
export const timelineSchema = z.object({
  events: z.array(eventSchema), unresolved: z.array(z.string()), nextCursor: z.string().nullable(),
});
export const benefitSchema = z.object({
  payerResponseRef: z.string().nullable(), observedAt: utcSchema, service: z.string(),
  planActivity: z.enum(["active", "inactive", "unknown"]),
  network: z.enum(["in", "out", "unknown"]),
  authorizationRequired: z.enum(["required", "not_required", "unknown"]),
  authorizationDecision: z.enum(["approved", "denied", "pending", "unknown"]),
  patientShareCents: centsSchema.nullable(), sponsorResponsibility: z.string().nullable(),
  evidenceByField: z.record(z.string(), z.array(idSchema)), evidence: z.array(evidenceSchema),
});

export type ActionKind = z.infer<typeof actionKindSchema>;
export type ActionState = z.infer<typeof actionStateSchema>;
export type ProposalRequest = z.infer<typeof proposalRequestSchema>;
export type Proposal = z.infer<typeof proposalSchema>;
export type DecisionRequest = z.infer<typeof decisionRequestSchema>;
export type DecisionReceipt = z.infer<typeof decisionReceiptSchema>;
export type TimelineEvent = z.infer<typeof eventSchema>;
export type Timeline = z.infer<typeof timelineSchema>;
export type Benefit = z.infer<typeof benefitSchema>;
