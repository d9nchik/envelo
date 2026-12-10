import { z } from "zod";
import { requirePlanAccess } from "@/lib/auth/plan-guard";
import { requireUser } from "@/lib/auth/session";
import { assertSameOrigin, handleRouteError, jsonOk } from "@/lib/http";
import {
  removePlanMember,
  revokePlanInvitation,
  updatePlanMemberRole,
} from "@/server/services/member.service";

const updateRoleSchema = z.object({
  role: z.enum(["owner", "editor", "viewer"]),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ planId: string; memberId: string }> },
) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const { planId, memberId } = await context.params;
    await requirePlanAccess(user.id, planId, { minRole: "owner" });
    const body = updateRoleSchema.parse(await request.json());

    await updatePlanMemberRole(planId, memberId, body.role);
    return jsonOk({ ok: true });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ planId: string; memberId: string }> },
) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const { planId, memberId } = await context.params;
    await requirePlanAccess(user.id, planId, { minRole: "owner" });

    const url = new URL(request.url);
    if (url.searchParams.get("type") === "invitation") {
      await revokePlanInvitation(planId, memberId);
    } else {
      await removePlanMember(planId, memberId);
    }
    return jsonOk({ ok: true });
  } catch (err) {
    return handleRouteError(err);
  }
}
