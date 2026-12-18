import "server-only";

import { Prisma } from "@/generated/prisma/client";
import type { Department } from "@/generated/prisma/enums";
import { db } from "@/server/db";
import { updateItemUnitInputSchema } from "@/server/item-unit-input";
import { catalogPhotoSelect, itemPhotoUrls } from "@/server/item-catalog-view";

const PAGE_SIZE = 50;

export async function getItemUnits(
  itemId: string,
  after?: number,
  borrowableOnly = false,
  departments?: readonly Department[],
) {
  if (departments) {
    const visible = await db.item.findFirst({
      where: { id: itemId, department: { in: [...departments] } },
      select: { id: true },
    });
    if (!visible) return null;
  }
  const item = borrowableOnly
    ? await readBorrowableItem(itemId, after)
    : await readInventoryItem(itemId, after);
  if (!item) return null;

  const hasMore = item.units.length > PAGE_SIZE;
  const pageUnits = item.units.slice(0, PAGE_SIZE);
  const lastUnit = pageUnits.at(-1);

  return {
    item: {
      id: item.id,
      name: item.name,
      isActive: item.isActive,
      description: item.description,
      photoUrl: item.photoKey ? `/api/items/${item.id}/photo` : null,
      photos: itemPhotoUrls(item.id, item.photos),
    },
    totalRegistered: item._count.units,
    units: pageUnits.map((unit) => ({
      ...unit,
      unitCode: `HK-${String(unit.unitNumber).padStart(6, "0")}`,
    })),
    nextCursor: hasMore && lastUnit ? lastUnit.unitNumber : null,
  };
}

type InventoryItem = NonNullable<Awaited<ReturnType<typeof readBorrowableItem>>>;
type InventoryUnit = InventoryItem["units"][number];
type InventoryRow = Omit<InventoryItem, "_count" | "units"> & {
  totalRegistered: number;
  units: (Omit<InventoryUnit, "createdAt" | "updatedAt"> & {
    createdAt: string;
    updatedAt: string;
  })[];
};

async function readInventoryItem(itemId: string, after?: number): Promise<InventoryItem | null> {
  const cursor = after === undefined ? Prisma.empty : Prisma.sql`AND u."unitNumber" > ${after}`;
  // One statement keeps the count, page and photo metadata on the same snapshot.
  const [item] = await db.$queryRaw<InventoryRow[]>`
    SELECT i.id, i.name, i."isActive", i.description, i."photoKey",
      (SELECT count(*)::int FROM item_unit u WHERE u."itemId" = i.id) AS "totalRegistered",
      ARRAY(
        SELECT jsonb_build_object('id', p.id, 'position', p.position)
        FROM item_photo p WHERE p."itemId" = i.id ORDER BY p.position
      ) AS photos,
      ARRAY(
        SELECT to_jsonb(unit)
        FROM (
          SELECT u.id, u."unitNumber", u.name, u."serialNumber", u.notes,
            u.lifecycle, u.custody, u.condition, u.readiness, u."lossState",
            u."createdAt", u."updatedAt",
            CASE WHEN l.id IS NOT NULL THEN
              jsonb_build_object('id', l.id, 'code', l.code, 'name', l.name)
            END AS location
          FROM item_unit u LEFT JOIN location l ON l.id = u."locationId"
          WHERE u."itemId" = i.id ${cursor}
          ORDER BY u."unitNumber"
          LIMIT ${PAGE_SIZE + 1}
        ) unit
        ORDER BY unit."unitNumber"
      ) AS units
    FROM item i WHERE i.id = ${itemId}
  `;
  if (!item) return null;

  const { totalRegistered, units, ...catalog } = item;
  return {
    ...catalog,
    _count: { units: totalRegistered },
    units: units.map((unit) => ({
      ...unit,
      createdAt: new Date(unit.createdAt),
      updatedAt: new Date(unit.updatedAt),
    })),
  };
}

function readBorrowableItem(itemId: string, after?: number) {
  const unitWhere: Prisma.ItemUnitWhereInput = {
    ...(after === undefined
      ? {}
      : {
          unitNumber: { gt: after },
        }),
    item: { isActive: true },
    lifecycle: "ACTIVE",
    custody: "HOUSEKEEPING",
    readiness: "CLEAR",
    lossState: "NONE",
    borrowingLines: { none: { status: "OUTSTANDING" } },
  };

  return db.$transaction(
    (tx) => tx.item.findUnique({
    where: { id: itemId },
    select: {
      id: true,
      name: true,
      isActive: true,
      description: true,
      photoKey: true,
      photos: { select: catalogPhotoSelect, orderBy: { position: "asc" } },
      _count: {
        select: {
          units: true,
        },
      },
      units: {
        where: unitWhere,
        orderBy: {
          unitNumber: "asc",
        },
        take: PAGE_SIZE + 1,
        select: {
          id: true,
          unitNumber: true,
          name: true,
          serialNumber: true,
          notes: true,
          lifecycle: true,
          custody: true,
          condition: true,
          readiness: true,
          lossState: true,
          createdAt: true,
          updatedAt: true,
          location: {
            select: {
              id: true,
              code: true,
              name: true,
            },
          },
        },
      },
    },
    }),
    {
      isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
    },
  );
}

export class ItemUnitNotFoundError extends Error {
  constructor() {
    super("Unit barang tidak ditemukan.");
    this.name = "ItemUnitNotFoundError";
  }
}

export async function updateItemUnitDetails(
  unitId: string,
  rawInput: unknown,
  actorId: string,
) {
  const input = updateItemUnitInputSchema.parse(rawInput);

  return db.$transaction(async (tx) => {
    const lockedUnits = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id"
      FROM "item_unit"
      WHERE "id" = ${unitId}
      FOR UPDATE
    `;

    if (lockedUnits.length === 0) {
      throw new ItemUnitNotFoundError();
    }

    const before = await tx.itemUnit.findUniqueOrThrow({
      where: { id: unitId },
    });

    const name = input.name === undefined ? before.name : input.name;

    const serialNumber =
      input.serialNumber === undefined
        ? before.serialNumber
        : input.serialNumber;

    const notes = input.notes === undefined ? before.notes : input.notes;

    if (
      name === before.name &&
      serialNumber === before.serialNumber &&
      notes === before.notes
    ) {
      return before;
    }

    const unit = await tx.itemUnit.update({
      where: { id: unitId },
      data: {
        name,
        serialNumber,
        notes,
        updatedById: actorId,
      },
    });

    await tx.auditEvent.create({
      data: {
        actorId,
        action: "ITEM_UNIT_DETAILS_UPDATED",
        entityType: "ITEM_UNIT",
        entityId: unit.id,
        oldValues: {
          name: before.name,
          serialNumber: before.serialNumber,
          notes: before.notes,
        },
        newValues: {
          name: unit.name,
          serialNumber: unit.serialNumber,
          notes: unit.notes,
        },
      },
    });

    return unit;
  });
}
