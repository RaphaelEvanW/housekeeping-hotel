import Link from "next/link";
import type { ReactNode } from "react";

import { WorkspaceIcon } from "@/components/workspace-icon";
import { WorkspacePageHeading } from "@/components/workspace-page-heading";
import type { getDashboardSummary } from "@/server/dashboard-summary";

type DashboardSummary = Awaited<ReturnType<typeof getDashboardSummary>>;
type Links = {
  inventory: boolean;
  guests: boolean;
  maintenance: boolean;
  audit: boolean;
  loss: boolean;
};
type Metric = readonly [label: string, value: number | undefined];

const numberFormat = new Intl.NumberFormat("id-ID");
const dateTimeFormat = new Intl.DateTimeFormat("id-ID", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Jakarta",
});
const cardClass =
  "min-w-0 rounded-lg border border-ws-divider bg-ws-surface shadow-[0_1px_2px_rgb(0_0_0/0.05)]";
const labelClass =
  "text-xs leading-4 font-semibold tracking-wide text-ws-text uppercase";
const primaryLinkClass =
  "inline-flex min-h-11 items-center justify-center rounded-md bg-ws-primary px-4 text-sm font-medium tracking-[0.01em] text-white hover:bg-ws-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ws-primary";
const navyLinkClass =
  "inline-flex min-h-11 max-w-full items-center justify-center rounded-md border border-ws-sidebar bg-ws-sidebar px-3 py-2 text-center text-xs leading-4 font-medium text-white hover:bg-ws-sidebar/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ws-primary sm:px-4 sm:text-sm";

const movementLabels: Record<
  DashboardSummary["recentMovements"][number]["type"],
  string
> = {
  OPENING: "Stok awal",
  STOCK_IN: "Stok masuk",
  BORROW: "Dipinjam",
  RETURN: "Dikembalikan",
  CONDITION_TRANSFER: "Pindah kondisi",
  MAINTENANCE_RELEASE: "Selesai maintenance",
  STOCK_ADJUSTMENT: "Penyesuaian stok",
};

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

function percentOf(value: number | undefined, total: number | undefined) {
  if (value === undefined || !total) return null;
  return Math.min(100, Math.round((value / total) * 100));
}

function Bar({ percent }: { percent: number | null }) {
  if (percent === null) return null;
  return (
    <span
      aria-hidden="true"
      className="mt-2 block h-1.5 overflow-hidden rounded-full bg-ws-inset"
    >
      <span
        className="block h-full rounded-full bg-ws-accent"
        style={{ width: `${percent}%` }}
      />
    </span>
  );
}

