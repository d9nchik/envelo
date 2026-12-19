import { and, asc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  accounts,
  categories,
  categoryGroups,
  payees,
  subTransactions,
  transactions,
} from "@/db/schema";
import { isOnBudgetAccount } from "@/domain/budget-engine";
import { isSystemCreditBalanceRow } from "@/domain/register-search";
import { todayIsoDate } from "@/domain/formatting";
import {
  ACCOUNT_TYPE_META,
  type AccountType,
  type SidebarAccountDTO,
} from "@/lib/types";
import { HttpError } from "@/lib/http";

export async function listAccountsWithBalances(
  planId: string,
): Promise<SidebarAccountDTO[]> {
  const [accRows, balanceRows, candidateTxs, payeeRows, uncategorizedSubs] =
    await Promise.all([
      db
        .select()
        .from(accounts)
        .where(eq(accounts.planId, planId))
        .orderBy(asc(accounts.sortOrder), asc(accounts.name)),
      db
        .select({
          accountId: transactions.accountId,
          clearedBalance: sql<string>`COALESCE(SUM(CASE WHEN ${transactions.cleared} IN ('cleared', 'reconciled') THEN ${transactions.amountMilliunits} ELSE 0 END), 0)`,
          unclearedBalance: sql<string>`COALESCE(SUM(CASE WHEN ${transactions.cleared} = 'uncleared' THEN ${transactions.amountMilliunits} ELSE 0 END), 0)`,
        })
        .from(transactions)
        .where(eq(transactions.planId, planId))
        .groupBy(transactions.accountId),
      // Only transactions that could require attention (unapproved, uncategorized, or split)
      db
        .select({
          id: transactions.id,
          accountId: transactions.accountId,
          payeeId: transactions.payeeId,
          categoryId: transactions.categoryId,
          approved: transactions.approved,
          isSplit: transactions.isSplit,
          transferTransactionId: transactions.transferTransactionId,
        })
        .from(transactions)
        .where(
          and(
            eq(transactions.planId, planId),
            or(
              eq(transactions.approved, false),
              isNull(transactions.categoryId),
              eq(transactions.isSplit, true),
            ),
          ),
        ),
      db
        .select({
          id: payees.id,
          name: payees.name,
          isTransferPayee: payees.isTransferPayee,
          transferAccountId: payees.transferAccountId,
        })
        .from(payees)
        .where(eq(payees.planId, planId)),
      // Only uncategorized sub-transactions can cause a split parent to need a category
      db
        .select({
          transactionId: subTransactions.transactionId,
          categoryId: subTransactions.categoryId,
          payeeId: subTransactions.payeeId,
          transferTransactionId: subTransactions.transferTransactionId,
        })
        .from(subTransactions)
        .where(
          and(
            eq(subTransactions.planId, planId),
            isNull(subTransactions.categoryId),
          ),
        ),
    ]);

  const balanceByAcc = new Map<
    string,
    { clearedBalance: bigint; unclearedBalance: bigint; workingBalance: bigint }
  >();
  for (const row of balanceRows) {
    const cleared = BigInt(row.clearedBalance ?? "0");
    const uncleared = BigInt(row.unclearedBalance ?? "0");
    balanceByAcc.set(row.accountId, {
      clearedBalance: cleared,
      unclearedBalance: uncleared,
      workingBalance: cleared + uncleared,
    });
  }

  const accById = new Map(accRows.map((a) => [a.id, a]));
  const txAccountById = new Map<string, string>();
  for (const t of candidateTxs) {
    txAccountById.set(t.id, t.accountId);
  }

  // Resolve any transfer peer transactions not already present in candidateTxs
  const missingPeerIds = new Set<string>();
  for (const t of candidateTxs) {
    if (t.transferTransactionId && !txAccountById.has(t.transferTransactionId)) {
      missingPeerIds.add(t.transferTransactionId);
    }
  }
  for (const s of uncategorizedSubs) {
    if (s.transferTransactionId && !txAccountById.has(s.transferTransactionId)) {
      missingPeerIds.add(s.transferTransactionId);
    }
  }
  if (missingPeerIds.size > 0) {
    const peerRows = await db
      .select({ id: transactions.id, accountId: transactions.accountId })
      .from(transactions)
      .where(
        and(
          eq(transactions.planId, planId),
          inArray(transactions.id, Array.from(missingPeerIds)),
        ),
      );
    for (const p of peerRows) {
      txAccountById.set(p.id, p.accountId);
    }
  }

  const payeeById = new Map(payeeRows.map((p) => [p.id, p]));
  const subsByTx = new Map<string, typeof uncategorizedSubs>();
  for (const s of uncategorizedSubs) {
    const arr = subsByTx.get(s.transactionId) ?? [];
    arr.push(s);
    subsByTx.set(s.transactionId, arr);
  }
  const attentionByAcc = new Map<string, number>();

  for (const t of candidateTxs) {
    const acc = accById.get(t.accountId);
    if (!acc || acc.closed) continue;
    const onBudget = isOnBudgetAccount(acc.accountGroup);
    const payee = t.payeeId ? payeeById.get(t.payeeId) : undefined;
    const isCreditSystem = isSystemCreditBalanceRow(
      acc.accountGroup,
      payee?.name,
    );

    let needsCategory = false;
    if (onBudget && !isCreditSystem) {
      if (t.isSplit) {
        const subs = subsByTx.get(t.id) ?? [];
        needsCategory = subs.some((s) => {
          if (s.categoryId) return false;
          const peerAccId = s.transferTransactionId
            ? txAccountById.get(s.transferTransactionId)
            : undefined;
          const peerAcc = peerAccId ? accById.get(peerAccId) : undefined;
          if (peerAcc && isOnBudgetAccount(peerAcc.accountGroup)) {
            return false;
          }
          const subPayee = s.payeeId ? payeeById.get(s.payeeId) : undefined;
          if (subPayee?.isTransferPayee && subPayee.transferAccountId) {
            const targetAcc = accById.get(subPayee.transferAccountId);
            if (targetAcc && isOnBudgetAccount(targetAcc.accountGroup)) {
              return false;
            }
          }
          return true;
        });
      } else if (!t.categoryId) {
        let isBothOnBudgetTransfer = false;
        if (t.transferTransactionId) {
          const peerAccId = txAccountById.get(t.transferTransactionId);
          const peerAcc = peerAccId ? accById.get(peerAccId) : undefined;
          if (peerAcc && isOnBudgetAccount(peerAcc.accountGroup)) {
            isBothOnBudgetTransfer = true;
          }
        } else if (payee?.isTransferPayee && payee.transferAccountId) {
          const targetAcc = accById.get(payee.transferAccountId);
          if (targetAcc && isOnBudgetAccount(targetAcc.accountGroup)) {
            isBothOnBudgetTransfer = true;
          }
        }
        needsCategory = !isBothOnBudgetTransfer;
      }
    }

    if (!t.approved || needsCategory) {
      attentionByAcc.set(t.accountId, (attentionByAcc.get(t.accountId) ?? 0) + 1);
    }
  }

  return accRows.map((a) => {
    const b = balanceByAcc.get(a.id);
    return {
      id: a.id,
      name: a.name,
      note: a.note,
      starred: a.starred,
      closed: a.closed,
      sortOrder: a.sortOrder,
      accountGroup: a.accountGroup,
      accountType: a.accountType,
      onBudget: isOnBudgetAccount(a.accountGroup),
      paymentCategoryId: a.paymentCategoryId,
      pairedCategoryId: a.pairedCategoryId ?? null,
      interestRateBps: a.interestRateBps ?? null,
      minimumPaymentMilliunits:
        a.minimumPaymentMilliunits !== null && a.minimumPaymentMilliunits !== undefined
          ? a.minimumPaymentMilliunits.toString()
          : null,
      escrowMilliunits:
        a.escrowMilliunits !== null && a.escrowMilliunits !== undefined
          ? a.escrowMilliunits.toString()
          : null,
      lastReconciledAt: a.lastReconciledAt ? a.lastReconciledAt.toISOString() : null,
      clearedBalance: (b?.clearedBalance ?? 0n).toString(),
      unclearedBalance: (b?.unclearedBalance ?? 0n).toString(),
      workingBalance: (b?.workingBalance ?? 0n).toString(),
      attentionCount: attentionByAcc.get(a.id) ?? 0,
    };
  });
}

