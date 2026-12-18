import { z } from "zod";

import { getAccessibleDepartments } from "@/lib/permissions";
import { authorizeApi } from "@/server/authorize-api";
import { db } from "@/server/db";

const returnBatchIdSchema = z.string().uuid();
const headers = { "Cache-Control": "private, no-store" };

function notFound() {
  return Response.json(
    { error: "NOT_FOUND", message: "Transaksi pengembalian stok tidak ditemukan." },
    { status: 404, headers },
  );
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ returnBatchId: string }> },
) {
  const authorization = await authorizeApi("returns:view");
  if (!authorization.authorized) return authorization.response;

  const { returnBatchId } = await context.params;
  const parsed = returnBatchIdSchema.safeParse(returnBatchId);
  if (!parsed.success) return notFound();

  const departments = getAccessibleDepartments(authorization.user.roles);
  const inScope = { stockBorrowingLine: { item: { department: { in: [...departments] } } } };
  // Only lines of departments the caller may view; a batch with none of them is hidden (404).
  const batch = await db.returnBatch.findUnique({
    where: { id: parsed.data, stockLines: { some: inScope } },
    select: {
      id: true,
      guestVisitId: true,
      receivedAt: true,
      receivedBy: { select: { id: true, name: true } },
      defaultLocation: { select: { id: true, name: true } },
      stockLines: {
        where: inScope,
        orderBy: { id: "asc" },
        select: {
          id: true,
          stockBorrowingLineId: true,
          quantity: true,
          condition: true,
          needsCare: true,
          location: { select: { id: true, name: true } },
          stockBorrowingLine: {
            select: {
              item: { select: { id: true, name: true } },
              borrowing: {
                select: {
                  id: true,
                  primaryGuestNameSnapshot: true,
                  roomNumberSnapshot: true,
                },
              },
            },
          },
        },
      },
      stockPhotos: {
        orderBy: { id: "asc" },
        select: { id: true },
      },
      _count: { select: { stockLines: true } },
    },
  });

  if (!batch) return notFound();
  // Photos belong to the whole batch, so they are shown only when every line is in the caller's scope.
  const hasOtherDepartmentLines = batch._count.stockLines > batch.stockLines.length;

  const { stockLines, stockPhotos, _count, ...detail } = batch;
  void _count;

  return Response.json({
    ...detail,
    totalQuantity: stockLines.reduce((total, line) => total + line.quantity, 0),
    lines: stockLines.map(({ stockBorrowingLine, ...line }) => ({
      ...line,
      item: stockBorrowingLine.item,
      borrowing: stockBorrowingLine.borrowing,
    })),
    photos: (hasOtherDepartmentLines ? [] : stockPhotos).map(({ id }) => ({
      id,
      url: `/api/stock-returns/${batch.id}/photos/${id}`,
    })),
  }, { headers });
}
