import { z } from "zod";
import { recoverBorrowedUnitInputSchema } from "@/server/borrowing-loss-input";

export const recoverStockUnitInputSchema = recoverBorrowedUnitInputSchema
  .extend({ lossConfirmationId: z.string().uuid() })
  .strict();

export const recoverMissingStockUnitInputSchema = recoverBorrowedUnitInputSchema
  .extend({ missingReportId: z.string().uuid() })
  .strict();
