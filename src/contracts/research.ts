import { z } from "zod";
import { evidenceSchema, idSchema, providerModeSchema, utcSchema } from "./common.ts";

export const publicContactSchema = z.object({
  name: z.string().nullable(), email: z.email().nullable(), phone: z.string().nullable(),
});
export const studySchema = z.object({
  nctId: z.string().regex(/^NCT\d{8}$/), title: z.string(), phase: z.string().nullable(),
  briefSummary: z.string().optional(), interventions: z.array(z.string()).optional(),
  minimumAge: z.string().optional(), maximumAge: z.string().optional(),
  condition: z.string(), overallStatus: z.string(), criteriaText: z.string(),
  lastUpdated: z.string().nullable(), centralContacts: z.array(publicContactSchema), evidenceIds: z.array(idSchema),
});
export const siteSchema = z.object({
  id: idSchema, nctId: studySchema.shape.nctId, facility: z.string(), city: z.string(),
  state: z.string().nullable(), country: z.string(), localStatus: z.string().nullable(),
  contacts: z.array(publicContactSchema),
  coordinates: z.object({ latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180) }).nullable(),
  evidenceIds: z.array(idSchema),
});
export const discoveryRequestSchema = z.object({
  condition: z.string().min(1).max(120), region: z.enum(["local", "texas", "regional", "us"]),
  radiusMiles: z.number().positive().optional(), cursor: z.string().max(2048).optional(),
}).strict();
export const providerUnavailableSchema = z.object({
  status: z.literal("unavailable"), mode: z.literal("unavailable"), retryable: z.boolean(),
});
export const discoveryResultSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("ok"), mode: z.enum(["live", "snapshot"]), studies: z.array(studySchema),
    sites: z.array(siteSchema), evidence: z.array(evidenceSchema), partial: z.boolean(),
    nextCursor: z.string().nullable(), retrievedAt: utcSchema,
  }),
  providerUnavailableSchema,
]);
export const resourceCategorySchema = z.enum(["navigation", "lodging", "transport", "financial-assistance"]);
export const resourcesRequestSchema = z.object({
  siteId: idSchema, facility: z.string().min(1).max(140), city: z.string().min(1).max(80),
  state: z.string().max(80), categories: z.array(resourceCategorySchema).min(1).max(4),
}).strict();
export const resourceSchema = z.object({
  id: idSchema, category: resourceCategorySchema, title: z.string(), claim: z.string(),
  restrictions: z.array(z.string()), evidenceIds: z.array(idSchema).min(1),
});
export const resourcesResultSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("ok"), mode: providerModeSchema.extract(["live", "snapshot"]),
    transport: z.enum(["mcp", "https", "fixture"]),
    resources: z.array(resourceSchema), evidence: z.array(evidenceSchema),
  }),
  providerUnavailableSchema,
]);

export type Study = z.infer<typeof studySchema>;
export type Site = z.infer<typeof siteSchema>;
export type DiscoveryRequest = z.infer<typeof discoveryRequestSchema>;
export type DiscoveryResult = z.infer<typeof discoveryResultSchema>;
export type ResourcesRequest = z.infer<typeof resourcesRequestSchema>;
export type ResourcesResult = z.infer<typeof resourcesResultSchema>;
export type Resource = z.infer<typeof resourceSchema>;
