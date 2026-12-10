import { z } from "zod";
import { requirePlanAccess } from "@/lib/auth/plan-guard";
import { requireUser } from "@/lib/auth/session";
import { assertSameOrigin, handleRouteError, jsonOk } from "@/lib/http";
import {
  deleteCategory,
  updateCategory,
} from "@/server/services/budget.service";

const updateCategorySchema = z.object({
  name: z.string().min(1).max(80).optional(),
  note: z.string().max(2000).optional(),
  hidden: z.boolean().optional(),
  groupId: z.string().uuid().optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ planId: string; categoryId: string }> },
) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const { planId, categoryId } = await context.params;
    await requirePlanAccess(user.id, planId, { minRole: "editor" });
    const body = updateCategorySchema.parse(await request.json());
    const category = await updateCategory(planId, categoryId, body);
    return jsonOk({ category });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ planId: string; categoryId: string }> },
) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const { planId, categoryId } = await context.params;
    await requirePlanAccess(user.id, planId, { minRole: "editor" });
    const url = new URL(request.url);
    const reassignCategoryId = url.searchParams.get("reassignCategoryId");
    await deleteCategory(planId, categoryId, reassignCategoryId);
    return jsonOk({ ok: true });
  } catch (err) {
    return handleRouteError(err);
  }
}
