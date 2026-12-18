import { historyEventTitle } from "@/lib/item-unit-history-view";

export const historyActivityOptions = [
  { value: "ALL", label: "Semua aktivitas" },
  { value: "BORROWING", label: "Peminjaman" },
  { value: "RETURN", label: "Pengembalian" },
  { value: "LOSS", label: "Kehilangan & penyelesaian" },
  { value: "MAINTENANCE", label: "Inspeksi & maintenance" },
  { value: "INVENTORY", label: "Pencatatan barang" },
] as const;
export type HistoryActivity = (typeof historyActivityOptions)[number]["value"];
export type HistoryFilters = { q: string; activity: HistoryActivity; from: string; to: string };
export const defaultHistoryFilters: HistoryFilters = { q: "", activity: "ALL", from: "", to: "" };
export type HistoryRow = {
  id: string; action: string; createdAt: string; actorName: string | null;
  unit: { id: string; itemId: string; itemName: string; name: string | null; serialNumber: string | null; unitCode: string } | null;
  stock?: { itemId: string; itemName: string; from: string; to: string; quantity: number; notes: string | null };
  detail: { type: "guest" | "loss" | "maintenance"; id: string } | null;
};
export type GlobalHistoryState =
  | { status: "invalid" | "loading" | "error" }
  | { status: "ready"; filters: HistoryFilters; rows: HistoryRow[]; pagination: { page: number; pageSize: 10; total: number } };
const lossTitles: Record<string, string> = {
  BORROWING_LOSS_REPORTED: "Kehilangan dilaporkan",
  BORROWING_LOSS_APPROVED: "Laporan kehilangan disetujui",
  BORROWING_LOSS_REJECTED: "Laporan kehilangan ditolak",
  BORROWING_LOSS_CANCELLED: "Laporan kehilangan dibatalkan",
  BORROWING_PHYSICALLY_RECOVERED: "Barang hilang diterima kembali",
  BORROWING_COMPENSATION_PROPOSED: "Kompensasi diajukan",
  BORROWING_COMPENSATION_APPROVED: "Kompensasi disetujui",
  BORROWING_COMPENSATION_REJECTED: "Kompensasi ditolak",
  BORROWING_REPLACEMENT_PROPOSED: "Barang pengganti diajukan",
  BORROWING_REPLACEMENT_APPROVED: "Barang pengganti disetujui",
  BORROWING_REPLACEMENT_REJECTED: "Barang pengganti ditolak",
  BORROWING_WRITE_OFF_PROPOSED: "Write-off diajukan",
  BORROWING_WRITE_OFF_APPROVED: "Write-off disetujui",
  BORROWING_WRITE_OFF_REJECTED: "Write-off ditolak",
};
const stockStatusLabels: Record<string, string> = {
  OPENING: "Stok awal", AVAILABLE: "Siap dipinjam", BORROWED: "Dipinjam",
  MAINTENANCE: "Dalam maintenance", PENDING_VERIFICATION: "Pending verifikasi", ADJUSTMENT: "Penyesuaian",
};
export function stockMovementTitle(action: string, from: string, to: string) {
  switch (action) {
    case "STOCK_OPENING": return "Stok awal";
    case "STOCK_STOCK_IN": return "Stok diterima";
    case "STOCK_BORROW": return "Stok dipinjamkan ke tamu";
    case "STOCK_RETURN": return "Stok dikembalikan tamu";
    case "STOCK_MAINTENANCE_RELEASE": return "Maintenance diverifikasi layak";
    case "STOCK_STOCK_ADJUSTMENT": return "Penyesuaian stok";
    case "STOCK_CONDITION_TRANSFER":
      if (from === "PENDING_VERIFICATION") return "Verifikasi: belum layak, kembali maintenance";
      if (to === "PENDING_VERIFICATION") return "Maintenance selesai, pending verifikasi";
      return "Stok masuk maintenance";
    default: return "Pergerakan stok";
  }
}
export function stockMovementRoute(from: string, to: string) {
  return (stockStatusLabels[from] ?? from) + " → " + (stockStatusLabels[to] ?? to);
}
export function globalHistoryTitle(action: string) {
  switch (action) {
    case "ITEM_UNIT_MISSING_REPORTED":
      return "Stok dilaporkan hilang";
    case "ITEM_UNIT_LOST_CONFIRMED":
      return "Stok dikonfirmasi hilang";
    case "ITEM_UNIT_PHYSICALLY_RECOVERED":
      return "Stok diterima kembali";
    case "ITEM_UNIT_RETIRED":
      return "Unit dipensiunkan";
    default:
      return Object.prototype.hasOwnProperty.call(lossTitles, action)
        ? lossTitles[action]
        : historyEventTitle(action);
  }
}
export function historyPageHref(filters: HistoryFilters, page: number) {
  const query = new URLSearchParams();
  if (filters.q) query.set("q", filters.q);
  if (filters.activity !== "ALL") query.set("activity", filters.activity);
  if (filters.from) query.set("from", filters.from);
  if (filters.to) query.set("to", filters.to);
  if (page > 1) query.set("page", String(page));
  return query.size ? `/history?${query}` : "/history";
}
export function historyDetailLink(detail: HistoryRow["detail"]) {
  if (!detail) return null;
  const id = encodeURIComponent(detail.id);
  switch (detail.type) {
    case "guest": return { href: `/guests/${id}`, label: "Detail tamu" };
    case "loss": return { href: `/loss/${id}`, label: "Detail kehilangan" };
    case "maintenance": return { href: `/maintenance/${id}`, label: "Detail maintenance" };
  }
}
