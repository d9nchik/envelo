import { z } from "zod";
import { requirePlanAccess } from "@/lib/auth/plan-guard";
import { requireUser } from "@/lib/auth/session";
import { assertSameOrigin, handleRouteError, jsonOk } from "@/lib/http";
import {
  createFocusedView,
  reorderFocusedViews,
} from "@/server/services/budget.service";

const createViewSchema = z.object({
  name: z.string().min(1).max(60),
  icon: z.string().max(16).nullable().optional(),
  categoryIds: z.array(z.string().uuid()),
});

const reorderViewsSchema = z.object({
  viewOrder: z.array(z.string().uuid()).min(1),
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
    const body = createViewSchema.parse(await request.json());
    const view = await createFocusedView(planId, body);
    return jsonOk({ view }, 201);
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
    const body = reorderViewsSchema.parse(await request.json());
    await reorderFocusedViews(planId, body.viewOrder);
    return jsonOk({ ok: true });
  } catch (err) {
    return handleRouteError(err);
  }
}
