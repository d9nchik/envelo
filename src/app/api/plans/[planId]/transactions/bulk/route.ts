import { z } from "zod";
import { requirePlanAccess } from "@/lib/auth/plan-guard";
import { requireUser } from "@/lib/auth/session";
import { assertSameOrigin, handleRouteError, jsonOk } from "@/lib/http";
import { parseMilliunits } from "@/domain/milliunits";
import { bulkActionTransactions } from "@/server/services/transaction.service";

const flagEnum = z.enum(["red", "orange", "yellow", "green", "blue", "purple"]);

const restoreItemSchema = z.object({
  accountId: z.string().uuid(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  payeeId: z.string().uuid().nullable().optional(),
  payeeName: z.string().max(150).nullable().optional(),
  categoryId: z.string().uuid().nullable().optional(),
  memo: z.string().max(500).optional(),
  amountMilliunits: z.string(),
  cleared: z.enum(["uncleared", "cleared", "reconciled"]).optional(),
  peerCleared: z.enum(["uncleared", "cleared", "reconciled"]).optional(),
  approved: z.boolean().optional(),
  flagColor: flagEnum.nullable().optional(),
  isSplit: z.boolean().optional(),
  subTransactions: z
    .array(
      z.object({
        categoryId: z.string().uuid().nullable().optional(),
        payeeId: z.string().uuid().nullable().optional(),
        payeeName: z.string().max(150).nullable().optional(),
        memo: z.string().max(500).optional(),
        amountMilliunits: z.string(),
        peerCleared: z.enum(["uncleared", "cleared", "reconciled"]).optional(),
      }),
    )
    .optional(),
});

const bulkSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("approve"), transactionIds: z.array(z.string().uuid()) }),
  z.object({ action: z.literal("approve_all"), accountId: z.string().uuid().optional() }),
  z.object({ action: z.literal("reject"), transactionIds: z.array(z.string().uuid()) }),
  z.object({
    action: z.literal("categorize"),
    transactionIds: z.array(z.string().uuid()),
    categoryId: z.string().uuid().nullable(),
  }),
  z.object({
    action: z.literal("move_account"),
    transactionIds: z.array(z.string().uuid()),
    targetAccountId: z.string().uuid(),
  }),
  z.object({ action: z.literal("toggle_cleared"), transactionIds: z.array(z.string().uuid()) }),
  z.object({
    action: z.literal("set_flag"),
    transactionIds: z.array(z.string().uuid()),
    flagColor: flagEnum.nullable(),
  }),
  z.object({
    action: z.literal("bulk_memo"),
    transactionIds: z.array(z.string().uuid()),
    mode: z.enum(["replace", "append", "prepend"]),
    text: z.string().max(500),
  }),
  z.object({ action: z.literal("duplicate"), transactionIds: z.array(z.string().uuid()) }),
  z.object({ action: z.literal("match"), transactionIds: z.array(z.string().uuid()) }),
  z.object({ action: z.literal("unmatch"), transactionIds: z.array(z.string().uuid()) }),
  z.object({
    action: z.literal("delete"),
    transactionIds: z.array(z.string().uuid()),
    confirmReconciledEdit: z.boolean().optional(),
  }),
  z.object({
    action: z.literal("restore"),
    items: z.array(restoreItemSchema),
  }),
  z.object({
    action: z.literal("restore_fields"),
    items: z.array(
      z.object({
        id: z.string().uuid(),
        accountId: z.string().uuid().optional(),
        categoryId: z.string().uuid().nullable().optional(),
        cleared: z.enum(["uncleared", "cleared", "reconciled"]).optional(),
        approved: z.boolean().optional(),
        flagColor: flagEnum.nullable().optional(),
        memo: z.string().max(500).optional(),
        matchedTransactionId: z.string().uuid().nullable().optional(),
      }),
    ),
  }),
]);

export async function POST(
  request: Request,
  context: { params: Promise<{ planId: string }> },
) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const { planId } = await context.params;
    await requirePlanAccess(user.id, planId, { minRole: "editor" });
    const body = bulkSchema.parse(await request.json());

    if (body.action === "restore") {
      const result = await bulkActionTransactions(planId, {
        action: "restore",
        items: body.items.map((item) => ({
          ...item,
          amountMilliunits: parseMilliunits(item.amountMilliunits),
          subTransactions: item.subTransactions?.map((s) => ({
            ...s,
            amountMilliunits: parseMilliunits(s.amountMilliunits),
          })),
        })),
      });
      return jsonOk(result);
    }

    const result = await bulkActionTransactions(planId, body);
    return jsonOk(result);
  } catch (err) {
    return handleRouteError(err);
  }
}
