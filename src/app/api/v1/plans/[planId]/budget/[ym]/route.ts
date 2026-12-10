import { requireApiTokenUser } from "@/lib/auth/api-token";
import { requirePlanAccess } from "@/lib/auth/plan-guard";
import { handleRouteError, jsonOk } from "@/lib/http";
import { getBudgetMonthView } from "@/server/services/budget.service";

export async function GET(
  request: Request,
  context: { params: Promise<{ planId: string; ym: string }> },
) {
  try {
    const { user } = await requireApiTokenUser(request);
    const { planId, ym } = await context.params;
    await requirePlanAccess(user.id, planId);
    const budget = await getBudgetMonthView(planId, ym);
    return jsonOk({ data: { budget } });
  } catch (err) {
    return handleRouteError(err);
  }
}
