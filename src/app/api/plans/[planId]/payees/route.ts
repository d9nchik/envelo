import { z } from "zod";
import { requirePlanAccess } from "@/lib/auth/plan-guard";
import { requireUser } from "@/lib/auth/session";
import { assertSameOrigin, handleRouteError, jsonOk } from "@/lib/http";
import { listPayeeOptions } from "@/server/services/transaction.service";
import {
  listPayeesDetailed,
  mergePayees,
  restorePayee,
  unmergePayees,
} from "@/server/services/payee.service";

const payeeRecordSnapshotSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1).max(120),
  autoCategoryId: z.string().uuid().nullable(),
  autoCategorizeMode: z.enum(["history", "fixed", "disabled"]),
  includeInList: z.boolean(),
});

const payeeActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("merge"),
    targetPayeeId: z.string().uuid(),
    sourcePayeeIds: z.array(z.string().uuid()).min(1),
    newName: z.string().min(1).max(120).optional(),
  }),
  z.object({
    action: z.literal("restore"),
    snapshot: z.object({
      payee: payeeRecordSnapshotSchema,
      rules: z.array(
        z.object({
          id: z.string().uuid(),
          matchType: z.enum(["equals", "contains", "starts_with", "ends_with"]),
          matchValue: z.string(),
        }),
      ),
      transactionIds: z.array(z.string().uuid()),
      subTransactionIds: z.array(z.string().uuid()),
      scheduledTransactionIds: z.array(z.string().uuid()),
      scheduledSubTransactionIds: z.array(z.string().uuid()),
    }),
  }),
  z.object({
    action: z.literal("unmerge"),
    snapshot: z.object({
      targetPayeeId: z.string().uuid(),
      previousTargetName: z.string().min(1).max(120),
      newTargetName: z.string().min(1).max(120),
      sources: z.array(
        z.object({
          payee: payeeRecordSnapshotSchema,
          ruleIds: z.array(z.string().uuid()),
          transactionIds: z.array(z.string().uuid()),
          subTransactionIds: z.array(z.string().uuid()),
          scheduledTransactionIds: z.array(z.string().uuid()),
          scheduledSubTransactionIds: z.array(z.string().uuid()),
        }),
      ),
    }),
  }),
]);

export async function GET(
  request: Request,
  context: { params: Promise<{ planId: string }> },
) {
  try {
    const user = await requireUser();
    const { planId } = await context.params;
    await requirePlanAccess(user.id, planId);
    const url = new URL(request.url);
    if (url.searchParams.get("detailed") === "true") {
      const payees = await listPayeesDetailed(planId);
      return jsonOk({ payees });
    }
    const payees = await listPayeeOptions(planId);
    return jsonOk({ payees });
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
    const body = payeeActionSchema.parse(await request.json());
    if (body.action === "merge") {
      const snapshot = await mergePayees(planId, body);
      const payees = await listPayeesDetailed(planId);
      return jsonOk({ payees, snapshot });
    }
    if (body.action === "restore") {
      await restorePayee(planId, body.snapshot);
      const payees = await listPayeesDetailed(planId);
      return jsonOk({ payees });
    }
    await unmergePayees(planId, body.snapshot);
    const payees = await listPayeesDetailed(planId);
    return jsonOk({ payees });
  } catch (err) {
    return handleRouteError(err);
  }
}