export interface CreateAccountInput {
  name: string;
  accountType: AccountType;
  startingBalanceMilliunits: bigint;
  note?: string;
  interestRateBps?: number | null;
  minimumPaymentMilliunits?: bigint | null;
  escrowMilliunits?: bigint | null;
  pairedCategoryId?: string | null;
  createPairedCategory?: { groupId: string; name?: string } | null;
}

export async function createAccount(
  planId: string,
  input: CreateAccountInput,
): Promise<SidebarAccountDTO> {
  const meta = ACCOUNT_TYPE_META[input.accountType];
  if (!meta) {
    throw new HttpError(400, "Invalid account type");
  }

  return db.transaction(async (tx) => {
    const existing = await tx
      .select({ id: accounts.id })
      .from(accounts)
      .where(eq(accounts.planId, planId));

    // Resolve optional paired category for Loan accounts (FR-096)
    let resolvedPairedCategoryId: string | null =
      meta.group === "loan" ? (input.pairedCategoryId ?? null) : null;
    if (meta.group === "loan" && !resolvedPairedCategoryId && input.createPairedCategory) {
      const [grp] = await tx
        .select({ id: categoryGroups.id })
        .from(categoryGroups)
        .where(
          and(
            eq(categoryGroups.id, input.createPairedCategory.groupId),
            eq(categoryGroups.planId, planId),
            eq(categoryGroups.isSystem, false),
          ),
        )
        .limit(1);
      if (grp) {
        const existingCats = await tx
          .select({ id: categories.id })
          .from(categories)
          .where(eq(categories.groupId, grp.id));
        const [newCat] = await tx
          .insert(categories)
          .values({
            planId,
            groupId: grp.id,
            name: (input.createPairedCategory.name || input.name).trim(),
            sortOrder: (existingCats.length + 1) * 10,
          })
          .returning({ id: categories.id });
        if (newCat) resolvedPairedCategoryId = newCat.id;
      }
    }

    const [created] = await tx
      .insert(accounts)
      .values({
        planId,
        name: input.name.trim(),
        note: input.note?.trim() ?? "",
        accountGroup: meta.group,
        accountType: input.accountType,
        sortOrder: (existing.length + 1) * 10,
        pairedCategoryId: resolvedPairedCategoryId,
        interestRateBps: input.interestRateBps ?? null,
        minimumPaymentMilliunits: input.minimumPaymentMilliunits ?? null,
        escrowMilliunits: meta.group === "loan" ? (input.escrowMilliunits ?? null) : null,
      })
      .returning();

    if (!created) {
      throw new HttpError(500, "Failed to create account");
    }

    // Create Transfer Payee for this account
    await tx.insert(payees).values({
      planId,
      name: `Transfer : ${created.name}`,
      isTransferPayee: true,
      transferAccountId: created.id,
      includeInList: true,
    });

    // If Credit account, auto-create linked Credit Card Payment category (FR-053)
    let paymentCategoryId: string | null = null;
    if (meta.group === "credit") {
      let [ccGroup] = await tx
        .select()
        .from(categoryGroups)
        .where(
          and(
            eq(categoryGroups.planId, planId),
            eq(categoryGroups.systemType, "credit_card_payments"),
          ),
        )
        .limit(1);

      if (!ccGroup) {
        [ccGroup] = await tx
          .insert(categoryGroups)
          .values({
            planId,
            name: "Credit Card Payments",
            isSystem: true,
            systemType: "credit_card_payments",
            sortOrder: -10,
          })
          .returning();
      }

      if (ccGroup) {
        const [ccCat] = await tx
          .insert(categories)
          .values({
            planId,
            groupId: ccGroup.id,
            name: created.name,
            isCreditCardPayment: true,
            linkedAccountId: created.id,
            sortOrder: existing.length * 10,
          })
          .returning();

        if (ccCat) {
          paymentCategoryId = ccCat.id;
          await tx
            .update(accounts)
            .set({ paymentCategoryId })
            .where(eq(accounts.id, created.id));
        }
      }
    }

    // Create Starting Balance transaction if balance != 0 (FR-049)
    if (input.startingBalanceMilliunits !== 0n) {
      let [sbPayee] = await tx
        .select()
        .from(payees)
        .where(
          and(
            eq(payees.planId, planId),
            eq(payees.name, "Starting Balance"),
            eq(payees.isTransferPayee, false),
          ),
        )
        .limit(1);

      if (!sbPayee) {
        [sbPayee] = await tx
          .insert(payees)
          .values({
            planId,
            name: "Starting Balance",
            isTransferPayee: false,
            includeInList: false,
          })
          .returning();
      }

      let startingCategoryId: string | null = null;
      if (meta.group === "cash") {
        const [rtaCat] = await tx
          .select({ id: categories.id })
          .from(categories)
          .where(
            and(
              eq(categories.planId, planId),
              eq(categories.systemType, "rta_inflow"),
            ),
          )
          .limit(1);
        startingCategoryId = rtaCat?.id ?? null;
      }

      await tx.insert(transactions).values({
        planId,
        accountId: created.id,
        date: todayIsoDate(),
        payeeId: sbPayee?.id ?? null,
        categoryId: startingCategoryId,
        memo: "Starting Balance",
        amountMilliunits: input.startingBalanceMilliunits,
        cleared: "cleared",
        approved: true,
      });
    }

    return {
      id: created.id,
      name: created.name,
      note: created.note,
      starred: created.starred,
      closed: created.closed,
      sortOrder: created.sortOrder,
      accountGroup: created.accountGroup,
      accountType: created.accountType,
      onBudget: isOnBudgetAccount(created.accountGroup),
      paymentCategoryId,
      pairedCategoryId: created.pairedCategoryId ?? null,
      interestRateBps: created.interestRateBps ?? null,
      minimumPaymentMilliunits:
        created.minimumPaymentMilliunits !== null &&
        created.minimumPaymentMilliunits !== undefined
          ? created.minimumPaymentMilliunits.toString()
          : null,
      escrowMilliunits:
        created.escrowMilliunits !== null && created.escrowMilliunits !== undefined
          ? created.escrowMilliunits.toString()
          : null,
      lastReconciledAt: null,
      clearedBalance: input.startingBalanceMilliunits.toString(),
      unclearedBalance: "0",
      workingBalance: input.startingBalanceMilliunits.toString(),
      attentionCount: 0,
    };
  });
}

