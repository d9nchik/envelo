import { z } from "zod";
import { requirePlanAccess } from "@/lib/auth/plan-guard";
import { requireUser } from "@/lib/auth/session";
import { assertSameOrigin, handleRouteError, jsonOk } from "@/lib/http";
import {
  deleteFocusedView,
  updateFocusedView,
} from "@/server/services/budget.service";

const updateViewSchema = z.object({
  name: z.string().min(1).max(60).optional(),
  icon: z.string().max(16).nullable().optional(),
  categoryIds: z.array(z.string().uuid()).optional(),
  sortOrder: z.number().int().optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ planId: string; viewId: string }> },
) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const { planId, viewId } = await context.params;
    await requirePlanAccess(user.id, planId, { minRole: "editor" });
    const body = updateViewSchema.parse(await request.json());
    const view = await updateFocusedView(planId, viewId, body);
    return jsonOk({ view });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ planId: string; viewId: string }> },
) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const { planId, viewId } = await context.params;
    await requirePlanAccess(user.id, planId, { minRole: "editor" });
    await deleteFocusedView(planId, viewId);
    return jsonOk({ ok: true });
  } catch (err) {
    return handleRouteError(err);
  }
}
