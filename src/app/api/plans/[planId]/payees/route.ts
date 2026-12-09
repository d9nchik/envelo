import { requirePlanAccess } from "@/lib/auth/plan-guard";
import { requireUser } from "@/lib/auth/session";
import { handleRouteError, jsonOk } from "@/lib/http";
import { listPayeeOptions } from "@/server/services/transaction.service";

export async function GET(
  _request: Request,
  context: { params: Promise<{ planId: string }> },
) {
  try {
    const user = await requireUser();
    const { planId } = await context.params;
    await requirePlanAccess(user.id, planId);
    const payees = await listPayeeOptions(planId);
    return jsonOk({ payees });
  } catch (err) {
    return handleRouteError(err);
  }
}
