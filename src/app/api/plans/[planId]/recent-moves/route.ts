import { requirePlanAccess } from "@/lib/auth/plan-guard";
import { requireUser } from "@/lib/auth/session";
import { handleRouteError, jsonOk } from "@/lib/http";
import { listRecentMoves } from "@/server/services/budget.service";

export async function GET(
  _request: Request,
  context: { params: Promise<{ planId: string }> },
) {
  try {
    const user = await requireUser();
    const { planId } = await context.params;
    await requirePlanAccess(user.id, planId);
    const moves = await listRecentMoves(planId);
    return jsonOk({ moves });
  } catch (err) {
    return handleRouteError(err);
  }
}
