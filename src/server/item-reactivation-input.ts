import { z } from "zod";

import { listItemsInputSchema } from "@/server/list-items-input";

export const reactivationItemIdSchema = z.string().uuid();

export const reactivateItemInputSchema = z.object({
  requestId: z.string().uuid(),
  expectedUpdatedAt: z.string()
    .datetime({ offset: true })
    .transform(value => new Date(value).toISOString()),
  reason: z.string().trim().min(1).max(1000),
}).strict();

export const listItemReactivationsInputSchema = listItemsInputSchema
  .pick({ page: true, pageSize: true })
  .extend({ itemId: reactivationItemIdSchema })
  .strict();
