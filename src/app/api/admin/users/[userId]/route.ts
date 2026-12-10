import { z } from "zod";
import { requireAdmin } from "@/lib/auth/session";
import { assertSameOrigin, handleRouteError, jsonOk } from "@/lib/http";
import {
  deleteUserAsAdmin,
  updateUserAsAdmin,
} from "@/server/services/admin.service";

const patchUserSchema = z.object({
  isAdmin: z.boolean().optional(),
  resetTwoFactor: z.boolean().optional(),
  newPassword: z.string().min(8).optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ userId: string }> },
) {
  try {
    assertSameOrigin(request);
    const admin = await requireAdmin();
    const { userId } = await context.params;
    const body = patchUserSchema.parse(await request.json());
    await updateUserAsAdmin(admin.id, userId, body);
    return jsonOk({ ok: true });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ userId: string }> },
) {
  try {
    assertSameOrigin(request);
    const admin = await requireAdmin();
    const { userId } = await context.params;
    await deleteUserAsAdmin(admin.id, userId);
    return jsonOk({ ok: true });
  } catch (err) {
    return handleRouteError(err);
  }
}
