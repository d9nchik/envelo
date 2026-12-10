import { z } from "zod";
import { requirePlanAccess } from "@/lib/auth/plan-guard";
import { requireUser } from "@/lib/auth/session";
import { assertSameOrigin, handleRouteError, jsonOk } from "@/lib/http";
import { parseMilliunits } from "@/domain/milliunits";
import {
  deleteAccount,
  updateAccount,
} from "@/server/services/account.service";

const updateAccountSchema = z.object({
  name: z.string().min(1).max(80).optional(),
  note: z.string().max(500).optional(),
  starred: z.boolean().optional(),
  closed: z.boolean().optional(),
  workingBalanceMilliunits: z.string().optional(),
  interestRateBps: z.number().int().min(0).max(100000).nullable().optional(),
  minimumPaymentMilliunits: z.string().nullable().optional(),
  escrowMilliunits: z.string().nullable().optional(),
  pairedCategoryId: z.string().uuid().nullable().optional(),
  createPairedCategory: z
    .object({
      groupId: z.string().uuid(),
      name: z.string().min(1).max(80).optional(),
    })
    .nullable()
    .optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ planId: string; accountId: string }> },
) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const { planId, accountId } = await context.params;
    await requirePlanAccess(user.id, planId, { minRole: "editor" });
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
      interestRateBps: body.interestRateBps,
      minimumPaymentMilliunits:
        body.minimumPaymentMilliunits === undefined
          ? undefined
          : body.minimumPaymentMilliunits === null
            ? null
            : parseMilliunits(body.minimumPaymentMilliunits),
      escrowMilliunits:
        body.escrowMilliunits === undefined
          ? undefined
          : body.escrowMilliunits === null
            ? null
            : parseMilliunits(body.escrowMilliunits),
      pairedCategoryId: body.pairedCategoryId,
      createPairedCategory: body.createPairedCategory,
    });
    return jsonOk({ account });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ planId: string; accountId: string }> },
) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const { planId, accountId } = await context.params;
    await requirePlanAccess(user.id, planId, { minRole: "editor" });
    await deleteAccount(planId, accountId);
    return jsonOk({ ok: true });
  } catch (err) {
    return handleRouteError(err);
  }
}
