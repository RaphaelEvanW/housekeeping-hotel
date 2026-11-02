import { authorizeApi } from "@/server/authorize-api";
import { listAccounts, saveAccount } from "@/server/account-administration";
import {
  accountErrorResponse,
  accountQuery,
  administrationHeaders,
} from "@/server/account-administration-http";
import { readJsonBody } from "@/server/read-json-body";
import { validateMutationRequest } from "@/server/validate-mutation-request";

export async function GET(request: Request) {
  const authorization = await authorizeApi("administration:view");
  if (!authorization.authorized) return authorization.response;

  try {
    const result = await listAccounts(accountQuery(
      request, ["page", "pageSize", "q", "status", "role"],
    ));
    return Response.json(result, { headers: administrationHeaders });
  } catch (error) {
    return accountErrorResponse(error);
  }
}

export async function POST(request: Request) {
  const authorization = await authorizeApi("administration:users:create");
  if (!authorization.authorized) return authorization.response;
  const rejected = validateMutationRequest(request);
  if (rejected) return rejected;

  try {
    const result = await saveAccount(
      await readJsonBody(request),
      authorization.user.id,
    );
    return Response.json(result, {
      status: result.replayed ? 200 : 201,
      headers: administrationHeaders,
    });
  } catch (error) {
    return accountErrorResponse(error);
  }
}
