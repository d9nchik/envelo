import { z } from "zod";
import { requirePlanAccess } from "@/lib/auth/plan-guard";
import { requireUser } from "@/lib/auth/session";
import { assertSameOrigin, handleRouteError, jsonOk } from "@/lib/http";
import { bulkActionTransactions } from "@/server/services/transaction.service";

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
    flagColor: z
      .enum(["red", "orange", "yellow", "green", "blue", "purple"])
      .nullable(),
  }),
  z.object({ action: z.literal("duplicate"), transactionIds: z.array(z.string().uuid()) }),
  z.object({ action: z.literal("match"), transactionIds: z.array(z.string().uuid()) }),
  z.object({ action: z.literal("unmatch"), transactionIds: z.array(z.string().uuid()) }),
  z.object({
    action: z.literal("delete"),
    transactionIds: z.array(z.string().uuid()),
    confirmReconciledEdit: z.boolean().optional(),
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
    const result = await bulkActionTransactions(planId, body);
    return jsonOk(result);
  } catch (err) {
    return handleRouteError(err);
  }
}
