import { createItemInputSchema } from "@/server/item-input";
import { validateMutationRequest } from "@/server/validate-mutation-request";

import {
  PayloadTooLargeError,
  readJsonBody,
} from "@/server/read-json-body";

import { getAccessibleDepartments, getDefaultDepartment, getOperableDepartments } from "@/lib/permissions";
import { departmentForbidden } from "@/server/department-scope";
import { authorizeApi } from "@/server/authorize-api";
import {
  createItem,
  DuplicateItemNameError,
} from "@/server/items";

import { listItems } from "@/server/list-items";
import { listItemsInputSchema } from "@/server/list-items-input";
import { readItemForm } from "@/server/read-item-form";
import { InvalidItemPhotoError, MAX_CATALOG_FORM_BYTES, MAX_CATALOG_PHOTOS, prepareItemPhoto } from "@/server/item-photo";
import { itemPhotoUrls } from "@/server/item-catalog-view";

export async function GET(request: Request) {
  const authorization = await authorizeApi("inventory:view");

  if (!authorization.authorized) {
    return authorization.response;
  }

  const searchParams = new URL(request.url).searchParams;

  const parsed = listItemsInputSchema.safeParse({
    page: searchParams.get("page") ?? undefined,
    pageSize: searchParams.get("pageSize") ?? undefined,
    q: searchParams.get("q") ?? undefined,
  });

  if (!parsed.success) {
    return Response.json(
      {
        error: "INVALID_INPUT",
        message: "Parameter pencarian atau halaman tidak valid.",
      },
      {
        status: 400,
        headers: { "Cache-Control": "no-store" },
      },
    );
  }

  const result = await listItems(parsed.data, {
    departments: getAccessibleDepartments(authorization.user.roles),
  });

  return Response.json(result, {
    headers: { "Cache-Control": "no-store" },
  });
}

export async function POST(request: Request) {
  const authorization = await authorizeApi("inventory:item:create");

  if (!authorization.authorized) {
    return authorization.response;
  }

  const rejectedRequest = validateMutationRequest(request, ["application/json", "multipart/form-data"]);

  if (rejectedRequest) {
    return rejectedRequest;
  }

  let body: unknown;
  const photos: File[] = [];
  const multipart = request.headers.get("content-type")?.toLowerCase().startsWith("multipart/form-data") ?? false;

  try {
    if (multipart) {
      const form = await readItemForm(request, MAX_CATALOG_FORM_BYTES);
      if (["name", "description", "department"].some(key => form.getAll(key).length > 1)) throw new SyntaxError("Duplicate fields");
      if (Array.from(form.keys()).some(key => !["name", "description", "department", "photo"].includes(key))) throw new SyntaxError("Unknown field");
      body = { name: form.get("name"), description: form.get("description") ?? undefined, department: form.get("department") || undefined };
      const entries = form.getAll("photo");
      if (entries.length > MAX_CATALOG_PHOTOS) throw new SyntaxError("Too many catalog photos");
      for (const entry of entries) {
        if (!(entry instanceof File)) throw new SyntaxError("Invalid photo field");
        if (entry.size > 0 || entry.name) photos.push(entry);
      }
    } else {
      body = await readJsonBody(request);
    }
  } catch (error) {
    const tooLarge = error instanceof PayloadTooLargeError;

    return Response.json(
      {
        error: tooLarge ? "PAYLOAD_TOO_LARGE" : "INVALID_INPUT",
        message: tooLarge
          ? (multipart ? "Total unggahan maksimal 16 MiB termasuk data form." : "Ukuran data maksimal 256 KiB.")
          : (multipart ? "Data form tidak valid. Gunakan maksimal 10 foto katalog." : "Format JSON tidak valid."),
      },
      {
        status: tooLarge ? 413 : 400,
        headers: { "Cache-Control": "no-store" },
      },
    );
  }

  const parsed = createItemInputSchema.safeParse(body);

  if (!parsed.success) {
    return Response.json(
      {
        error: "INVALID_INPUT",
        message:
          parsed.error.issues[0]?.message ??
          "Data jenis barang tidak valid.",
      },
      {
        status: 400,
        headers: { "Cache-Control": "no-store" },
      },
    );
  }

  // The department must be one the actor operates; accounts with a single department never need to send it.
  const operable = getOperableDepartments(authorization.user.roles);
  const department = parsed.data.department ?? getDefaultDepartment(authorization.user.roles);
  if (!operable.includes(department)) return departmentForbidden();

  try {
    const preparedPhotos: Buffer[] = [];
    for (const photo of photos) preparedPhotos.push(await prepareItemPhoto(photo));
    const { photoKey, photos: storedPhotos, ...created } = await createItem(parsed.data.name, authorization.user.id, { description: parsed.data.description, photos: preparedPhotos, department });
    const item = { ...created, photoUrl: photoKey ? `/api/items/${created.id}/photo` : null, photos: itemPhotoUrls(created.id, storedPhotos) };

    return Response.json(
      { item },
      {
        status: 201,
        headers: { "Cache-Control": "no-store" },
      },
    );
  } catch (error) {
    if (error instanceof InvalidItemPhotoError) {
      return Response.json({ error: "INVALID_PHOTO", message: error.message }, { status: 400, headers: { "Cache-Control": "no-store" } });
    }
    if (error instanceof DuplicateItemNameError) {
      return Response.json(
        {
          error: "ITEM_NAME_EXISTS",
          message: "Jenis barang dengan nama tersebut sudah ada.",
        },
        { status: 409 },
      );
    }

    throw error;
  }
}
