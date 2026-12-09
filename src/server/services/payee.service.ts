import { and, asc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import {
  payeeRenamingRules,
  payees,
  scheduledTransactions,
  subTransactions,
  transactions,
} from "@/db/schema";
import type { PayeeDetailDTO } from "@/lib/types";
import { HttpError } from "@/lib/http";

export async function listPayeesDetailed(
  planId: string,
): Promise<PayeeDetailDTO[]> {
  const [payeeRows, txRows, ruleRows] = await Promise.all([
    db
      .select()
      .from(payees)
      .where(eq(payees.planId, planId))
      .orderBy(asc(payees.isTransferPayee), asc(payees.name)),
    db
      .select({ payeeId: transactions.payeeId })
      .from(transactions)
      .where(eq(transactions.planId, planId)),
    db
      .select({
        id: payeeRenamingRules.id,
        payeeId: payeeRenamingRules.payeeId,
        matchType: payeeRenamingRules.matchType,
        matchValue: payeeRenamingRules.matchValue,
      })
      .from(payeeRenamingRules)
      .innerJoin(payees, eq(payeeRenamingRules.payeeId, payees.id))
      .where(eq(payees.planId, planId)),
  ]);

  const countByPayee = new Map<string, number>();
  for (const t of txRows) {
    if (t.payeeId) {
      countByPayee.set(t.payeeId, (countByPayee.get(t.payeeId) ?? 0) + 1);
    }
  }

  const rulesByPayee = new Map<string, PayeeDetailDTO["rules"]>();
  for (const r of ruleRows) {
    const arr = rulesByPayee.get(r.payeeId) ?? [];
    arr.push(r);
    rulesByPayee.set(r.payeeId, arr);
  }

  return payeeRows.map((p) => ({
    id: p.id,
    name: p.name,
    isTransferPayee: p.isTransferPayee,
    transferAccountId: p.transferAccountId,
    autoCategoryId: p.autoCategoryId,
    includeInList: p.includeInList,
    transactionCount: countByPayee.get(p.id) ?? 0,
    rules: rulesByPayee.get(p.id) ?? [],
  }));
}

export async function updatePayee(
  planId: string,
  payeeId: string,
  input: {
    name?: string;
    autoCategoryId?: string | null;
    includeInList?: boolean;
  },
): Promise<void> {
  const [existing] = await db
    .select()
    .from(payees)
    .where(and(eq(payees.id, payeeId), eq(payees.planId, planId)))
    .limit(1);
  if (!existing) throw new HttpError(404, "Payee not found");

  if (existing.isTransferPayee && input.name !== undefined) {
    throw new HttpError(
      400,
      "Transfer payee names are synced automatically with their account name",
    );
  }

  await db
    .update(payees)
    .set({
      ...(input.name !== undefined ? { name: input.name.trim() } : {}),
      ...(input.autoCategoryId !== undefined
        ? { autoCategoryId: input.autoCategoryId }
        : {}),
      ...(input.includeInList !== undefined
        ? { includeInList: input.includeInList }
        : {}),
    })
    .where(eq(payees.id, payeeId));
}

/**
 * Merges/combines multiple source payees into one target payee atomically (FR-075).
 */
export async function mergePayees(
  planId: string,
  params: {
    targetPayeeId: string;
    sourcePayeeIds: string[];
    newName?: string;
  },
): Promise<void> {
  const sourceIds = params.sourcePayeeIds.filter(
    (id) => id !== params.targetPayeeId,
  );
  if (sourceIds.length === 0) {
    throw new HttpError(400, "Select at least two payees to combine");
  }

  await db.transaction(async (tx) => {
    const [target] = await tx
      .select()
      .from(payees)
      .where(
        and(eq(payees.id, params.targetPayeeId), eq(payees.planId, planId)),
      )
      .limit(1);
    if (!target || target.isTransferPayee) {
      throw new HttpError(400, "Cannot combine transfer payees");
    }

    const sources = await tx
      .select()
      .from(payees)
      .where(and(eq(payees.planId, planId), inArray(payees.id, sourceIds)));

    if (sources.some((s) => s.isTransferPayee)) {
      throw new HttpError(400, "Cannot combine transfer payees");
    }

    if (params.newName?.trim()) {
      await tx
        .update(payees)
        .set({ name: params.newName.trim() })
        .where(eq(payees.id, target.id));
    }

    await tx
      .update(transactions)
      .set({ payeeId: target.id })
      .where(
        and(
          eq(transactions.planId, planId),
          inArray(transactions.payeeId, sourceIds),
        ),
      );
    await tx
      .update(subTransactions)
      .set({ payeeId: target.id })
      .where(
        and(
          eq(subTransactions.planId, planId),
          inArray(subTransactions.payeeId, sourceIds),
        ),
      );
    await tx
      .update(scheduledTransactions)
      .set({ payeeId: target.id })
      .where(
        and(
          eq(scheduledTransactions.planId, planId),
          inArray(scheduledTransactions.payeeId, sourceIds),
        ),
      );
    await tx
      .update(payeeRenamingRules)
      .set({ payeeId: target.id })
      .where(inArray(payeeRenamingRules.payeeId, sourceIds));

    await tx
      .delete(payees)
      .where(and(eq(payees.planId, planId), inArray(payees.id, sourceIds)));
  });
}

export async function deletePayee(
  planId: string,
  payeeId: string,
): Promise<void> {
  const [existing] = await db
    .select()
    .from(payees)
    .where(and(eq(payees.id, payeeId), eq(payees.planId, planId)))
    .limit(1);
  if (!existing) throw new HttpError(404, "Payee not found");
  if (existing.isTransferPayee) {
    throw new HttpError(400, "Cannot delete a transfer payee");
  }

  const used = await db
    .select({ id: transactions.id })
    .from(transactions)
    .where(eq(transactions.payeeId, payeeId))
    .limit(1);
  if (used.length > 0) {
    throw new HttpError(
      409,
      "Payee is used by existing transactions; rename or combine it instead.",
    );
  }

  await db.delete(payees).where(eq(payees.id, payeeId));
}

export async function addPayeeRenamingRule(
  planId: string,
  payeeId: string,
  input: {
    matchType: "equals" | "contains" | "starts_with" | "ends_with";
    matchValue: string;
  },
) {
  const [payee] = await db
    .select({ id: payees.id })
    .from(payees)
    .where(and(eq(payees.id, payeeId), eq(payees.planId, planId)))
    .limit(1);
  if (!payee) throw new HttpError(404, "Payee not found");

  const [created] = await db
    .insert(payeeRenamingRules)
    .values({
      payeeId,
      matchType: input.matchType,
      matchValue: input.matchValue.trim(),
    })
    .returning();
  return created;
}

export async function deletePayeeRenamingRule(
  planId: string,
  ruleId: string,
): Promise<void> {
  const rows = await db
    .select({ id: payeeRenamingRules.id })
    .from(payeeRenamingRules)
    .innerJoin(payees, eq(payeeRenamingRules.payeeId, payees.id))
    .where(
      and(eq(payeeRenamingRules.id, ruleId), eq(payees.planId, planId)),
    )
    .limit(1);
  if (rows.length === 0) throw new HttpError(404, "Rule not found");
  await db
    .delete(payeeRenamingRules)
    .where(eq(payeeRenamingRules.id, ruleId));
}
