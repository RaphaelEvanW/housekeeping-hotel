import "server-only";

import { Prisma, type Department } from "@/generated/prisma/client";
import { db } from "@/server/db";
import { borrowingLossReportSelect, borrowingLossReportView } from "@/server/borrowing-loss";
import { listBorrowingLossReportsInputSchema } from "@/server/borrowing-loss-input";

const lossCardSelect = {
  id: true,
  status: true,
  reportedAt: true,
  reportedBy: { select: { name: true } },
  borrowingLine: {
    select: {
      borrowing: { select: { primaryGuestNameSnapshot: true, roomNumberSnapshot: true } },
      unit: { select: { unitNumber: true, name: true, serialNumber: true, item: { select: { name: true } } } },
    },
  },
} as const satisfies Prisma.BorrowingLossReportSelect;

async function readLossPage<Select extends Prisma.BorrowingLossReportSelect>(rawInput: unknown, departments: readonly Department[], select: Select) {
  const { page, pageSize, q, status } =
    listBorrowingLossReportsInputSchema.parse(rawInput);
  const search = q.replace(/[\\%_]/gu, "\\$&");
  const contains = { contains: search, mode: "insensitive" as const };
  const where: Prisma.BorrowingLossReportWhereInput = {
    borrowingLine: { unit: { item: { department: { in: [...departments] } } } },
    ...(status === "ALL" ? {} : { status }),
    ...(q
      ? {
          AND: {
            borrowingLine: {
            OR: [
              { borrowing: { primaryGuestNameSnapshot: contains } },
              { borrowing: { roomNumberSnapshot: contains } },
              { unit: { name: contains } },
              { unit: { serialNumber: contains } },
              { unit: { item: { name: contains } } },
            ],
            },
          },
        }
      : {}),
  };

  const [reports, total] = await db.$transaction(
    [
      db.borrowingLossReport.findMany({
        where,
        orderBy: [{ reportedAt: "desc" }, { id: "desc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        select,
      }),
      db.borrowingLossReport.count({ where }),
    ],
    { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
  );

  return {
    reports,
    pagination: {
      page,
      pageSize,
      total,
      totalPages: Math.ceil(total / pageSize),
      hasNextPage: page * pageSize < total,
    },
  };
}

export async function listBorrowingLossCards(rawInput: unknown, departments: readonly Department[]) {
  const { reports, pagination } = await readLossPage(rawInput, departments, lossCardSelect);
  return {
    lossReports: reports.map((report) => ({
      ...report,
      borrowingLine: {
        ...report.borrowingLine,
        unit: {
          ...report.borrowingLine.unit,
          unitCode: `HK-${String(report.borrowingLine.unit.unitNumber).padStart(6, "0")}`,
        },
      },
    })),
    pagination,
  };
}

export async function listBorrowingLossReports(rawInput: unknown, departments: readonly Department[]) {
  const { reports, pagination } = await readLossPage(rawInput, departments, {
    ...borrowingLossReportSelect,
    borrowingLine: {
      select: {
        ...borrowingLossReportSelect.borrowingLine.select,
        unit: {
          select: {
            id: true,
            unitNumber: true,
            name: true,
            serialNumber: true,
            item: { select: { id: true, name: true, isActive: true } },
          },
        },
      },
    },
  });
  return {
    lossReports: reports.map((report) => ({
      ...borrowingLossReportView(report),
      borrowingLine: {
        ...report.borrowingLine,
        unit: {
          ...report.borrowingLine.unit,
          unitCode: `HK-${String(report.borrowingLine.unit.unitNumber).padStart(6, "0")}`,
        },
      },
    })),
    pagination,
  };
}
