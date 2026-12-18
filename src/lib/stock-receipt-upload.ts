import { prepareUnitPhotoUpload } from "@/lib/stock-upload";
import { receiveStockInputSchema } from "@/server/receive-stock-input";

export async function prepareStockReceiptUpload(
  rawInput: unknown,
  photos: File[],
) {
  const input = receiveStockInputSchema.parse(rawInput);
  if (photos.length === 0) {
    throw new Error("Tambahkan minimal satu foto kondisi awal barang.");
  }
  return prepareUnitPhotoUpload(input, [photos]);
}
