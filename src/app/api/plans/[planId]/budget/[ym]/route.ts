import { z } from "zod";
import { requirePlanAccess } from "@/lib/auth/plan-guard";
import { requireUser } from "@/lib/auth/session";
import { assertSameOrigin, handleRouteError, jsonOk } from "@/lib/http";
import { parseMilliunits } from "@/domain/milliunits";
import {
  executeAutoAssign,
  getBudgetMonthView,
  moveMoney,
  restoreBatchAssignments,
  setBudgetMonthNote,
  setCategoryAssigned,
  setTargetSnoozed,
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
  z.object({
    action: z.literal("note"),
    note: z.string().max(1000),
  }),
  z.object({
    action: z.literal("snooze"),
    categoryId: z.string().uuid(),
    snoozed: z.boolean(),
  }),
  z.object({
    action: z.literal("auto_assign"),
    strategy: z.enum([
      "underfunded",
      "assigned_last_month",
      "spent_last_month",
      "average_assigned",
      "average_spent",
      "paid_last_month",
      "average_paid",
      "reduce_overfunding",
      "reset_available",
      "reset_assigned",
    ]),
    categoryIds: z.array(z.string().uuid()).optional(),
    capToRta: z.boolean().optional(),
  }),
  z.object({
    action: z.literal("restore_batch"),
    entries: z.array(
      z.object({
        categoryId: z.string().uuid(),
        assignedMilliunits: z.string(),
      }),
    ),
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
    await requirePlanAccess(user.id, planId, { minRole: "editor" });
    const body = budgetPatchSchema.parse(await request.json());

    let meta: Record<string, unknown> = {};

    switch (body.action) {
      case "assign":
        await setCategoryAssigned(
          planId,
          body.categoryId,
          ym,
          parseMilliunits(body.assignedMilliunits),
        );
        break;
      case "move":
        await moveMoney(planId, ym, {
          sourceCategoryId: body.sourceCategoryId,
          targetCategoryId: body.targetCategoryId,
          amountMilliunits: parseMilliunits(body.amountMilliunits),
        });
        break;
      case "note":
        await setBudgetMonthNote(planId, ym, body.note);
        break;
      case "snooze":
        await setTargetSnoozed(planId, body.categoryId, ym, body.snoozed);
        break;
      case "auto_assign":
        meta = await executeAutoAssign(
          planId,
          ym,
          body.strategy,
          body.categoryIds,
          { capToRta: body.capToRta },
        );
        break;
      case "restore_batch":
        await restoreBatchAssignments(
          planId,
          ym,
          body.entries.map((e) => ({
            categoryId: e.categoryId,
            assignedMilliunits: parseMilliunits(e.assignedMilliunits),
          })),
        );
        break;
    }

    const budget = await getBudgetMonthView(planId, ym);
    return jsonOk({ budget, ...meta });
  } catch (err) {
    return handleRouteError(err);
  }
}
