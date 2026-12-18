import Link from "next/link";
import { PendingLink } from "@/components/pending-link";
import { PaginationChevron } from "@/components/pagination-chevron";
import { WorkspacePageHeading } from "@/components/workspace-page-heading";
import { globalHistoryTitle, historyDetailLink, historyPageHref, stockMovementRoute, stockMovementTitle, type GlobalHistoryState } from "@/lib/global-history-view";
import { unitDisplayName } from "@/lib/unit-display-name";
import { LiveFilterPending, LiveFilterScope } from "@/components/live-filters";
import { GlobalHistoryFilters } from "./history-filters";

const time = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" });
const paginationClass = "ws-button-secondary h-11 w-11 shrink-0 !min-w-11 !p-0";
export function GlobalHistoryView({ state }: { state: GlobalHistoryState }) {
  const ready = state.status === "ready" ? state : null;
  return <main className="mx-auto max-w-[1440px] space-y-6 p-4 md:p-6 lg:p-8">
    <WorkspacePageHeading>
      <h1 className="font-heading text-2xl leading-9 font-semibold text-ws-strong sm:text-[28px]">Riwayat</h1>
      <p className="mt-1 text-sm leading-6">Telusuri peminjaman, pengembalian, dan aktivitas barang.</p>
    </WorkspacePageHeading>
    <section aria-labelledby="history-list-title" aria-busy={state.status === "loading"} className="rounded-lg border border-ws-divider bg-ws-surface">
      <LiveFilterScope>
      <div className="space-y-4 border-b border-ws-divider p-4 md:p-5">
        <div><h2 id="history-list-title" className="font-medium text-ws-strong">Aktivitas barang</h2>
          {ready ? <p className="mt-1 text-xs tabular-nums">{ready.pagination.total} aktivitas · Terbaru lebih dulu</p> : null}</div>
        {ready ? <GlobalHistoryFilters initial={ready.filters} /> : null}
      </div>
      <LiveFilterPending>
      {state.status === "invalid" ? (
        <div className="space-y-3 p-6 text-sm leading-6">
          <p role="alert" className="text-ws-danger">
            Filter riwayat tidak valid. Periksa pencarian, aktivitas,
            tanggal, atau nomor halaman.
          </p>
          <Link href="/history" className="ws-button-secondary">
            Hapus filter
          </Link>
        </div>
      ) : null}
      {state.status === "loading" ? <p role="status" className="p-6 text-sm leading-6">Memuat riwayat aktivitas…</p> : null}
      {state.status === "error" ? <div className="space-y-3 p-6"><p role="alert" className="text-sm leading-6 text-ws-danger">Riwayat belum dapat dimuat. Coba muat ulang halaman.</p><a href="/history" className="ws-button-secondary">Coba lagi</a></div> : null}
      {ready ? <HistoryResults state={ready} /> : null}
      </LiveFilterPending>
      </LiveFilterScope>
    </section>
  </main>;
}
function HistoryResults({ state }: { state: Extract<GlobalHistoryState, { status: "ready" }> }) {
  const { rows, filters, pagination: { page, pageSize, total } } = state;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const start = rows.length ? (page - 1) * pageSize + 1 : 0;
  const end = rows.length ? start + rows.length - 1 : 0;
  const applied = Boolean(
    filters.q || filters.from || filters.to || filters.activity !== "ALL",
  );
  if (page > totalPages) return <div className="space-y-3 p-6"><p className="text-sm leading-6">Halaman ini sudah tidak memiliki aktivitas.</p><Link href={historyPageHref(filters, 1)} className="ws-button-secondary">Ke halaman pertama</Link></div>;
  return <>
    {rows.length ? <ol className="divide-y divide-ws-divider">{rows.map(row => {
      const name = row.unit ? unitDisplayName(row.unit) : row.stock?.itemName ?? "Barang", detail = historyDetailLink(row.detail), date = new Date(row.createdAt);
      return <li key={row.id} className="grid gap-4 p-4 md:p-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,0.8fr)]">
        <div className="min-w-0"><h3 className="break-words text-sm font-semibold text-ws-strong">{name}</h3>
          <p className="mt-1 break-words text-xs leading-5">{row.unit ? row.unit.itemName + " · " + row.unit.unitCode : "Stok kuantitas"}</p>
          <Link href={"/inventory?" + new URLSearchParams({ item: (row.unit ?? row.stock!).itemId })} className="ws-button-secondary mt-3" aria-label={`Lihat barang ${name}`}>Lihat barang</Link></div>
        <div className="min-w-0"><p className="break-words text-sm font-medium text-ws-strong">{row.stock ? stockMovementTitle(row.action, row.stock.from, row.stock.to) : globalHistoryTitle(row.action)}</p>
          {row.stock ? <p className="mt-1 break-words text-xs leading-5 tabular-nums">{row.stock.quantity} unit · {stockMovementRoute(row.stock.from, row.stock.to)}{row.stock.notes ? " · " + row.stock.notes : ""}</p> : null}
          {detail ? <Link href={detail.href} className="ws-button-secondary mt-3" aria-label={`${detail.label} untuk ${name}`}>{detail.label}</Link> : null}</div>
        <dl className="min-w-0 space-y-2 text-xs leading-5"><div><dt>Waktu pencatatan</dt><dd className="mt-1 tabular-nums text-ws-strong">
          {Number.isFinite(date.getTime()) ? <time dateTime={row.createdAt}>{time.format(date)} WIB</time> : "Waktu tidak tersedia"}</dd></div>
          <div><dt>Petugas</dt><dd className="mt-1 break-words text-ws-strong">{row.actorName?.trim() || "Petugas tidak tersedia"}</dd></div></dl>
      </li>;
    })}</ol> : (
      <p className="p-6 text-sm leading-6">
        {applied
          ? "Tidak ada aktivitas yang sesuai dengan filter."
          : "Belum ada aktivitas barang tercatat."}
      </p>
    )}
    <nav aria-label="Halaman riwayat aktivitas" className="flex flex-wrap items-center justify-between gap-3 border-t border-ws-divider p-4 text-xs tabular-nums">
      <p>Menampilkan {start}–{end} dari {total} aktivitas</p>
      <div className="grid grid-cols-[44px_minmax(48px,auto)_44px] items-center gap-3">
        {page > 1 ? <PendingLink href={historyPageHref(filters, page - 1)} aria-label="Halaman riwayat sebelumnya" title="Sebelumnya" className={paginationClass}><PaginationChevron direction="previous" /></PendingLink> : <button type="button" disabled aria-label="Halaman riwayat sebelumnya" className={paginationClass}><PaginationChevron direction="previous" /></button>}
        <span className="text-center">{page} / {totalPages}</span>
        {page < totalPages && page < 1000 ? <PendingLink href={historyPageHref(filters, page + 1)} aria-label="Halaman riwayat berikutnya" title="Berikutnya" className={paginationClass}><PaginationChevron direction="next" /></PendingLink> : <button type="button" disabled aria-label="Halaman riwayat berikutnya" className={paginationClass}><PaginationChevron direction="next" /></button>}
      </div>
      {page === 1000 && totalPages > 1000 ? <p className="w-full leading-5">Persempit filter untuk melihat aktivitas lainnya.</p> : null}
    </nav>
  </>;
}
