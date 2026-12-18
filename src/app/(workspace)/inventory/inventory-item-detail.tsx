"use client";

import Image from "next/image";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState, type ComponentProps } from "react";
import type { RoleCode } from "@/generated/prisma/enums";
import { hasPermission } from "@/lib/permissions";
import type { getItemUnits } from "@/server/item-units";
import type { ItemStockSummary } from "@/server/item-stock-summary";
import { StockQuantitySummary } from "./stock-quantity-summary";
import { InventoryDrawer } from "./inventory-drawer";
import { AddStockButton } from "./add-stock-dialog";
import { EditItemDialog } from "./edit-item-dialog";
import { ItemNameDisclosure } from "@/components/item-name-disclosure";
import { UnitDetailsDialog } from "./unit-details-dialog";
import { InventoryAction } from "./inventory-action";
import { ReportMissingDialog } from "./report-missing-dialog";
import { RequestItemDeactivationDialog } from "./request-item-deactivation-dialog";
import { conditionLabels, custodyLabels, readinessLabels } from "@/lib/unit-state-labels";
import { VerifyUnitsDialog } from "./verify-units-dialog";
const buttonClass = "ws-button-secondary";
const dateFormat = new Intl.DateTimeFormat("id-ID", {
  day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Jakarta",
});

type ServerDetail = Awaited<ReturnType<typeof getItemUnits>>;
type Unit = NonNullable<ServerDetail>["units"][number];
type Detail = Omit<NonNullable<ServerDetail>, "units"> & {
  units: (Omit<Unit, "createdAt" | "updatedAt"> & { createdAt: Date | string; updatedAt: Date | string })[];
};
type Preview = { id: string; name: string; photoUrl: string | null; updatedAt: Date };
type Result = { key: string; detail: Detail | null; failed?: boolean };

export function InventorySelectionLink({ href, markSelected, ...props }: Omit<ComponentProps<typeof Link>, "href"> & { href: string; markSelected?: boolean }) {
  const params = useSearchParams();
  const item = new URLSearchParams(href.split("?")[1]).get("item");
  return <Link {...props} href={href} prefetch={false}
    aria-current={markSelected && item && params?.get("item") === item ? "true" : undefined}
    onNavigate={event => {
      event.preventDefault();
      window.history.pushState(null, "", href);
    }} />;
}

type InventoryItemDetailProps = {
  initialItem?: string;
  initialAfter?: number;
  initialDetail: ServerDetail;
  items: Preview[];
  q: string;
  page: number;
  user: { id: string; roles: RoleCode[] };
  stockLocations: { id: string; name: string }[];
  stockSummaries: Record<string, ItemStockSummary>;
};

export function InventoryItemDetail(props: InventoryItemDetailProps) {
  const params = useSearchParams();
  const selectedId = params ? params.get("item") ?? undefined : props.initialItem;
  const after = params ? Number(params.get("after")) || undefined : props.initialAfter;
  return selectedId
    ? <SelectedItem key={selectedId} {...props} selectedId={selectedId} after={after} />
    : null;
}

