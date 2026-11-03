import { historyEventTitle } from "@/lib/item-unit-history-view";

export const historyActivityOptions = [
  { value: "ALL", label: "Semua aktivitas" },
  { value: "BORROWING", label: "Peminjaman" },
  { value: "RETURN", label: "Pengembalian" },
  { value: "LOSS", label: "Kehilangan & penyelesaian" },
  { value: "MAINTENANCE", label: "Inspeksi & perawatan" },
  { value: "INVENTORY", label: "Pencatatan barang" },
] as const;
export type HistoryActivity = (typeof historyActivityOptions)[number]["value"];
export type HistoryFilters = { q: string; activity: HistoryActivity; from: string; to: string };
export const defaultHistoryFilters: HistoryFilters = { q: "", activity: "ALL", from: "", to: "" };
export type HistoryRow = {
  id: string; action: string; createdAt: string; actorName: string | null;
  unit: { id: string; itemId: string; itemName: string; name: string | null; serialNumber: string | null; unitCode: string };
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
  BORROWING_WRITE_OFF_PROPOSED: "Penghapusan kewajiban diajukan",
  BORROWING_WRITE_OFF_APPROVED: "Penghapusan kewajiban disetujui",
  BORROWING_WRITE_OFF_REJECTED: "Penghapusan kewajiban ditolak",
};
export function globalHistoryTitle(action: string) {
  switch (action) {
    case "ITEM_UNIT_MISSING_REPORTED":
      return "Stok dilaporkan tidak ditemukan";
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
    case "maintenance": return { href: `/maintenance/${id}`, label: "Detail perawatan" };
  }
}
