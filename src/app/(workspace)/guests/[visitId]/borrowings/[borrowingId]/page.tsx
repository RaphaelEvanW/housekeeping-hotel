import { WorkspaceControlIcon } from "@/components/workspace-control-icon";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { WorkspacePageHeading } from "@/components/workspace-page-heading";
import { resolutionLabels } from "@/lib/loss-workflow";
import { hasPermission } from "@/lib/permissions";
import { unitDisplayName } from "@/lib/unit-display-name";
import { conditionLabels } from "@/lib/unit-state-labels";
import { guestVisitIdSchema } from "@/server/guest-visit-input";
import { listGuestBorrowings } from "@/server/list-guest-borrowings";
import { borrowingDetailInputSchema } from "@/server/list-guest-borrowings-input";
import { requireActiveUser } from "@/server/require-active-user";
import { UnitHistoryPhoto } from "../../../../inventory/unit-history-photo";

export const metadata: Metadata = { title: "Detail pinjaman | Housekeeping" };

const statuses = {
  ALL: "Semua status",
  OUTSTANDING: "Pinjaman terbuka",
  RETURNED: "Dikembalikan",
  SETTLED: "Diselesaikan",
} as const;

const time = new Intl.DateTimeFormat("id-ID", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Jakarta",
});

export default async function BorrowingDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ visitId: string; borrowingId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireActiveUser();
  if (
    !hasPermission(user.roles, "guests:view") ||
    !hasPermission(user.roles, "borrowing:view")
  ) {
    redirect("/access-denied");
  }

  const { visitId, borrowingId } = await params;
  if (
    !guestVisitIdSchema.safeParse(visitId).success ||
    !borrowingDetailInputSchema.shape.borrowingId.safeParse(borrowingId).success
  ) {
    notFound();
  }

  const guestHref = `/guests/${encodeURIComponent(visitId)}#riwayat-peminjaman`;
  const path = `/guests/${encodeURIComponent(visitId)}/borrowings/${encodeURIComponent(borrowingId)}`;
  const raw = await searchParams;
  const parsed = borrowingDetailInputSchema.safeParse({
    ...raw,
    borrowingId,
  });

  if (!parsed.success || Object.hasOwn(raw, "borrowingId")) {
    return (
      <main className="space-y-4 p-4 md:p-6 lg:p-8">
        <WorkspacePageHeading fallbackHref={guestHref}>
          <h1 className="text-2xl font-semibold text-ws-strong">
            Detail pinjaman
          </h1>
        </WorkspacePageHeading>
        <p role="alert" className="text-sm text-ws-danger">
          Filter atau halaman pinjaman tidak valid.
        </p>
        <Link href={path} className="ws-button-secondary">
          Hapus filter
        </Link>
      </main>
    );
  }

  const { status, page, pageSize } = parsed.data;
  const result = await listGuestBorrowings(
    {
      borrowingId,
      status,
      page: String(page),
      pageSize: String(pageSize),
    },
    "BORROWING",
  );

  if (!result?.borrowing || result.visit.id !== visitId) notFound();

  const { borrowing, lines, pagination, summary } = result;
  const lastPage = Math.max(1, pagination.totalPages);
  const href = (target: number) =>
    `${path}?${new URLSearchParams({ status, page: String(target), pageSize: String(pageSize) })}`;

  if (page > lastPage) redirect(href(1));

  return (
    <main className="mx-auto max-w-[1440px] space-y-6 p-4 md:p-6 lg:p-8">
      <WorkspacePageHeading fallbackHref={guestHref}>
        <h1 className="text-2xl font-semibold text-ws-strong">
          Detail pinjaman
        </h1>
        <p className="mt-1 text-sm">
          {time.format(borrowing.issuedAt)} WIB · {borrowing.issuedBy.name}
        </p>
        <p className="mt-2 break-words text-sm">
          Saat dipinjamkan: {borrowing.primaryGuestNameSnapshot} · Kamar{" "}
          {borrowing.roomNumberSnapshot}
        </p>
      </WorkspacePageHeading>

      <dl className="grid grid-cols-2 gap-4 border-y border-ws-divider py-4 sm:grid-cols-4">
        {[
          ["Jumlah unit", summary.totalLines],
          [statuses.OUTSTANDING, summary.outstandingLines],
          [statuses.RETURNED, summary.returnedLines],
          [statuses.SETTLED, summary.settledLines],
        ].map(([label, count]) => (
          <div key={label}>
            <dt className="text-xs">{label}</dt>
            <dd className="mt-1 text-xl font-semibold text-ws-strong tabular-nums">
              {count}
            </dd>
          </div>
        ))}
      </dl>

      <section
        aria-labelledby="borrowing-units"
        className="rounded-lg border border-ws-divider bg-ws-surface"
      >
        <div className="space-y-3 border-b border-ws-divider p-4">
          <h2 id="borrowing-units" className="font-semibold text-ws-strong">
            Unit dalam transaksi
          </h2>
          <form
            key={status}
            method="get"
            action={path}
            className="flex flex-wrap items-end gap-3"
          >
            <div>
              <label htmlFor="borrowing-status" className="block text-xs">
                Status unit
              </label>
              <select
                id="borrowing-status"
                name="status"
                defaultValue={status}
                className="mt-1 min-h-11 rounded-md border border-ws-control bg-ws-inset px-3 text-sm focus-visible:outline-2 focus-visible:outline-ws-primary"
              >
                {Object.entries(statuses).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <button type="submit" className="ws-button-gold">
              Terapkan
            </button>
            {status !== "ALL" ? (
              <Link href={path} aria-label="Hapus filter" title="Hapus filter" className="ws-button-secondary size-11 shrink-0 p-0!"><WorkspaceControlIcon name="close" /></Link>
            ) : null}
          </form>
        </div>

        {lines.length === 0 ? (
          <p className="p-4 text-sm">
            Tidak ada unit yang sesuai dengan filter.
          </p>
        ) : (
          <ol className="divide-y divide-ws-divider">
            {lines.map((line) => (
              <li key={line.id} className="space-y-3 p-4">
                <div className="flex flex-wrap justify-between gap-2">
                  <h3 className="min-w-0 break-words font-medium text-ws-strong">
                    {unitDisplayName(line.unit)}
                  </h3>
                  <span className="rounded bg-ws-inset px-2 py-1 text-xs">
                    {statuses[line.status]}
                  </span>
                </div>
                <p className="break-words text-xs">
                  {line.unit.item.name} · {line.unit.unitCode}
                </p>
                <p className="text-sm">
                  Kondisi saat dipinjamkan:{" "}
                  {conditionLabels[line.conditionAtIssue]}
                </p>
                {line.returnLine ? (
                  <p className="break-words text-sm">
                    Diterima{" "}
                    {time.format(line.returnLine.returnBatch.receivedAt)} WIB
                    {" · "}
                    {line.returnLine.returnBatch.receivedBy.name}
                    {" · "}
                    {line.returnLine.location.name}
                    {" · "}
                    {conditionLabels[line.returnLine.condition]}
                  </p>
                ) : line.resolutionMethod ? (
                  <p className="text-sm">
                    {resolutionLabels[line.resolutionMethod]}
                    {line.resolvedAt
                      ? ` · ${time.format(line.resolvedAt)} WIB`
                      : null}
                  </p>
                ) : null}

                {hasPermission(user.roles, "loss:view")
                  ? line.lossReports.map((report) => (
                      <Link
                        key={report.id}
                        href={`/loss/${encodeURIComponent(report.id)}`}
                        className="ws-button-secondary"
                      >
                        Detail kehilangan
                      </Link>
                    ))
                  : null}

                {line.photos.length ? (
                  <details>
                    <summary className="min-h-11 cursor-pointer py-3 text-sm focus-visible:outline-2 focus-visible:outline-ws-primary">
                      Foto transaksi
                    </summary>
                    <ul className="flex flex-wrap gap-3">
                      {line.photos.map((photo, index) => (
                        <UnitHistoryPhoto
                          key={photo.id}
                          url={photo.url}
                          label={`${photo.returnLineId ? "Foto pengembalian" : "Foto peminjaman"} ${index + 1}`}
                        />
                      ))}
                    </ul>
                  </details>
                ) : null}
              </li>
            ))}
          </ol>
        )}

        <nav
          aria-label="Halaman unit pinjaman"
          className="flex flex-wrap items-center gap-3 border-t border-ws-divider p-4 text-xs"
        >
          {page > 1 ? (
            <Link href={href(page - 1)} className="ws-button-secondary">
              Sebelumnya
            </Link>
          ) : null}
          <span className="tabular-nums">
            Halaman {page} dari {lastPage} · {pagination.total} unit
          </span>
          {pagination.hasNextPage && page < 1000 ? (
            <Link href={href(page + 1)} className="ws-button-secondary">
              Berikutnya
            </Link>
          ) : null}
          {pagination.hasNextPage && page === 1000 ? (
            <span>Persempit filter untuk melihat unit lain.</span>
          ) : null}
        </nav>
      </section>
    </main>
  );
}
