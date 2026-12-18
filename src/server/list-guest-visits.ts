import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { db } from "@/server/db";
import { guestVisitSelect } from "@/server/guest-visits";
import { listGuestVisitsInputSchema } from "@/server/list-guest-visits-input";

type ListedVisit = Prisma.GuestVisitGetPayload<{ select: typeof guestVisitSelect }>;
type StayingRow = { total: number } & (ListedVisit | { id: null });

async function readStayingPage(page: number, pageSize: number) {
  // The count and page share a snapshot, including when the requested page is empty.
  const rows = await db.$queryRaw<StayingRow[]>`
    SELECT totals.total, visits.*
    FROM (
      SELECT count(*)::int AS total FROM guest_visit WHERE status = 'STAYING'
    ) totals
    LEFT JOIN LATERAL (
      SELECT id, "primaryGuestName", "roomNumber", "bookingNumber",
        "checkInDate", "plannedCheckoutDate", status, "checkedOutAt",
        "isDuplicate", "createdAt", "updatedAt"
      FROM guest_visit
      WHERE status = 'STAYING'
      ORDER BY "createdAt" DESC, id DESC
      LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}
    ) visits ON true
    ORDER BY visits."createdAt" DESC, visits.id DESC
  `;
  const visits: ListedVisit[] = [];
  let total = 0;
  for (const { total: count, ...visit } of rows) {
    total = count;
    if (visit.id !== null) visits.push(visit);
  }
  return [visits, total] as const;
}

export async function listGuestVisits(rawInput: unknown) {
  const { page, pageSize, q, status } = listGuestVisitsInputSchema.parse(rawInput);
  const search = q.replace(/[\\%_]/gu, "\\$&");
  const where: Prisma.GuestVisitWhereInput = {
    ...(status === "ALL" ? {} : { status }),
    ...(q ? {
      OR: [
        { normalizedPrimaryGuestName: { contains: search } },
        { roomNumber: { contains: search, mode: "insensitive" } },
        { bookingNumber: { contains: search, mode: "insensitive" } },
      ],
    } : {}),
  };

  const [visits, total] = !q && status === "STAYING"
    ? await readStayingPage(page, pageSize)
    : await db.$transaction([
      db.guestVisit.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: guestVisitSelect,
      }),
      db.guestVisit.count({ where }),
    ], { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });

  return {
    visits,
    pagination: {
      page,
      pageSize,
      total,
      totalPages: Math.ceil(total / pageSize),
      hasNextPage: page * pageSize < total,
    },
  };
}
