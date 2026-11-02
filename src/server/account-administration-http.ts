import "server-only";

import { ZodError } from "zod";

import { AccountAdministrationError } from "@/server/account-administration";
import { PayloadTooLargeError } from "@/server/read-json-body";

export const administrationHeaders = { "Cache-Control": "no-store" };

export function accountQuery(request: Request, allowed: readonly string[]) {
  const query = new URL(request.url).searchParams;
  if ([...query.keys()].some(
    key => !allowed.includes(key) || query.getAll(key).length > 1,
  )) {
    throw new AccountAdministrationError("INVALID_INPUT");
  }
  return Object.fromEntries(query);
}

export function accountErrorResponse(error: unknown): Response {
  if (error instanceof PayloadTooLargeError) {
    return Response.json(
      { error: "PAYLOAD_TOO_LARGE", message: error.message },
      { status: 413, headers: administrationHeaders },
    );
  }
  if (error instanceof SyntaxError || error instanceof ZodError) {
    return Response.json({
      error: "INVALID_INPUT",
      message: "Periksa data akun dan parameter halaman.",
      ...(error instanceof ZodError ? {
        issues: error.issues.map(issue => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      } : {}),
    }, { status: 400, headers: administrationHeaders });
  }
  if (error instanceof AccountAdministrationError) {
    const status = error.code === "FORBIDDEN" ? 403
      : error.code === "USER_NOT_FOUND" ? 404
      : error.code === "INVALID_INPUT" ? 400
      : error.code === "REFERENCE_DATA_MISSING" ? 503
      : 409;
    return Response.json(
      { error: error.code, message: error.message },
      { status, headers: administrationHeaders },
    );
  }
  throw error;
}
