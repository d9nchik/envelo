import { z } from "zod";
import { requirePlanAccess } from "@/lib/auth/plan-guard";
import { requireUser } from "@/lib/auth/session";
import { assertSameOrigin, handleRouteError, jsonOk } from "@/lib/http";
import { parseMilliunits } from "@/domain/milliunits";
import {
  getBudgetMonthView,
  moveMoney,
  setCategoryAssigned,
} from "@/server/services/budget.service";

const budgetPatchSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("assign"),
    categoryId: z.string().uuid(),
    assignedMilliunits: z.string(),
  }),
  z.object({
    action: z.literal("move"),
    sourceCategoryId: z.string().uuid().nullable(),
    targetCategoryId: z.string().uuid().nullable(),
    amountMilliunits: z.string(),
  }),
]);

export async function GET(
  _request: Request,
  context: { params: Promise<{ planId: string; ym: string }> },
) {
  try {
    const user = await requireUser();
    const { planId, ym } = await context.params;
    await requirePlanAccess(user.id, planId);
    const budget = await getBudgetMonthView(planId, ym);
    return jsonOk({ budget });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ planId: string; ym: string }> },
) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const { planId, ym } = await context.params;
    await requirePlanAccess(user.id, planId);
    const body = budgetPatchSchema.parse(await request.json());

    if (body.action === "assign") {
      await setCategoryAssigned(
        planId,
        body.categoryId,
        ym,
        parseMilliunits(body.assignedMilliunits),
      );
    } else {
      await moveMoney(planId, ym, {
        sourceCategoryId: body.sourceCategoryId,
        targetCategoryId: body.targetCategoryId,
        amountMilliunits: parseMilliunits(body.amountMilliunits),
      });
    }

    const budget = await getBudgetMonthView(planId, ym);
    return jsonOk({ budget });
  } catch (err) {
    return handleRouteError(err);
  }
}
