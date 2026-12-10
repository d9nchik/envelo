import { and, asc, desc, eq, inArray, isNotNull } from "drizzle-orm";
import { db } from "@/db";
import {
  categories,
  payeeRenamingRules,
  payees,
  scheduledSubTransactions,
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

export interface PayeeRecordSnapshot {
  id: string;
  name: string;
  autoCategoryId: string | null;
  autoCategorizeMode: PayeeAutoCategorizeMode;
  includeInList: boolean;
}

export interface PayeeRuleSnapshot {
  id: string;
  matchType: "equals" | "contains" | "starts_with" | "ends_with";
  matchValue: string;
}

export interface DeletedPayeeSnapshot {
  payee: PayeeRecordSnapshot;
  rules: PayeeRuleSnapshot[];
  transactionIds: string[];
  subTransactionIds: string[];
  scheduledTransactionIds: string[];
  scheduledSubTransactionIds: string[];
}

export interface MergedSourcePayeeSnapshot {
  payee: PayeeRecordSnapshot;
  ruleIds: string[];
  transactionIds: string[];
  subTransactionIds: string[];
  scheduledTransactionIds: string[];
  scheduledSubTransactionIds: string[];
}

export interface MergedPayeesSnapshot {
  targetPayeeId: string;
  previousTargetName: string;
  newTargetName: string;
  sources: MergedSourcePayeeSnapshot[];
}

/**
 * Merges/combines multiple source payees into one target payee atomically (FR-075, FR-142).
 * Returns a snapshot enabling exact Undo (`unmergePayees`).
 */
export async function mergePayees(
  planId: string,
  params: {
    targetPayeeId: string;
    sourcePayeeIds: string[];
    newName?: string;
  },
): Promise<MergedPayeesSnapshot> {
  const sourceIds = params.sourcePayeeIds.filter(
    (id) => id !== params.targetPayeeId,
  );
  if (sourceIds.length === 0) {
    throw new HttpError(400, "Select at least two payees to combine");
  }

  return db.transaction(async (tx) => {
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

    const [
      affectedTxs,
      affectedSubs,
      affectedScheds,
      affectedSchedSubs,
      affectedRules,
    ] = await Promise.all([
      tx
        .select({ id: transactions.id, payeeId: transactions.payeeId })
        .from(transactions)
        .where(
          and(
            eq(transactions.planId, planId),
            inArray(transactions.payeeId, sourceIds),
          ),
        ),
      tx
        .select({ id: subTransactions.id, payeeId: subTransactions.payeeId })
        .from(subTransactions)
        .where(
          and(
            eq(subTransactions.planId, planId),
            inArray(subTransactions.payeeId, sourceIds),
          ),
        ),
      tx
        .select({
          id: scheduledTransactions.id,
          payeeId: scheduledTransactions.payeeId,
        })
        .from(scheduledTransactions)
        .where(
          and(
            eq(scheduledTransactions.planId, planId),
            inArray(scheduledTransactions.payeeId, sourceIds),
          ),
        ),
      tx
        .select({
          id: scheduledSubTransactions.id,
          payeeId: scheduledSubTransactions.payeeId,
        })
        .from(scheduledSubTransactions)
        .where(
          and(
            eq(scheduledSubTransactions.planId, planId),
            inArray(scheduledSubTransactions.payeeId, sourceIds),
          ),
        ),
      tx
        .select({
          id: payeeRenamingRules.id,
          payeeId: payeeRenamingRules.payeeId,
        })
        .from(payeeRenamingRules)
        .where(inArray(payeeRenamingRules.payeeId, sourceIds)),
    ]);

    const trimmedNewName = params.newName?.trim();
    if (trimmedNewName) {
      await tx
        .update(payees)
        .set({ name: trimmedNewName })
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
      .update(scheduledSubTransactions)
      .set({ payeeId: target.id })
      .where(
        and(
          eq(scheduledSubTransactions.planId, planId),
          inArray(scheduledSubTransactions.payeeId, sourceIds),
        ),
      );
    await tx
      .update(payeeRenamingRules)
      .set({ payeeId: target.id })
      .where(inArray(payeeRenamingRules.payeeId, sourceIds));

    await tx
      .delete(payees)
      .where(and(eq(payees.planId, planId), inArray(payees.id, sourceIds)));

    const snapshot: MergedPayeesSnapshot = {
      targetPayeeId: target.id,
      previousTargetName: target.name,
      newTargetName: trimmedNewName || target.name,
      sources: sources.map((s) => ({
        payee: {
          id: s.id,
          name: s.name,
          autoCategoryId: s.autoCategoryId,
          autoCategorizeMode: s.autoCategorizeMode ?? "history",
          includeInList: s.includeInList,
        },
        ruleIds: affectedRules
          .filter((r) => r.payeeId === s.id)
          .map((r) => r.id),
        transactionIds: affectedTxs
          .filter((r) => r.payeeId === s.id)
          .map((r) => r.id),
        subTransactionIds: affectedSubs
          .filter((r) => r.payeeId === s.id)
          .map((r) => r.id),
        scheduledTransactionIds: affectedScheds
          .filter((r) => r.payeeId === s.id)
          .map((r) => r.id),
        scheduledSubTransactionIds: affectedSchedSubs
          .filter((r) => r.payeeId === s.id)
          .map((r) => r.id),
      })),
    };

    return snapshot;
  });
}

/**
 * Reverses `mergePayees` using its returned snapshot (FR-142).
 */
export async function unmergePayees(
  planId: string,
  snapshot: MergedPayeesSnapshot,
): Promise<void> {
  await db.transaction(async (tx) => {
    const [target] = await tx
      .select({ id: payees.id })
      .from(payees)
      .where(and(eq(payees.id, snapshot.targetPayeeId), eq(payees.planId, planId)))
      .limit(1);
    if (target && snapshot.previousTargetName !== snapshot.newTargetName) {
      await tx
        .update(payees)
        .set({ name: snapshot.previousTargetName })
        .where(eq(payees.id, target.id));
    }

    for (const src of snapshot.sources) {
      await tx
        .insert(payees)
        .values({
          id: src.payee.id,
          planId,
          name: src.payee.name,
          isTransferPayee: false,
          transferAccountId: null,
          autoCategoryId: src.payee.autoCategoryId,
          autoCategorizeMode: src.payee.autoCategorizeMode,
          includeInList: src.payee.includeInList,
        })
        .onConflictDoNothing();

      if (src.transactionIds.length > 0) {
        await tx
          .update(transactions)
          .set({ payeeId: src.payee.id })
          .where(
            and(
              eq(transactions.planId, planId),
              inArray(transactions.id, src.transactionIds),
            ),
          );
      }
      if (src.subTransactionIds.length > 0) {
        await tx
          .update(subTransactions)
          .set({ payeeId: src.payee.id })
          .where(
            and(
              eq(subTransactions.planId, planId),
              inArray(subTransactions.id, src.subTransactionIds),
            ),
          );
      }
      if (src.scheduledTransactionIds.length > 0) {
        await tx
          .update(scheduledTransactions)
          .set({ payeeId: src.payee.id })
          .where(
            and(
              eq(scheduledTransactions.planId, planId),
              inArray(scheduledTransactions.id, src.scheduledTransactionIds),
            ),
          );
      }
      if (src.scheduledSubTransactionIds.length > 0) {
        await tx
          .update(scheduledSubTransactions)
          .set({ payeeId: src.payee.id })
          .where(
            and(
              eq(scheduledSubTransactions.planId, planId),
              inArray(
                scheduledSubTransactions.id,
                src.scheduledSubTransactionIds,
              ),
            ),
          );
      }
      if (src.ruleIds.length > 0) {
        await tx
          .update(payeeRenamingRules)
          .set({ payeeId: src.payee.id })
          .where(inArray(payeeRenamingRules.id, src.ruleIds));
      }
    }
  });
}

/**
 * Deletes a non-transfer payee even if referenced by existing transactions (FR-106, FR-142):
 * clears `payeeId` to `null` across transactions, sub-transactions, scheduled transactions,
 * and scheduled sub-transactions, returning a snapshot for Undo (`restorePayee`).
 */
export async function deletePayee(
  planId: string,
  payeeId: string,
): Promise<DeletedPayeeSnapshot> {
  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(payees)
      .where(and(eq(payees.id, payeeId), eq(payees.planId, planId)))
      .limit(1);
    if (!existing) throw new HttpError(404, "Payee not found");
    if (existing.isTransferPayee) {
      throw new HttpError(400, "Cannot delete a transfer payee");
    }

    const [
      affectedTxs,
      affectedSubs,
      affectedScheds,
      affectedSchedSubs,
      existingRules,
    ] = await Promise.all([
      tx
        .select({ id: transactions.id })
        .from(transactions)
        .where(
          and(eq(transactions.planId, planId), eq(transactions.payeeId, payeeId)),
        ),
      tx
        .select({ id: subTransactions.id })
        .from(subTransactions)
        .where(
          and(
            eq(subTransactions.planId, planId),
            eq(subTransactions.payeeId, payeeId),
          ),
        ),
      tx
        .select({ id: scheduledTransactions.id })
        .from(scheduledTransactions)
        .where(
          and(
            eq(scheduledTransactions.planId, planId),
            eq(scheduledTransactions.payeeId, payeeId),
          ),
        ),
      tx
        .select({ id: scheduledSubTransactions.id })
        .from(scheduledSubTransactions)
        .where(
          and(
            eq(scheduledSubTransactions.planId, planId),
            eq(scheduledSubTransactions.payeeId, payeeId),
          ),
        ),
      tx
        .select({
          id: payeeRenamingRules.id,
          matchType: payeeRenamingRules.matchType,
          matchValue: payeeRenamingRules.matchValue,
        })
        .from(payeeRenamingRules)
        .where(eq(payeeRenamingRules.payeeId, payeeId)),
    ]);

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
      .update(scheduledSubTransactions)
      .set({ payeeId: null })
      .where(
        and(
          eq(scheduledSubTransactions.planId, planId),
          eq(scheduledSubTransactions.payeeId, payeeId),
        ),
      );
    await tx
      .delete(payeeRenamingRules)
      .where(eq(payeeRenamingRules.payeeId, payeeId));
    await tx.delete(payees).where(eq(payees.id, payeeId));

    return {
      payee: {
        id: existing.id,
        name: existing.name,
        autoCategoryId: existing.autoCategoryId,
        autoCategorizeMode: existing.autoCategorizeMode ?? "history",
        includeInList: existing.includeInList,
      },
      rules: existingRules,
      transactionIds: affectedTxs.map((r) => r.id),
      subTransactionIds: affectedSubs.map((r) => r.id),
      scheduledTransactionIds: affectedScheds.map((r) => r.id),
      scheduledSubTransactionIds: affectedSchedSubs.map((r) => r.id),
    };
  });
}

