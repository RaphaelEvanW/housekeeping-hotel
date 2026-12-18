import "server-only";

import { Prisma } from "@/generated/prisma/client";
import type { Department } from "@/generated/prisma/enums";
import { db } from "@/server/db";
import { catalogPhotoSelect, itemPhotoUrls } from "@/server/item-catalog-view";
import {
  listItemsInputSchema,
  type ListItemsInput,
} from "@/server/list-items-input";

const catalogItemSelect = {
  id: true,
  name: true,
  isActive: true,
  description: true,
  photoKey: true,
  createdAt: true,
  updatedAt: true,
} as const;

type CatalogItem = Prisma.ItemGetPayload<{ select: typeof catalogItemSelect }>;

async function readCatalogPage(
  page: number,
  pageSize: number,
  search: string,
  departments: readonly Department[],
) {
  const conditions = [Prisma.sql`department::text = ANY(${[...departments]}::text[])`];
  if (search) conditions.push(Prisma.sql`"normalizedName" LIKE ${`%${search}%`}`);
  const where = Prisma.sql`WHERE ${Prisma.join(conditions, " AND ")}`;
  const rows = await db.$queryRaw<({ total: number } & (CatalogItem | { id: null }))[]>`
    WITH matching AS NOT MATERIALIZED (
      SELECT id, name, "isActive", description, "photoKey", "createdAt", "updatedAt"
      FROM item ${where}
    )
    SELECT totals.total, page.*
    FROM (SELECT COUNT(*)::integer AS total FROM matching) totals
    LEFT JOIN LATERAL (
      SELECT * FROM matching
      ORDER BY "isActive" DESC, name, id
      LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}
    ) page ON true
    ORDER BY page."isActive" DESC, page.name, page.id
  `;
  const items: (CatalogItem & { photos: [] })[] = [];
  let total = 0;
  for (const { total: count, ...item } of rows) {
    total = count;
    if (item.id !== null) items.push({ ...item, photos: [] });
  }
  return [items, total] as const;
}

export async function listItems(
  input: ListItemsInput,
  {
    includeGallery = true,
    departments = ["HK", "FB"],
  }: { includeGallery?: boolean; departments?: readonly Department[] } = {},
) {
  const { page, pageSize, q } = listItemsInputSchema.parse({
    page: String(input.page),
    pageSize: String(input.pageSize),
    q: input.q,
  });

  const search = q.replace(/[\\%_]/gu, "\\$&");

  const where: Prisma.ItemWhereInput = {
    department: { in: [...departments] },
    ...(q ? { normalizedName: { contains: search } } : {}),
  };

  const [items, total] = includeGallery ? await db.$transaction(
    [
      db.item.findMany({
        where,
        orderBy: [
          { isActive: "desc" },
          { name: "asc" },
          { id: "asc" },
        ],
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: {
          ...catalogItemSelect,
          photos: { select: catalogPhotoSelect, orderBy: { position: "asc" } },
        },
      }),
      db.item.count({ where }),
    ],
    {
      isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
    },
  ) : await readCatalogPage(page, pageSize, search, departments);

  return {
    items: items.map(({ photoKey, photos, ...item }) => ({
      ...item,
      photoUrl: photoKey ? `/api/items/${item.id}/photo` : null,
      photos: itemPhotoUrls(item.id, photos),
    })),
    pagination: {
      page,
      pageSize,
      total,
      totalPages: Math.ceil(total / pageSize),
      hasNextPage: page * pageSize < total,
    },
  };
}
