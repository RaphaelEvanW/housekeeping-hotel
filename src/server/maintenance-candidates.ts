import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/server/db";
import { listItemsInputSchema } from "@/server/list-items-input";

export async function listMaintenanceCandidates(rawInput: unknown) {
  const { q, page, pageSize } = listItemsInputSchema.parse(rawInput);
  const code = /^hk-0*([1-9]\d*)$/u.exec(q);
  const number = code ? Number(code[1]) : null;
  const contains = { contains: q, mode: "insensitive" as const };
  const where: Prisma.ItemUnitWhereInput = {
    lifecycle: "ACTIVE", custody: "HOUSEKEEPING", lossState: "NONE",
    borrowingLines: { none: { status: "OUTSTANDING" } },
    ...(q ? { OR: [
      { name: contains },
      { serialNumber: contains },
      { item: { name: contains } },
      ...(number !== null && Number.isSafeInteger(number) && number <= 2147483647 ? [{ unitNumber: number }] : []),
    ] } : {}),
  };
  const [units, total] = await db.$transaction([
    db.itemUnit.findMany({ where, orderBy: { unitNumber: "asc" }, skip: (page - 1) * pageSize, take: pageSize,
      select: { id: true, name: true, serialNumber: true, unitNumber: true,
        condition: true, updatedAt: true, item: { select: { id: true, name: true } } } }),
    db.itemUnit.count({ where }),
  ], { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  return { units: units.map(unit => ({ ...unit, updatedAt: unit.updatedAt.toISOString(),
    unitCode: "HK-" + String(unit.unitNumber).padStart(6, "0") })),
    pagination: { page, pageSize, total, totalPages: Math.ceil(total / pageSize), hasNextPage: page * pageSize < total } };
}
