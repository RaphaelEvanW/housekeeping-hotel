import { WorkspaceControlIcon } from "@/components/workspace-control-icon";
import Link from "next/link";
import { redirect } from "next/navigation";

import { WorkspacePageHeading } from "@/components/workspace-page-heading";
import { hasPermission } from "@/lib/permissions";
import { unitDisplayName } from "@/lib/unit-display-name";
import { listStockMissingReports } from "@/server/list-stock-missing-reports";
import { listStockMissingReportsInputSchema } from "@/server/list-stock-missing-reports-input";
import { requireActiveUser } from "@/server/require-active-user";
import { getStockLocations } from "@/server/stock-locations";
import { InventoryAction } from "../inventory-action";

const path = "/inventory/stock-loss";
const statuses = {
  ALL: "Semua status",
  MISSING: "Belum ditemukan",
  LOST: "Dikonfirmasi hilang",
  RECOVERED: "Diterima kembali",
};
const time = new Intl.DateTimeFormat("id-ID", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Jakarta",
});

export default async function StockLossPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireActiveUser();
  if (!hasPermission(user.roles, "loss:view")) redirect("/access-denied");

  const parsed = listStockMissingReportsInputSchema.safeParse(
    await searchParams,
  );
  const canRecoverMissing = hasPermission(
    user.roles,
    "inventory:unit:missing:recover",
  );
  const canRecoverLost = hasPermission(
    user.roles,
    "inventory:unit:lost:recover",
  );
  const canConfirm = hasPermission(
    user.roles,
    "inventory:unit:missing:confirm-loss",
  );

  const heading = (
    <WorkspacePageHeading fallbackHref="/inventory">
      <h1 className="text-2xl font-semibold text-ws-strong">
        Laporan stok hilang
      </h1>
      <p className="mt-1 text-sm">Laporan unit stok dan penerimaan kembali.</p>
    </WorkspacePageHeading>
  );

  if (!parsed.success) {
    return (
      <main className="space-y-4 p-4 md:p-6 lg:p-8">
        {heading}
        <p role="alert" className="text-sm text-ws-danger">
          Filter laporan tidak valid.
        </p>
        <Link href={path} className="ws-button-secondary">
          Hapus filter
        </Link>
      </main>
    );
  }

  const { q, page, pageSize, status } = parsed.data;
  const [result, locations] = await Promise.all([
    listStockMissingReports({
      q,
      status,
      page: String(page),
      pageSize: String(pageSize),
    }),
    canRecoverMissing || canRecoverLost
      ? getStockLocations()
      : Promise.resolve([]),
  ]);
  const lastPage = Math.max(1, result.pagination.totalPages);
  const href = (target: number) =>
    `${path}?${new URLSearchParams({ q, status, page: String(target), pageSize: String(pageSize) })}`;

  if (page > lastPage) redirect(href(1));

  return (
    <main className="mx-auto max-w-[1440px] space-y-6 p-4 md:p-6 lg:p-8">
      {heading}
      <form
        key={`${q}:${status}`}
        method="get"
        action={path}
        className="flex flex-wrap items-end gap-3"
      >
        <label className="min-w-0 flex-1 basis-56 text-xs">
          Cari barang atau kode unit
          <input
            type="search"
            name="q"
            maxLength={200}
            defaultValue={q}
            className="mt-1 block min-h-11 w-full rounded-md border border-ws-control bg-ws-inset px-3 text-sm focus-visible:outline-2 focus-visible:outline-ws-primary"
          />
        </label>
        <label className="text-xs">
          Status laporan
          <select
            name="status"
            defaultValue={status}
            className="mt-1 block min-h-11 rounded-md border border-ws-control bg-ws-inset px-3 text-sm focus-visible:outline-2 focus-visible:outline-ws-primary"
          >
            {Object.entries(statuses).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="ws-button-gold">
          Terapkan
        </button>
        {q || status !== "ALL" ? (
          <Link href={path} aria-label="Hapus filter" title="Hapus filter" className="ws-button-secondary size-11 shrink-0 p-0!"><WorkspaceControlIcon name="close" /></Link>
        ) : null}
      </form>

      {result.reports.length ? (
        <ol className="divide-y divide-ws-divider rounded-lg border border-ws-divider bg-ws-surface">
          {result.reports.map((report) => {
            const { unit } = report;
            const version = unit.updatedAt.toISOString();
            const missing =
              report.status === "MISSING" && unit.lossState === "MISSING";
            const lost = report.status === "LOST" && unit.lossState === "LOST";
            return (
              <li key={report.id} className="space-y-3 p-4">
                <div className="flex flex-wrap justify-between gap-2">
                  <h2 className="min-w-0 break-words font-semibold text-ws-strong">
                    {unitDisplayName(unit)}
                  </h2>
                  <span className="rounded bg-ws-inset px-2 py-1 text-xs">
                    {statuses[report.status]}
                  </span>
                </div>
                <p className="break-words text-xs">
                  {unit.item.name} · {unit.unitCode}
                </p>
                <p className="break-words text-sm">
                  Dilaporkan {time.format(report.recordedAt)} WIB ·{" "}
                  {report.recordedBy.name}
                </p>
                {report.notes ? (
                  <p className="whitespace-pre-wrap break-words text-sm">
                    {report.notes}
                  </p>
                ) : null}
                {report.recovery?.occurredAt ? (
                  <p className="text-sm">
                    Diterima {time.format(new Date(report.recovery.occurredAt))}{" "}
                    WIB
                  </p>
                ) : null}
                <Link
                  href={`/inventory?${new URLSearchParams({ item: unit.item.id })}`}
                  className="ws-button-secondary"
                >
                  Lihat barang
                </Link>
                {missing && canConfirm ? (
                  <InventoryAction
                    key={`confirm-${version}`}
                    command={{
                      kind: "confirm",
                      missingReportId: report.id,
                      expectedUpdatedAt: version,
                    }}
                  />
                ) : null}
                {missing && canRecoverMissing && locations.length ? (
                  <InventoryAction
                    key={`missing-${version}`}
                    command={{
                      kind: "recoverMissing",
                      missingReportId: report.id,
                      expectedUpdatedAt: version,
                      condition: unit.condition,
                      locations,
                    }}
                  />
                ) : null}
                {lost &&
                canRecoverLost &&
                report.lossConfirmationId &&
                locations.length ? (
                  <InventoryAction
                    key={`lost-${version}`}
                    command={{
                      kind: "recoverLost",
                      lossConfirmationId: report.lossConfirmationId,
                      expectedUpdatedAt: version,
                      condition: unit.condition,
                      locations,
                    }}
                  />
                ) : null}
                {((missing && canRecoverMissing) || (lost && canRecoverLost)) &&
                locations.length === 0 ? (
                  <p className="text-sm">
                    Belum ada lokasi aktif untuk penerimaan.
                  </p>
                ) : null}
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="text-sm">Tidak ada laporan yang sesuai.</p>
      )}

      <nav
        aria-label="Halaman laporan stok"
        className="flex flex-wrap items-center gap-3 text-sm"
      >
        {page > 1 ? (
          <Link href={href(page - 1)} className="ws-button-secondary">
            Sebelumnya
          </Link>
        ) : null}
        <span>
          Halaman {page} dari {lastPage}
        </span>
        {result.pagination.hasNextPage && page < 1000 ? (
          <Link href={href(page + 1)} className="ws-button-secondary">
            Berikutnya
          </Link>
        ) : null}
      </nav>
    </main>
  );
}
