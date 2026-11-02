import { z } from "zod";

import { listGuestVisitsInputSchema } from "@/server/list-guest-visits-input";

export const listStockMissingReportsInputSchema = listGuestVisitsInputSchema
  .pick({ page: true, pageSize: true, q: true })
  .extend({
    status: z.enum(["ALL", "MISSING", "LOST", "RECOVERED"]).default("ALL"),
  })
  .strict();