export interface UpdateAccountInput {
  name?: string;
  note?: string;
  starred?: boolean;
  closed?: boolean;
  workingBalanceMilliunits?: bigint;
  interestRateBps?: number | null;
  minimumPaymentMilliunits?: bigint | null;
  escrowMilliunits?: bigint | null;
  pairedCategoryId?: string | null;
  createPairedCategory?: { groupId: string; name?: string } | null;
}

export async function updateAccount(
  planId: string,
  accountId: string,
  input: UpdateAccountInput,
): Promise<SidebarAccountDTO> {
  await db.transaction(async (tx) => {
    const [acc] = await tx
      .select()
      .from(accounts)
      .where(and(eq(accounts.id, accountId), eq(accounts.planId, planId)))
      .limit(1);

    if (!acc) {
      throw new HttpError(404, "Account not found");
    }

    const nextName = input.name !== undefined ? input.name.trim() : acc.name;

    let nextPairedCatId = input.pairedCategoryId;
    if (acc.accountGroup === "loan" && input.createPairedCategory) {
      const [grp] = await tx
        .select({ id: categoryGroups.id })
        .from(categoryGroups)
        .where(
          and(
            eq(categoryGroups.id, input.createPairedCategory.groupId),
            eq(categoryGroups.planId, planId),
            eq(categoryGroups.isSystem, false),
          ),
        )
        .limit(1);
      if (grp) {
        const existingCats = await tx
          .select({ id: categories.id })
          .from(categories)
          .where(eq(categories.groupId, grp.id));
        const [newCat] = await tx
          .insert(categories)
          .values({
            planId,
            groupId: grp.id,
            name: (input.createPairedCategory.name || nextName).trim(),
            sortOrder: (existingCats.length + 1) * 10,
          })
          .returning({ id: categories.id });
        if (newCat) nextPairedCatId = newCat.id;
      }
    }

    await tx
      .update(accounts)
      .set({
        name: nextName,
        ...(input.note !== undefined ? { note: input.note } : {}),
        ...(input.starred !== undefined ? { starred: input.starred } : {}),
        ...(input.closed !== undefined ? { closed: input.closed } : {}),
        ...(input.interestRateBps !== undefined
          ? { interestRateBps: input.interestRateBps }
          : {}),
        ...(input.minimumPaymentMilliunits !== undefined
          ? { minimumPaymentMilliunits: input.minimumPaymentMilliunits }
          : {}),
        ...(input.escrowMilliunits !== undefined
          ? { escrowMilliunits: input.escrowMilliunits }
          : {}),
        ...(nextPairedCatId !== undefined
          ? { pairedCategoryId: nextPairedCatId }
          : {}),
        updatedAt: new Date(),
      })
      .where(eq(accounts.id, accountId));

    // Sync transfer payee name and linked CC payment category name
    if (nextName !== acc.name) {
      await tx
        .update(payees)
        .set({ name: `Transfer : ${nextName}` })
        .where(
          and(
            eq(payees.planId, planId),
            eq(payees.transferAccountId, accountId),
            eq(payees.isTransferPayee, true),
          ),
        );

      if (acc.paymentCategoryId) {
        await tx
          .update(categories)
          .set({ name: nextName })
          .where(eq(categories.id, acc.paymentCategoryId));
      }
    }

    // Generate Manual Balance Adjustment if workingBalance changed (FR-050)
    if (input.workingBalanceMilliunits !== undefined) {
      const accTxs = await tx
        .select({ amountMilliunits: transactions.amountMilliunits })
        .from(transactions)
        .where(eq(transactions.accountId, accountId));

      let currentWorking = 0n;
      for (const t of accTxs) currentWorking += t.amountMilliunits;

      const delta = input.workingBalanceMilliunits - currentWorking;
      if (delta !== 0n) {
        let [adjPayee] = await tx
          .select()
          .from(payees)
          .where(
            and(
              eq(payees.planId, planId),
              eq(payees.name, "Manual Balance Adjustment"),
              eq(payees.isTransferPayee, false),
            ),
          )
          .limit(1);

        if (!adjPayee) {
          [adjPayee] = await tx
            .insert(payees)
            .values({
              planId,
              name: "Manual Balance Adjustment",
              isTransferPayee: false,
              includeInList: false,
            })
            .returning();
        }

        let categoryId: string | null = null;
        if (acc.accountGroup === "cash") {
          const [rtaCat] = await tx
            .select({ id: categories.id })
            .from(categories)
            .where(
              and(
                eq(categories.planId, planId),
                eq(categories.systemType, "rta_inflow"),
              ),
            )
            .limit(1);
          categoryId = rtaCat?.id ?? null;
        }

        await tx.insert(transactions).values({
          planId,
          accountId,
          date: todayIsoDate(),
          payeeId: adjPayee?.id ?? null,
          categoryId,
          memo: "Entered automatically by Envelo",
          amountMilliunits: delta,
          cleared: "cleared",
          approved: true,
        });
      }
    }
  });

  const all = await listAccountsWithBalances(planId);
  const updated = all.find((a) => a.id === accountId);
  if (!updated) throw new HttpError(404, "Account not found");
  return updated;
}

