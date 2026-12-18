import type { Metadata } from "next";
import { PendingLink } from "@/components/pending-link";
import Link from "next/link";
import { redirect } from "next/navigation";
import { WorkspacePageHeading } from "@/components/workspace-page-heading";
import { getAccessibleDepartments, hasPermission } from "@/lib/permissions";
import { maintenanceLabels } from "@/lib/maintenance-workflow";
import { unitDisplayName } from "@/lib/unit-display-name";
import { listMaintenance, maintenanceListInputSchema } from "@/server/maintenance-log";
import { listStockMaintenance, type StockMaintenanceFilter } from "@/server/list-stock-maintenance";
import { requireActiveUser } from "@/server/require-active-user";
import { getStockLocations } from "@/server/stock-locations";
import { CompleteStockMaintenanceDialog, StartStockMaintenanceDialog, VerifyStockMaintenanceDialog } from "./stock-maintenance-dialogs";
import { StatusFilter } from "../guests/status-filter";
export const metadata: Metadata = { title: "Inspeksi & Maintenance | Housekeeping" };
const stockFilters: Record<StockMaintenanceFilter, string> = {
  ACTIVE: "Sedang maintenance", PENDING_VERIFICATION: "Pending verifikasi", COMPLETED: "Selesai", ALL: "Semua",
};
const stockStatusLabels = { IN_MAINTENANCE: "Dalam maintenance", PARTIALLY_RELEASED: "Sebagian selesai", COMPLETED: "Selesai", DRAFT: "Draf" } as const;
const sourceLabels = { AVAILABLE: "Dari stok siap", RETURN: "Dari pengembalian" } as const;
const time = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" });
export default async function MaintenancePage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireActiveUser();
  if (!hasPermission(user.roles, "maintenance:view")) redirect("/access-denied");
  const raw = await searchParams;
  const rawStock = Array.isArray(raw.stok) ? raw.stok[0] : raw.stok;
  const stockFilter: StockMaintenanceFilter = rawStock && rawStock in stockFilters ? rawStock as StockMaintenanceFilter : "ACTIVE";
  const canStart = hasPermission(user.roles, "maintenance:handover");
  const canComplete = hasPermission(user.roles, "maintenance:receive");
  const canVerify = hasPermission(user.roles, "inspection:verify");
  const [stockEntries, locations] = await Promise.all([
    listStockMaintenance({ departments: getAccessibleDepartments(user.roles), filter: stockFilter }),
    canStart || canVerify ? getStockLocations() : Promise.resolve([]),
  ]);
  const parsed = maintenanceListInputSchema.safeParse({ q: raw.q, status: raw.status, page: raw.page, pageSize: "10" });
  if (!parsed.success) return <main className="mx-auto max-w-[1440px] space-y-4 p-4 md:p-6 lg:p-8">
    <h1 className="text-2xl font-semibold text-ws-strong">Inspeksi & Maintenance</h1>
    <p role="alert" className="text-sm text-ws-danger">Pencarian, status, atau halaman tidak valid.</p>
    <Link href="/maintenance" className="ws-button-secondary">Reset filter</Link>
  </main>;
  const { q, status, page } = parsed.data;
  const result = await listMaintenance({ q, status, page: String(page), pageSize: "10" });
  const href = (target: number) => "/maintenance?" + new URLSearchParams({ q, status, page: String(target) });
  const { total, totalPages, hasNextPage } = result.pagination;
  if (page > Math.max(1, totalPages)) redirect(href(1));
  return <main className="mx-auto max-w-[1440px] space-y-6 p-4 md:p-6 lg:p-8">
    <header className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-ws-divider bg-ws-surface p-4 md:p-5">
      <WorkspacePageHeading>
        <p className="mb-1 text-xs font-medium text-ws-primary">Operasional stok</p>
        <h1 className="font-heading text-2xl leading-9 font-semibold text-ws-strong sm:text-[28px]">Inspeksi & Maintenance</h1>
        <p className="mt-1 text-sm leading-6">Pantau jumlah barang yang sedang maintenance, yang pending verifikasi Supervisor, dan yang sudah kembali siap dipinjam.</p>
      </WorkspacePageHeading>
      {canStart ? <StartStockMaintenanceDialog locations={locations} /> : null}
    </header>
    <section aria-labelledby="stock-maintenance-title" className="rounded-lg border border-ws-divider bg-ws-surface">
      <div className="space-y-3 border-b border-ws-divider bg-ws-inset/55 p-4 md:p-5">
        <div><h2 id="stock-maintenance-title" className="font-medium text-ws-strong">Maintenance stok</h2>
          <p className="mt-1 text-xs tabular-nums">{stockEntries.length} catatan · Terbaru lebih dulu</p></div>
        <nav aria-label="Filter maintenance stok" className="flex flex-wrap gap-2">
          {(Object.keys(stockFilters) as StockMaintenanceFilter[]).map(key => <Link key={key} href={"/maintenance?" + new URLSearchParams({ stok: key })}
            aria-current={key === stockFilter ? "page" : undefined}
            className={"inline-flex min-h-11 items-center rounded-md border px-3 text-sm " + (key === stockFilter ? "border-ws-primary bg-ws-primary text-white" : "border-ws-control text-ws-strong hover:bg-ws-inset")}>{stockFilters[key]}</Link>)}
        </nav>
      </div>
      {stockEntries.length ? <ol className="divide-y divide-ws-divider">
        {stockEntries.map(entry => <li key={entry.id} className="space-y-3 p-4 md:p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0"><h3 className="break-words text-sm font-semibold text-ws-strong">{entry.item.name}</h3>
              <p className="mt-1 text-xs">{sourceLabels[entry.sourceType]} · {entry.location.name} · {entry.item.department}</p>
              <p className="mt-1 text-xs">{time.format(entry.createdAt)} WIB · {entry.createdBy.name}</p></div>
            <span className="rounded bg-ws-inset px-2 py-1 text-xs text-ws-strong">{stockStatusLabels[entry.status]}</span>
          </div>
          <dl className="grid grid-cols-2 gap-2 text-xs tabular-nums sm:grid-cols-4">
            <div className="rounded-md bg-ws-inset p-2"><dt>Dalam maintenance</dt><dd className="mt-1 text-base font-semibold text-ws-strong">{entry.inCareQuantity}</dd></div>
            <div className="rounded-md bg-ws-inset p-2"><dt>Pending verifikasi</dt><dd className="mt-1 text-base font-semibold text-ws-strong">{entry.pendingQuantity}</dd></div>
            <div className="rounded-md bg-ws-inset p-2"><dt>Siap dipinjam</dt><dd className="mt-1 text-base font-semibold text-ws-strong">{entry.releasedQuantity}</dd></div>
            <div className="rounded-md bg-ws-inset p-2"><dt>Total</dt><dd className="mt-1 text-base font-semibold text-ws-strong">{entry.quantity}</dd></div>
          </dl>
          <p className="whitespace-pre-wrap break-words text-sm leading-6">{entry.notes}</p>
          <div className="flex flex-wrap gap-3">
            {canComplete && entry.inCareQuantity > 0 ? <CompleteStockMaintenanceDialog entryId={entry.id} itemName={entry.item.name} remaining={entry.inCareQuantity} /> : null}
            {canVerify && entry.pendingQuantity > 0 ? <VerifyStockMaintenanceDialog entryId={entry.id} itemName={entry.item.name} remaining={entry.pendingQuantity} locations={locations} /> : null}
          </div>
        </li>)}
      </ol> : <div className="space-y-1 p-6 md:p-8">
        <p className="text-sm font-medium text-ws-strong">Tidak ada catatan maintenance stok</p>
        <p className="text-sm leading-6">Barang dari pengembalian yang dicentang Perlu maintenance atau yang dikirim lewat Mulai maintenance stok akan muncul di sini.</p>
      </div>}
    </section>
    <section aria-labelledby="maintenance-list-title" className="rounded-lg border border-ws-divider bg-ws-surface">
      <div className="space-y-4 border-b border-ws-divider bg-ws-inset/55 p-4 md:p-5">
        <div><h2 id="maintenance-list-title" className="font-medium text-ws-strong">Riwayat maintenance unit fisik (data lama)</h2>
          <p className="mt-1 text-xs tabular-nums">{total} catatan · Terbaru lebih dulu</p></div>
        <form action="/maintenance" className="flex flex-wrap items-end gap-3">
          <div className="min-w-0 flex-1 basis-64">
            <label htmlFor="maintenance-search" className="block text-xs font-medium">Cari unit</label>
            <input id="maintenance-search" name="q" type="search" maxLength={100} defaultValue={q}
              placeholder="Nama barang, nomor seri, atau kode unit"
              className="mt-2 min-h-11 w-full rounded-md border border-ws-control bg-ws-inset px-3 text-sm text-ws-strong focus-visible:outline-2 focus-visible:outline-ws-primary" />
          </div>
          <StatusFilter key={status} label="Status maintenance" initialValue={status}
            options={Object.entries({ ALL: "Semua status", ...maintenanceLabels }).map(([value, label]) => ({ value, label }))} />
          <button type="submit" className="ws-button-gold">Terapkan</button>
        </form>
      </div>
      {result.maintenance.length ? <ol className="divide-y divide-ws-divider">
        {result.maintenance.map(row => {
          const code = "HK-" + String(row.unitNumber).padStart(6, "0");
          const name = unitDisplayName({ name: row.unitName, serialNumber: row.serialNumber, unitCode: code });
          return <li key={row.id} className="p-4 md:p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0"><h3 className="break-words text-sm font-semibold text-ws-strong">{name}</h3>
                <p className="mt-1 break-words text-xs">{row.itemName} · {code}</p>
                <p className="mt-2 text-xs">{time.format(row.startedAt)} WIB · {row.recordedBy}</p></div>
              <span className="rounded bg-ws-inset px-2 py-1 text-xs text-ws-strong">{maintenanceLabels[row.status]}</span>
            </div>
            {row.verificationResult === "UNFIT_FOR_USE" ? <p className="mt-2 text-xs text-ws-danger">Hasil verifikasi terakhir: belum layak pakai.</p> : null}
            <Link href={"/maintenance/" + row.id} className="ws-button-secondary mt-3">Detail maintenance<span className="sr-only"> {name}</span></Link>
          </li>;
        })}
      </ol> : <div className="space-y-1 p-6 md:p-8">
        <p className="text-sm font-medium text-ws-strong">{q || status !== "ALL" ? "Tidak ada maintenance yang cocok" : "Belum ada riwayat maintenance"}</p>
        <p className="text-sm leading-6">{q || status !== "ALL" ? "Ubah kata kunci atau status maintenance untuk melihat catatan lain." : "Riwayat akan muncul setelah unit diserahkan untuk maintenance."}</p>
      </div>}
      {total > 0 ? <nav aria-label="Halaman riwayat maintenance" className="flex flex-wrap items-center justify-between gap-3 border-t border-ws-divider p-4 text-xs tabular-nums">
        <p>Menampilkan {total ? (page - 1) * 10 + 1 : 0}–{Math.min(page * 10, total)} dari {total} catatan</p>
        <div className="flex items-center gap-3">
          {page > 1 ? <PendingLink href={href(page - 1)} className="ws-button-secondary">Sebelumnya</PendingLink> : <button disabled className="ws-button-secondary">Sebelumnya</button>}
          <span>{page} / {Math.max(1, totalPages)}</span>
          {hasNextPage && page < 1000 ? <PendingLink href={href(page + 1)} className="ws-button-secondary">Berikutnya</PendingLink> : <button disabled className="ws-button-secondary">Berikutnya</button>}
        </div>
        {page === 1000 && hasNextPage ? <p>Persempit pencarian untuk melihat catatan lainnya.</p> : null}
      </nav> : null}
    </section>
  </main>;
}
