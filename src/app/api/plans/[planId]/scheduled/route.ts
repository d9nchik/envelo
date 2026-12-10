import { z } from "zod";
import { requirePlanAccess } from "@/lib/auth/plan-guard";
import { requireUser } from "@/lib/auth/session";
import { assertSameOrigin, handleRouteError, jsonOk } from "@/lib/http";
import { parseMilliunits } from "@/domain/milliunits";
import {
  createScheduledTransaction,
  listScheduledTransactions,
  makeTransactionsRepeating,
  postDueScheduledTransactions,
} from "@/server/services/scheduled.service";

const freqEnum = z.enum([
  "never",
  "daily",
  "weekly",
  "every_other_week",
  "twice_a_month",
  "every_4_weeks",
  "monthly",
  "every_other_month",
  "every_3_months",
  "every_4_months",
  "twice_a_year",
  "yearly",
  "every_other_year",
]);

const subTxSchema = z.object({
  categoryId: z.string().uuid().nullable().optional(),
  payeeId: z.string().uuid().nullable().optional(),
  memo: z.string().max(500).optional(),
  amountMilliunits: z.string(),
});

const createScheduledSchema = z.object({
  accountId: z.string().uuid(),
  nextOccurrenceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  frequency: freqEnum,
  payeeId: z.string().uuid().nullable().optional(),
  payeeName: z.string().max(120).nullable().optional(),
  categoryId: z.string().uuid().nullable().optional(),
  memo: z.string().max(500).optional(),
  amountMilliunits: z.string(),
  flagColor: z
    .enum(["red", "orange", "yellow", "green", "blue", "purple"])
    .nullable()
    .optional(),
  isSplit: z.boolean().optional(),
  subTransactions: z.array(subTxSchema).optional(),
});

const bulkMakeRepeatingSchema = z.object({
  action: z.literal("make_repeating"),
  transactionIds: z.array(z.string().uuid()).min(1),
  frequency: freqEnum,
});

export async function GET(
  request: Request,
  context: { params: Promise<{ planId: string }> },
) {
  try {
    const user = await requireUser();
    const { planId } = await context.params;
    const { role } = await requirePlanAccess(user.id, planId);
    const url = new URL(request.url);
    const accountId = url.searchParams.get("accountId") ?? undefined;
    const autoPost = url.searchParams.get("autoPost") === "true";

    let autoPostedCount = 0;
    if (autoPost && role !== "viewer") {
      autoPostedCount = await postDueScheduledTransactions(planId);
    }

    const scheduled = await listScheduledTransactions(planId, accountId);
    return jsonOk({ scheduled, autoPostedCount });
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
    const raw = await request.json();

    if (raw && typeof raw === "object" && raw.action === "make_repeating") {
      const parsed = bulkMakeRepeatingSchema.parse(raw);
      const res = await makeTransactionsRepeating(
        planId,
        parsed.transactionIds,
        parsed.frequency,
      );
      return jsonOk(res, 201);
    }

    const body = createScheduledSchema.parse(raw);
    const created = await createScheduledTransaction(planId, {
      ...body,
      amountMilliunits: parseMilliunits(body.amountMilliunits),
      subTransactions: body.subTransactions?.map((s) => ({
        ...s,
        amountMilliunits: parseMilliunits(s.amountMilliunits),
      })),
    });
    return jsonOk(created, 201);
  } catch (err) {
    return handleRouteError(err);
  }
}
