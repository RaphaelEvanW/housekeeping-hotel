import Link from "next/link";
import type { ReactNode } from "react";

import { WorkspacePageHeading } from "@/components/workspace-page-heading";
import type { getDashboardSummary } from "@/server/dashboard-summary";

type DashboardSummary = Awaited<ReturnType<typeof getDashboardSummary>>;
type Metric = readonly [label: string, value: number | undefined];

const numberFormat = new Intl.NumberFormat("id-ID");
const primaryLinkClass =
  "inline-flex min-h-11 items-center justify-center rounded-md bg-ws-primary px-4 text-sm font-medium tracking-[0.01em] text-white hover:bg-ws-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ws-primary";
const navyLinkClass =
  "inline-flex min-h-11 max-w-full items-center justify-center rounded-md border border-ws-sidebar bg-ws-sidebar px-3 py-2 text-center text-xs leading-4 font-medium text-white hover:bg-ws-sidebar/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ws-primary sm:px-4 sm:text-sm";

function Count({ value }: { value: number | undefined }) {
  return value === undefined ? (
    <span
      aria-hidden="true"
      className="inline-block h-[0.75em] w-[2.5ch] rounded-sm bg-ws-divider"
    />
  ) : (
    numberFormat.format(value)
  );
}

function StatusGroup({
  id,
  title,
  metrics,
  footer,
}: {
  id: string;
  title: string;
  metrics: readonly Metric[];
  footer?: ReactNode;
}) {
  return (
    <section
      aria-labelledby={id}
      className="min-w-0 rounded-lg border border-ws-divider bg-ws-surface px-4 pt-4 sm:px-5"
    >
      <h3 id={id} className="font-semibold text-ws-strong">
        {title}
      </h3>
      <dl className="mt-2 divide-y divide-ws-divider text-sm">
        {metrics.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-4 py-3">
            <dt className="min-w-0">{label}</dt>
            <dd className="shrink-0 text-right font-semibold text-ws-strong tabular-nums">
              <Count value={value} />
            </dd>
          </div>
        ))}
      </dl>
      {footer ? <div className="border-t border-ws-divider py-3">{footer}</div> : null}
    </section>
  );
}

export function DashboardOverview({
  summary,
  links,
}: {
  summary: DashboardSummary | null;
  links?: { inventory: boolean; guests: boolean; history: boolean };
}) {
  const inventory = summary?.inventory;
  const loading = summary === null;

  return (
    <main className="mx-auto max-w-[1440px] space-y-6 p-4 md:p-6 lg:p-8">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <WorkspacePageHeading>
          <h1 className="font-heading text-2xl leading-9 font-semibold text-ws-strong sm:text-[28px]">
            Dashboard
          </h1>
          {loading ? (
            <p role="status" className="mt-1 text-sm leading-6">
              Memuat ringkasan operasional…
            </p>
          ) : (
            <p className="mt-1 text-sm leading-6">
              Stok fisik dan peminjaman tamu.
            </p>
          )}
        </WorkspacePageHeading>
        {links?.inventory ? (
          <Link href="/inventory" className={primaryLinkClass}>
            Buka inventaris
          </Link>
        ) : null}
      </header>

      <div aria-busy={loading} className="space-y-6">
        <section
          aria-labelledby="dashboard-summary-title"
          className="space-y-3"
        >
          <h2
            id="dashboard-summary-title"
            className="font-semibold text-ws-strong"
          >
            Ringkasan unit
          </h2>
          <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-ws-divider bg-ws-divider text-sm sm:grid-cols-3">
            <div className="col-span-2 min-w-0 bg-ws-sidebar p-5 text-white sm:col-span-1 sm:p-6">
              <dt className="font-medium text-white/85">Siap dipinjam</dt>
              <dd className="mt-1 break-words font-heading text-4xl font-semibold text-ws-accent tabular-nums">
                <Count value={inventory?.readyUnits} />
              </dd>
            </div>
            <div className="min-w-0 bg-ws-surface p-4 sm:p-6">
              <dt>Unit fisik terdaftar</dt>
              <dd className="mt-1 break-words font-heading text-2xl font-semibold text-ws-strong tabular-nums">
                <Count value={inventory?.registeredUnits} />
              </dd>
            </div>
            <div className="min-w-0 bg-ws-surface p-4 sm:p-6">
              <dt>Unit dengan pinjaman terbuka</dt>
              <dd className="mt-1 break-words font-heading text-2xl font-semibold text-ws-strong tabular-nums">
                <Count value={summary?.borrowings.outstandingUnits} />
              </dd>
              {links?.guests ? (
                <dd className="mt-4">
                  <Link href="/guests?status=ALL" className={navyLinkClass}>
                    Buka daftar tamu
                  </Link>
                </dd>
              ) : null}
            </div>
          </dl>
          {inventory?.registeredUnits === 0 ? (
            <p className="text-sm">Belum ada unit fisik terdaftar.</p>
          ) : null}
        </section>

        <section aria-labelledby="dashboard-status-title" className="space-y-3">
          <h2
            id="dashboard-status-title"
            className="font-semibold text-ws-strong"
          >
            Status unit
          </h2>
          <div className="grid gap-4 lg:grid-cols-2">
            <StatusGroup
              id="dashboard-readiness-title"
              title="Kesiapan unit"
              metrics={[
                ["Belum siap", inventory?.onHoldUnits],
                ["Perlu pemeriksaan", inventory?.pendingInspectionUnits],
                ["Menunggu verifikasi", inventory?.pendingVerificationUnits],
              ]}
            />
            <StatusGroup
              id="dashboard-loss-title"
              title="Kehilangan dan siklus unit"
              metrics={[
                ["Belum ditemukan", inventory?.missingUnits],
                ["Dikonfirmasi hilang", inventory?.lostUnits],
                ["Dipensiunkan", inventory?.retiredUnits],
              ]}
              footer={links?.history ? (
                <Link href="/history?activity=LOSS" className={navyLinkClass}>
                  Riwayat kehilangan
                </Link>
              ) : null}
            />
          </div>
          <p className="text-xs leading-5">
            Unit yang belum ditemukan atau hilang juga bisa tercatat di bagian
            Kesiapan unit.
          </p>
        </section>
      </div>
    </main>
  );
}
