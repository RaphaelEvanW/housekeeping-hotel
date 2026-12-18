import { z } from "zod";

import { getAccessibleDepartments } from "@/lib/permissions";
import { authorizeApi } from "@/server/authorize-api";
import { db } from "@/server/db";
import { readUnitPhoto } from "@/server/unit-photo";

const idSchema = z.string().uuid();
const privateHeaders = { "Cache-Control": "private, no-store" };

/** Guest signature image for one return batch; hidden (404) outside the actor's department. */
export async function GET(
  _request: Request,
  context: { params: Promise<{ returnBatchId: string }> },
) {
  const authorization = await authorizeApi("returns:view");
  if (!authorization.authorized) return authorization.response;

  const parsed = idSchema.safeParse((await context.params).returnBatchId);
  const missing = () => new Response(null, { status: 404, headers: privateHeaders });
  if (!parsed.success) return missing();

  const departments = getAccessibleDepartments(authorization.user.roles);
  const record = await db.returnBatch.findFirst({
    where: {
      id: parsed.data,
      signatureKey: { not: null },
      stockLines: { some: { stockBorrowingLine: { item: { department: { in: [...departments] } } } } },
    },
    select: { signatureKey: true },
  });
  if (!record?.signatureKey) return missing();

  try {
    const bytes = await readUnitPhoto(record.signatureKey);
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
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return missing();
    throw error;
  }
}
