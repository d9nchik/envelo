import { z } from "zod";
import { requirePlanAccess } from "@/lib/auth/plan-guard";
import { requireUser } from "@/lib/auth/session";
import { assertSameOrigin, handleRouteError, jsonOk } from "@/lib/http";
import { parseMilliunits } from "@/domain/milliunits";
import {
  deleteTarget,
  upsertMonthlyTarget,
} from "@/server/services/budget.service";

const upsertTargetSchema = z.object({
  behavior: z.enum(["set_aside", "refill"]),
  targetAmountMilliunits: z.string(),
  dayOfMonth: z.number().int().min(1).max(31).nullable().default(1),
  isLastDayOfMonth: z.boolean().default(false),
});

export async function PUT(
  request: Request,
  context: { params: Promise<{ planId: string; categoryId: string }> },
) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const { planId, categoryId } = await context.params;
    await requirePlanAccess(user.id, planId);
    const body = upsertTargetSchema.parse(await request.json());

    const target = await upsertMonthlyTarget(planId, categoryId, {
      behavior: body.behavior,
      targetAmountMilliunits: parseMilliunits(body.targetAmountMilliunits),
      dayOfMonth: body.dayOfMonth,
      isLastDayOfMonth: body.isLastDayOfMonth,
    });
    return jsonOk({
      target: target
        ? {
            id: target.id,
            categoryId: target.categoryId,
            cadence: target.cadence,
            behavior: target.behavior,
            targetAmountMilliunits: target.targetAmountMilliunits.toString(),
            dayOfMonth: target.dayOfMonth,
            isLastDayOfMonth: target.isLastDayOfMonth,
          }
        : null,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ planId: string; categoryId: string }> },
) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const { planId, categoryId } = await context.params;
    await requirePlanAccess(user.id, planId);
    await deleteTarget(planId, categoryId);
    return jsonOk({ ok: true });
  } catch (err) {
    return handleRouteError(err);
  }
}