/**
 * Permanently deletes an account, cleaning up paired transfer references on peer
 * accounts and deleting any linked CC payment category (FR-097).
 */
export async function deleteAccount(
  planId: string,
  accountId: string,
): Promise<void> {
  await db.transaction(async (tx) => {
    const [acc] = await tx
      .select()
      .from(accounts)
      .where(and(eq(accounts.id, accountId), eq(accounts.planId, planId)))
      .limit(1);
    if (!acc) throw new HttpError(404, "Account not found");

    const accTxs = await tx
      .select({ id: transactions.id })
      .from(transactions)
      .where(eq(transactions.accountId, accountId));
    const accTxIds = accTxs.map((t) => t.id);

    if (accTxIds.length > 0) {
      // Unlink any peer transactions on other accounts referencing deleted transfers
      await tx
        .update(transactions)
        .set({ transferTransactionId: null, transferSubTransactionId: null })
        .where(
          and(
            eq(transactions.planId, planId),
            inArray(transactions.transferTransactionId, accTxIds),
          ),
        );
      await tx
        .update(subTransactions)
        .set({ transferTransactionId: null })
        .where(
          and(
            eq(subTransactions.planId, planId),
            inArray(subTransactions.transferTransactionId, accTxIds),
          ),
        );
    }

    if (acc.paymentCategoryId) {
      await tx
        .delete(categories)
        .where(
          and(
            eq(categories.id, acc.paymentCategoryId),
            eq(categories.planId, planId),
          ),
        );
    }

    await tx
      .delete(accounts)
      .where(and(eq(accounts.id, accountId), eq(accounts.planId, planId)));
  });
}

