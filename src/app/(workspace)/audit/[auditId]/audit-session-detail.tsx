"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { getStockAuditDetail } from "@/server/stock-audit";

type AuditDetail = NonNullable<Awaited<ReturnType<typeof getStockAuditDetail>>>;
type ScopeItem = AuditDetail["scopeItems"][number];
type CheckDetail = ScopeItem["checks"][number];

const statusLabel: Record<string, string> = {
  DRAFT: "Draft",
  ACTIVE: "Aktif (Stok Gudang Di-Freeze)",
  COMPLETED: "Selesai",
  CANCELED: "Dibatalkan",
};

const checkStatusLabel: Record<string, string> = {
  BELUM_DIPERIKSA: "Belum Diperiksa",
  TERVERIFIKASI: "Terverifikasi",
  BELUM_DAPAT_DIVERIFIKASI: "Belum Dapat Diverifikasi",
};

export function AuditSessionDetail({
  audit,
  canManage,
}: {
  audit: AuditDetail;
  canManage: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "error" | "ok"; text: string } | null>(null);

  // Reserve modal (Draft)
  const [reserveItem, setReserveItem] = useState<ScopeItem | null>(null);
  const [reserveValue, setReserveValue] = useState("0");

  // Warehouse check modal (Active)
  const [inspectItem, setInspectItem] = useState<ScopeItem | null>(null);
  const [warehouseStatus, setWarehouseStatus] = useState<"TERVERIFIKASI" | "BELUM_DAPAT_DIVERIFIKASI">("TERVERIFIKASI");
  const [warehouseQty, setWarehouseQty] = useState("0");
  const [warehouseReason, setWarehouseReason] = useState("");

  // Check detail verification modal (Active)
  const [verifyCheck, setVerifyCheck] = useState<{ check: CheckDetail; itemName: string } | null>(null);
  const [verifyStatus, setVerifyStatus] = useState<"TERVERIFIKASI" | "BELUM_DAPAT_DIVERIFIKASI">("TERVERIFIKASI");
  const [verifiedQty, setVerifiedQty] = useState("0");
  const [verifyReason, setVerifyReason] = useState("");

  async function callApi(url: string, method: "POST" | "PATCH", body?: unknown, successMsg?: string) {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body ?? {}),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: "error", text: data.message ?? "Terjadi kesalahan." });
        return false;
      }
      if (successMsg) setFeedback({ type: "ok", text: successMsg });
      router.refresh();
      return true;
    } catch {
      setFeedback({ type: "error", text: "Gagal terhubung ke server." });
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function handleStartAudit() {
    if (!window.confirm("Mulai audit sekarang? Seluruh stok gudang dalam scope akan di-freeze dan peminjaman dibatasi pada Stok Cadangan (Reserve).")) return;
    await callApi(`/api/stock-audits/${audit.id}/start`, "POST", {}, "Audit dimulai. Stok gudang dalam scope telah di-freeze.");
  }

  async function handleCompleteAudit() {
    if (!window.confirm("Selesaikan audit sekarang? Koreksi stok (STOCK_ADJUSTMENT) akan ditulis untuk barang berselisih dan freeze stok akan dilepas.")) return;
    await callApi(`/api/stock-audits/${audit.id}/complete`, "POST", {}, "Audit selesai. Koreksi stok tersimpan dan freeze dilepas.");
  }

  async function handleCancelAudit() {
    if (!window.confirm("Batalkan sesi audit ini? Tidak ada koreksi stok yang ditulis dan freeze akan dilepas.")) return;
    await callApi(`/api/stock-audits/${audit.id}/cancel`, "POST", {}, "Sesi audit dibatalkan.");
  }

  async function handleToggleScope(item: ScopeItem) {
    await callApi(
      `/api/stock-audits/${audit.id}/scope-items/${item.id}`,
      "PATCH",
      { isInScope: !item.isInScope },
      item.isInScope ? `${item.itemName} dikeluarkan dari scope.` : `${item.itemName} dimasukkan kembali ke scope.`,
    );
  }

  async function handleSaveReserve(e: React.FormEvent) {
    e.preventDefault();
    if (!reserveItem) return;
    const ok = await callApi(
      `/api/stock-audits/${audit.id}/scope-items/${reserveItem.id}`,
      "PATCH",
      { reservedQty: Number(reserveValue) },
      `Stok cadangan untuk ${reserveItem.itemName} diperbarui.`,
    );
    if (ok) setReserveItem(null);
  }

  async function handleSaveWarehouseCheck(e: React.FormEvent) {
    e.preventDefault();
    if (!inspectItem) return;
    const ok = await callApi(
      `/api/stock-audits/${audit.id}/scope-items/${inspectItem.id}/warehouse-check`,
      "POST",
      {
        warehouseStatus,
        warehouseQty: warehouseStatus === "TERVERIFIKASI" ? Number(warehouseQty) : null,
        warehouseReason: warehouseReason.trim() || null,
      },
      `Hasil hitung gudang untuk ${inspectItem.itemName} tersimpan.`,
    );
    if (ok) setInspectItem(null);
  }

  async function handleSaveCheckVerify(e: React.FormEvent) {
    e.preventDefault();
    if (!verifyCheck) return;
    const ok = await callApi(
      `/api/stock-audits/${audit.id}/checks/${verifyCheck.check.id}`,
      "POST",
      {
        verificationStatus: verifyStatus,
        verifiedQty: verifyStatus === "TERVERIFIKASI" ? Number(verifiedQty) : null,
        reason: verifyReason.trim() || null,
      },
      `Verifikasi cek untuk ${verifyCheck.itemName} tersimpan.`,
    );
    if (ok) setVerifyCheck(null);
  }

  const canComplete =
    canManage &&
    audit.status === "ACTIVE" &&
    audit.counts.scopeItemCount > 0 &&
    audit.counts.warehousePendingCount === 0 &&
    audit.counts.checkPendingCount === 0 &&
    audit.counts.missingReasonCount === 0;

  const allChecks = audit.scopeItems
    .filter((s) => s.isInScope)
    .flatMap((s) => s.checks.map((c) => ({ check: c, itemName: s.itemName })));

  return (
    <div className="space-y-6">
      {/* Header & Actions */}
      <header className="flex flex-wrap items-start justify-between gap-4 rounded-lg border border-ws-divider bg-ws-surface p-5 shadow-xs">
        <div>
          <p className="text-[11px] font-medium tracking-wide text-ws-primary uppercase">
            Departemen {audit.department} · Tanggal {audit.auditDate}
          </p>
          <h1 className="mt-1 font-heading text-2xl font-semibold tabular-nums text-ws-strong">
            {audit.sessionCode}
          </h1>
          <p className="mt-1 text-sm font-medium text-ws-text">
            Status: <span className="text-ws-strong">{statusLabel[audit.status] ?? audit.status}</span>
          </p>
          {audit.notes ? <p className="mt-1 text-xs text-ws-text">Catatan: {audit.notes}</p> : null}
        </div>

        {canManage ? (
          <div className="flex flex-wrap gap-2">
            {audit.status === "DRAFT" ? (
              <button
                type="button"
                disabled={busy || audit.counts.scopeItemCount === 0}
                onClick={handleStartAudit}
                className="inline-flex min-h-11 cursor-pointer items-center rounded-md bg-ws-primary px-4 text-sm font-medium text-white hover:bg-ws-primary-hover disabled:cursor-not-allowed disabled:opacity-60"
              >
                Mulai Audit (Freeze Stok)
              </button>
            ) : null}
            {audit.status === "ACTIVE" ? (
              <button
                type="button"
                disabled={busy || !canComplete}
                onClick={handleCompleteAudit}
                title={
                  canComplete
                    ? "Selesaikan audit dan tulis koreksi stok"
                    : "Lengkapi semua pemeriksaan gudang, cek pinjaman/maintenance, dan alasan selisih terlebih dahulu"
                }
                className="inline-flex min-h-11 cursor-pointer items-center rounded-md bg-ws-primary px-4 text-sm font-medium text-white hover:bg-ws-primary-hover disabled:cursor-not-allowed disabled:opacity-60"
              >
                Selesaikan Audit
              </button>
            ) : null}
            {audit.status === "DRAFT" || audit.status === "ACTIVE" ? (
              <button
                type="button"
                disabled={busy}
                onClick={handleCancelAudit}
                className="ws-button-secondary px-4"
              >
                Batalkan Audit
              </button>
            ) : null}
          </div>
        ) : null}
      </header>

      {feedback ? (
        <p
          role="alert"
          className={`rounded-md border px-4 py-3 text-sm font-medium ${
            feedback.type === "error"
              ? "border-ws-danger/40 bg-ws-surface text-ws-danger"
              : "border-ws-success/40 bg-ws-surface text-ws-success"
          }`}
        >
          {feedback.text}
        </p>
      ) : null}

      {/* Summary Counts */}
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {[
          { label: "Jumlah Item Scope", value: audit.counts.scopeItemCount },
          { label: "Belum Diperiksa", value: audit.counts.warehousePendingCount },
          { label: "Cek Belum Diperiksa", value: audit.counts.checkPendingCount },
          { label: "Barang Selisih", value: audit.counts.differenceItemCount },
          { label: "Perlu Tindak Lanjut", value: audit.counts.followUpCount },
          { label: "Alasan Belum Diisi", value: audit.counts.missingReasonCount },
        ].map((kpi) => (
          <div
            key={kpi.label}
            className="rounded-lg border border-ws-divider bg-ws-surface p-3 shadow-xs"
          >
            <p className="text-xs text-ws-text">{kpi.label}</p>
            <p className="mt-1 text-xl font-semibold tabular-nums text-ws-strong">
              {kpi.value}
            </p>
          </div>
        ))}
      </section>

      {/* Scope Items & Reserve Stock / Warehouse Inspection */}
      <section className="rounded-lg border border-ws-divider bg-ws-surface p-5 shadow-xs">
        <div className="mb-4">
          <h2 className="text-base font-semibold text-ws-strong">
            {audit.status === "DRAFT"
              ? "Atur Scope & Stok Cadangan (Reserve)"
              : "Pemeriksaan Fisik Gudang (Freeze)"}
          </h2>
          <p className="mt-0.5 text-xs text-ws-text">
            {audit.status === "DRAFT"
              ? "Pilih barang yang diaudit dan atur Stok Cadangan (Reserve) yang tetap boleh dipinjam selama audit berlangsung."
              : "Target hitung gudang dikunci pada (Stok Awal Tersedia − Stok Cadangan). Peminjaman/pengembalian selama audit tercatat pada Sisa Stok Cadangan."}
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-ws-divider text-xs text-ws-text">
                <th className="py-2 pr-3 font-medium">Barang</th>
                {audit.status === "DRAFT" ? (
                  <>
                    <th className="py-2 pr-3 font-medium">Stok Tersedia</th>
                    <th className="py-2 pr-3 font-medium">Stok Cadangan (Reserve)</th>
                    <th className="py-2 pr-3 font-medium">Status Scope</th>
                  </>
                ) : (
                  <>
                    <th className="py-2 pr-3 font-medium">Awal / Reserve / Sisa</th>
                    <th className="py-2 pr-3 font-medium">Status Gudang</th>
                    <th className="py-2 pr-3 font-medium">Fisik / Seharusnya / Selisih</th>
                  </>
                )}
                {canManage && (audit.status === "DRAFT" || audit.status === "ACTIVE") ? (
                  <th className="py-2 text-right font-medium">Aksi</th>
                ) : null}
              </tr>
            </thead>
            <tbody className="divide-y divide-ws-divider">
              {audit.scopeItems.map((item) => (
                <tr key={item.id} className={item.isInScope ? "" : "opacity-55"}>
                  <td className="py-3 pr-3">
                    <p className="font-medium text-ws-strong">{item.itemName}</p>
                    {item.systemNote ? (
                      <p className="mt-0.5 text-xs text-ws-text">{item.systemNote}</p>
                    ) : null}
                    {item.warehouseReason ? (
                      <p className="mt-0.5 text-xs text-ws-warning">
                        Catatan auditor: {item.warehouseReason}
                      </p>
                    ) : null}
                  </td>

                  {audit.status === "DRAFT" ? (
                    <>
                      <td className="py-3 pr-3 tabular-nums text-ws-strong">
                        {item.currentAvailableStock}
                      </td>
                      <td className="py-3 pr-3 font-medium tabular-nums text-ws-strong">
                        {item.reservedQty}
                      </td>
                      <td className="py-3 pr-3 text-xs">
                        {item.isInScope ? "Masuk Scope" : "Dikeluarkan"}
                      </td>
                    </>
                  ) : (
                    <>
                      <td className="py-3 pr-3 text-xs tabular-nums text-ws-text">
                        Awal: <strong className="text-ws-strong">{item.snapshotWarehouseQty ?? 0}</strong>
                        {" · "}Reserve: <strong className="text-ws-strong">{item.reservedQty}</strong>
                        {" · "}Sisa: <strong className="text-ws-strong">{item.availableReserve}</strong>
                      </td>
                      <td className="py-3 pr-3 text-xs font-medium text-ws-strong">
                        {checkStatusLabel[item.warehouseStatus] ?? item.warehouseStatus}
                      </td>
                      <td className="py-3 pr-3 text-xs tabular-nums">
                        {item.countCutoffAt ? (
                          <>
                            Fisik: <strong className="text-ws-strong">{item.warehouseQty ?? "-"}</strong>
                            {" / "}Target: <strong className="text-ws-strong">{item.expectedWarehouseQty ?? "-"}</strong>
                            {" / "}Selisih:{" "}
                            <strong
                              className={
                                item.warehouseDifference && item.warehouseDifference !== 0
                                  ? "text-ws-danger"
                                  : "text-ws-success"
                              }
                            >
                              {item.warehouseDifference ?? "-"}
                            </strong>
                          </>
                        ) : (
                          <span className="text-ws-text">Menunggu hitung fisik</span>
                        )}
                      </td>
                    </>
                  )}

                  {canManage && audit.status === "DRAFT" ? (
                    <td className="py-3 text-right">
                      <div className="inline-flex gap-2">
                        {item.isInScope ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              setReserveItem(item);
                              setReserveValue(String(item.reservedQty));
                            }}
                            className="ws-button-secondary px-3 text-xs"
                          >
                            Input Stok Cadangan
                          </button>
                        ) : null}
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleToggleScope(item)}
                          className="ws-button-secondary px-3 text-xs"
                        >
                          {item.isInScope ? "Keluarkan" : "Masukkan"}
                        </button>
                      </div>
                    </td>
                  ) : null}

                  {canManage && audit.status === "ACTIVE" ? (
                    <td className="py-3 text-right">
                      {item.isInScope ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            setInspectItem(item);
                            setWarehouseStatus(
                              item.warehouseStatus === "BELUM_DAPAT_DIVERIFIKASI"
                                ? "BELUM_DAPAT_DIVERIFIKASI"
                                : "TERVERIFIKASI",
                            );
                            setWarehouseQty(String(item.warehouseQty ?? ""));
                            setWarehouseReason(item.warehouseReason ?? "");
                          }}
                          className="ws-button-secondary px-3 text-xs"
                        >
                          Periksa Gudang
                        </button>
                      ) : null}
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Borrow & Maintenance Check Verification */}
      {audit.status !== "DRAFT" ? (
        <section className="rounded-lg border border-ws-divider bg-ws-surface p-5 shadow-xs">
          <h2 className="text-base font-semibold text-ws-strong">
            Verifikasi Pinjaman &amp; Maintenance ({allChecks.length})
          </h2>
          {allChecks.length === 0 ? (
            <p className="mt-2 text-sm text-ws-text">
              Tidak ada transaksi pinjaman atau maintenance terbuka saat snapshot audit.
            </p>
          ) : (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[680px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-ws-divider text-xs text-ws-text">
                    <th className="py-2 pr-3 font-medium">Barang</th>
                    <th className="py-2 pr-3 font-medium">Jenis &amp; Referensi</th>
                    <th className="py-2 pr-3 font-medium">Seharusnya / Terverifikasi</th>
                    <th className="py-2 pr-3 font-medium">Status Verifikasi</th>
                    {canManage && audit.status === "ACTIVE" ? (
                      <th className="py-2 text-right font-medium">Aksi</th>
                    ) : null}
                  </tr>
                </thead>
                <tbody className="divide-y divide-ws-divider">
                  {allChecks.map(({ check, itemName }) => (
                    <tr key={check.id}>
                      <td className="py-3 pr-3 font-medium text-ws-strong">{itemName}</td>
                      <td className="py-3 pr-3 text-xs text-ws-text">
                        <span className="font-semibold text-ws-strong">{check.checkType}</span>
                        {" · "}
                        {check.referenceLabel}
                        {check.reason ? (
                          <p className="mt-0.5 text-ws-warning">Alasan: {check.reason}</p>
                        ) : null}
                      </td>
                      <td className="py-3 pr-3 text-xs tabular-nums">
                        {check.expectedQty} / {check.verifiedQty ?? "-"}
                      </td>
                      <td className="py-3 pr-3 text-xs">
                        <span className="font-medium text-ws-strong">
                          {checkStatusLabel[check.verificationStatus] ?? check.verificationStatus}
                        </span>
                        {check.needsFollowUp ? (
                          <span className="ml-2 rounded border border-ws-warning/40 bg-ws-inset px-1.5 py-0.5 text-[11px] font-medium text-ws-warning">
                            Perlu Tindak Lanjut
                          </span>
                        ) : null}
                      </td>
                      {canManage && audit.status === "ACTIVE" ? (
                        <td className="py-3 text-right">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              setVerifyCheck({ check, itemName });
                              setVerifyStatus(
                                check.verificationStatus === "BELUM_DAPAT_DIVERIFIKASI"
                                  ? "BELUM_DAPAT_DIVERIFIKASI"
                                  : "TERVERIFIKASI",
                              );
                              setVerifiedQty(String(check.verifiedQty ?? check.expectedQty));
                              setVerifyReason(check.reason ?? "");
                            }}
                            className="ws-button-secondary px-3 text-xs"
                          >
                            Verifikasi
                          </button>
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}

      {/* Append-only Audit Logs */}
      <section className="rounded-lg border border-ws-divider bg-ws-surface p-5 shadow-xs">
        <h2 className="text-base font-semibold text-ws-strong">Riwayat Log Audit</h2>
        <ul className="mt-3 divide-y divide-ws-divider text-xs">
          {audit.logs.map((log) => (
            <li key={log.id} className="flex flex-wrap items-baseline justify-between gap-2 py-2">
              <div>
                <span className="font-semibold text-ws-strong">{log.action}</span>
                {" — "}
                <span className="text-ws-text">{log.description}</span>
              </div>
              <span className="tabular-nums text-ws-text">
                {log.actor.name} · {new Date(log.createdAt).toLocaleString("id-ID")}
              </span>
            </li>
          ))}
        </ul>
      </section>

      {/* Modal: Input Stok Cadangan (Draft) */}
      {reserveItem ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4">
          <form
            onSubmit={handleSaveReserve}
            className="w-full max-w-md rounded-lg border border-ws-divider bg-ws-surface p-6 shadow-lg"
          >
            <h3 className="text-base font-semibold text-ws-strong">
              Input Stok Cadangan — {reserveItem.itemName}
            </h3>
            <p className="mt-1 text-xs text-ws-text">
              Stok tersedia saat ini:{" "}
              <strong className="tabular-nums text-ws-strong">
                {reserveItem.currentAvailableStock}
              </strong>
            </p>
            <div className="mt-4">
              <label htmlFor="reserve-qty" className="block text-sm font-medium text-ws-strong">
                Stok Cadangan (Reserve) *
              </label>
              <input
                id="reserve-qty"
                type="number"
                min={0}
                max={reserveItem.currentAvailableStock}
                required
                value={reserveValue}
                onChange={(e) => setReserveValue(e.target.value)}
                className="mt-1 min-h-11 w-full rounded-md border border-ws-control px-3 text-sm tabular-nums text-ws-strong"
              />
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReserveItem(null)}
                className="ws-button-secondary px-4"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={busy}
                className="inline-flex min-h-11 cursor-pointer items-center rounded-md bg-ws-primary px-4 text-sm font-medium text-white hover:bg-ws-primary-hover disabled:opacity-60"
              >
                Simpan
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {/* Modal: Pemeriksaan Gudang (Active) */}
      {inspectItem ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4">
          <form
            onSubmit={handleSaveWarehouseCheck}
            className="w-full max-w-md rounded-lg border border-ws-divider bg-ws-surface p-6 shadow-lg"
          >
            <h3 className="text-base font-semibold text-ws-strong">
              Pemeriksaan Gudang — {inspectItem.itemName}
            </h3>
            <div className="mt-4 space-y-3">
              <div>
                <label htmlFor="wh-status" className="block text-sm font-medium text-ws-strong">
                  Status di Gudang *
                </label>
                <select
                  id="wh-status"
                  value={warehouseStatus}
                  onChange={(e) =>
                    setWarehouseStatus(
                      e.target.value as "TERVERIFIKASI" | "BELUM_DAPAT_DIVERIFIKASI",
                    )
                  }
                  className="mt-1 min-h-11 w-full rounded-md border border-ws-control px-3 text-sm text-ws-strong"
                >
                  <option value="TERVERIFIKASI">Terverifikasi</option>
                  <option value="BELUM_DAPAT_DIVERIFIKASI">Belum Dapat Diverifikasi</option>
                </select>
              </div>
              {warehouseStatus === "TERVERIFIKASI" ? (
                <div>
                  <label htmlFor="wh-qty" className="block text-sm font-medium text-ws-strong">
                    Jumlah Fisik di Gudang *
                  </label>
                  <input
                    id="wh-qty"
                    type="number"
                    min={0}
                    required
                    value={warehouseQty}
                    onChange={(e) => setWarehouseQty(e.target.value)}
                    className="mt-1 min-h-11 w-full rounded-md border border-ws-control px-3 text-sm tabular-nums text-ws-strong"
                  />
                </div>
              ) : null}
              <div>
                <label htmlFor="wh-reason" className="block text-sm font-medium text-ws-strong">
                  Catatan / Alasan{" "}
                  <span className="font-normal text-ws-text">
                    (wajib jika selisih atau belum dapat diverifikasi)
                  </span>
                </label>
                <textarea
                  id="wh-reason"
                  rows={3}
                  value={warehouseReason}
                  onChange={(e) => setWarehouseReason(e.target.value)}
                  className="mt-1 w-full resize-none rounded-md border border-ws-control px-3 py-2 text-sm text-ws-strong"
                />
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setInspectItem(null)}
                className="ws-button-secondary px-4"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={busy}
                className="inline-flex min-h-11 cursor-pointer items-center rounded-md bg-ws-primary px-4 text-sm font-medium text-white hover:bg-ws-primary-hover disabled:opacity-60"
              >
                Simpan Pemeriksaan
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {/* Modal: Verifikasi Cek Pinjaman / Maintenance (Active) */}
      {verifyCheck ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4">
          <form
            onSubmit={handleSaveCheckVerify}
            className="w-full max-w-md rounded-lg border border-ws-divider bg-ws-surface p-6 shadow-lg"
          >
            <h3 className="text-base font-semibold text-ws-strong">
              Verifikasi {verifyCheck.check.checkType} — {verifyCheck.itemName}
            </h3>
            <p className="mt-1 text-xs text-ws-text">
              {verifyCheck.check.referenceLabel} · Jumlah Seharusnya:{" "}
              <strong className="tabular-nums text-ws-strong">
                {verifyCheck.check.expectedQty}
              </strong>
            </p>
            <div className="mt-4 space-y-3">
              <div>
                <label htmlFor="ck-status" className="block text-sm font-medium text-ws-strong">
                  Status Verifikasi *
                </label>
                <select
                  id="ck-status"
                  value={verifyStatus}
                  onChange={(e) =>
                    setVerifyStatus(
                      e.target.value as "TERVERIFIKASI" | "BELUM_DAPAT_DIVERIFIKASI",
                    )
                  }
                  className="mt-1 min-h-11 w-full rounded-md border border-ws-control px-3 text-sm text-ws-strong"
                >
                  <option value="TERVERIFIKASI">Terverifikasi</option>
                  <option value="BELUM_DAPAT_DIVERIFIKASI">Belum Dapat Diverifikasi</option>
                </select>
              </div>
              {verifyStatus === "TERVERIFIKASI" ? (
                <div>
                  <label htmlFor="ck-qty" className="block text-sm font-medium text-ws-strong">
                    Jumlah Terverifikasi *
                  </label>
                  <input
                    id="ck-qty"
                    type="number"
                    min={0}
                    required
                    value={verifiedQty}
                    onChange={(e) => setVerifiedQty(e.target.value)}
                    className="mt-1 min-h-11 w-full rounded-md border border-ws-control px-3 text-sm tabular-nums text-ws-strong"
                  />
                </div>
              ) : null}
              <div>
                <label htmlFor="ck-reason" className="block text-sm font-medium text-ws-strong">
                  Alasan / Catatan
                </label>
                <textarea
                  id="ck-reason"
                  rows={3}
                  value={verifyReason}
                  onChange={(e) => setVerifyReason(e.target.value)}
                  className="mt-1 w-full resize-none rounded-md border border-ws-control px-3 py-2 text-sm text-ws-strong"
                />
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setVerifyCheck(null)}
                className="ws-button-secondary px-4"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={busy}
                className="inline-flex min-h-11 cursor-pointer items-center rounded-md bg-ws-primary px-4 text-sm font-medium text-white hover:bg-ws-primary-hover disabled:opacity-60"
              >
                Simpan Verifikasi
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
}
