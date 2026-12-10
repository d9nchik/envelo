import { z } from "zod";
import { requirePlanAccess } from "@/lib/auth/plan-guard";
import { requireUser } from "@/lib/auth/session";
import { assertSameOrigin, handleRouteError, jsonOk } from "@/lib/http";
import { listPayeeOptions } from "@/server/services/transaction.service";
import {
  listPayeesDetailed,
  mergePayees,
} from "@/server/services/payee.service";

const mergeSchema = z.object({
  action: z.literal("merge"),
  targetPayeeId: z.string().uuid(),
  sourcePayeeIds: z.array(z.string().uuid()).min(1),
  newName: z.string().min(1).max(120).optional(),
});

export async function GET(
  request: Request,
  context: { params: Promise<{ planId: string }> },
) {
  try {
    const user = await requireUser();
    const { planId } = await context.params;
    await requirePlanAccess(user.id, planId);
    const url = new URL(request.url);
    if (url.searchParams.get("detailed") === "true") {
      const payees = await listPayeesDetailed(planId);
      return jsonOk({ payees });
    }
    const payees = await listPayeeOptions(planId);
    return jsonOk({ payees });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ planId: string }> },
) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const { planId } = await context.params;
    await requirePlanAccess(user.id, planId, { minRole: "editor" });
    const body = mergeSchema.parse(await request.json());
    await mergePayees(planId, body);
    const payees = await listPayeesDetailed(planId);
    return jsonOk({ payees });
  } catch (err) {
    return handleRouteError(err);
  }
}
