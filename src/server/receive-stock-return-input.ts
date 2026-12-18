import { z } from "zod";

const stockReturnLineInputSchema = z
  .object({
    borrowingLineId: z.string().uuid(),
    quantity: z.number().int().positive(),
    condition: z.enum(["GOOD", "MINOR_DAMAGE", "DAMAGED", "MISSING_PART"]),
    needsCare: z.boolean().default(false),
    locationId: z.string().uuid().optional(),
  })
  .strict();

export const receiveStockReturnInputSchema = z
  .object({
    requestId: z.string().uuid(),
    guestVisitId: z.string().uuid(),
    defaultLocationId: z.string().uuid(),
    signerName: z.string().trim().min(1).max(100).optional(),
    lines: z.array(stockReturnLineInputSchema).min(1).max(100),
  })
  .strict();

export type ReceiveStockReturnInput = z.infer<typeof receiveStockReturnInputSchema>;
