import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/server/db";

type Client = Pick<Prisma.TransactionClient, "$queryRaw">;

/**
 * Open legacy unit borrowing lines of a visit that are NOT mirrored in
 * stock_borrowing_line. Mirrored lines (copied by the local backfill) are
 * counted as quantity stock only, so they are never counted twice.
 */
export async function countUnmirroredLegacyOutstanding(client: Client, guestVisitId: string) {
  const [row] = await client.$queryRaw<{ count: number }[]>`
    SELECT COUNT(*)::int AS count
    FROM borrowing_line line
    JOIN borrowing b ON b.id = line."borrowingId"
    JOIN item_unit u ON u.id = line."unitId"
    WHERE b."guestVisitId" = ${guestVisitId} AND line.status = 'OUTSTANDING'
      AND NOT EXISTS (
        SELECT 1 FROM stock_borrowing_line sl
        WHERE sl."borrowingId" = line."borrowingId" AND sl."itemId" = u."itemId"
      )
  `;
  return row?.count ?? 0;
}

export function countVisitLegacyOutstanding(guestVisitId: string) {
  return countUnmirroredLegacyOutstanding(db, guestVisitId);
}
