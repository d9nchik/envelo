import { z } from "zod";
import { requirePlanAccess } from "@/lib/auth/plan-guard";
import { requireUser } from "@/lib/auth/session";
import { assertSameOrigin, handleRouteError, jsonOk } from "@/lib/http";
import {
  invitePlanMember,
  listPlanMembersAndInvites,
} from "@/server/services/member.service";

const inviteSchema = z.object({
  email: z.string().email("Please enter a valid email address"),
  role: z.enum(["owner", "editor", "viewer"]).default("editor"),
});

export async function GET(
  _request: Request,
  context: { params: Promise<{ planId: string }> },
) {
  try {
    const user = await requireUser();
    const { planId } = await context.params;
    const { role } = await requirePlanAccess(user.id, planId);
    const data = await listPlanMembersAndInvites(planId);
    return jsonOk({ ...data, currentUserRole: role });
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
    await requirePlanAccess(user.id, planId, { minRole: "owner" });
    const body = inviteSchema.parse(await request.json());

    const result = await invitePlanMember(planId, user.id, body);
    const data = await listPlanMembersAndInvites(planId);
    return jsonOk({ result, ...data }, 201);
  } catch (err) {
    return handleRouteError(err);
  }
}
