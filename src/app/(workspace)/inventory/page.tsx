import type { Metadata } from "next";
import { PendingLink } from "@/components/pending-link";
import Link from "next/link";
import Image from "next/image";
import { redirect } from "next/navigation";
import { z } from "zod";

import { departmentLabel, getAccessibleDepartments, getOperableDepartments, hasPermission } from "@/lib/permissions";
import { getItemUnits } from "@/server/item-units";
import { getItemStockSummaries } from "@/server/item-stock-summary";
import { listItems } from "@/server/list-items";
import { listItemsInputSchema } from "@/server/list-items-input";
import { requireActiveUser } from "@/server/require-active-user";

import { LiveFilterClear, LiveFilterForm, LiveFilterPending, LiveFilterScope } from "@/components/live-filters";
import { InventoryView } from "./inventory-view";
import { InventoryItemDetail, InventorySelectionLink } from "./inventory-item-detail";
import { CreateItemDialog } from "./create-item-dialog";
import { AddStockButton, StockRegistrationProvider } from "./add-stock-dialog";
import { getStockLocations } from "@/server/stock-locations";
import { WorkspacePageHeading } from "@/components/workspace-page-heading";
import { StockQuantitySummary } from "./stock-quantity-summary";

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

export default async function InventoryPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const user = await requireActiveUser();
  if (!hasPermission(user.roles, "inventory:view")) redirect("/access-denied");

  const departments = getAccessibleDepartments(user.roles);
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
    listItems(query.data, { includeGallery: false, departments }),
    selectedId ? getItemUnits(selectedId, after, false, departments) : Promise.resolve(null),
    hasPermission(user.roles, "inventory:stock:add") ||
    hasPermission(user.roles, "maintenance:receive")
      ? getStockLocations()
      : Promise.resolve([]),
  ]);

  if (page > 1 && page > Math.max(1, result.pagination.totalPages)) {
    redirect(`/inventory?${new URLSearchParams({ q, page: "1" })}`);
  }

  const stockSummaries = await getItemStockSummaries(
    result.items.map((item) => item.id),
    departments,
  );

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

  return (
    <StockRegistrationProvider
      enabled={hasPermission(user.roles, "inventory:stock:add")}
      locations={stockLocations}
    >
      <main className="mx-auto flex max-w-[1440px] flex-col gap-4 p-4 md:p-6 lg:h-[calc(100svh-64px)] lg:min-h-[480px] lg:overflow-hidden min-[1440px]:has-[#inventory-unit-panel[open]]:mr-[440px]">
        <header className="flex shrink-0 flex-wrap items-start justify-between gap-3">
          <WorkspacePageHeading className="flex-1 basis-80">
            <p className="mb-1 text-[11px] font-medium tracking-wide text-ws-primary uppercase">
              {departmentLabel(departments)}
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
              <Link href="/inventory/stock-loss" prefetch={false} className="ws-button-secondary sm:min-h-9! sm:px-3! sm:text-xs!">
                Laporan stok hilang
              </Link>
            ) : null}
            <Link href="/inventory/deactivation-requests" prefetch={false} className="inline-flex min-h-11 items-center justify-center rounded-md border border-ws-sidebar bg-ws-sidebar px-3 text-sm leading-5 font-medium tracking-[0.01em] text-white transition-colors duration-150 hover:bg-ws-sidebar/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ws-primary sm:min-h-9 sm:text-xs motion-reduce:transition-none">
              Permintaan nonaktif
            </Link>
            {hasPermission(user.roles, "inventory:item:create") ? (
              <CreateItemDialog departments={getOperableDepartments(user.roles)} />
            ) : null}
          </div>
        </header>

        <LiveFilterScope>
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
            <LiveFilterForm className="flex w-full gap-2 sm:max-w-md">
              <label htmlFor="item-search" className="sr-only">
                Cari nama barang
              </label>
              <input
                id="item-search"
                name="q"
                defaultValue={q}
                maxLength={100}
                placeholder="Cari nama barang"
                className="min-h-11 min-w-0 flex-1 rounded-md border border-ws-control bg-ws-inset px-3 text-sm text-ws-strong placeholder:text-ws-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ws-primary sm:min-h-9"
              />
              {q ? <LiveFilterClear label="Hapus pencarian" className={`${buttonClass} size-11 shrink-0 p-0! sm:size-9 sm:min-h-9!`} /> : null}
            </LiveFilterForm>
          </div>

          <LiveFilterPending className="flex min-h-0 flex-1 flex-col">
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
                  {result.items.map((item) => {
                    // An inactive item or one with nothing ready cannot be borrowed: grey its photo and say why.
                    const outOfStock = item.isActive && (stockSummaries.get(item.id)?.ready ?? 0) === 0;
                    const unavailable = !item.isActive || outOfStock;
                    return (
                    <li
                      key={item.id}
                      className={`relative flex min-w-0 flex-col overflow-hidden rounded-lg border border-ws-divider bg-white shadow-[0_1px_2px_rgba(0,0,0,0.05)] has-[a[aria-current=true]]:border-ws-primary has-[a[aria-current=true]]:ring-2 has-[a[aria-current=true]]:ring-ws-primary`}
                    >
                      <div className="relative flex aspect-[4/3] items-center justify-center bg-ws-inset">
                        <div className={`absolute inset-0 flex items-center justify-center ${unavailable ? "opacity-60 grayscale" : ""}`}>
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
                        </div>
                        <span
                          className={`absolute top-3 right-3 inline-flex items-center gap-1.5 rounded-full bg-white px-2.5 py-1 text-[11px] leading-4 font-semibold shadow-[0_1px_2px_rgba(0,0,0,0.15)] ${!item.isActive ? "text-ws-text" : outOfStock ? "text-ws-danger" : "text-ws-success"}`}
                        >
                          <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
                          {!item.isActive ? "Nonaktif" : outOfStock ? "Stok kosong" : "Aktif"}
                        </span>
                      </div>
                      <div className="flex flex-1 flex-col p-4">
                        <div className="flex min-h-10 items-center">
                          <h3
                            title={item.name}
                            className="line-clamp-2 break-words font-heading text-[15px] leading-5 font-medium tracking-normal text-ws-strong"
                          >
                            {item.name}
                          </h3>
                        </div>
                        <StockQuantitySummary summary={stockSummaries.get(item.id)!} />
                        <div className="mt-auto flex items-stretch gap-2 pt-4 [&>button]:relative [&>button]:z-10 [&>button]:min-w-0 [&>button]:flex-1 [&>button]:whitespace-nowrap">
                          <InventorySelectionLink
                            markSelected
                            href={href({ item: item.id })}
                            scroll={false}
                            aria-label={`Detail barang ${item.name}`}
                            className={`${buttonClass} min-w-0 flex-1 border-ws-sidebar! bg-ws-sidebar! whitespace-nowrap text-white! hover:bg-ws-strong! after:absolute after:inset-0 after:content-['']`}
                          >
                            Detail barang
                          </InventorySelectionLink>
                          {item.isActive &&
                          hasPermission(user.roles, "inventory:stock:add") ? (
                            <AddStockButton
                              item={{ id: item.id, name: item.name }}
                            />
                          ) : null}
                        </div>
                      </div>
                    </li>
                    );
                  })}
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
                        className={`relative border-t border-ws-divider hover:bg-ws-inset/40 has-[a[aria-current=true]]:bg-ws-inset`}
                      >
                        <th
                          scope="row"
                          className="px-4 py-3 font-medium text-ws-strong md:px-5"
                        >
                          <span className="block break-words">{item.name}</span>
                          <span className="mt-1 block text-xs font-normal text-ws-text md:hidden">
                            {item.isActive ? "Aktif" : "Nonaktif"}
                          </span>
                          <StockQuantitySummary summary={stockSummaries.get(item.id)!} variant="row" />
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
                            <InventorySelectionLink
                              markSelected
                              href={href({ item: item.id })}
                              scroll={false}
                              aria-label={`Detail barang ${item.name}`}
                              className={`${buttonClass} min-h-9! shrink-0 px-2.5! text-xs! whitespace-nowrap after:absolute after:inset-0 after:content-['']`}
                            >
                              Detail barang
                            </InventorySelectionLink>
                            {item.isActive &&
                            hasPermission(user.roles, "inventory:stock:add") ? (
                              <span className="relative z-10 inline-flex">
                                <AddStockButton
                                  item={{ id: item.id, name: item.name }}
                                  compact
                                />
                              </span>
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
          </LiveFilterPending>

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
                <PendingLink href={href({ page: page - 1 })} className={buttonClass}>
                  Sebelumnya
                </PendingLink>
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
                <PendingLink href={href({ page: page + 1 })} className={buttonClass}>
                  Berikutnya
                </PendingLink>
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
        </LiveFilterScope>

        <InventoryItemDetail initialItem={selectedId} initialAfter={after} initialDetail={selected}
          items={result.items.map(({ id, name, photoUrl, updatedAt }) => ({ id, name, photoUrl, updatedAt }))}
          q={q} page={page} user={{ id: user.id, roles: user.roles }} stockLocations={stockLocations}
          stockSummaries={Object.fromEntries(stockSummaries)} />
      </main>
    </StockRegistrationProvider>
  );
}
