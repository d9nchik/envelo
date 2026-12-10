import { z } from "zod";
import { requirePlanAccess } from "@/lib/auth/plan-guard";
import { requireUser } from "@/lib/auth/session";
import { assertSameOrigin, handleRouteError, jsonOk } from "@/lib/http";
import { parseMilliunits } from "@/domain/milliunits";
import {
  deleteTransaction,
  updateTransaction,
} from "@/server/services/transaction.service";

const subTxSchema = z.object({
  categoryId: z.string().uuid().nullable().optional(),
  payeeId: z.string().uuid().nullable().optional(),
  payeeName: z.string().max(120).nullable().optional(),
  memo: z.string().max(300).optional(),
  amountMilliunits: z.string(),
});

const updateTxSchema = z.object({
  accountId: z.string().uuid(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  payeeId: z.string().uuid().nullable().optional(),
  payeeName: z.string().max(120).nullable().optional(),
  categoryId: z.string().uuid().nullable().optional(),
  memo: z.string().max(500).optional(),
  amountMilliunits: z.string(),
  cleared: z.enum(["uncleared", "cleared", "reconciled"]).optional(),
  approved: z.boolean().optional(),
  flagColor: z
    .enum(["red", "orange", "yellow", "green", "blue", "purple"])
    .nullable()
    .optional(),
  isSplit: z.boolean().optional(),
  subTransactions: z.array(subTxSchema).optional(),
  confirmReconciledEdit: z.boolean().optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ planId: string; txId: string }> },
) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const { planId, txId } = await context.params;
    await requirePlanAccess(user.id, planId, { minRole: "editor" });
    const body = updateTxSchema.parse(await request.json());

    const res = await updateTransaction(planId, txId, {
      ...body,
      amountMilliunits: parseMilliunits(body.amountMilliunits),
      subTransactions: body.subTransactions?.map((s) => ({
        ...s,
        amountMilliunits: parseMilliunits(s.amountMilliunits),
      })),
    });
    return jsonOk(res);
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ planId: string; txId: string }> },
) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const { planId, txId } = await context.params;
    await requirePlanAccess(user.id, planId, { minRole: "editor" });
    const url = new URL(request.url);
    const confirm = url.searchParams.get("confirmReconciledEdit") === "true";
    const { deletedPeer } = await deleteTransaction(planId, txId, confirm);
    return jsonOk({ ok: true, deletedPeer });
  } catch (err) {
    return handleRouteError(err);
  }
}