function SelectedItem({ selectedId, after, initialItem, initialAfter, initialDetail, items, q, page, user, stockLocations, stockSummaries }: InventoryItemDetailProps & {
  selectedId: string;
  after?: number;
}) {
  const key = `${selectedId}:${after ?? ""}`;
  const isInitial = selectedId === initialItem && after === initialAfter;
  const [result, setResult] = useState<Result | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (isInitial) return;
    const controller = new AbortController();
    const query = after ? `?after=${after}` : "";
    void fetch(`/api/items/${encodeURIComponent(selectedId)}/units${query}`, {
      cache: "no-store",
      signal: controller.signal,
    }).then(async response => {
      if (response.status === 404) return null;
      if (!response.ok) throw new Error("Could not read item detail");
      return await response.json() as Detail;
    }).then(detail => {
      if (!controller.signal.aborted) setResult({ key, detail });
    }).catch(() => {
      if (!controller.signal.aborted) setResult({ key, detail: null, failed: true });
    });
    return () => controller.abort();
  }, [selectedId, after, key, isInitial, attempt, items]);

  const current = result?.key === key ? result : null;
  const selected = isInitial ? initialDetail : current?.detail ?? null;
  const loading = !isInitial && current === null;
  const failed = !isInitial && current?.failed;
  const selectedCatalogItem = items.find(item => item.id === selectedId);
  const stockSummary = stockSummaries[selectedId];
  const stockTotal = stockSummary
    ? stockSummary.ready + stockSummary.borrowed + stockSummary.inCare + stockSummary.pendingVerification +
      stockSummary.missing + stockSummary.lost + stockSummary.retired
    : 0;
  const displayItem = selected?.item ?? (loading || failed ? selectedCatalogItem : undefined);
  function retry() {
    setResult(null);
    setAttempt(value => value + 1);
  }

  function href(values: { item?: string; after?: number }) {
    const query = new URLSearchParams();
    if (q) query.set("q", q);
    query.set("page", String(page));
    if (values.item) query.set("item", values.item);
    if (values.after) query.set("after", String(values.after));
    return `/inventory?${query}`;
  }

  return (
<InventoryDrawer key={selectedId} closeHref={href({})} heading={(
            <div className="space-y-3">
              {displayItem?.photoUrl ? (
                <div className="relative isolate overflow-hidden rounded-md bg-ws-inset">
                  <Image
                    src={displayItem.photoUrl}
                    alt={`Foto katalog ${displayItem.name}`}
                    width={640}
                    height={480}
                    unoptimized
                    className="h-[clamp(72px,18svh,144px)] w-full object-contain"
                  />
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 to-black/0 px-3 pb-2 pt-6">
                    <h2 id="units-heading" className="line-clamp-2 break-words font-heading text-base font-semibold text-white">
                      {displayItem.name}
                    </h2>
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <ItemNameDisclosure id="units-heading" name={displayItem?.name ?? (loading ? "Detail barang" : "Barang tidak ditemukan")} />
                  </div>
                  {selected && hasPermission(user.roles, "inventory:item:update") ? (
                    <EditItemDialog key={selected.item.id}
                      item={{ id: selected.item.id, name: selected.item.name, description: selected.item.description }} />
                  ) : null}
                </div>
              )}

              {selected?.item.photoUrl ? <div className="flex items-center justify-between gap-3">
                {selected.item.photos.length > 1 ? (
                  <ul aria-label="Foto katalog lainnya" className="flex min-w-0 gap-2 overflow-x-auto pb-1">
                    {selected.item.photos.slice(1).map((photo, index) => (
                      <li key={photo.id} className="shrink-0">
                        <a href={photo.url} target="_blank" rel="noopener noreferrer"
                          className="block rounded focus-visible:outline-2 focus-visible:outline-ws-primary"
                          aria-label={`Buka foto katalog ${index + 2} di tab baru`}>
                          <Image src={photo.url} alt="" width={48} height={44} unoptimized
                            className="h-11 w-12 rounded border border-ws-divider bg-ws-inset object-contain" />
                        </a>
                      </li>
                    ))}
                  </ul>
                ) : <span />}

                {selected && hasPermission(user.roles, "inventory:item:update") ? (
                  <div className="shrink-0">
                    <EditItemDialog key={selected.item.id}
                      item={{ id: selected.item.id, name: selected.item.name, description: selected.item.description }} />
                  </div>
                ) : null}
              </div> : null}

              {selected?.item.description ? (
                <p className="line-clamp-2 break-words text-xs leading-5">{selected.item.description}</p>
              ) : null}
              {selectedCatalogItem ? (
                <p className="text-xs tabular-nums">
                  Diperbarui {dateFormat.format(new Date(selectedCatalogItem.updatedAt))}
                </p>
              ) : null}
              {selected ? (
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t border-ws-divider pt-3">
                  <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <span className="text-xs font-semibold tracking-wide uppercase">Total stok</span>
                    <strong className="font-heading text-2xl leading-8 font-semibold text-ws-strong tabular-nums">
                      {stockTotal}
                    </strong>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {hasPermission(user.roles, "inspection:verify") ? (
                      <VerifyUnitsDialog
                        key={selected.item.id}
                        item={{ id: selected.item.id, name: selected.item.name }}
                      />
                    ) : null}
                    {selected.item.isActive && hasPermission(user.roles, "inventory:stock:add") ? (
                      <AddStockButton
                        item={{ id: selected.item.id, name: selected.item.name }}
                      />
                    ) : null}
                  </div>
                </div>
              ) : null}
            </div>
          )} footer={selected ? (
            <section
              aria-label="Pengelolaan jenis barang"
              className={`grid items-stretch gap-1.5 ${
                selected.item.isActive &&
                hasPermission(user.roles, "inventory:item:deactivation:request")
                  ? "grid-cols-3"
                  : "grid-cols-2"
              }`}
            >
              <Link
                href={`/inventory/deactivation-requests?${new URLSearchParams({ itemId: selected.item.id, status: "ALL" })}`}
                className="ws-button-secondary min-w-0 justify-center px-1.5! py-1! text-center text-xs! leading-4!"
              >
                Permintaan nonaktif
              </Link>

              <Link
                href={`/inventory/${encodeURIComponent(selected.item.id)}/reactivations`}
                className="ws-button-secondary min-w-0 justify-center px-1.5! py-1! text-center text-xs! leading-4!"
              >
                {selected.item.isActive ? "Riwayat aktivasi kembali" : "Aktifkan kembali"}
              </Link>

              {selected.item.isActive && hasPermission(user.roles, "inventory:item:deactivation:request") ? (
                <RequestItemDeactivationDialog
                  key={selected.item.id}
                  item={{ id: selected.item.id, name: selected.item.name }}
                  actorId={user.id}
                  triggerClassName="inline-flex min-h-11 min-w-0 items-center justify-center gap-1 rounded-md border border-ws-danger/35 px-1.5 py-1 text-center text-xs leading-4 font-medium text-ws-danger hover:bg-ws-danger/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ws-danger [&>svg]:hidden min-[480px]:[&>svg]:block min-[480px]:[&>svg]:size-3.5 min-[480px]:[&>svg]:shrink-0"
                />
              ) : null}
            </section>
          ) : null}>
            <div className="min-w-0 max-w-full">
              {loading ? <p role="status" className="text-sm">Memuat daftar unit…</p> : failed ? (
                <div className="space-y-3"><p role="alert">Detail barang belum dapat dimuat.</p><button type="button" className={buttonClass} onClick={retry}>Coba lagi</button></div>
              ) : !selected ? (
                <p className="mt-2 text-xs leading-5">
                  Pilihan barang ini sudah tidak tersedia.
                </p>
              ) : null}
            </div>
            {selected && stockSummary ? (
              <section aria-label="Ringkasan stok" className="min-w-0">
                <StockQuantitySummary summary={stockSummary} />
              </section>
            ) : null}
            {selected ? (
              <details className="group mt-4 min-w-0 border-t border-ws-divider pt-3">
                <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 rounded-sm text-xs font-semibold tracking-wide uppercase focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ws-primary">
                  <span>Riwayat unit fisik (data lama)</span>
                  <span className="font-normal tracking-normal normal-case tabular-nums">{selected.totalRegistered} unit</span>
                </summary>
                <p className="mb-3 text-xs leading-5">
                  Hanya informasi historis. Stok baru dan transaksi memakai jumlah per jenis barang.
                </p>
                <div role="region" aria-label="Daftar unit fisik" tabIndex={0} className="rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ws-primary">
                <table className="w-full table-fixed text-left text-xs">
                  <caption className="sr-only">
                    Unit fisik barang terpilih
                  </caption>
                  <thead className="sticky top-0 z-10 border-b border-ws-divider bg-ws-inset text-[11px] tracking-wide text-ws-text uppercase">
                    <tr>
                      <th scope="col" className="w-8 py-3 pr-2 font-medium">
                        No.
                      </th>
                      <th scope="col" className="w-[44%] py-3 pr-3 font-medium">
                        Unit fisik
                      </th>
                      <th scope="col" className="py-3 font-medium">
                        Detail & status
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-ws-divider">
                    {selected.units.length === 0 ? (
                      <tr>
                        <td colSpan={3} className="py-6 text-sm">
                          {after
                            ? "Tidak ada unit setelah halaman ini."
                            : "Belum ada unit fisik untuk jenis barang ini."}
                        </td>
                      </tr>
                    ) : null}
                    {selected.units.map((unit, index) => (
                      <tr
                        key={unit.id}
                        className="align-top hover:bg-ws-inset/40 [overflow-wrap:anywhere]"
                      >
                        <td className="py-3 pr-2 align-top leading-5 text-ws-text tabular-nums">
                          {index + 1}
                        </td>
                        <th scope="row" className="py-3 pr-3 align-top leading-5 font-normal">
                          <UnitDetailsDialog
                            itemName={selected.item.name}
                            canEdit={hasPermission(
                              user.roles,
                              "inventory:unit:update",
                            )}
                            canUpdateCondition={
                              hasPermission(
                                user.roles,
                                "inventory:unit:condition:update",
                              ) &&
                              unit.lifecycle === "ACTIVE" &&
                              unit.custody === "HOUSEKEEPING" &&
                              unit.lossState === "NONE"
                            }
                            canHandoverToEngineering={
                              hasPermission(user.roles, "maintenance:handover") &&
                              unit.lifecycle === "ACTIVE" &&
                              unit.custody === "HOUSEKEEPING" &&
                              unit.lossState === "NONE"
                            }
                            canReceiveFromEngineering={
                              hasPermission(user.roles, "maintenance:receive") &&
                              unit.custody === "ENGINEERING" &&
                              unit.lossState === "NONE"
                            }
                            locations={stockLocations}
                            unit={{
                              id: unit.id,
                              itemId: selected.item.id,
                              unitCode: unit.unitCode,
                              name: unit.name,
                              serialNumber: unit.serialNumber,
                              notes: unit.notes,
                              createdAt: new Date(unit.createdAt).toISOString(),
                              updatedAt: new Date(unit.updatedAt).toISOString(),
                              condition: unit.condition,
                              statusLabel: unit.lossState === "LOST" ? "Dikonfirmasi hilang"
                                : unit.lossState === "MISSING" ? "Hilang"
                                : unit.custody === "GUEST" ? "Dipinjam"
                                : unit.lifecycle !== "ACTIVE" ? "Dipensiunkan"
                                : unit.custody === "ENGINEERING" ? "Di Engineering"
                                : unit.custody === "EXTERNAL_VENDOR" ? "Di vendor"
                                : !selected.item.isActive ? "Tidak dipinjamkan"
                                : readinessLabels[unit.readiness],
                              facts: [
                                {
                                  label: "Kondisi unit",
                                  value: conditionLabels[unit.condition],
                                },
                                {
                                  label: "Status siap",
                                  value: readinessLabels[unit.readiness],
                                },
                                {
                                  label: "Pemegang unit",
                                  value: custodyLabels[unit.custody],
                                },
                                {
                                  label: "Lokasi",
                                  value: unit.location?.name ?? "Belum dicatat",
                                },
                                {
                                  label: "Status unit",
                                  value:
                                    unit.lifecycle === "ACTIVE"
                                      ? "Aktif"
                                      : "Dipensiunkan",
                                },
                                {
                                  label: "Status kehilangan",
                                  value:
                                    unit.lossState === "NONE"
                                      ? "Tidak ada laporan"
                                      : unit.lossState === "LOST"
                                        ? "Dikonfirmasi hilang"
                                        : "Hilang",
                                },
                              ],
                            }}
                          />
                          {unit.lossState === "NONE" ? (
                            <div className="mt-2 space-y-2">
                              {unit.lifecycle === "ACTIVE" && unit.custody === "HOUSEKEEPING" ? (
                                <>
                                  {hasPermission(user.roles, "inventory:unit:missing:report") ? (
                                    <ReportMissingDialog
                                      key={`missing-${new Date(unit.updatedAt).toISOString()}`}
                                      unitId={unit.id}
                                      unitCode={unit.unitCode}
                                      updatedAt={new Date(unit.updatedAt).toISOString()}
                                    />
                                  ) : null}
                                  {hasPermission(user.roles, "inventory:unit:retire") ? (
                                    <InventoryAction
                                      key={`retire-${new Date(unit.updatedAt).toISOString()}`}
                                      command={{
                                        kind: "retire",
                                        unitId: unit.id,
                                        expectedUpdatedAt: new Date(unit.updatedAt).toISOString(),
                                      }}
                                    />
                                  ) : null}
                                </>
                              ) : null}
                              {unit.lifecycle === "RETIRED" && unit.custody !== "GUEST" &&
                                hasPermission(user.roles, "inventory:unit:reactivate") ? (
                                <InventoryAction
                                  key={`reactivate-${new Date(unit.updatedAt).toISOString()}`}
                                  command={{
                                    kind: "reactivateUnit",
                                    unitId: unit.id,
                                    expectedUpdatedAt: new Date(unit.updatedAt).toISOString(),
                                  }}
                                />
                              ) : null}
                            </div>
                          ) : null}
                        </th>
                        <td className="py-3 align-top leading-5">
                          <p className="font-medium text-ws-strong">
                            Kondisi: {conditionLabels[unit.condition]}
                          </p>
                          <p
                            className={`mt-1 text-xs ${unit.readiness === "CLEAR" ? "text-ws-text" : "text-ws-warning"}`}
                          >
                            Status siap: {readinessLabels[unit.readiness]}
                          </p>
                          {unit.lossState !== "NONE" ? (
                            <p className="mt-1 text-xs text-ws-danger">
                              {unit.lossState === "LOST"
                                ? "Dikonfirmasi hilang"
                                : "Hilang"}
                            </p>
                          ) : null}
                          <p className="mt-1 break-words">
                            Lokasi: {unit.location?.name ?? "Belum dicatat"}
                          </p>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>
                <div className="mt-4 flex flex-wrap gap-2">
                  {after ? (
                    <InventorySelectionLink
                      href={href({ item: selectedId })}
                      scroll={false}
                      className={buttonClass}
                    >
                      Kembali ke unit pertama
                    </InventorySelectionLink>
                  ) : null}
                  {selected.nextCursor ? (
                    <InventorySelectionLink
                      href={href({
                        item: selectedId,
                        after: selected.nextCursor,
                      })}
                      scroll={false}
                      className={buttonClass}
                    >
                      Unit berikutnya
                    </InventorySelectionLink>
                  ) : null}
                </div>
              </details>
            ) : null}
          </InventoryDrawer>
  );
}
