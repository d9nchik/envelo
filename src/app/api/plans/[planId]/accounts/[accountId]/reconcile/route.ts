import { z } from "zod";
import { requirePlanAccess } from "@/lib/auth/plan-guard";
import { requireUser } from "@/lib/auth/session";
import { assertSameOrigin, handleRouteError, jsonOk } from "@/lib/http";
import { parseMilliunits } from "@/domain/milliunits";
import { reconcileAccount } from "@/server/services/account.service";

const reconcileSchema = z.object({
  actualClearedBalanceMilliunits: z.string().optional(),
  createAdjustment: z.boolean().optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ planId: string; accountId: string }> },
) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const { planId, accountId } = await context.params;
    await requirePlanAccess(user.id, planId, { minRole: "editor" });
    const body = reconcileSchema.parse(await request.json());

    const result = await reconcileAccount(planId, accountId, {
      actualClearedBalanceMilliunits:
        body.actualClearedBalanceMilliunits !== undefined
          ? parseMilliunits(body.actualClearedBalanceMilliunits)
          : undefined,
      createAdjustment: body.createAdjustment,
    });
    return jsonOk(result);
  } catch (err) {
    return handleRouteError(err);
  }
}
