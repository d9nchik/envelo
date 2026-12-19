import { z } from "zod";
import { parseMilliunits } from "@/domain/milliunits";
import { requireApiTokenUser } from "@/lib/auth/api-token";
import { requirePlanAccess } from "@/lib/auth/plan-guard";
import { handleRouteError, jsonOk } from "@/lib/http";
import { ingestApiTransaction } from "@/server/services/import.service";
import { listTransactions } from "@/server/services/transaction.service";
import { notifyPlanNewTransaction } from "@/server/services/notification.service";

const createV1TransactionSchema = z.object({
  accountId: z.string().uuid(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD"),
  payeeName: z.string().max(120).nullable().optional(),
  payeeId: z.string().uuid().nullable().optional(),
  categoryId: z.string().uuid().nullable().optional(),
  memo: z.string().max(500).optional(),
  amountMilliunits: z.union([z.string(), z.number().int()]),
  cleared: z.enum(["uncleared", "cleared", "reconciled"]).optional(),
  approved: z.boolean().optional(),
  flagColor: z
    .enum(["red", "orange", "yellow", "green", "blue", "purple"])
    .nullable()
    .optional(),
  importId: z.string().max(120).optional(),
});

export async function GET(
  request: Request,
  context: { params: Promise<{ planId: string }> },
) {
  try {
    const { user } = await requireApiTokenUser(request);
    const { planId } = await context.params;
    await requirePlanAccess(user.id, planId);

    const url = new URL(request.url);
    const data = await listTransactions(planId, {
      accountId: url.searchParams.get("accountId") ?? undefined,
      startDate: url.searchParams.get("sinceDate") ?? url.searchParams.get("startDate") ?? undefined,
      endDate: url.searchParams.get("endDate") ?? undefined,
      search: url.searchParams.get("search") ?? undefined,
    });
    return jsonOk({ data });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ planId: string }> },
) {
  try {
    const { user } = await requireApiTokenUser(request);
    const { planId } = await context.params;
    await requirePlanAccess(user.id, planId, { minRole: "editor" });

    const body = createV1TransactionSchema.parse(await request.json());

    const result = await ingestApiTransaction(planId, {
      accountId: body.accountId,
      date: body.date,
      payeeId: body.payeeId ?? null,
      payeeName: body.payeeName ?? null,
      categoryId: body.categoryId ?? null,
      memo: body.memo ?? "",
      amountMilliunits: parseMilliunits(String(body.amountMilliunits)),
      cleared: body.cleared,
      approved: body.approved,
      flagColor: body.flagColor ?? null,
      importId: body.importId,
    });

    if (result.duplicate) {
      return jsonOk(
        { data: { id: result.id, duplicate: true, matched: false } },
        200,
      );
    }

    void notifyPlanNewTransaction({
      planId,
      actorUserId: user.id,
      actorDisplayName: user.displayName,
      source: "api_v1",
      needsReview: result.needsReview,
    }).catch((err) => {
      console.error("[envelo:notifications] API v1 push failed:", err);
    });

    return jsonOk(
      { data: { id: result.id, duplicate: false, matched: result.matched } },
      result.matched ? 200 : 201,
    );
  } catch (err) {
    return handleRouteError(err);
  }
}