/**
 * Reorders accounts within sidebar groups by updating `sortOrder` (FR-097).
 */
export async function reorderAccounts(
  planId: string,
  accountOrder: string[],
): Promise<void> {
  await db.transaction(async (tx) => {
    for (let idx = 0; idx < accountOrder.length; idx++) {
      const aid = accountOrder[idx]!;
      await tx
        .update(accounts)
        .set({ sortOrder: (idx + 1) * 10, updatedAt: new Date() })
        .where(and(eq(accounts.id, aid), eq(accounts.planId, planId)));
    }
  });
}

export interface ReconcileAccountInput {
  actualClearedBalanceMilliunits?: bigint;
  createAdjustment?: boolean;
}

export async function reconcileAccount(
  planId: string,
  accountId: string,
  input: ReconcileAccountInput,
): Promise<{
  reconciledCount: number;
  adjustmentMilliunits: string;
  lastReconciledAt: string;
}> {
  return db.transaction(async (tx) => {
    const [acc] = await tx
      .select()
      .from(accounts)
      .where(and(eq(accounts.id, accountId), eq(accounts.planId, planId)))
      .limit(1);

    if (!acc) {
      throw new HttpError(404, "Account not found");
    }

    const clearedTxs = await tx
      .select({
        id: transactions.id,
        amountMilliunits: transactions.amountMilliunits,
        cleared: transactions.cleared,
      })
      .from(transactions)
      .where(eq(transactions.accountId, accountId));

    let currentCleared = 0n;
    const toLockIds: string[] = [];
    for (const t of clearedTxs) {
      if (t.cleared === "cleared" || t.cleared === "reconciled") {
        currentCleared += t.amountMilliunits;
      }
      if (t.cleared === "cleared") {
        toLockIds.push(t.id);
      }
    }

    let adjustment = 0n;
    if (
      input.actualClearedBalanceMilliunits !== undefined &&
      input.actualClearedBalanceMilliunits !== currentCleared
    ) {
      adjustment = input.actualClearedBalanceMilliunits - currentCleared;
      if (!input.createAdjustment) {
        throw new HttpError(
          400,
          "Cleared balance does not match actual bank balance; confirm adjustment or clear matching transactions.",
          "RECONCILE_DISCREPANCY",
        );
      }

      let [recPayee] = await tx
        .select()
        .from(payees)
        .where(
          and(
            eq(payees.planId, planId),
            eq(payees.name, "Reconciliation Balance Adjustment"),
            eq(payees.isTransferPayee, false),
          ),
        )
        .limit(1);

      if (!recPayee) {
        [recPayee] = await tx
          .insert(payees)
          .values({
            planId,
            name: "Reconciliation Balance Adjustment",
            isTransferPayee: false,
            includeInList: false,
          })
          .returning();
      }

      let categoryId: string | null = null;
      if (isOnBudgetAccount(acc.accountGroup)) {
        const [rtaCat] = await tx
          .select({ id: categories.id })
          .from(categories)
          .where(
            and(
              eq(categories.planId, planId),
              eq(categories.systemType, "rta_inflow"),
            ),
          )
          .limit(1);
        categoryId = rtaCat?.id ?? null;
      }

      await tx.insert(transactions).values({
        planId,
        accountId,
        date: todayIsoDate(),
        payeeId: recPayee?.id ?? null,
        categoryId,
        memo: "Entered automatically by Envelo",
        amountMilliunits: adjustment,
        cleared: "reconciled",
        approved: true,
      });
    }

    // Lock all previously cleared transactions as reconciled
    if (toLockIds.length > 0) {
      await tx
        .update(transactions)
        .set({ cleared: "reconciled", updatedAt: new Date() })
        .where(
          and(
            eq(transactions.accountId, accountId),
            eq(transactions.cleared, "cleared"),
          ),
        );
    }

    const now = new Date();
    await tx
      .update(accounts)
      .set({ lastReconciledAt: now, updatedAt: now })
      .where(eq(accounts.id, accountId));

    return {
      reconciledCount: toLockIds.length + (adjustment !== 0n ? 1 : 0),
      adjustmentMilliunits: adjustment.toString(),
      lastReconciledAt: now.toISOString(),
    };
  });
}
