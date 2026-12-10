import { requireAdmin } from "@/lib/auth/session";
import { assertSameOrigin, handleRouteError, jsonOk } from "@/lib/http";
import { revokeUserInvitation } from "@/server/services/admin.service";

export async function DELETE(
  request: Request,
  context: { params: Promise<{ inviteId: string }> },
) {
  try {
    assertSameOrigin(request);
    await requireAdmin();
    const { inviteId } = await context.params;
    await revokeUserInvitation(inviteId);
    return jsonOk({ ok: true });
  } catch (err) {
    return handleRouteError(err);
  }
}
