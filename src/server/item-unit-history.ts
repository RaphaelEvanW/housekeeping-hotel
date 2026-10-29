import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { db } from "@/server/db";
import { itemUnitHistoryInputSchema } from "@/server/item-unit-input";
import { retirementPhotoIds } from "@/server/retire-unit-input";

function visibleNewValues(
  action: string,
  values: Prisma.JsonValue | null,
) {
  if (
    ![
      "ITEM_UNIT_DAMAGE_REPORTED",
      "ITEM_UNIT_MISSING_REPORTED",
      "ITEM_UNIT_LOST_CONFIRMED",
      "ITEM_UNIT_PHYSICALLY_RECOVERED",
      "ITEM_UNIT_RETIRED",
      "ITEM_UNIT_CONDITION_UPDATED",
      "ITEM_UNIT_SENT_TO_ENGINEERING",
      "ITEM_UNIT_MAINTENANCE_COMPLETED",
      "ITEM_UNIT_RECEIVED_FROM_ENGINEERING",
      "BORROWING_LOSS_APPROVED",
      "BORROWING_LOSS_REJECTED",
      "BORROWING_PHYSICALLY_RECOVERED",
      "BORROWING_COMPENSATION_PROPOSED",
      "BORROWING_COMPENSATION_APPROVED",
      "BORROWING_COMPENSATION_REJECTED",
      "BORROWING_REPLACEMENT_PROPOSED",
      "BORROWING_REPLACEMENT_APPROVED",
      "BORROWING_REPLACEMENT_REJECTED",
      "BORROWING_WRITE_OFF_PROPOSED",
      "BORROWING_WRITE_OFF_APPROVED",
      "BORROWING_WRITE_OFF_REJECTED",
    ].includes(action) ||
    !values ||
    typeof values !== "object" ||
    Array.isArray(values)
  ) {
    return values;
  }

  return Object.fromEntries(
    Object.entries(values).filter(([key]) => key !== "requestHash"),
  ) as Prisma.JsonObject;
}

export async function getItemUnitHistory(rawInput: unknown) {
  const { unitId, page, pageSize } = itemUnitHistoryInputSchema.parse(rawInput);

  return db.$transaction(
    async (tx) => {
      const unit = await tx.itemUnit.findUnique({
        where: { id: unitId },
        select: {
          id: true,
          unitNumber: true,
          name: true,
          item: {
            select: {
              id: true,
              name: true,
              isActive: true,
            },
          },
        },
      });

      if (!unit) {
        return null;
      }

      const where: Prisma.AuditEventWhereInput = {
        entityType: "ITEM_UNIT",
        entityId: unitId,
      };

      const [events, total] = await Promise.all([
        tx.auditEvent.findMany({
          where,
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          skip: (page - 1) * pageSize,
          take: pageSize,
          select: {
            id: true,
            action: true,
            reason: true,
            oldValues: true,
            newValues: true,
            createdAt: true,
            photos: {
              where: { unitId },
              orderBy: { id: "asc" },
              select: { id: true },
            },
            actor: {
              select: {
                id: true,
                name: true,
              },
            },
          },
        }),
        tx.auditEvent.count({ where }),
      ]);

      const referencedIds = [...new Set(
        events
          .filter((event) => event.action === "ITEM_UNIT_RETIRED")
          .flatMap((event) => retirementPhotoIds(event.newValues)),
      )];
      const referencedPhotos = referencedIds.length === 0
        ? []
        : await tx.itemUnitPhoto.findMany({
            where: {
              id: { in: referencedIds },
              unitId,
              auditEvent: { entityType: "ITEM_UNIT", entityId: unitId },
            },
            select: { id: true },
          });
      const availableReferences = new Set(referencedPhotos.map((photo) => photo.id));

      return {
        unit: {
          id: unit.id,
          name: unit.name,
          unitCode: `HK-${String(unit.unitNumber).padStart(6, "0")}`,
          item: unit.item,
        },
        events: events.map((event) => ({
          ...event,
          newValues: visibleNewValues(event.action, event.newValues),
          photos: [...new Set([
            ...event.photos.map((photo) => photo.id),
            ...(event.action === "ITEM_UNIT_RETIRED"
              ? retirementPhotoIds(event.newValues).filter((id) => availableReferences.has(id))
              : []),
          ])].map((id) => ({
            id,
            url: `/api/item-units/${unitId}/photos/${id}`,
          })),
        })),
        pagination: {
          page,
          pageSize,
          total,
          totalPages: Math.ceil(total / pageSize),
          hasNextPage: page * pageSize < total,
        },
      };
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
    },
  );
}
