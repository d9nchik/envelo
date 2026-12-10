import { z } from "zod";
import { requirePlanAccess } from "@/lib/auth/plan-guard";
import { requireUser } from "@/lib/auth/session";
import { assertSameOrigin, handleRouteError, jsonOk } from "@/lib/http";
import { deletePayee, updatePayee } from "@/server/services/payee.service";

const updateSchema = z.object({
  name: z.string().min(1).max(120).optional(),
  autoCategoryId: z.string().uuid().nullable().optional(),
  autoCategorizeMode: z.enum(["history", "fixed", "disabled"]).optional(),
  includeInList: z.boolean().optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ planId: string; payeeId: string }> },
) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const { planId, payeeId } = await context.params;
    await requirePlanAccess(user.id, planId, { minRole: "editor" });
    const body = updateSchema.parse(await request.json());
    await updatePayee(planId, payeeId, body);
    return jsonOk({ ok: true });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ planId: string; payeeId: string }> },
) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const { planId, payeeId } = await context.params;
    await requirePlanAccess(user.id, planId, { minRole: "editor" });
    const snapshot = await deletePayee(planId, payeeId);
    return jsonOk({ ok: true, snapshot });
  } catch (err) {
    return handleRouteError(err);
  }
}
