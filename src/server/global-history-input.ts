import { z } from "zod";

import { listItemsInputSchema } from "@/server/list-items-input";

const optionalDate = z.union([z.literal(""), z.iso.date()]).default("");

export const globalHistoryInputSchema = listItemsInputSchema
  .pick({ page: true, q: true })
  .extend({
    activity: z.enum(["ALL", "BORROWING", "RETURN", "LOSS", "MAINTENANCE", "INVENTORY"]).default("ALL"),
    from: optionalDate,
    to: optionalDate,
    pageSize: z.literal("10").default("10").transform(() => 10 as const),
  })
  .strict()
  .superRefine(({ from, to }, context) => {
    if (from && to && from > to) {
      context.addIssue({
        code: "custom",
        path: ["to"],
        message: "Tanggal akhir harus sama atau setelah tanggal awal.",
      });
    }
  });

export type GlobalHistoryInput = z.infer<typeof globalHistoryInputSchema>;

export function historyDateBounds(from: string, to: string) {
  const fromDate = from ? new Date(`${from}T00:00:00+07:00`) : undefined;
  const toExclusive = to
    ? new Date(new Date(`${to}T00:00:00+07:00`).getTime() + 86_400_000)
    : undefined;

  return { from: fromDate, toExclusive };
}
