import { z } from "zod";
import { requirePlanAccess } from "@/lib/auth/plan-guard";
import { requireUser } from "@/lib/auth/session";
import { assertSameOrigin, handleRouteError, jsonOk } from "@/lib/http";
import { parseMilliunits } from "@/domain/milliunits";
import {
  deletePlan,
  toPlanDTO,
  updatePlanSettings,
} from "@/server/services/plan.service";

const updatePlanSchema = z.object({
  name: z.string().min(1).max(80).optional(),
  currencyCode: z.string().min(3).max(3).optional(),
  currencyPlacement: z.enum(["before", "after", "hidden"]).optional(),
  numberFormat: z
    .enum([
      "comma_dot",
      "dot_comma",
      "space_dot",
      "apostrophe_dot",
      "space_dash",
      "space_comma",
      "comma_slash",
      "indian_comma_dot",
    ])
    .optional(),
  dateFormat: z
    .enum([
      "YYYY/MM/DD",
      "YYYY-MM-DD",
      "DD-MM-YYYY",
      "DD/MM/YYYY",
      "DD.MM.YYYY",
      "MM/DD/YYYY",
      "YYYY.MM.DD",
    ])
    .optional(),
  expectedMonthlyIncomeMilliunits: z.string().optional(),
});

export async function GET(
  _request: Request,
  context: { params: Promise<{ planId: string }> },
) {
  try {
    const user = await requireUser();
    const { planId } = await context.params;
    const { plan } = await requirePlanAccess(user.id, planId);
    return jsonOk({ plan: toPlanDTO(plan) });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ planId: string }> },
) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const { planId } = await context.params;
    await requirePlanAccess(user.id, planId, { minRole: "editor" });
    const body = updatePlanSchema.parse(await request.json());

    const updated = await updatePlanSettings(planId, {
      ...body,
      expectedMonthlyIncomeMilliunits:
        body.expectedMonthlyIncomeMilliunits !== undefined
          ? parseMilliunits(body.expectedMonthlyIncomeMilliunits)
          : undefined,
    });
    return jsonOk({ plan: updated });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ planId: string }> },
) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const { planId } = await context.params;
    await requirePlanAccess(user.id, planId, { minRole: "owner" });
    await deletePlan(planId, user.id);
    return jsonOk({ ok: true });
  } catch (err) {
    return handleRouteError(err);
  }
}
