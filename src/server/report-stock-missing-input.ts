import { z } from "zod";

export const reportStockMissingInputSchema = z.object({
  requestId: z.string().uuid(),
  unitId: z.string().uuid(),
  expectedUpdatedAt: z.string()
    .datetime({ offset: true })
    .transform(value => new Date(value).toISOString()),
  notes: z.string().trim().min(1).max(2000),
}).strict();
