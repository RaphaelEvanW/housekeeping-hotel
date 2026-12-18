import { StockMaintenanceError } from "@/server/stock-maintenance";

const messages: Record<StockMaintenanceError["code"], { status: number; message: string }> = {
  AUDIT_FROZEN: { status: 409, message: "Stok barang ini sedang dibekukan karena audit aktif." },
  ITEM_UNAVAILABLE: { status: 409, message: "Barang tidak tersedia atau tidak aktif." },
  LOCATION_UNAVAILABLE: { status: 409, message: "Lokasi penyimpanan tidak tersedia." },
  STOCK_UNAVAILABLE: { status: 409, message: "Jumlah stok tidak mencukupi." },
  ENTRY_NOT_FOUND: { status: 404, message: "Catatan maintenance tidak ditemukan." },
  RELEASE_EXCEEDS_REMAINING: { status: 409, message: "Jumlah melebihi sisa yang masih dalam maintenance." },
  VERIFY_EXCEEDS_PENDING: { status: 409, message: "Jumlah melebihi yang pending verifikasi." },
  REQUEST_MISMATCH: { status: 409, message: "ID permintaan ini sudah dipakai untuk operasi lain." },
};

export function stockMaintenanceFailure(error: unknown) {
  if (!(error instanceof StockMaintenanceError)) return null;
  const { status, message } = messages[error.code];
  return { status, body: { error: error.code, message } };
}
