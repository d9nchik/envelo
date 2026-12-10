import { z } from "zod";
import { requirePlanAccess } from "@/lib/auth/plan-guard";
import { requireUser } from "@/lib/auth/session";
import { assertSameOrigin, handleRouteError, jsonOk } from "@/lib/http";
import {
  createCategory,
  listCategoryOptions,
} from "@/server/services/budget.service";

const createCategorySchema = z.object({
  groupId: z.string().uuid(),
  name: z.string().min(1, "Category name is required").max(80),
});

export async function GET(
  request: Request,
  context: { params: Promise<{ planId: string }> },
) {
  try {
    const user = await requireUser();
    const { planId } = await context.params;
    await requirePlanAccess(user.id, planId);
    const url = new URL(request.url);
    const includeBalances = url.searchParams.get("includeBalances") === "true";
    const monthKey = url.searchParams.get("monthKey") ?? undefined;
    const categories = await listCategoryOptions(planId, {
      includeBalances,
      monthKey,
    });
    return jsonOk({ categories });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ planId: string }> },
) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const { planId } = await context.params;
    await requirePlanAccess(user.id, planId, { minRole: "editor" });
    const body = createCategorySchema.parse(await request.json());
    const category = await createCategory(planId, body.groupId, body.name);
    return jsonOk({ category }, 201);
  } catch (err) {
    return handleRouteError(err);
  }
}