function Kpi({
  label,
  value,
  icon,
  tone,
  dark = false,
}: {
  label: string;
  value: number | undefined;
  icon: string;
  tone: string;
  dark?: boolean;
}) {
  return (
    <div
      className={`relative min-w-0 rounded-lg border p-4 shadow-[0_1px_2px_rgb(0_0_0/0.05)] ${dark ? "border-ws-sidebar bg-ws-sidebar text-white" : "border-ws-divider bg-ws-surface"}`}
    >
      <span
        aria-hidden="true"
        className={`absolute top-4 right-4 flex size-9 items-center justify-center rounded-md ${dark ? "bg-white/10 text-ws-accent" : "bg-ws-inset text-ws-primary"}`}
      >
        <WorkspaceIcon href={icon} />
      </span>
      <dt
        className={`${dark ? labelClass.replace("text-ws-text", "text-white/85") : labelClass} flex min-w-0 items-center gap-2 pr-12`}
      >
        <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${tone}`} />
        {label}
      </dt>
      <dd
        className={`mt-2 break-words font-heading text-4xl leading-10 font-semibold tabular-nums ${dark ? "text-ws-accent" : "text-ws-strong"}`}
      >
        <Count value={value} />
      </dd>
    </div>
  );
}

function StatusGroup({
  id,
  title,
  metrics,
  total,
  footer,
}: {
  id: string;
  title: string;
  metrics: readonly Metric[];
  total: number | undefined;
  footer?: ReactNode;
}) {
  return (
    <section aria-labelledby={id} className={`${cardClass} px-4 pt-4 sm:px-5`}>
      <h3 id={id} className="font-semibold text-ws-strong">
        {title}
      </h3>
      <dl className="mt-2 divide-y divide-ws-divider text-sm">
        {metrics.map(([label, value]) => (
          <div key={label} className="py-3">
            <div className="flex justify-between gap-4">
              <dt className="min-w-0">{label}</dt>
              <dd className="shrink-0 text-right font-semibold text-ws-strong tabular-nums">
                <Count value={value} />
              </dd>
            </div>
            <Bar percent={percentOf(value, total)} />
          </div>
        ))}
      </dl>
      {footer ? <div className="border-t border-ws-divider py-3">{footer}</div> : null}
    </section>
  );
}

function Shortcuts({ links }: { links: Links }) {
  const items = [
    { show: links.inventory, href: "/inventory", label: "Inventaris", note: "Stok per barang" },
    { show: links.guests, href: "/guests?status=ALL", label: "Tamu", note: "Kunjungan dan peminjaman" },
    { show: links.maintenance, href: "/maintenance", label: "Inspeksi & Maintenance", note: "Maintenance dan verifikasi" },
    { show: links.audit, href: "/audit", label: "Audit Stok", note: "Sesi audit dan freeze" },
  ].filter((item) => item.show);

  if (items.length === 0) return null;

  return (
    <section aria-labelledby="dashboard-shortcuts-title" className={`${cardClass} p-4`}>
      <h2 id="dashboard-shortcuts-title" className="font-semibold text-ws-strong">
        Pintasan
      </h2>
      <ul className="mt-3 space-y-2">
        {items.map((item) => (
          <li key={item.href}>
            <Link
              href={item.href}
              className="flex min-h-11 items-center gap-3 rounded-md bg-ws-inset px-3 py-2 text-ws-strong hover:bg-ws-divider focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ws-primary"
            >
              <span aria-hidden="true" className="text-ws-primary">
                <WorkspaceIcon href={item.href.split("?")[0]} />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-medium">{item.label}</span>
                <span className="block text-xs">{item.note}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function AuditPanel({ audits }: { audits: DashboardSummary["audits"] | undefined }) {
  return (
    <section aria-labelledby="dashboard-audit-title" className={`${cardClass} p-4`}>
      <h2 id="dashboard-audit-title" className="font-semibold text-ws-strong">
        Audit stok aktif
      </h2>
      {audits === undefined ? (
        <p className="mt-2 text-sm">Memuat…</p>
      ) : audits.active.length === 0 ? (
        <p className="mt-2 text-sm">Tidak ada audit stok yang sedang berjalan.</p>
      ) : (
        <>
          <p className="mt-2 text-sm tabular-nums">
            <strong className="font-semibold text-ws-warning">
              {numberFormat.format(audits.frozenItems)}
            </strong>{" "}
            barang sedang di-freeze.
          </p>
          <ul className="mt-3 divide-y divide-ws-divider text-sm">
            {audits.active.map((audit) => (
              <li key={audit.id} className="py-2">
                <p className="font-medium text-ws-strong tabular-nums">{audit.sessionCode}</p>
                <p className="text-xs tabular-nums">
                  Departemen {audit.department} · {audit.itemCount} barang
                </p>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function ActivityPanel({ movements }: { movements: DashboardSummary["recentMovements"] | undefined }) {
  if (movements === undefined || movements.length === 0) {
    return movements === undefined ? null : (
      <section aria-labelledby="dashboard-activity-title" className={`${cardClass} p-4`}>
        <h2 id="dashboard-activity-title" className="font-semibold text-ws-strong">
          Aktivitas stok terbaru
        </h2>
        <p className="mt-2 text-sm">Belum ada pergerakan stok.</p>
      </section>
    );
  }
  return (
    <section aria-labelledby="dashboard-activity-title" className={`${cardClass} p-4`}>
      <h2 id="dashboard-activity-title" className="font-semibold text-ws-strong">
        Aktivitas stok terbaru
      </h2>
      <ul className="mt-3 divide-y divide-ws-divider text-sm">
        {movements.map((movement) => (
          <li key={movement.id} className="py-2">
            <p className="break-words font-medium text-ws-strong">
              {movementLabels[movement.type]} · <span className="tabular-nums">{movement.quantity}</span>{" "}
              × {movement.itemName}
            </p>
            <p className="text-xs tabular-nums">
              {dateTimeFormat.format(new Date(movement.createdAt))} WIB
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function DashboardOverview({
  summary,
  links,
  eyebrow = "Operasional housekeeping",
}: {
  summary: DashboardSummary | null;
  links?: Links;
  /** Small label above the title; names the division the user is looking at. */
  eyebrow?: string;
}) {
  const inventory = summary?.inventory;
  const loading = summary === null;
  const total = inventory?.registeredQuantity;
  const readyPercent = percentOf(inventory?.ready, total);
  const legacy = summary?.legacyOutstandingUnits ?? 0;

  return (
    <main className="mx-auto max-w-[1440px] space-y-6 p-4 md:p-6 lg:p-8">
      <header
        className={`${cardClass} flex flex-wrap items-center justify-between gap-4 p-4 md:p-6`}
      >
        <WorkspacePageHeading>
          <p className="text-xs leading-4 font-semibold tracking-wide text-ws-primary uppercase">
            {eyebrow}
          </p>
          <h1 className="mt-1 font-heading text-2xl leading-9 font-semibold text-ws-strong sm:text-[28px]">
            Dashboard
          </h1>
          {loading ? (
            <p role="status" className="mt-1 text-sm leading-6">
              Memuat ringkasan operasional…
            </p>
          ) : (
            <p className="mt-1 text-sm leading-6">
              Jumlah stok menurut status, tanpa rincian lokasi.
            </p>
          )}
        </WorkspacePageHeading>
        {links?.inventory ? (
          <Link href="/inventory" className={primaryLinkClass}>
            Buka inventaris
          </Link>
        ) : null}
      </header>

      <div
        aria-busy={loading}
        className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_380px]"
      >
        <div className="min-w-0 space-y-6">
          <section aria-labelledby="dashboard-summary-title" className="space-y-3">
            <h2 id="dashboard-summary-title" className="font-semibold text-ws-strong">
              Ringkasan stok
            </h2>
            <dl className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              <Kpi label="Siap dipinjam" value={inventory?.ready} icon="/inventory" tone="bg-ws-success" dark />
              <Kpi label="Sedang dipinjam" value={inventory?.borrowed} icon="/guests" tone="bg-ws-accent" />
              <Kpi label="Dalam maintenance" value={inventory?.inCare} icon="/maintenance" tone="bg-ws-warning" />
              <Kpi label="Pending verifikasi" value={inventory?.pendingVerification} icon="/history" tone="bg-ws-control" />
              <Kpi label="Hilang" value={inventory?.missing} icon="/loss" tone="bg-ws-danger" />
              <Kpi label="Total stok tercatat" value={total} icon="/inventory" tone="bg-ws-sidebar" />
            </dl>
            {readyPercent === null ? null : (
              <p className="text-xs tabular-nums">
                {readyPercent}% dari total stok tercatat berstatus siap dipinjam.
              </p>
            )}
            {inventory?.registeredQuantity === 0 ? (
              <p className="text-sm">Belum ada stok tercatat.</p>
            ) : null}
            {legacy > 0 ? (
              <p className="rounded-md bg-ws-inset p-3 text-sm tabular-nums">
                Masih ada {numberFormat.format(legacy)} unit dari peminjaman model lama
                yang belum dikembalikan. Selesaikan lewat daftar tamu.
              </p>
            ) : null}
          </section>

          <section aria-labelledby="dashboard-status-title" className="space-y-3">
            <h2 id="dashboard-status-title" className="font-semibold text-ws-strong">
              Status stok
            </h2>
            <div className="grid gap-4 xl:grid-cols-2">
              <StatusGroup
                id="dashboard-care-title"
                title="Maintenance dan verifikasi"
                total={total}
                metrics={[
                  ["Dalam maintenance", inventory?.inCare],
                  ["Pending verifikasi", inventory?.pendingVerification],
                ]}
                footer={
                  links?.maintenance ? (
                    <Link href="/maintenance" className={navyLinkClass}>
                      Buka maintenance
                    </Link>
                  ) : null
                }
              />
              <StatusGroup
                id="dashboard-loss-title"
                title="Kehilangan dan barang pensiun"
                total={total}
                metrics={[
                  ["Hilang", inventory?.missing],
                  ["Dikonfirmasi hilang", inventory?.lost],
                  ["Barang Pensiun", inventory?.retired],
                ]}
                footer={
                  links?.loss ? (
                    <Link href="/inventory/stock-loss" className={navyLinkClass}>
                      Laporan stok hilang
                    </Link>
                  ) : null
                }
              />
            </div>
          </section>
        </div>

        <aside aria-label="Pintasan dan aktivitas" className="min-w-0 space-y-4">
          {links ? <Shortcuts links={links} /> : null}
          <AuditPanel audits={summary?.audits} />
          <ActivityPanel movements={summary?.recentMovements} />
        </aside>
      </div>
    </main>
  );
}
