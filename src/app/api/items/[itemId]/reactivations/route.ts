import { z, ZodError } from "zod";

import { departmentForbidden, isItemOutsideDepartments } from "@/server/department-scope";
import { getOperableDepartments, getViewableDepartments } from "@/lib/permissions";
import { authorizeApi } from "@/server/authorize-api";
import {
  ItemReactivationError,
  listItemReactivations,
  reactivateItem,
} from "@/server/item-reactivation";
import {
  PayloadTooLargeError,
  readJsonBody,
} from "@/server/read-json-body";
import { validateMutationRequest } from "@/server/validate-mutation-request";

const headers = { "Cache-Control": "no-store" };

type Context = { params: Promise<{ itemId: string }> };

function errorResponse(error: unknown): Response {
  if (error instanceof PayloadTooLargeError) {
    return Response.json(
      { error: "PAYLOAD_TOO_LARGE", message: error.message },
      { status: 413, headers },
    );
  }

  if (error instanceof SyntaxError || error instanceof ZodError) {
    return Response.json({
      error: "INVALID_INPUT",
      message: "Periksa ID jenis barang, versi data, alasan, dan parameter halaman.",
      ...(error instanceof ZodError ? {
        issues: error.issues.map(issue => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      } : {}),
    }, { status: 400, headers });
  }

  if (error instanceof ItemReactivationError) {
    return Response.json(
      { error: error.code, message: error.message },
      {
        status: error.code === "ITEM_NOT_FOUND" ? 404 : 409,
        headers,
      },
    );
  }

  throw error;
}

export async function POST(request: Request, context: Context) {
  const authorization = await authorizeApi("inventory:item:reactivate");
  if (!authorization.authorized) return authorization.response;

  const rejected = validateMutationRequest(request);
  if (rejected) return rejected;

  try {
    const { itemId } = await context.params;
    if (await isItemOutsideDepartments(itemId, getOperableDepartments(authorization.user.roles))) {
      return departmentForbidden();
    }
    const result = await reactivateItem(
      itemId,
      await readJsonBody(request),
      authorization.user.id,
    );

    return Response.json(result, {
      status: result.replayed ? 200 : 201,
      headers,
    });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function GET(request: Request, context: Context) {
  const authorization = await authorizeApi("inventory:view");
  if (!authorization.authorized) return authorization.response;

  try {
    const { itemId } = await context.params;
    const query = new URL(request.url).searchParams;
    if ([...query.keys()].some(
      key => !["page", "pageSize"].includes(key) || query.getAll(key).length > 1,
    )) {
      return Response.json(
        {
          error: "INVALID_INPUT",
          message: "Parameter riwayat tidak valid atau berulang.",
        },
        { status: 400, headers },
      );
    }

    // Reads are scoped like the inventory list: an item of another department looks like a missing one.
    // A malformed id falls through to the input schema, which answers 400.
    if (z.string().uuid().safeParse(itemId).success
      && await isItemOutsideDepartments(itemId, getViewableDepartments(authorization.user.roles))) {
      return Response.json(
        { error: "ITEM_NOT_FOUND", message: "Jenis barang tidak ditemukan." },
        { status: 404, headers },
      );
    }

    const result = await listItemReactivations({
      itemId,
      page: query.get("page") ?? undefined,
      pageSize: query.get("pageSize") ?? undefined,
    });
    if (!result) {
      return Response.json(
        { error: "ITEM_NOT_FOUND", message: "Jenis barang tidak ditemukan." },
        { status: 404, headers },
      );
    }

    return Response.json(result, { headers });
  } catch (error) {
    return errorResponse(error);
  }
}
