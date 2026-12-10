import { z } from "zod";
import { requirePlanAccess } from "@/lib/auth/plan-guard";
import { requireUser } from "@/lib/auth/session";
import { assertSameOrigin, handleRouteError, jsonOk } from "@/lib/http";
import { parseMilliunits } from "@/domain/milliunits";
import {
  deleteScheduledTransaction,
  enterScheduledNow,
  updateScheduledTransaction,
} from "@/server/services/scheduled.service";

const updateSchema = z.object({
  accountId: z.string().uuid().optional(),
  nextOccurrenceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  frequency: z
    .enum([
      "never",
      "daily",
      "weekly",
      "every_other_week",
      "twice_a_month",
      "every_4_weeks",
      "monthly",
      "every_other_month",
      "every_3_months",
      "every_4_months",
      "twice_a_year",
      "yearly",
      "every_other_year",
    ])
    .optional(),
  payeeId: z.string().uuid().nullable().optional(),
  payeeName: z.string().max(150).nullable().optional(),
  categoryId: z.string().uuid().nullable().optional(),
  memo: z.string().max(500).optional(),
  amountMilliunits: z.string().optional(),
  flagColor: z
    .enum(["red", "orange", "yellow", "green", "blue", "purple"])
    .nullable()
    .optional(),
});

// POST triggers "Enter Now" (FR-063)
export async function POST(
  request: Request,
  context: { params: Promise<{ planId: string; scheduledId: string }> },
) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const { planId, scheduledId } = await context.params;
    await requirePlanAccess(user.id, planId, { minRole: "editor" });
    const res = await enterScheduledNow(planId, scheduledId);
    return jsonOk(res);
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ planId: string; scheduledId: string }> },
) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const { planId, scheduledId } = await context.params;
    await requirePlanAccess(user.id, planId, { minRole: "editor" });
    const body = updateSchema.parse(await request.json());

    await updateScheduledTransaction(planId, scheduledId, {
      ...body,
      amountMilliunits:
        body.amountMilliunits !== undefined
          ? parseMilliunits(body.amountMilliunits)
          : undefined,
    });
    return jsonOk({ ok: true });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ planId: string; scheduledId: string }> },
) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const { planId, scheduledId } = await context.params;
    await requirePlanAccess(user.id, planId, { minRole: "editor" });
    await deleteScheduledTransaction(planId, scheduledId);
    return jsonOk({ ok: true });
  } catch (err) {
    return handleRouteError(err);
  }
}
