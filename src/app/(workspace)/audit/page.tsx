import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { WorkspacePageHeading } from "@/components/workspace-page-heading";
import { hasPermission } from "@/lib/permissions";
import { requireActiveUser } from "@/server/require-active-user";
import { listStockAudits } from "@/server/stock-audit";

import { CreateAuditDialog } from "./create-audit-dialog";

export const metadata: Metadata = { title: "Audit Stok | Housekeeping" };

const statusLabel: Record<string, { text: string; className: string }> = {
  DRAFT: {
    text: "Draft",
    className: "border-ws-divider bg-ws-inset text-ws-text",
  },
  ACTIVE: {
    text: "Aktif (Freeze)",
    className: "border-ws-warning/40 bg-ws-inset text-ws-warning",
  },
  COMPLETED: {
    text: "Selesai",
    className: "border-ws-success/30 bg-ws-inset text-ws-success",
  },
  CANCELED: {
    text: "Dibatalkan",
    className: "border-ws-danger/30 bg-ws-inset text-ws-danger",
  },
};

export default async function AuditListPage() {
  const user = await requireActiveUser();
  if (!hasPermission(user.roles, "audit:view")) redirect("/access-denied");

  const canManage = hasPermission(user.roles, "audit:manage");
  const audits = await listStockAudits();

  return (
    <main className="mx-auto flex max-w-[1440px] flex-col gap-6 p-4 md:p-6 lg:p-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <WorkspacePageHeading className="flex-1 basis-72">
          <p className="mb-1 text-[11px] font-medium tracking-wide text-ws-primary uppercase">
            Kontrol Stok &amp; Stock Opname
          </p>
          <h1 className="font-heading text-2xl leading-9 font-semibold text-ws-strong">
            Daftar Audit Stok
          </h1>
          <p className="mt-1 text-sm text-ws-text">
            Kelola sesi audit fisik gudang, pengaturan stok cadangan (reserve), dan verifikasi transaksi berjalan.
          </p>
        </WorkspacePageHeading>
        {canManage ? <CreateAuditDialog /> : null}
      </header>

      {audits.length === 0 ? (
        <section className="rounded-lg border border-ws-divider bg-ws-surface p-8 text-center shadow-xs">
          <p className="text-sm font-medium text-ws-strong">
            Belum ada sesi audit stok.
          </p>
          <p className="mt-1 text-sm text-ws-text">
            {canManage
              ? "Buat sesi audit baru untuk menarik daftar barang aktif per departemen dan mengatur stok cadangan."
              : "Sesi audit yang dibuat oleh tim Audit akan muncul di sini."}
          </p>
        </section>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {audits.map((audit) => {
            const badge = statusLabel[audit.status] ?? statusLabel.DRAFT;
            return (
              <article
                key={audit.id}
                className="flex flex-col justify-between gap-4 rounded-lg border border-ws-divider bg-ws-surface p-4 shadow-xs"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-semibold tabular-nums text-ws-strong">
                        {audit.sessionCode}
                      </h2>
                      <p className="text-xs text-ws-text">
                        Departemen <strong className="text-ws-strong">{audit.department}</strong> · Tanggal{" "}
                        <span className="tabular-nums">{audit.auditDate}</span>
                      </p>
                    </div>
                    <span
                      className={`shrink-0 rounded border px-2 py-0.5 text-xs font-medium ${badge.className}`}
                    >
                      {badge.text}
                    </span>
                  </div>

                  {audit.notes ? (
                    <p className="line-clamp-2 text-xs text-ws-text">{audit.notes}</p>
                  ) : null}

                  <dl className="grid grid-cols-2 gap-x-4 gap-y-1 border-t border-ws-divider pt-2 text-xs">
                    <div className="flex justify-between">
                      <dt className="text-ws-text">Item Scope</dt>
                      <dd className="font-medium tabular-nums text-ws-strong">
                        {audit.counts.scopeItemCount}
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-ws-text">Belum Diperiksa</dt>
                      <dd className="font-medium tabular-nums text-ws-strong">
                        {audit.counts.warehousePendingCount}
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-ws-text">Cek Tertunda</dt>
                      <dd className="font-medium tabular-nums text-ws-strong">
                        {audit.counts.checkPendingCount}
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-ws-text">Barang Selisih</dt>
                      <dd className="font-medium tabular-nums text-ws-strong">
                        {audit.counts.differenceItemCount}
                      </dd>
                    </div>
                  </dl>
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-ws-divider pt-3">
                  <span className="truncate text-xs text-ws-text">
                    Petugas: {audit.createdBy.name}
                  </span>
                  <Link
                    href={`/audit/${audit.id}`}
                    className="ws-button-secondary shrink-0 px-3 text-xs"
                  >
                    Buka Sesi
                  </Link>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </main>
  );
}
