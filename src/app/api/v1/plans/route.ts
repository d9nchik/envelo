import { requireApiTokenUser } from "@/lib/auth/api-token";
import { handleRouteError, jsonOk } from "@/lib/http";
import { listUserPlans } from "@/server/services/plan.service";

export async function GET(request: Request) {
  try {
    const { user } = await requireApiTokenUser(request);
    const plans = await listUserPlans(user.id);
    return jsonOk({ data: { plans } });
  } catch (err) {
    return handleRouteError(err);
  }
}
