import { z } from "zod";

export const receiveStockInputSchema = z.object({
  requestId: z.string().uuid(),
  itemId: z.string().uuid(),
  initialLocationId: z.string().uuid(),
  quantity: z.number().int().min(1).max(100),
}).strict();
