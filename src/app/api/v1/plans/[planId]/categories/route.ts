import { requireApiTokenUser } from "@/lib/auth/api-token";
import { requirePlanAccess } from "@/lib/auth/plan-guard";
import { handleRouteError, jsonOk } from "@/lib/http";
import { listCategoryOptions } from "@/server/services/budget.service";

export async function GET(
  request: Request,
  context: { params: Promise<{ planId: string }> },
) {
  try {
    const { user } = await requireApiTokenUser(request);
    const { planId } = await context.params;
    await requirePlanAccess(user.id, planId);
    const categories = await listCategoryOptions(planId);
    return jsonOk({ data: { categories } });
  } catch (err) {
    return handleRouteError(err);
  }
}
