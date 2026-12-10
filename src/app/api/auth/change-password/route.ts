import { z } from "zod";
import { getCurrentSessionHash, requireUser } from "@/lib/auth/session";
import { assertSameOrigin, handleRouteError, jsonOk } from "@/lib/http";
import { changeAccountPassword } from "@/server/services/user-account.service";

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string().min(8).max(128),
  revokeOtherSessions: z.boolean().optional(),
});

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const body = changePasswordSchema.parse(await request.json());
    const currentSessionHash = await getCurrentSessionHash();
    const result = await changeAccountPassword(user.id, {
      currentPassword: body.currentPassword,
      newPassword: body.newPassword,
      currentSessionHash,
      revokeOtherSessions: body.revokeOtherSessions ?? true,
    });
    return jsonOk({
      ok: true,
      revokedSessionsCount: result.revokedSessionsCount,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
