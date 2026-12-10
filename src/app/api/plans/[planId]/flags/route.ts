import { z } from "zod";
import { requirePlanAccess } from "@/lib/auth/plan-guard";
import { requireUser } from "@/lib/auth/session";
import { assertSameOrigin, handleRouteError, jsonOk } from "@/lib/http";
import { getFlagLabels, updateFlagLabels } from "@/server/services/plan.service";

const flagsSchema = z.object({
  labels: z.object({
    red: z.string().max(40).optional(),
    orange: z.string().max(40).optional(),
    yellow: z.string().max(40).optional(),
    green: z.string().max(40).optional(),
    blue: z.string().max(40).optional(),
    purple: z.string().max(40).optional(),
  }),
});

export async function GET(
  _request: Request,
  context: { params: Promise<{ planId: string }> },
) {
  try {
    const user = await requireUser();
    const { planId } = await context.params;
    await requirePlanAccess(user.id, planId);
    const labels = await getFlagLabels(planId);
    return jsonOk({ labels });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function PUT(
  request: Request,
  context: { params: Promise<{ planId: string }> },
) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const { planId } = await context.params;
    await requirePlanAccess(user.id, planId, { minRole: "editor" });
    const body = flagsSchema.parse(await request.json());
    const labels = await updateFlagLabels(planId, body.labels);
    return jsonOk({ labels });
  } catch (err) {
    return handleRouteError(err);
  }
}
