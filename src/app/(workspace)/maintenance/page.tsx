import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { WorkspacePageHeading } from "@/components/workspace-page-heading";
import { hasPermission } from "@/lib/permissions";
import { maintenanceLabels } from "@/lib/maintenance-workflow";
import { unitDisplayName } from "@/lib/unit-display-name";
import { listMaintenance, maintenanceListInputSchema } from "@/server/maintenance-log";
import { requireActiveUser } from "@/server/require-active-user";
import { StatusFilter } from "../guests/status-filter";
export const metadata: Metadata = { title: "Inspeksi & Perawatan | Housekeeping" };
const time = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" });
export default async function MaintenancePage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireActiveUser();
  if (!hasPermission(user.roles, "maintenance:view")) redirect("/access-denied");
  const raw = await searchParams;
  const parsed = maintenanceListInputSchema.safeParse({ q: raw.q, status: raw.status, page: raw.page, pageSize: "10" });
  if (!parsed.success) return <main className="mx-auto max-w-[1440px] space-y-4 p-4 md:p-6 lg:p-8">
    <h1 className="text-2xl font-semibold text-ws-strong">Inspeksi & Perawatan</h1>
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
        <p className="mb-1 text-xs font-medium text-ws-primary">Operasional unit fisik</p>
        <h1 className="font-heading text-2xl leading-9 font-semibold text-ws-strong sm:text-[28px]">Inspeksi & Perawatan</h1>
        <p className="mt-1 text-sm leading-6">Pantau unit yang sedang dirawat, hasil pekerjaan, dan verifikasinya.</p>
      </WorkspacePageHeading>
      {hasPermission(user.roles, "maintenance:handover") ? <Link href="/maintenance/new" className="ws-button-gold">Mulai perawatan unit</Link> : null}
    </header>
    <section aria-labelledby="maintenance-list-title" className="rounded-lg border border-ws-divider bg-ws-surface">
      <div className="space-y-4 border-b border-ws-divider bg-ws-inset/55 p-4 md:p-5">
        <div><h2 id="maintenance-list-title" className="font-medium text-ws-strong">Riwayat perawatan unit</h2>
          <p className="mt-1 text-xs tabular-nums">{total} catatan · Terbaru lebih dulu</p></div>
        <form action="/maintenance" className="flex flex-wrap items-end gap-3">
          <div className="min-w-0 flex-1 basis-64">
            <label htmlFor="maintenance-search" className="block text-xs font-medium">Cari unit</label>
            <input id="maintenance-search" name="q" type="search" maxLength={100} defaultValue={q}
              placeholder="Nama barang, nomor seri, atau kode unit"
              className="mt-2 min-h-11 w-full rounded-md border border-ws-control bg-ws-inset px-3 text-sm text-ws-strong focus-visible:outline-2 focus-visible:outline-ws-primary" />
          </div>
          <StatusFilter key={status} label="Status perawatan" initialValue={status}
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
            {row.verificationResult === "UNFIT_FOR_USE" ? <p className="mt-2 text-xs text-ws-danger">Hasil verifikasi terakhir: belum layak digunakan.</p> : null}
            <Link href={"/maintenance/" + row.id} className="ws-button-secondary mt-3">Detail perawatan<span className="sr-only"> {name}</span></Link>
          </li>;
        })}
      </ol> : <div className="space-y-1 p-6 md:p-8">
        <p className="text-sm font-medium text-ws-strong">{q || status !== "ALL" ? "Tidak ada perawatan yang cocok" : "Belum ada riwayat perawatan"}</p>
        <p className="text-sm leading-6">{q || status !== "ALL" ? "Ubah kata kunci atau status perawatan untuk melihat catatan lain." : "Riwayat akan muncul setelah unit diserahkan untuk perawatan."}</p>
      </div>}
      {total > 0 ? <nav aria-label="Halaman riwayat perawatan" className="flex flex-wrap items-center justify-between gap-3 border-t border-ws-divider p-4 text-xs tabular-nums">
        <p>Menampilkan {total ? (page - 1) * 10 + 1 : 0}–{Math.min(page * 10, total)} dari {total} catatan</p>
        <div className="flex items-center gap-3">
          {page > 1 ? <Link href={href(page - 1)} className="ws-button-secondary">Sebelumnya</Link> : <button disabled className="ws-button-secondary">Sebelumnya</button>}
          <span>{page} / {Math.max(1, totalPages)}</span>
          {hasNextPage && page < 1000 ? <Link href={href(page + 1)} className="ws-button-secondary">Berikutnya</Link> : <button disabled className="ws-button-secondary">Berikutnya</button>}
        </div>
        {page === 1000 && hasNextPage ? <p>Persempit pencarian untuk melihat catatan lainnya.</p> : null}
      </nav> : null}
    </section>
  </main>;
}
