import { requireApiTokenUser } from "@/lib/auth/api-token";
import { requirePlanAccess } from "@/lib/auth/plan-guard";
import { handleRouteError, jsonOk } from "@/lib/http";
import { listAccountsWithBalances } from "@/server/services/account.service";

export async function GET(
  request: Request,
  context: { params: Promise<{ planId: string }> },
) {
  try {
    const { user } = await requireApiTokenUser(request);
    const { planId } = await context.params;
    await requirePlanAccess(user.id, planId);
    const accounts = await listAccountsWithBalances(planId);
    return jsonOk({ data: { accounts } });
  } catch (err) {
    return handleRouteError(err);
  }
}
