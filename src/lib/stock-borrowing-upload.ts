import { z } from "zod";
import { issueStockBorrowingInputSchema } from "@/server/issue-stock-borrowing-input";
import { prepareUnitPhotoUpload } from "@/lib/stock-upload";

export type StockBorrowingPayload = z.infer<typeof issueStockBorrowingInputSchema>;

/** One multipart body: JSON `data` plus the evidence photos under `photo-0`. */
export async function prepareStockBorrowingUpload(payload: StockBorrowingPayload, photos: File[], signature: Blob) {
  const data = issueStockBorrowingInputSchema.parse(payload);
  return prepareUnitPhotoUpload(data, [photos], { signature });
}

const successSchema = z.object({ id: z.uuid(), replayed: z.boolean() });

export function confirmedStockBorrowing(body: unknown, payload: StockBorrowingPayload) {
  const parsed = successSchema.safeParse(body);
  return parsed.success && parsed.data.id === payload.requestId;
}
