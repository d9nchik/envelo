import { z } from "zod";
import { requirePlanAccess } from "@/lib/auth/plan-guard";
import { requireUser } from "@/lib/auth/session";
import { assertSameOrigin, handleRouteError, jsonOk } from "@/lib/http";
import { parseMilliunits } from "@/domain/milliunits";
import {
  createTransaction,
  listTransactions,
  type ListTransactionsFilter,
} from "@/server/services/transaction.service";
import { notifyPlanNewTransaction } from "@/server/services/notification.service";

const subTxSchema = z.object({
  categoryId: z.string().uuid().nullable().optional(),
  payeeId: z.string().uuid().nullable().optional(),
  payeeName: z.string().max(120).nullable().optional(),
  memo: z.string().max(300).optional(),
  amountMilliunits: z.string(),
  peerCleared: z.enum(["uncleared", "cleared", "reconciled"]).optional(),
});

const createTxSchema = z.object({
  accountId: z.string().uuid(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD"),
  payeeId: z.string().uuid().nullable().optional(),
  payeeName: z.string().max(120).nullable().optional(),
  categoryId: z.string().uuid().nullable().optional(),
  memo: z.string().max(500).optional(),
  amountMilliunits: z.string(),
  cleared: z.enum(["uncleared", "cleared", "reconciled"]).optional(),
  peerCleared: z.enum(["uncleared", "cleared", "reconciled"]).optional(),
  approved: z.boolean().optional(),
  flagColor: z
    .enum(["red", "orange", "yellow", "green", "blue", "purple"])
    .nullable()
    .optional(),
  isSplit: z.boolean().optional(),
  subTransactions: z.array(subTxSchema).optional(),
  clientMutationId: z.string().uuid().nullable().optional(),
  rejectClosedAccount: z.boolean().optional(),
  expectedTransferAccountId: z.string().uuid().nullable().optional(),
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
    const filter: ListTransactionsFilter = {
      accountId: url.searchParams.get("accountId") ?? undefined,
      startDate: url.searchParams.get("startDate") ?? undefined,
      endDate: url.searchParams.get("endDate") ?? undefined,
      showReconciled: url.searchParams.get("showReconciled") !== "false",
      search: url.searchParams.get("search") ?? undefined,
      sortBy: (url.searchParams.get("sortBy") as ListTransactionsFilter["sortBy"]) ?? "date",
      sortDir: (url.searchParams.get("sortDir") as "asc" | "desc") ?? "desc",
    };

    const result = await listTransactions(planId, filter);
    return jsonOk(result);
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
    const body = createTxSchema.parse(await request.json());

    const created = await createTransaction(planId, {
      ...body,
      amountMilliunits: parseMilliunits(body.amountMilliunits),
      subTransactions: body.subTransactions?.map((s) => ({
        ...s,
        amountMilliunits: parseMilliunits(s.amountMilliunits),
      })),
    });

    if (!created.deduplicated) {
      const approved = body.approved ?? true;
      void notifyPlanNewTransaction({
        planId,
        actorUserId: user.id,
        actorDisplayName: user.displayName,
        source: "shared_ui",
        needsReview: !approved || (!body.isSplit && !body.categoryId),
      }).catch((err) => {
        console.error("[envelo:notifications] Shared plan push failed:", err);
      });
    }

    return jsonOk(created, created.deduplicated ? 200 : 201);
  } catch (err) {
    return handleRouteError(err);
  }
}
