import "server-only";

import { db } from "@/server/db";

export async function getItemUnitDetail(unitId: string) {
  const unit = await db.itemUnit.findUnique({
    where: { id: unitId },
    select: {
      id: true,
      itemId: true,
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
      photos: {
        where: {
          auditEvent: {
            action: "STOCK_UNIT_CREATED",
            entityType: "ITEM_UNIT",
            entityId: unitId,
          },
        },
        orderBy: { id: "asc" },
        select: {
          id: true,
        },
      },
      item: {
        select: {
          id: true,
          name: true,
          isActive: true,
        },
      },
      location: {
        select: {
          id: true,
          code: true,
          name: true,
        },
      },
      createdBy: {
        select: {
          id: true,
          name: true,
        },
      },
      updatedBy: {
        select: {
          id: true,
          name: true,
        },
      },
    },
  });

  if (!unit) return null;

  const { photos, ...details } = unit;

  return {
    ...details,
    unitCode: `HK-${String(unit.unitNumber).padStart(6, "0")}`,
    registrationPhotos: photos.map((photo) => ({
      id: photo.id,
      url: `/api/item-units/${unit.id}/photos/${photo.id}`,
    })),
  };
}
