import type { ItemStockSummary } from "@/server/item-stock-summary";

type CountKey =
  | "ready"
  | "borrowed"
  | "inCare"
  | "pendingVerification"
  | "missing"
  | "lost"
  | "retired";

const labels: Record<CountKey, string> = {
  ready: "Siap dipinjam",
  borrowed: "Sedang dipinjam",
  inCare: "Dalam maintenance",
  pendingVerification: "Pending verifikasi",
  missing: "Hilang",
  lost: "Dikonfirmasi hilang",
  retired: "Barang Pensiun",
};

export function StockQuantitySummary({
  summary,
  variant = "panel",
}: {
  summary: ItemStockSummary;
  /** "row" is a compact chip strip for table rows. */
  variant?: "panel" | "row";
}) {
  return (
    <div className="mt-3 space-y-2">
      {summary.isAuditFrozen ? (
        <div
          role="status"
          className="rounded-md border border-ws-warning/40 bg-ws-warning/10 px-2.5 py-1.5 text-xs leading-4 font-semibold text-ws-warning"
        >
          Sedang diaudit (Freeze) · Sisa cadangan:{" "}
          <span className="tabular-nums font-semibold">
            {summary.auditAvailableReserve ?? 0}
          </span>{" "}
          /{" "}
          <span className="tabular-nums">{summary.auditReservedQty ?? 0}</span>
        </div>
      ) : null}
      {variant === "row" ? (
        <dl className="flex flex-wrap gap-1.5 text-xs font-normal">
          {(Object.keys(labels) as CountKey[]).map((key) => (
            <div
              key={key}
              className={key === "ready"
                ? "inline-flex items-baseline gap-2 rounded-full bg-ws-sidebar px-3 py-1 text-white"
                : `inline-flex items-baseline gap-1.5 rounded-full bg-white px-2.5 py-1 shadow-[0_0_0_1px_var(--color-ws-divider)] ${summary[key] === 0 ? "text-ws-text/55" : "text-ws-text"}`}
            >
              <dt>{labels[key]}</dt>
              <dd className={`font-semibold tabular-nums ${key === "ready" ? "text-white" : summary[key] === 0 ? "text-ws-text/55" : "text-ws-strong"}`}>{summary[key]}</dd>
            </div>
          ))}
        </dl>
      ) : (
      <dl className="space-y-1 rounded-md bg-ws-inset p-3 text-xs font-normal text-ws-text">
        {(Object.keys(labels) as CountKey[]).map((key) => (
          <div key={key} className="flex items-baseline justify-between gap-3">
            <dt className={key === "ready" ? "font-semibold text-ws-strong" : undefined}>{labels[key]}</dt>
            <dd className={`shrink-0 tabular-nums text-ws-strong ${key === "ready" ? "text-sm font-semibold" : "font-medium"}`}>
              {summary[key]}
            </dd>
          </div>
        ))}
      </dl>
      )}
    </div>
  );
}
