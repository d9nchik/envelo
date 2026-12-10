import { z } from "zod";
import { requirePlanAccess } from "@/lib/auth/plan-guard";
import { requireUser } from "@/lib/auth/session";
import { assertSameOrigin, handleRouteError, jsonOk } from "@/lib/http";
import { makeFreshStart } from "@/server/services/plan.service";

const freshStartSchema = z.object({
  newPlanName: z.string().min(1).max(80).optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ planId: string }> },
) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const { planId } = await context.params;
    await requirePlanAccess(user.id, planId, { minRole: "owner" });
    const body = freshStartSchema.parse(await request.json());
    const plan = await makeFreshStart(planId, user.id, body);
    return jsonOk({ plan }, 201);
  } catch (err) {
    return handleRouteError(err);
  }
}
