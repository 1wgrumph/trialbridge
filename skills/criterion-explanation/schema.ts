import { z } from "zod";
import { findingSchema } from "../../src/contracts/reasoning.ts";

export {
  assessmentRequestSchema as inputSchema,
  assessmentResultSchema as resultSchema,
} from "../../src/contracts/reasoning.ts";

export const criterionResponseSchema = z.object({
  findings: z.array(findingSchema).max(12),
  questions: z.array(z.string()).max(12),
}).strict();
