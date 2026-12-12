import { z } from "zod";
import { proposalRequestSchema, proposalSchema } from "../../src/contracts/actions.ts";
import { actionReviewEvent } from "./manifest.ts";

export const actionReviewInputSchema = z.object({
  event: z.literal(actionReviewEvent),
  request: proposalRequestSchema,
}).strict();

export const actionReviewResultSchema = proposalSchema.extend({ state: z.literal("review") }).strict();

export type ActionReviewInput = z.infer<typeof actionReviewInputSchema>;
export type ActionReviewResult = z.infer<typeof actionReviewResultSchema>;
