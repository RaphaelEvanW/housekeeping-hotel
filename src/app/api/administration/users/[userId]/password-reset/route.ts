import { authorizeApi } from "@/server/authorize-api";
import { resetAccountPassword } from "@/server/account-administration";
import {
  accountErrorResponse,
  administrationHeaders,
} from "@/server/account-administration-http";
import { readJsonBody } from "@/server/read-json-body";
import { validateMutationRequest } from "@/server/validate-mutation-request";

export async function POST(
  request: Request,
  context: { params: Promise<{ userId: string }> },
) {
  const authorization = await authorizeApi("administration:users:update");
  if (!authorization.authorized) return authorization.response;

  const rejected = validateMutationRequest(request);
  if (rejected) return rejected;

  try {
    const { userId } = await context.params;
    const result = await resetAccountPassword(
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
