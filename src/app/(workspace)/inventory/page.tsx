import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import { redirect } from "next/navigation";
import { z } from "zod";

import { hasPermission } from "@/lib/permissions";
import { getItemUnits } from "@/server/item-units";
import { listItems } from "@/server/list-items";
import { listItemsInputSchema } from "@/server/list-items-input";
import { requireActiveUser } from "@/server/require-active-user";

import { InventoryView } from "./inventory-view";
import { InventoryDrawer } from "./inventory-drawer";
import { UnitLinkLabel } from "./unit-link-label";
import { CreateItemDialog } from "./create-item-dialog";
import { AddStockButton, StockRegistrationProvider } from "./add-stock-dialog";
import { getStockLocations } from "@/server/stock-locations";
import { EditItemDialog } from "./edit-item-dialog";
import { ItemNameDisclosure } from "@/components/item-name-disclosure";
import { UnitDetailsDialog } from "./unit-details-dialog";
import { InventoryAction } from "./inventory-action";
import { ReportMissingDialog } from "./report-missing-dialog";
import { RequestItemDeactivationDialog } from "./request-item-deactivation-dialog";
import { WorkspacePageHeading } from "@/components/workspace-page-heading";
import { WorkspaceControlIcon } from "@/components/workspace-control-icon";
import { conditionLabels, custodyLabels, readinessLabels } from "@/lib/unit-state-labels";
import { VerifyUnitsDialog } from "./verify-units-dialog";

export const metadata: Metadata = { title: "Inventaris | Housekeeping" };

type SearchParams = Record<string, string | string[] | undefined>;

const selectionSchema = z.object({
  item: z.string().uuid().optional(),
  after: z
    .string()
    .regex(/^[1-9]\d*$/u)
    .transform(Number)
    .pipe(z.number().int().positive().max(2_147_483_647))
    .optional(),
});

const buttonClass = "ws-button-secondary";

const dateFormat = new Intl.DateTimeFormat("id-ID", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "Asia/Jakarta",
});

