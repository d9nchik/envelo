import { requireUser } from "@/lib/auth/session";
import { assertSameOrigin, handleRouteError, jsonOk } from "@/lib/http";
import { createSampleTestPlan } from "@/server/services/sample-plan.service";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const plan = await createSampleTestPlan(user.id);
    return jsonOk({ plan }, 201);
  } catch (err) {
    return handleRouteError(err);
  }
}
