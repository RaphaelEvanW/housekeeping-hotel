import { PendingLink } from "@/components/pending-link";
import { notFound, redirect } from "next/navigation";

import { WorkspacePageHeading } from "@/components/workspace-page-heading";
import { hasPermission } from "@/lib/permissions";
import { listItemReactivations } from "@/server/item-reactivation";
import {
  listItemReactivationsInputSchema,
  reactivationItemIdSchema,
} from "@/server/item-reactivation-input";
import { requireActiveUser } from "@/server/require-active-user";
import { InventoryAction } from "../../inventory-action";

const time = new Intl.DateTimeFormat("id-ID", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Jakarta",
});

export default async function ItemReactivationsPage({
  params,
  searchParams,
}: {
  params: Promise<{ itemId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireActiveUser();
  if (!hasPermission(user.roles, "inventory:view")) redirect("/access-denied");

  const { itemId } = await params;
  if (!reactivationItemIdSchema.safeParse(itemId).success) notFound();

  const raw = await searchParams;
  const path = `/inventory/${encodeURIComponent(itemId)}/reactivations`;
  const parsed = listItemReactivationsInputSchema.safeParse({
    itemId,
    page: raw.page,
    pageSize: "20",
  });
  if (!parsed.success) redirect(path);

  const { page } = parsed.data;
  const result = await listItemReactivations({
    itemId,
    page: String(page),
    pageSize: "20",
  });
  if (!result) notFound();

  const { item, reactivations, pagination } = result;
  const lastPage = Math.max(1, pagination.totalPages);
  if (page > lastPage) redirect(path);

  return (
    <main className="mx-auto max-w-[1440px] space-y-6 p-4 md:p-6 lg:p-8">
      <WorkspacePageHeading
        fallbackHref={`/inventory?${new URLSearchParams({ item: itemId })}`}
      >
        <h1 className="text-2xl font-semibold text-ws-strong">
          Aktivasi kembali jenis barang
        </h1>
        <p className="mt-1 break-words text-sm">
          {item.name} · {item.isActive ? "Aktif" : "Nonaktif"}
        </p>
      </WorkspacePageHeading>

      {!item.isActive &&
      hasPermission(user.roles, "inventory:item:reactivate") ? (
        <InventoryAction
          key={item.updatedAt.toISOString()}
          command={{
            kind: "reactivateItem",
            itemId,
            expectedUpdatedAt: item.updatedAt.toISOString(),
          }}
        />
      ) : null}

      <section
        aria-labelledby="reactivation-history"
        className="rounded-lg border border-ws-divider bg-ws-surface"
      >
        <h2
          id="reactivation-history"
          className="border-b border-ws-divider p-4 font-semibold text-ws-strong"
        >
          Riwayat aktivasi kembali
        </h2>
        {reactivations.length ? (
          <ol className="divide-y divide-ws-divider">
            {reactivations.map((event) => (
              <li key={event.id} className="space-y-2 p-4 text-sm">
                <p>
                  {time.format(event.recordedAt)} WIB · {event.recordedBy.name}
                </p>
                <p className="whitespace-pre-wrap break-words">
                  {event.reason || "Alasan tidak tersedia."}
                </p>
              </li>
            ))}
          </ol>
        ) : (
          <p className="p-4 text-sm">Belum ada aktivasi kembali tercatat</p>
        )}
      </section>

      <nav
        aria-label="Halaman riwayat reaktivasi"
        className="flex flex-wrap items-center gap-3 text-sm"
      >
        {page > 1 ? (
          <PendingLink
            href={`${path}?page=${page - 1}`}
            className="ws-button-secondary"
          >
            Sebelumnya
          </PendingLink>
        ) : null}
        <span>
          Halaman {page} dari {lastPage}
        </span>
        {pagination.hasNextPage && page < 1000 ? (
          <PendingLink
            href={`${path}?page=${page + 1}`}
            className="ws-button-secondary"
          >
            Berikutnya
          </PendingLink>
        ) : null}
      </nav>
    </main>
  );
}