export default async function InventoryPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const user = await requireActiveUser();
  if (!hasPermission(user.roles, "inventory:view")) redirect("/access-denied");

  const raw = await searchParams;
  const query = listItemsInputSchema.safeParse({
    q: raw.q,
    page: raw.page,
    pageSize: "20",
  });
  const selection = selectionSchema.safeParse({
    item: raw.item,
    after: raw.after,
  });

  if (
    !query.success ||
    !selection.success ||
    (selection.data.after && !selection.data.item)
  ) {
    return (
      <main className="p-4 md:p-6">
        <WorkspacePageHeading>
          <h1 className="text-2xl font-semibold text-ws-strong">Inventaris</h1>
        </WorkspacePageHeading>
        <p role="alert" className="mt-4 text-sm text-ws-danger">
          Parameter pencarian atau pilihan barang tidak valid.
        </p>
        <Link href="/inventory" className={`${buttonClass} mt-4`}>
          Reset tampilan
        </Link>
      </main>
    );
  }

  const { q, page } = query.data;
  const { item: selectedId, after } = selection.data;
  const [result, selected, stockLocations] = await Promise.all([
    listItems(query.data),
    selectedId ? getItemUnits(selectedId, after) : Promise.resolve(null),
    hasPermission(user.roles, "inventory:stock:add") ||
    hasPermission(user.roles, "maintenance:receive")
      ? getStockLocations()
      : Promise.resolve([]),
  ]);

  if (page > 1 && page > Math.max(1, result.pagination.totalPages)) {
    redirect(`/inventory?${new URLSearchParams({ q, page: "1" })}`);
  }

  function href(values: { page?: number; item?: string; after?: number }) {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    params.set("page", String(values.page ?? page));
    if (values.item) params.set("item", values.item);
    if (values.after) params.set("after", String(values.after));
    return `/inventory?${params}`;
  }

  const start = result.pagination.total === 0 ? 0 : (page - 1) * 20 + 1;
  const end = Math.min(page * 20, result.pagination.total);
  const selectedCatalogItem = result.items.find((item) => item.id === selectedId);

  return (
    <StockRegistrationProvider
      enabled={hasPermission(user.roles, "inventory:stock:add")}
      locations={stockLocations}
    >
      <main className="mx-auto flex max-w-[1440px] flex-col gap-4 p-4 md:p-6 lg:h-[calc(100svh-64px)] lg:min-h-[480px] lg:overflow-hidden min-[1440px]:has-[#inventory-unit-panel[open]]:mr-[440px]">
        <header className="flex shrink-0 flex-wrap items-start justify-between gap-3">
          <WorkspacePageHeading className="flex-1 basis-80">
            <p className="mb-1 text-[11px] font-medium tracking-wide text-ws-primary uppercase">
              Divisi Housekeeping
            </p>
            <h1 className="font-heading text-xl leading-7 font-semibold tracking-normal text-ws-strong sm:text-[22px]">
              Katalog & Ketersediaan Aset
            </h1>
            <p className="mt-1 max-w-2xl text-xs leading-5">
              Kelola jenis barang dan unit fisik.
            </p>
          </WorkspacePageHeading>
          <div className="flex flex-wrap items-start gap-2">
            {hasPermission(user.roles, "loss:view") ? (
              <Link href="/inventory/stock-loss" className="ws-button-secondary sm:min-h-9! sm:px-3! sm:text-xs!">
                Laporan stok hilang
              </Link>
            ) : null}
            <Link href="/inventory/deactivation-requests" className="inline-flex min-h-11 items-center justify-center rounded-md border border-ws-sidebar bg-ws-sidebar px-3 text-sm leading-5 font-medium tracking-[0.01em] text-white transition-colors duration-150 hover:bg-ws-sidebar/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ws-primary sm:min-h-9 sm:text-xs motion-reduce:transition-none">
              Pengajuan penonaktifan
            </Link>
            {hasPermission(user.roles, "inventory:item:create") ? (
              <CreateItemDialog />
            ) : null}
          </div>
        </header>

        <section aria-labelledby="item-list-heading" className="@container flex min-h-0 flex-1 flex-col">
          <div className="mb-3 flex shrink-0 flex-col gap-3 rounded-lg bg-white p-3 shadow-[0_1px_2px_rgba(0,0,0,0.05)] sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2
                id="item-list-heading"
                className="font-heading text-sm font-semibold text-ws-strong"
              >
                Jenis barang
              </h2>
              <p className="mt-1 text-xs tabular-nums">
                {result.pagination.total} hasil{q ? ` untuk “${q}”` : ""}
              </p>
            </div>
            <form
              action="/inventory"
              method="get"
              className="flex w-full gap-2 sm:max-w-md"
            >
              <label htmlFor="item-search" className="sr-only">
                Cari nama barang
              </label>
              <input
                key={q}
                id="item-search"
                name="q"
                defaultValue={q}
                maxLength={100}
                placeholder="Cari nama barang"
                className="min-h-11 min-w-0 flex-1 rounded-md border border-ws-control bg-ws-inset px-3 text-sm text-ws-strong placeholder:text-ws-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ws-primary sm:min-h-9"
              />
              <button type="submit" className={`${buttonClass} sm:min-h-9! sm:text-xs!`}>
                Cari
              </button>
              {q ? (
                <Link href="/inventory" aria-label="Hapus pencarian" title="Hapus pencarian" className={`${buttonClass} size-11 shrink-0 p-0! sm:size-9 sm:min-h-9!`}>
                  <WorkspaceControlIcon name="close" />
                </Link>
              ) : null}
            </form>
          </div>

          {result.items.length === 0 ? (
            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-12 text-center">
              <h3 className="font-medium text-ws-strong">
                {q ? "Barang tidak ditemukan" : "Belum ada jenis barang"}
              </h3>
              <p className="mt-2 text-sm">
                {q
                  ? "Coba nama lain atau hapus pencarian."
                  : "Jenis barang yang didaftarkan akan tampil di sini."}
              </p>
              {q ? (
                <Link href="/inventory" className={`${buttonClass} mt-4`}>
                  Hapus pencarian
                </Link>
              ) : null}
            </div>
          ) : (
            <InventoryView
              cards={
                <ul
                  aria-label="Katalog jenis barang"
                  className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,264px),264px))] items-start justify-center gap-4"
                >
                  {result.items.map((item) => (
                    <li
                      key={item.id}
                      className={`flex min-w-0 flex-col overflow-hidden rounded-lg bg-white shadow-[0_1px_2px_rgba(0,0,0,0.05)] ${selectedId === item.id ? "ring-2 ring-ws-primary" : ""}`}
                    >
                      <div className="relative flex aspect-[4/3] items-center justify-center bg-ws-inset">
                        {item.photoUrl ? (
                          <Image
                            src={item.photoUrl}
                            alt={item.name}
                            fill
                            unoptimized
                            sizes="264px"
                            className="object-cover"
                          />
                        ) : (
                          <span className="text-xs text-ws-text">
                            Foto belum tersedia
                          </span>
                        )}
                        <span
                          className={`absolute top-3 right-3 rounded-full bg-white px-2.5 py-1 text-[11px] font-semibold ${item.isActive ? "text-ws-success" : "text-ws-text"}`}
                        >
                          {item.isActive ? "Aktif" : "Nonaktif"}
                        </span>
                      </div>
                      <div className="flex flex-1 flex-col p-4">
                        <div className="flex h-10 items-center">
                          <h3
                            title={item.name}
                            className="line-clamp-2 break-words font-heading text-[15px] leading-5 font-medium tracking-normal text-ws-strong"
                          >
                            {item.name}
                          </h3>
                        </div>
                        <div className="mt-4 flex items-center gap-2">
                          <Link
                            href={href({ item: item.id })}
                            scroll={false}
                            aria-label={`Detail barang ${item.name}`}
                            aria-current={
                              selectedId === item.id ? "true" : undefined
                            }
                            className={`${buttonClass} min-w-0 flex-1`}
                          >
                            <UnitLinkLabel />
                          </Link>
                          {item.isActive &&
                          hasPermission(user.roles, "inventory:stock:add") ? (
                            <AddStockButton
                              item={{ id: item.id, name: item.name }}
                            />
                          ) : null}
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              }
              table={
                <table className="w-full table-fixed text-left text-sm">
                  <caption className="sr-only">Daftar jenis barang</caption>
                  <thead className="text-xs text-ws-text">
                    <tr>
                      <th scope="col" className="px-4 py-3 font-medium md:px-5">
                        Nama barang
                      </th>
                      <th
                        scope="col"
                        className="hidden w-28 px-4 py-3 font-medium md:table-cell"
                      >
                        Status
                      </th>
                      <th
                        scope="col"
                        className="w-40 px-2 py-3 text-right font-medium sm:w-52 sm:px-4 md:px-5"
                      >
                        Aksi
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.items.map((item) => (
                      <tr
                        key={item.id}
                        className={`border-t border-ws-divider ${selectedId === item.id ? "bg-ws-inset" : "hover:bg-ws-inset/40"}`}
                      >
                        <th
                          scope="row"
                          className="px-4 py-3 font-medium text-ws-strong md:px-5"
                        >
                          <span className="block break-words">{item.name}</span>
                          <span className="mt-1 block text-xs font-normal text-ws-text md:hidden">
                            {item.isActive ? "Aktif" : "Nonaktif"}
                          </span>
                        </th>
                        <td className="hidden px-4 py-3 md:table-cell">
                          <span
                            className={`inline-flex items-center gap-2 ${item.isActive ? "text-ws-success" : "text-ws-text"}`}
                          >
                            <span
                              aria-hidden="true"
                              className="h-1.5 w-1.5 rounded-full bg-current"
                            />
                            {item.isActive ? "Aktif" : "Nonaktif"}
                          </span>
                        </td>
                        <td className="px-2 py-3 text-right sm:px-4 md:px-5">
                          <div className="flex items-center justify-end gap-2">
                            <Link
                              href={href({ item: item.id })}
                              scroll={false}
                              aria-label={`Detail barang ${item.name}`}
                              aria-current={
                                selectedId === item.id ? "true" : undefined
                              }
                              className={`${buttonClass} min-h-9! shrink-0 px-2.5! text-xs! whitespace-nowrap`}
                            >
                              <UnitLinkLabel />
                            </Link>
                            {item.isActive &&
                            hasPermission(user.roles, "inventory:stock:add") ? (
                              <AddStockButton
                                item={{ id: item.id, name: item.name }}
                                compact
                              />
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              }
            />
          )}

          <nav
            aria-label="Halaman jenis barang"
            className="mt-4 flex shrink-0 flex-wrap items-center justify-between gap-3 py-2"
          >
            <p className="text-xs tabular-nums">
              Menampilkan {start}–{end} dari {result.pagination.total} jenis
              barang
            </p>
            <div className="flex items-center gap-2">
              {page > 1 ? (
                <Link href={href({ page: page - 1 })} className={buttonClass}>
                  Sebelumnya
                </Link>
              ) : (
                <button
                  disabled
                  className={`${buttonClass} cursor-not-allowed opacity-50`}
                >
                  Sebelumnya
                </button>
              )}
              <span
                aria-current="page"
                className="px-2 text-sm text-ws-strong tabular-nums"
              >
                {page}
              </span>
              {result.pagination.hasNextPage ? (
                <Link href={href({ page: page + 1 })} className={buttonClass}>
                  Berikutnya
                </Link>
              ) : (
                <button
                  disabled
                  className={`${buttonClass} cursor-not-allowed opacity-50`}
                >
                  Berikutnya
                </button>
              )}
            </div>
          </nav>
        </section>

        {selectedId ? (
          <InventoryDrawer key={selectedId} closeHref={href({})} heading={(
            <div className="space-y-3">
              {selected?.item.photoUrl ? (
                <div className="relative isolate overflow-hidden rounded-md bg-ws-inset">
                  <Image
                    src={selected.item.photoUrl}
                    alt={`Foto katalog ${selected.item.name}`}
                    width={640}
                    height={480}
                    unoptimized
                    className="h-[clamp(72px,18svh,144px)] w-full object-contain"
                  />
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 to-black/0 px-3 pb-2 pt-6">
                    <h2 id="units-heading" className="line-clamp-2 break-words font-heading text-base font-semibold text-white">
                      {selected.item.name}
                    </h2>
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <ItemNameDisclosure id="units-heading" name={selected?.item.name ?? "Barang tidak ditemukan"} />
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
                  Diperbarui {dateFormat.format(selectedCatalogItem.updatedAt)}
                </p>
              ) : null}
              {selected ? (
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t border-ws-divider pt-3">
                  <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <span className="text-xs">Unit fisik terdaftar</span>
                    <strong className="text-base font-semibold text-ws-strong tabular-nums">
                      {selected.totalRegistered}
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
                Pengajuan penonaktifan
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
              {!selected ? (
                <p className="mt-2 text-xs leading-5">
                  Pilihan barang ini sudah tidak tersedia.
                </p>
              ) : null}
            </div>
            {selected ? (
              <div className="min-w-0">
                <div role="region" aria-label="Daftar unit fisik" tabIndex={0} className="rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ws-primary">
                <table className="w-full table-fixed text-left text-xs">
                  <caption className="sr-only">
                    Unit fisik barang terpilih
                  </caption>
                  <thead className="sticky top-0 z-10 border-b border-ws-divider bg-white text-ws-text">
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
                        className="align-top [overflow-wrap:anywhere]"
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
                              createdAt: unit.createdAt.toISOString(),
                              updatedAt: unit.updatedAt.toISOString(),
                              condition: unit.condition,
                              statusLabel: unit.lossState === "LOST" ? "Hilang"
                                : unit.lossState === "MISSING" ? "Belum ditemukan"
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
                                  label: "Kesiapan",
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
                                  label: "Siklus unit",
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
                                        ? "Hilang"
                                        : "Belum ditemukan",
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
                                      key={`missing-${unit.updatedAt.toISOString()}`}
                                      unitId={unit.id}
                                      unitCode={unit.unitCode}
                                      updatedAt={unit.updatedAt.toISOString()}
                                    />
                                  ) : null}
                                  {hasPermission(user.roles, "inventory:unit:retire") ? (
                                    <InventoryAction
                                      key={`retire-${unit.updatedAt.toISOString()}`}
                                      command={{
                                        kind: "retire",
                                        unitId: unit.id,
                                        expectedUpdatedAt: unit.updatedAt.toISOString(),
                                      }}
                                    />
                                  ) : null}
                                </>
                              ) : null}
                              {unit.lifecycle === "RETIRED" && unit.custody !== "GUEST" &&
                                hasPermission(user.roles, "inventory:unit:reactivate") ? (
                                <InventoryAction
                                  key={`reactivate-${unit.updatedAt.toISOString()}`}
                                  command={{
                                    kind: "reactivateUnit",
                                    unitId: unit.id,
                                    expectedUpdatedAt: unit.updatedAt.toISOString(),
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
                            Kesiapan: {readinessLabels[unit.readiness]}
                          </p>
                          {unit.lossState !== "NONE" ? (
                            <p className="mt-1 text-xs text-ws-danger">
                              {unit.lossState === "LOST"
                                ? "Hilang"
                                : "Belum ditemukan"}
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
                    <Link
                      href={href({ item: selectedId })}
                      scroll={false}
                      className={buttonClass}
                    >
                      Kembali ke unit pertama
                    </Link>
                  ) : null}
                  {selected.nextCursor ? (
                    <Link
                      href={href({
                        item: selectedId,
                        after: selected.nextCursor,
                      })}
                      scroll={false}
                      className={buttonClass}
                    >
                      Unit berikutnya
                    </Link>
                  ) : null}
                </div>
              </div>
            ) : null}
          </InventoryDrawer>
        ) : null}
      </main>
    </StockRegistrationProvider>
  );
}
