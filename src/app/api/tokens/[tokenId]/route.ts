import { requireUser } from "@/lib/auth/session";
import { assertSameOrigin, handleRouteError, jsonOk } from "@/lib/http";
import { revokeUserApiToken } from "@/server/services/token.service";

export async function DELETE(
  request: Request,
  context: { params: Promise<{ tokenId: string }> },
) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const { tokenId } = await context.params;
    await revokeUserApiToken(user.id, tokenId);
    return jsonOk({ ok: true });
  } catch (err) {
    return handleRouteError(err);
  }
}
