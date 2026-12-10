import { z } from "zod";
import { requirePlanAccess } from "@/lib/auth/plan-guard";
import { requireUser } from "@/lib/auth/session";
import { assertSameOrigin, handleRouteError, jsonOk } from "@/lib/http";
import {
  addPayeeRenamingRule,
  deletePayeeRenamingRule,
} from "@/server/services/payee.service";

const createRuleSchema = z.object({
  matchType: z.enum(["equals", "contains", "starts_with", "ends_with"]),
  matchValue: z.string().min(1).max(120),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ planId: string; payeeId: string }> },
) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const { planId, payeeId } = await context.params;
    await requirePlanAccess(user.id, planId, { minRole: "editor" });
    const body = createRuleSchema.parse(await request.json());
    const rule = await addPayeeRenamingRule(planId, payeeId, body);
    return jsonOk({ rule }, 201);
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ planId: string; payeeId: string }> },
) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const { planId } = await context.params;
    await requirePlanAccess(user.id, planId, { minRole: "editor" });
    const url = new URL(request.url);
    const ruleId = url.searchParams.get("ruleId");
    if (!ruleId) return jsonOk({ ok: false }, 400);
    await deletePayeeRenamingRule(planId, ruleId);
    return jsonOk({ ok: true });
  } catch (err) {
    return handleRouteError(err);
  }
}
