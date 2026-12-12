import { z } from "zod";

export const idSchema = z.string().min(1).max(160);
export const versionSchema = z.number().int().positive();
export const centsSchema = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
export const utcSchema = z.iso.datetime();
export const providerModeSchema = z.enum(["live", "snapshot", "unavailable", "simulated"]);
export const evidenceSchema = z.object({
  id: idSchema,
  sourceType: z.enum(["registry", "support", "fixture", "payer", "sponsor"]),
  url: z.url().optional(),
  fixture: z.string().min(1).optional(),
  retrievedAt: utcSchema,
  sourceUpdatedAt: z.string().min(1).optional(),
  locator: z.string().min(1),
  excerpt: z.string().min(1),
  mode: providerModeSchema,
}).refine((entry) => Boolean(entry.url || entry.fixture), "Evidence needs a source pointer");
export const unknownSchema = z.object({ status: z.literal("unknown") }).strict();
export const knownDateSchema = z.discriminatedUnion("status", [
  unknownSchema,
  z.object({ status: z.literal("known"), value: z.iso.date() }).strict(),
]);

export type Evidence = z.infer<typeof evidenceSchema>;
export type ProviderMode = z.infer<typeof providerModeSchema>;
