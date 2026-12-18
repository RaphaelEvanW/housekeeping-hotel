import { z } from "zod";

import { getAccessibleDepartments } from "@/lib/permissions";
import { authorizeApi } from "@/server/authorize-api";
import { db } from "@/server/db";
import { readUnitPhoto } from "@/server/unit-photo";

const paramsSchema = z.object({
  returnBatchId: z.string().uuid(),
  photoId: z.string().uuid(),
});

const privateHeaders = { "Cache-Control": "private, no-store" };

export async function GET(
  _request: Request,
  context: { params: Promise<{ returnBatchId: string; photoId: string }> },
) {
  const authorization = await authorizeApi("returns:view");
  if (!authorization.authorized) return authorization.response;

  const parsed = paramsSchema.safeParse(await context.params);
  if (!parsed.success) {
    return new Response(null, { status: 404, headers: privateHeaders });
  }

  const { returnBatchId, photoId } = parsed.data;
  const departments = [...getAccessibleDepartments(authorization.user.roles)];
  // Batch photos are shared evidence: served only when every line of the batch is in the caller's scope.
  const photo = await db.stockReturnPhoto.findUnique({
    where: {
      id: photoId,
      returnBatchId,
      returnBatch: {
        stockLines: {
          some: { stockBorrowingLine: { item: { department: { in: departments } } } },
          none: { stockBorrowingLine: { item: { department: { notIn: departments } } } },
        },
      },
    },
    select: { photoKey: true },
  });

  if (!photo) {
    return new Response(null, { status: 404, headers: privateHeaders });
  }

  try {
    const bytes = await readUnitPhoto(photo.photoKey);
    return new Response(new Uint8Array(bytes), {
      headers: {
        ...privateHeaders,
        "Content-Type": "image/webp",
        "Content-Length": String(bytes.byteLength),
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
      },
    });
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return new Response(null, { status: 404, headers: privateHeaders });
    }

    throw error;
  }
}
