import { requirePlanAccess } from "@/lib/auth/plan-guard";
import { requireUser } from "@/lib/auth/session";
import { handleRouteError, jsonOk } from "@/lib/http";
import { getCategoryActivityTransactions } from "@/server/services/budget.service";

export async function GET(
  request: Request,
  context: { params: Promise<{ planId: string; ym: string }> },
) {
  try {
    const user = await requireUser();
    const { planId, ym } = await context.params;
    await requirePlanAccess(user.id, planId);

    const url = new URL(request.url);
    const categoryId = url.searchParams.get("categoryId") ?? undefined;
    const groupId = url.searchParams.get("groupId") ?? undefined;
    const uncategorized = url.searchParams.get("uncategorized") === "true";

    const result = await getCategoryActivityTransactions(planId, ym, {
      categoryId,
      groupId,
      uncategorized,
    });
    return jsonOk(result);
  } catch (err) {
    return handleRouteError(err);
  }
}
