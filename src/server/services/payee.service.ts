import { and, asc, desc, eq, inArray, isNotNull } from "drizzle-orm";
import { db } from "@/db";
import {
  categories,
  payeeRenamingRules,
  payees,
  scheduledTransactions,
  subTransactions,
  transactions,
} from "@/db/schema";
import type { PayeeAutoCategorizeMode, PayeeDetailDTO } from "@/lib/types";
import { HttpError } from "@/lib/http";

export interface PayeeInferredCategory {
  categoryId: string;
  categoryName: string;
}

/**
 * Computes inferred default category per payee from the last 3 categorized transactions:
 * if ≥ 2 of the last 3 share a category, uses that consensus category; otherwise falls
 * back to the most recent categorized transaction's category (FR-105).
 */
export async function computePayeeInferredCategories(
  planId: string,
): Promise<Map<string, PayeeInferredCategory>> {
  const [txRows, catRows] = await Promise.all([
    db
      .select({
        payeeId: transactions.payeeId,
        categoryId: transactions.categoryId,
        date: transactions.date,
        createdAt: transactions.createdAt,
      })
      .from(transactions)
      .where(
        and(
          eq(transactions.planId, planId),
          isNotNull(transactions.payeeId),
          isNotNull(transactions.categoryId),
        ),
      )
      .orderBy(desc(transactions.date), desc(transactions.createdAt)),
    db
      .select({
        id: categories.id,
        name: categories.name,
        hidden: categories.hidden,
        isCreditCardPayment: categories.isCreditCardPayment,
      })
      .from(categories)
      .where(eq(categories.planId, planId)),
  ]);

  const validCats = new Map(
    catRows
      .filter((c) => !c.isCreditCardPayment)
      .map((c) => [c.id, c]),
  );

  const recentByPayee = new Map<string, string[]>();
  for (const row of txRows) {
    if (!row.payeeId || !row.categoryId) continue;
    if (!validCats.has(row.categoryId)) continue;
    const list = recentByPayee.get(row.payeeId) ?? [];
    if (list.length < 3) {
      list.push(row.categoryId);
      recentByPayee.set(row.payeeId, list);
    }
  }

  const inferred = new Map<string, PayeeInferredCategory>();
  for (const [payeeId, catIds] of recentByPayee.entries()) {
    if (catIds.length === 0) continue;
    let chosenId = catIds[0]!;
    if (catIds.length >= 2) {
      const counts = new Map<string, number>();
      for (const cid of catIds) {
        counts.set(cid, (counts.get(cid) ?? 0) + 1);
      }
      for (const [cid, cnt] of counts.entries()) {
        if (cnt >= 2) {
          chosenId = cid;
          break;
        }
      }
    }
    const cat = validCats.get(chosenId);
    if (cat) {
      inferred.set(payeeId, { categoryId: cat.id, categoryName: cat.name });
    }
  }
  return inferred;
}

export function resolveEffectiveAutoCategoryId(
  mode: PayeeAutoCategorizeMode,
  fixedAutoCategoryId: string | null,
  inferredCategoryId: string | null,
): string | null {
  if (mode === "disabled") return null;
  if (mode === "fixed") return fixedAutoCategoryId;
  return inferredCategoryId;
}

export async function listPayeesDetailed(
  planId: string,
): Promise<PayeeDetailDTO[]> {
  const [payeeRows, txRows, ruleRows, inferredMap] = await Promise.all([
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
    computePayeeInferredCategories(planId),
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

  return payeeRows.map((p) => {
    const mode: PayeeAutoCategorizeMode = p.autoCategorizeMode ?? "history";
    const inf = inferredMap.get(p.id) ?? null;
    const effectiveAutoCategoryId = resolveEffectiveAutoCategoryId(
      mode,
      p.autoCategoryId,
      inf?.categoryId ?? null,
    );
    return {
      id: p.id,
      name: p.name,
      isTransferPayee: p.isTransferPayee,
      transferAccountId: p.transferAccountId,
      autoCategoryId: p.autoCategoryId,
      autoCategorizeMode: mode,
      inferredCategoryId: inf?.categoryId ?? null,
      inferredCategoryName: inf?.categoryName ?? null,
      effectiveAutoCategoryId,
      includeInList: p.includeInList,
      transactionCount: countByPayee.get(p.id) ?? 0,
      rules: rulesByPayee.get(p.id) ?? [],
    };
  });
}

export async function updatePayee(
  planId: string,
  payeeId: string,
  input: {
    name?: string;
    autoCategoryId?: string | null;
    autoCategorizeMode?: PayeeAutoCategorizeMode;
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

  // If caller updates autoCategoryId without specifying mode, infer fixed/history for backwards compatibility
  let nextMode = input.autoCategorizeMode;
  if (nextMode === undefined && input.autoCategoryId !== undefined) {
    nextMode = input.autoCategoryId ? "fixed" : existing.autoCategorizeMode;
  }

  await db
    .update(payees)
    .set({
      ...(input.name !== undefined ? { name: input.name.trim() } : {}),
      ...(input.autoCategoryId !== undefined
        ? { autoCategoryId: input.autoCategoryId }
        : {}),
      ...(nextMode !== undefined ? { autoCategorizeMode: nextMode } : {}),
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

/**
 * Deletes a non-transfer payee even if referenced by existing transactions (FR-106):
 * clears `payeeId` to `null` on transactions, sub-transactions, and scheduled transactions
 * inside a DB transaction so transaction amounts, categories, and memos are preserved.
 */
export async function deletePayee(
  planId: string,
  payeeId: string,
): Promise<void> {
  await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(payees)
      .where(and(eq(payees.id, payeeId), eq(payees.planId, planId)))
      .limit(1);
    if (!existing) throw new HttpError(404, "Payee not found");
    if (existing.isTransferPayee) {
      throw new HttpError(400, "Cannot delete a transfer payee");
    }

    await tx
      .update(transactions)
      .set({ payeeId: null })
      .where(
        and(eq(transactions.planId, planId), eq(transactions.payeeId, payeeId)),
      );
    await tx
      .update(subTransactions)
      .set({ payeeId: null })
      .where(
        and(
          eq(subTransactions.planId, planId),
          eq(subTransactions.payeeId, payeeId),
        ),
      );
    await tx
      .update(scheduledTransactions)
      .set({ payeeId: null })
      .where(
        and(
          eq(scheduledTransactions.planId, planId),
          eq(scheduledTransactions.payeeId, payeeId),
        ),
      );
    await tx
      .delete(payeeRenamingRules)
      .where(eq(payeeRenamingRules.payeeId, payeeId));
    await tx.delete(payees).where(eq(payees.id, payeeId));
  });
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
