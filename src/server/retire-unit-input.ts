import { z } from "zod";

const evidencePhotoIdsSchema = z.array(z.string().uuid())
  .max(10)
  .refine(ids => new Set(ids).size === ids.length, {
    message: "Foto bukti tidak boleh dipilih berulang.",
  });

export const retireUnitInputSchema = z.object({
  requestId: z.string().uuid(),
  unitId: z.string().uuid(),
  expectedUpdatedAt: z.string()
    .datetime({ offset: true })
    .transform(value => new Date(value).toISOString()),
  notes: z.string().trim().min(1).max(2000),
  evidencePhotoIds: evidencePhotoIdsSchema.default([]),
}).strict();

export function retirementPhotoIds(values: unknown): string[] {
  const parsed = z.object({
    evidencePhotoIds: evidencePhotoIdsSchema,
  }).safeParse(values);
  return parsed.success ? parsed.data.evidencePhotoIds : [];
}
