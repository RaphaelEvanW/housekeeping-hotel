import { z } from "zod";

import { reportStockMissingInputSchema } from "@/server/report-stock-missing-input";

export const confirmStockLossInputSchema = reportStockMissingInputSchema
  .omit({ unitId: true })
  .extend({ missingReportId: z.string().uuid() })
  .strict();
