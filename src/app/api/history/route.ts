import { ZodError } from "zod";

import { getAccessibleDepartments } from "@/lib/permissions";
import { authorizeApi } from "@/server/authorize-api";
import { listGlobalHistory } from "@/server/global-history";

const responseHeaders = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  const authorization = await authorizeApi("history:view");
  if (!authorization.authorized) return authorization.response;

  const searchParams = new URL(request.url).searchParams;
  if ([...searchParams.keys()].some(key => searchParams.getAll(key).length > 1)) {
    return Response.json(
      { error: "INVALID_INPUT", message: "Parameter riwayat tidak boleh berulang." },
      { status: 400, headers: responseHeaders },
    );
  }

  try {
    return Response.json(
      await listGlobalHistory(Object.fromEntries(searchParams), {
        departments: getAccessibleDepartments(authorization.user.roles),
      }),
      { headers: responseHeaders },
    );
  } catch (error) {
    if (error instanceof ZodError) {
      return Response.json(
        {
          error: "INVALID_INPUT",
          message: "Parameter riwayat tidak valid.",
          issues: error.issues.map(issue => ({ path: issue.path.join("."), message: issue.message })),
        },
        { status: 400, headers: responseHeaders },
      );
    }

    throw error;
  }
}
