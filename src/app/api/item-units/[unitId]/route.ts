import { z, ZodError } from "zod";

import { authorizeApi } from "@/server/authorize-api";
import { getAccessibleDepartments, getOperableDepartments } from "@/lib/permissions";
import { departmentForbidden, isUnitOutsideDepartments } from "@/server/department-scope";
import { getItemUnitDetail } from "@/server/item-unit-detail";
import {
  ItemUnitNotFoundError,
  updateItemUnitDetails,
} from "@/server/item-units";
import {
  PayloadTooLargeError,
  readJsonBody,
} from "@/server/read-json-body";
import { validateMutationRequest } from "@/server/validate-mutation-request";

const unitIdSchema = z.string().uuid();

const responseHeaders = {
  "Cache-Control": "no-store",
};

export async function GET(
  _request: Request,
  context: { params: Promise<{ unitId: string }> },
) {
  const authorization = await authorizeApi("inventory:view");

  if (!authorization.authorized) {
    return authorization.response;
  }

  const { unitId } = await context.params;
  const parsedId = unitIdSchema.safeParse(unitId);

  if (!parsedId.success) {
    return Response.json(
      {
        error: "INVALID_INPUT",
        message: "ID unit barang tidak valid.",
      },
      { status: 400, headers: responseHeaders },
    );
  }

  if (await isUnitOutsideDepartments(parsedId.data, getAccessibleDepartments(authorization.user.roles))) {
    return Response.json({ error: "ITEM_UNIT_NOT_FOUND", message: "Unit barang tidak ditemukan." }, { status: 404, headers: responseHeaders });
  }

  const unit = await getItemUnitDetail(parsedId.data);

  if (!unit) {
    return Response.json(
      {
        error: "ITEM_UNIT_NOT_FOUND",
        message: "Unit barang tidak ditemukan.",
      },
      { status: 404, headers: responseHeaders },
    );
  }

  return Response.json(
    { unit },
    { headers: responseHeaders },
  );
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ unitId: string }> },
) {
  const authorization = await authorizeApi("inventory:unit:update");

  if (!authorization.authorized) {
    return authorization.response;
  }

  const rejectedRequest = validateMutationRequest(request);

  if (rejectedRequest) {
    return rejectedRequest;
  }

  const { unitId } = await context.params;
  const parsedId = unitIdSchema.safeParse(unitId);

  if (!parsedId.success) {
    return Response.json(
      {
        error: "INVALID_INPUT",
        message: "ID unit barang tidak valid.",
      },
      {
        status: 400,
        headers: responseHeaders,
      },
    );
  }

  if (await isUnitOutsideDepartments(parsedId.data, getOperableDepartments(authorization.user.roles))) {
    return departmentForbidden();
  }

  let body: unknown;

  try {
    body = await readJsonBody(request);
  } catch (error) {
    const tooLarge = error instanceof PayloadTooLargeError;

    if (!tooLarge && !(error instanceof SyntaxError)) {
      throw error;
    }

    return Response.json(
      {
        error: tooLarge ? "PAYLOAD_TOO_LARGE" : "INVALID_INPUT",
        message: tooLarge
          ? "Ukuran data maksimal 256 KiB."
          : "Format JSON tidak valid.",
      },
      {
        status: tooLarge ? 413 : 400,
        headers: responseHeaders,
      },
    );
  }

  try {
    const unit = await updateItemUnitDetails(
      parsedId.data,
      body,
      authorization.user.id,
    );

    return Response.json(
      {
        unit: {
          id: unit.id,
          itemId: unit.itemId,
          unitCode: `HK-${String(unit.unitNumber).padStart(6, "0")}`,
          name: unit.name,
          serialNumber: unit.serialNumber,
          notes: unit.notes,
          updatedAt: unit.updatedAt,
        },
      },
      {
        headers: responseHeaders,
      },
    );
  } catch (error) {
    if (error instanceof ZodError) {
      return Response.json(
        {
          error: "INVALID_INPUT",
          message: "Data koreksi nama, nomor seri, atau deskripsi unit tidak valid.",
        },
        {
          status: 400,
          headers: responseHeaders,
        },
      );
    }

    if (error instanceof ItemUnitNotFoundError) {
      return Response.json(
        {
          error: "ITEM_UNIT_NOT_FOUND",
          message: error.message,
        },
        {
          status: 404,
          headers: responseHeaders,
        },
      );
    }

    throw error;
  }
}
