import { z } from "zod";
import { receiveStockReturnInputSchema } from "@/server/receive-stock-return-input";
import { prepareUnitPhotoUpload } from "@/lib/stock-upload";

export type StockReturnPayload = z.infer<typeof receiveStockReturnInputSchema>;

/** One multipart body: JSON `data` plus the evidence photos under `photo-0` (optional when all lines are GOOD). */
export async function prepareStockReturnUpload(payload: StockReturnPayload, photos: File[], signature: Blob) {
  const data = receiveStockReturnInputSchema.parse(payload);
  if (data.lines.some(line => line.condition !== "GOOD") && photos.length === 0) {
    throw new Error("Tambahkan foto jika ada barang yang dikembalikan dalam kondisi rusak.");
  }
  return prepareUnitPhotoUpload(data, [photos], { allowEmptyPhotos: true, signature });
}

const successSchema = z.object({ id: z.uuid(), replayed: z.boolean() });

export function confirmedStockReturn(body: unknown, payload: StockReturnPayload) {
  const parsed = successSchema.safeParse(body);
  return parsed.success && parsed.data.id === payload.requestId;
}
