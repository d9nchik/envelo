import { z } from "zod";
import { requirePlanAccess } from "@/lib/auth/plan-guard";
import { requireUser } from "@/lib/auth/session";
import { assertSameOrigin, handleRouteError, jsonOk } from "@/lib/http";
import { parseMilliunits } from "@/domain/milliunits";
import { deleteTarget, upsertTarget } from "@/server/services/budget.service";

const upsertTargetSchema = z.object({
  cadence: z.enum(["weekly", "monthly", "yearly", "custom"]).default("monthly"),
  behavior: z.enum([
    "set_aside",
    "refill",
    "balance",
    "debt_payoff_by_date",
    "debt_pay_monthly",
  ]),
  targetAmountMilliunits: z.string(),
  dayOfWeek: z.number().int().min(0).max(6).nullable().optional(),
  dayOfMonth: z.number().int().min(1).max(31).nullable().optional(),
  isLastDayOfMonth: z.boolean().optional(),
  dueDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional(),
  repeatEveryN: z.number().int().min(1).max(120).nullable().optional(),
  repeatUnit: z.enum(["month", "year"]).nullable().optional(),
});

export async function PUT(
  request: Request,
  context: { params: Promise<{ planId: string; categoryId: string }> },
) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const { planId, categoryId } = await context.params;
    await requirePlanAccess(user.id, planId, { minRole: "editor" });
    const body = upsertTargetSchema.parse(await request.json());

    const target = await upsertTarget(planId, categoryId, {
      cadence: body.cadence,
      behavior: body.behavior,
      targetAmountMilliunits: parseMilliunits(body.targetAmountMilliunits),
      dayOfWeek: body.dayOfWeek ?? null,
      dayOfMonth: body.dayOfMonth ?? null,
      isLastDayOfMonth: body.isLastDayOfMonth ?? false,
      dueDate: body.dueDate ?? null,
      repeatEveryN: body.repeatEveryN ?? null,
      repeatUnit: body.repeatUnit ?? null,
    });

    return jsonOk({
      target: target
        ? {
            id: target.id,
            categoryId: target.categoryId,
            cadence: target.cadence,
            behavior: target.behavior,
            targetAmountMilliunits: target.targetAmountMilliunits.toString(),
            dayOfWeek: target.dayOfWeek,
            dayOfMonth: target.dayOfMonth,
            isLastDayOfMonth: target.isLastDayOfMonth,
            dueDate: target.dueDate,
            repeatEveryN: target.repeatEveryN,
            repeatUnit: target.repeatUnit,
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
    await requirePlanAccess(user.id, planId, { minRole: "editor" });
    await deleteTarget(planId, categoryId);
    return jsonOk({ ok: true });
  } catch (err) {
    return handleRouteError(err);
  }
}