/**
 * Restores a deleted payee, its renaming rules, and all its references (FR-142).
 */
export async function restorePayee(
  planId: string,
  snapshot: DeletedPayeeSnapshot,
): Promise<void> {
  await db.transaction(async (tx) => {
    await tx
      .insert(payees)
      .values({
        id: snapshot.payee.id,
        planId,
        name: snapshot.payee.name,
        isTransferPayee: false,
        transferAccountId: null,
        autoCategoryId: snapshot.payee.autoCategoryId,
        autoCategorizeMode: snapshot.payee.autoCategorizeMode,
        includeInList: snapshot.payee.includeInList,
      })
      .onConflictDoNothing();

    for (const rule of snapshot.rules) {
      await tx
        .insert(payeeRenamingRules)
        .values({
          id: rule.id,
          payeeId: snapshot.payee.id,
          matchType: rule.matchType,
          matchValue: rule.matchValue,
        })
        .onConflictDoNothing();
    }

    if (snapshot.transactionIds.length > 0) {
      await tx
        .update(transactions)
        .set({ payeeId: snapshot.payee.id })
        .where(
          and(
            eq(transactions.planId, planId),
            inArray(transactions.id, snapshot.transactionIds),
          ),
        );
    }
    if (snapshot.subTransactionIds.length > 0) {
      await tx
        .update(subTransactions)
        .set({ payeeId: snapshot.payee.id })
        .where(
          and(
            eq(subTransactions.planId, planId),
            inArray(subTransactions.id, snapshot.subTransactionIds),
          ),
        );
    }
    if (snapshot.scheduledTransactionIds.length > 0) {
      await tx
        .update(scheduledTransactions)
        .set({ payeeId: snapshot.payee.id })
        .where(
          and(
            eq(scheduledTransactions.planId, planId),
            inArray(scheduledTransactions.id, snapshot.scheduledTransactionIds),
          ),
        );
    }
    if (snapshot.scheduledSubTransactionIds.length > 0) {
      await tx
        .update(scheduledSubTransactions)
        .set({ payeeId: snapshot.payee.id })
        .where(
          and(
            eq(scheduledSubTransactions.planId, planId),
            inArray(
              scheduledSubTransactions.id,
              snapshot.scheduledSubTransactionIds,
            ),
          ),
        );
    }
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
