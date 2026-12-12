import { z } from "zod";
import { centsSchema, idSchema, knownDateSchema, versionSchema } from "./common.ts";

export const demoRequestSchema = z.object({ sampleId: z.literal("austin") }).strict();
export const caseVersionSchema = z.object({ caseId: idSchema, version: versionSchema });
export const preferencesSchema = z.object({
  diet: z.string(), foodAllergies: z.array(z.string()).nullable(), caregiver: z.boolean(),
  accessibleRoomRequested: z.boolean(), language: z.string(), budgetPerTripCents: centsSchema,
  currency: z.literal("USD"),
});
export const profileSchema = z.object({
  id: idSchema, synthetic: z.literal(true), ageYears: z.number().int().nonnegative(),
  origin: z.string(), scope: z.literal("US"), condition: z.string(), stage: z.string(),
  biomarkers: z.record(z.string(), z.string().nullable()),
  priorTreatment: z.array(z.object({
    agent: z.string(), lastDose: z.iso.date(), line: z.number().int().nullable(), reasonStopped: z.string().nullable(),
  })),
  medications: z.array(z.object({
    name: z.string(), frequency: z.string(), lastDose: z.iso.date().nullable(),
  })),
  currentTherapy: z.string().nullable(), supplements: z.array(z.string()).nullable(),
  imagingDate: knownDateSchema, performanceStatus: z.string().nullable(),
  labResults: z.record(z.string(), z.number()).nullable(),
  preferences: preferencesSchema, visitConfirmed: z.boolean(),
});
export const caseSchema = caseVersionSchema.extend({
  synthetic: z.literal(true),
  profileVersion: versionSchema,
  profile: profileSchema,
  selectedSiteId: idSchema.nullable(),
  scenarioId: idSchema.nullable(),
  permissions: z.object({ localSimulation: z.literal(true) }),
});

export type DemoRequest = z.infer<typeof demoRequestSchema>;
export type CaseVersion = z.infer<typeof caseVersionSchema>;
export type SyntheticProfile = z.infer<typeof profileSchema>;
export type DemoCase = z.infer<typeof caseSchema>;
