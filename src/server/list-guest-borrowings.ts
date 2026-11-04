import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { db } from "@/server/db";
import { guestVisitSelect } from "@/server/guest-visits";
import {
  borrowingDetailInputSchema,
  listGuestBorrowingsInputSchema,
} from "@/server/list-guest-borrowings-input";
import { borrowingLossReportSelect, borrowingLossReportView } from "@/server/borrowing-loss";

export async function listGuestBorrowings(
  rawInput: unknown,
  scope: "VISIT" | "BORROWING" = "VISIT",
) {
  const input = scope === "BORROWING"
    ? borrowingDetailInputSchema.parse(rawInput)
    : listGuestBorrowingsInputSchema.parse(rawInput);
  const { status, page, pageSize } = input;

  return db.$transaction(
    async (tx) => {
      const borrowing = "borrowingId" in input
        ? await tx.borrowing.findUnique({
            where: { id: input.borrowingId },
            select: {
              id: true,
              guestVisitId: true,
              issuedAt: true,
              primaryGuestNameSnapshot: true,
              roomNumberSnapshot: true,
              issuedBy: { select: { id: true, name: true } },
            },
          })
        : null;
      const visitId = "visitId" in input
        ? input.visitId
        : borrowing?.guestVisitId;
      if (!visitId) return null;

      const visit = await tx.guestVisit.findUnique({
        where: { id: visitId },
        select: guestVisitSelect,
      });

      if (!visit) return null;

      const visitWhere: Prisma.BorrowingLineWhereInput = {
        borrowing: { guestVisitId: visitId },
        ...(borrowing ? { borrowingId: borrowing.id } : {}),
      };
      const borrowingFilter = borrowing ? Prisma.sql`AND b.id = ${borrowing.id}` : Prisma.empty;
      const [counts] = await tx.$queryRaw<{
        OUTSTANDING: number;
        RETURNED: number;
        SETTLED: number;
        totalOccasions: number;
        hasLossReports: boolean;
      }[]>`
        SELECT COUNT(DISTINCT b.id)::integer AS "totalOccasions",
          COUNT(*) FILTER (WHERE line.status = 'OUTSTANDING')::integer AS "OUTSTANDING",
          COUNT(*) FILTER (WHERE line.status = 'RETURNED')::integer AS "RETURNED",
          COUNT(*) FILTER (WHERE line.status = 'SETTLED')::integer AS "SETTLED",
          COALESCE(BOOL_OR(EXISTS (
            SELECT 1 FROM borrowing_loss_report report
            WHERE report."borrowingLineId" = line.id
          )), false) AS "hasLossReports"
        FROM borrowing b
        LEFT JOIN borrowing_line line ON line."borrowingId" = b.id
        WHERE b."guestVisitId" = ${visitId} ${borrowingFilter}
      `;

      const totalLines = counts.OUTSTANDING + counts.RETURNED + counts.SETTLED;
      const total = status === "ALL" ? totalLines : counts[status];
      const offset = (page - 1) * pageSize;
      const linePage = {
        where: {
          ...visitWhere,
          ...(status === "ALL" ? {} : { status }),
        },
        orderBy: [
          { borrowing: { issuedAt: "desc" } },
          { borrowingId: "desc" },
          { id: "asc" },
        ],
        skip: offset,
        take: pageSize,
      } satisfies Prisma.BorrowingLineFindManyArgs;
      const lineSelect = {
        id: true,
        status: true,
        conditionAtIssue: true,
        resolvedAt: true,
        resolutionMethod: true,
        borrowing: {
          select: {
            id: true,
            issuedAt: true,
            primaryGuestNameSnapshot: true,
            roomNumberSnapshot: true,
            issuedBy: { select: { id: true, name: true } },
          },
        },
        returnLine: {
          select: {
            id: true,
            condition: true,
            location: { select: { id: true, code: true, name: true } },
            returnBatch: {
              select: {
                id: true,
                receivedAt: true,
                defaultLocationId: true,
                receivedBy: { select: { id: true, name: true } },
              },
            },
          },
        },
        unit: {
          select: {
            id: true,
            unitNumber: true,
            name: true,
            serialNumber: true,
            condition: true,
            lifecycle: true,
            custody: true,
            readiness: true,
            lossState: true,
            location: { select: { id: true, code: true, name: true } },
            item: { select: { id: true, name: true, isActive: true } },
          },
        },
        photos: {
          where: {
            auditEvent: {
              action: { in: ["BORROWING_ISSUED", "BORROWING_RETURNED"] },
            },
          },
          orderBy: [{ auditEvent: { createdAt: "asc" } }, { id: "asc" }],
          select: {
            id: true,
            returnLineId: true,
            auditEvent: {
              select: { id: true, action: true, createdAt: true },
            },
          },
        },
      } satisfies Prisma.BorrowingLineSelect;
      const lines = total <= offset ? [] : counts.hasLossReports
        ? await tx.borrowingLine.findMany({
            ...linePage,
            select: {
              ...lineSelect,
              lossReports: {
                orderBy: [{ reportedAt: "desc" }, { id: "desc" }],
                take: 1,
                select: borrowingLossReportSelect,
              },
            },
          })
        : (await tx.borrowingLine.findMany({ ...linePage, select: lineSelect }))
            .map((line) => ({ ...line, lossReports: [] }));

      return {
        ...(borrowing ? { borrowing } : {}),
        visit,
        summary: {
          totalOccasions: counts.totalOccasions,
          totalLines,
          outstandingLines: counts.OUTSTANDING,
          returnedLines: counts.RETURNED,
          settledLines: counts.SETTLED,
          hasOutstanding: counts.OUTSTANDING > 0,
        },
        lines: lines.map((line) => ({
          ...line,
          lossReports: line.lossReports.map((report) => borrowingLossReportView(report)),
          unit: {
            ...line.unit,
            unitCode: `HK-${String(line.unit.unitNumber).padStart(6, "0")}`,
          },
          photos: line.photos.map((photo) => ({
            id: photo.id,
            returnLineId: photo.returnLineId,
            event: photo.auditEvent,
            url: `/api/item-units/${line.unit.id}/photos/${photo.id}`,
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
    { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
  );
}
