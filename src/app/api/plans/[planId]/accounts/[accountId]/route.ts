import { z } from "zod";
import { requirePlanAccess } from "@/lib/auth/plan-guard";
import { requireUser } from "@/lib/auth/session";
import { assertSameOrigin, handleRouteError, jsonOk } from "@/lib/http";
import { parseMilliunits } from "@/domain/milliunits";
import { updateAccount } from "@/server/services/account.service";

const updateAccountSchema = z.object({
  name: z.string().min(1).max(80).optional(),
  note: z.string().max(500).optional(),
  starred: z.boolean().optional(),
  closed: z.boolean().optional(),
  workingBalanceMilliunits: z.string().optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ planId: string; accountId: string }> },
) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const { planId, accountId } = await context.params;
    await requirePlanAccess(user.id, planId);
    const body = updateAccountSchema.parse(await request.json());

    const account = await updateAccount(planId, accountId, {
      name: body.name,
      note: body.note,
      starred: body.starred,
      closed: body.closed,
      workingBalanceMilliunits:
        body.workingBalanceMilliunits !== undefined
          ? parseMilliunits(body.workingBalanceMilliunits)
          : undefined,
    });
    return jsonOk({ account });
  } catch (err) {
    return handleRouteError(err);
  }
}
