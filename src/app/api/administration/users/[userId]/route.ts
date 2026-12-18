import { authorizeApi } from "@/server/authorize-api";
import { getAccount, saveAccount } from "@/server/account-administration";
import {
  accountErrorResponse,
  accountQuery,
  administrationHeaders,
} from "@/server/account-administration-http";
import { readJsonBody } from "@/server/read-json-body";
import { validateMutationRequest } from "@/server/validate-mutation-request";

type Context = { params: Promise<{ userId: string }> };

export async function GET(request: Request, context: Context) {
  const authorization = await authorizeApi("administration:view");
  if (!authorization.authorized) return authorization.response;

  try {
    const { userId } = await context.params;
    const result = await getAccount({
      ...accountQuery(request, ["page", "pageSize"]),
      userId,
    });
    if (!result) {
      return Response.json(
        { error: "USER_NOT_FOUND", message: "Akun tidak ditemukan." },
        { status: 404, headers: administrationHeaders },
      );
    }
    return Response.json(result, { headers: administrationHeaders });
  } catch (error) {
    return accountErrorResponse(error);
  }
}

export async function PATCH(request: Request, context: Context) {
  const authorization = await authorizeApi("administration:users:update");
  if (!authorization.authorized) return authorization.response;
  const rejected = validateMutationRequest(request);
  if (rejected) return rejected;

  try {
    const { userId } = await context.params;
    const result = await saveAccount(
      await readJsonBody(request),
      authorization.user.id,
      userId,
    );
    return Response.json(result, {
      status: result.replayed ? 200 : 201,
      headers: administrationHeaders,
    });
  } catch (error) {
    return accountErrorResponse(error);
  }
}
