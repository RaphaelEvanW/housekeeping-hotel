import type { Metadata } from "next";
import { PendingLink } from "@/components/pending-link";
import Link from "next/link";
import { redirect } from "next/navigation";
import { WorkspacePageHeading } from "@/components/workspace-page-heading";
import { getAccessibleDepartments, hasPermission } from "@/lib/permissions";
import { lossStatusLabels } from "@/lib/loss-workflow";
import { unitDisplayName } from "@/lib/unit-display-name";
import { listBorrowingLossReportsInputSchema } from "@/server/borrowing-loss-input";
import { listBorrowingLossCards } from "@/server/list-borrowing-loss-reports";
import { requireActiveUser } from "@/server/require-active-user";
import { StatusFilter } from "../guests/status-filter";

export const metadata: Metadata = { title: "Kehilangan | Housekeeping" };
const time = new Intl.DateTimeFormat("id-ID", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Jakarta",
});
const labels = { ...lossStatusLabels, ALL: "Semua status" };
export default async function LossPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireActiveUser();
  if (!hasPermission(user.roles, "loss:view")) redirect("/access-denied");
  const raw = await searchParams;
  const parsed = listBorrowingLossReportsInputSchema.safeParse({
    q: raw.q,
    status: raw.status,
    page: raw.page,
    pageSize: "10",
  });
  if (!parsed.success)
    return (
      <main className="mx-auto max-w-[1440px] space-y-4 p-4 md:p-6 lg:p-8">
        <h1 className="text-2xl font-semibold text-ws-strong">Kehilangan</h1>
        <p role="alert" className="text-sm text-ws-danger">
          Pencarian, status, atau halaman tidak valid.
        </p>
        <Link href="/loss" className="ws-button-secondary">
          Reset filter
        </Link>
      </main>
    );
  const { q, status, page } = parsed.data;
  const result = await listBorrowingLossCards({
    q,
    status,
    page: String(page),
    pageSize: "10",
  }, getAccessibleDepartments(user.roles));
  const href = (target: number) =>
    "/loss?" + new URLSearchParams({ q, status, page: String(target) });
  const { total, totalPages, hasNextPage } = result.pagination;
  if (page > Math.max(1, totalPages)) redirect(href(1));
  return (
    <main className="mx-auto max-w-[1440px] space-y-6 p-4 md:p-6 lg:p-8">
      <WorkspacePageHeading>
        <h1 className="font-heading text-2xl leading-9 font-semibold text-ws-strong sm:text-[28px]">
          Kehilangan
        </h1>
        <p className="mt-1 text-sm leading-6">
          Tinjau laporan, penyelesaian kewajiban, dan penerimaan barang yang
          ditemukan.
        </p>
      </WorkspacePageHeading>
      <section
        aria-labelledby="loss-list-heading"
        className="rounded-lg border border-ws-divider bg-ws-surface"
      >
        <div className="border-b border-ws-divider p-4 md:p-5">
          <h2 id="loss-list-heading" className="font-medium text-ws-strong">
            Laporan kehilangan
          </h2>
          <p className="mt-1 text-xs tabular-nums">
            {total} laporan · Terbaru lebih dulu
          </p>
          <form action="/loss" className="mt-4 flex flex-wrap items-end gap-3">
            <div className="min-w-0 flex-1 basis-64">
              <label
                htmlFor="loss-search"
                className="block text-xs font-medium"
              >
                Cari laporan
              </label>
              <input
                id="loss-search"
                name="q"
                type="search"
                maxLength={100}
                defaultValue={q}
                placeholder="Nama tamu, kamar, atau barang"
                className="mt-2 min-h-11 w-full rounded-md border border-ws-control bg-ws-inset px-3 text-sm text-ws-strong focus-visible:outline-2 focus-visible:outline-ws-primary"
              />
            </div>
            <StatusFilter
              key={status}
              initialValue={status}
              label="Status laporan"
              options={Object.entries(labels).map(([value, label]) => ({
                value,
                label,
              }))}
            />
            <button type="submit" className="ws-button-gold">
              Terapkan
            </button>
          </form>
        </div>
        {result.lossReports.length ? (
          <ol className="divide-y divide-ws-divider">
            {result.lossReports.map((report) => {
              const line = report.borrowingLine,
                unit = line.unit;
              return (
                <li key={report.id} className="p-4 md:p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="break-words text-sm font-semibold text-ws-strong">
                        {unitDisplayName(unit)}
                      </h3>
                      <p className="mt-1 break-words text-xs">
                        {unit.item.name} · {unit.unitCode}
                      </p>
                      <p className="mt-2 break-words text-sm">
                        {line.borrowing.primaryGuestNameSnapshot} · Kamar{" "}
                        {line.borrowing.roomNumberSnapshot}
                      </p>
                      <p className="mt-1 text-xs">
                        {time.format(report.reportedAt)} WIB ·{" "}
                        {report.reportedBy.name}
                      </p>
                    </div>
                    <span className="rounded bg-ws-inset px-2 py-1 text-xs text-ws-strong">
                      {lossStatusLabels[report.status]}
                    </span>
                  </div>
                  <Link
                    href={"/loss/" + report.id}
                    className="ws-button-secondary mt-3"
                  >
                    Lihat laporan
                    <span className="sr-only"> {unitDisplayName(unit)}</span>
                  </Link>
                </li>
              );
            })}
          </ol>
        ) : (
          <div className="p-8 text-sm">
            <h3 className="font-medium text-ws-strong">
              Tidak ada laporan yang sesuai
            </h3>
            <p className="mt-2 leading-6">
              Laporan diajukan dari riwayat peminjaman pada Detail tamu. Ubah
              filter untuk melihat laporan lainnya.
            </p>
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-ws-divider p-4 text-xs tabular-nums">
          <p>
            Menampilkan {total ? (page - 1) * 10 + 1 : 0}–
            {Math.min(page * 10, total)} dari {total} laporan
          </p>
          <nav
            aria-label="Halaman laporan kehilangan"
            className="flex items-center gap-3"
          >
            {page > 1 ? (
              <PendingLink className="ws-button-secondary" href={href(page - 1)}>
                Sebelumnya
              </PendingLink>
            ) : (
              <button disabled className="ws-button-secondary">
                Sebelumnya
              </button>
            )}
            <span>
              {page} / {Math.max(1, totalPages)}
            </span>
            {hasNextPage && page < 1000 ? (
              <PendingLink className="ws-button-secondary" href={href(page + 1)}>
                Berikutnya
              </PendingLink>
            ) : (
              <button disabled className="ws-button-secondary">
                Berikutnya
              </button>
            )}
          </nav>
          {page === 1000 && hasNextPage ? (
            <p>Persempit pencarian untuk melihat laporan lainnya.</p>
          ) : null}
        </div>
      </section>
    </main>
  );
}
