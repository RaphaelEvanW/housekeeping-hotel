import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/server/db";

export type StockMaintenanceFilter = "ACTIVE" | "PENDING_VERIFICATION" | "COMPLETED" | "ALL";

/** Quantity maintenance cases, scoped to the departments the actor may see. */
export async function listStockMaintenance(input: {
  departments: ("HK" | "FB")[];
  filter: StockMaintenanceFilter;
  q?: string;
  take?: number;
}) {
  const where: Prisma.StockMaintenanceEntryWhereInput = {
    item: { department: { in: input.departments } },
  };
  if (input.filter === "ACTIVE") where.status = { in: ["IN_MAINTENANCE", "PARTIALLY_RELEASED"] };
  if (input.filter === "COMPLETED") where.status = "COMPLETED";
  if (input.filter === "PENDING_VERIFICATION") where.pendingQuantity = { gt: 0 };
  if (input.q) where.item = { ...where.item as object, name: { contains: input.q, mode: "insensitive" } };

  const entries = await db.stockMaintenanceEntry.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: input.take ?? 50,
    select: {
      id: true,
      quantity: true,
      releasedQuantity: true,
      pendingQuantity: true,
      status: true,
      sourceType: true,
      notes: true,
      createdAt: true,
      completedAt: true,
      item: { select: { id: true, name: true, department: true } },
      location: { select: { id: true, name: true } },
      createdBy: { select: { name: true } },
    },
  });

  return entries.map((entry) => ({
    ...entry,
    inCareQuantity: entry.quantity - entry.releasedQuantity - entry.pendingQuantity,
  }));
}
