import { z } from "zod";
import { requirePlanAccess } from "@/lib/auth/plan-guard";
import { requireUser } from "@/lib/auth/session";
import { assertSameOrigin, handleRouteError, jsonOk } from "@/lib/http";
import {
  createCategoryGroup,
  reorderBudgetStructure,
  setAllGroupsCollapsed,
} from "@/server/services/budget.service";

const createGroupSchema = z.object({
  name: z.string().min(1, "Group name is required").max(80),
});

const patchGroupsSchema = z.object({
  collapseAll: z.boolean().optional(),
  groupOrder: z.array(z.string().uuid()).optional(),
  categoryMoves: z
    .array(
      z.object({
        categoryId: z.string().uuid(),
        groupId: z.string().uuid(),
        sortOrder: z.number().int(),
      }),
    )
    .optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ planId: string }> },
) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const { planId } = await context.params;
    await requirePlanAccess(user.id, planId, { minRole: "editor" });
    const body = createGroupSchema.parse(await request.json());
    const group = await createCategoryGroup(planId, body.name);
    return jsonOk({ group }, 201);
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ planId: string }> },
) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const { planId } = await context.params;
    await requirePlanAccess(user.id, planId, { minRole: "editor" });
    const body = patchGroupsSchema.parse(await request.json());

    if (body.collapseAll !== undefined) {
      await setAllGroupsCollapsed(planId, body.collapseAll);
    }
    if (body.groupOrder || body.categoryMoves) {
      await reorderBudgetStructure(planId, {
        groupOrder: body.groupOrder,
        categoryMoves: body.categoryMoves,
      });
    }
    return jsonOk({ ok: true });
  } catch (err) {
    return handleRouteError(err);
  }
}
