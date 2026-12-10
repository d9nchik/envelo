import { z } from "zod";
import { requirePlanAccess } from "@/lib/auth/plan-guard";
import { requireUser } from "@/lib/auth/session";
import { assertSameOrigin, handleRouteError, jsonOk } from "@/lib/http";
import { parseMilliunits } from "@/domain/milliunits";
import {
  createScheduledTransaction,
  listScheduledTransactions,
  postDueScheduledTransactions,
} from "@/server/services/scheduled.service";

const createScheduledSchema = z.object({
  accountId: z.string().uuid(),
  nextOccurrenceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  frequency: z.enum([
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
  ]),
  payeeId: z.string().uuid().nullable().optional(),
  payeeName: z.string().max(120).nullable().optional(),
  categoryId: z.string().uuid().nullable().optional(),
  memo: z.string().max(500).optional(),
  amountMilliunits: z.string(),
  flagColor: z
    .enum(["red", "orange", "yellow", "green", "blue", "purple"])
    .nullable()
    .optional(),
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
    const body = createScheduledSchema.parse(await request.json());

    const created = await createScheduledTransaction(planId, {
      ...body,
      amountMilliunits: parseMilliunits(body.amountMilliunits),
    });
    return jsonOk(created, 201);
  } catch (err) {
    return handleRouteError(err);
  }
}
