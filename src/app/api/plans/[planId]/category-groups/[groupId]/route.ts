import { z } from "zod";
import { requirePlanAccess } from "@/lib/auth/plan-guard";
import { requireUser } from "@/lib/auth/session";
import { assertSameOrigin, handleRouteError, jsonOk } from "@/lib/http";
import {
  deleteCategoryGroup,
  updateCategoryGroup,
} from "@/server/services/budget.service";

const updateGroupSchema = z.object({
  name: z.string().min(1).max(80).optional(),
  collapsed: z.boolean().optional(),
  hideCategories: z.boolean().optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ planId: string; groupId: string }> },
) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const { planId, groupId } = await context.params;
    await requirePlanAccess(user.id, planId, { minRole: "editor" });
    const body = updateGroupSchema.parse(await request.json());
    const group = await updateCategoryGroup(planId, groupId, body);
    return jsonOk({ group });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ planId: string; groupId: string }> },
) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const { planId, groupId } = await context.params;
    await requirePlanAccess(user.id, planId, { minRole: "editor" });
    const url = new URL(request.url);
    const reassignCategoryId = url.searchParams.get("reassignCategoryId");
    await deleteCategoryGroup(planId, groupId, reassignCategoryId);
    return jsonOk({ ok: true });
  } catch (err) {
    return handleRouteError(err);
  }
}
