import { and, asc, eq } from "drizzle-orm";
import { db } from "@/db";
import {
  accounts,
  categories,
  categoryGroups,
  payees,
  transactions,
} from "@/db/schema";
import {
  computeAccountBalances,
  isOnBudgetAccount,
} from "@/domain/budget-engine";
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
  const [accRows, txRows] = await Promise.all([
    db
      .select()
      .from(accounts)
      .where(eq(accounts.planId, planId))
      .orderBy(asc(accounts.sortOrder), asc(accounts.name)),
    db
      .select({
        id: transactions.id,
        accountId: transactions.accountId,
        date: transactions.date,
        categoryId: transactions.categoryId,
        amountMilliunits: transactions.amountMilliunits,
        cleared: transactions.cleared,
        isSplit: transactions.isSplit,
        transferTransactionId: transactions.transferTransactionId,
      })
      .from(transactions)
      .where(eq(transactions.planId, planId)),
  ]);

  const balances = computeAccountBalances(accRows, txRows);

  return accRows.map((a) => {
    const b = balances[a.id];
    return {
      id: a.id,
      name: a.name,
      note: a.note,
      starred: a.starred,
      closed: a.closed,
      accountGroup: a.accountGroup,
      accountType: a.accountType,
      onBudget: isOnBudgetAccount(a.accountGroup),
      paymentCategoryId: a.paymentCategoryId,
      interestRateBps: a.interestRateBps ?? null,
      minimumPaymentMilliunits:
        a.minimumPaymentMilliunits !== null && a.minimumPaymentMilliunits !== undefined
          ? a.minimumPaymentMilliunits.toString()
          : null,
      lastReconciledAt: a.lastReconciledAt ? a.lastReconciledAt.toISOString() : null,
      clearedBalance: (b?.clearedBalance ?? 0n).toString(),
      unclearedBalance: (b?.unclearedBalance ?? 0n).toString(),
      workingBalance: (b?.workingBalance ?? 0n).toString(),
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

    const [created] = await tx
      .insert(accounts)
      .values({
        planId,
        name: input.name.trim(),
        note: input.note?.trim() ?? "",
        accountGroup: meta.group,
        accountType: input.accountType,
        sortOrder: (existing.length + 1) * 10,
        interestRateBps: input.interestRateBps ?? null,
        minimumPaymentMilliunits: input.minimumPaymentMilliunits ?? null,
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
      accountGroup: created.accountGroup,
      accountType: created.accountType,
      onBudget: isOnBudgetAccount(created.accountGroup),
      paymentCategoryId,
      interestRateBps: created.interestRateBps ?? null,
      minimumPaymentMilliunits:
        created.minimumPaymentMilliunits !== null &&
        created.minimumPaymentMilliunits !== undefined
          ? created.minimumPaymentMilliunits.toString()
          : null,
      lastReconciledAt: null,
      clearedBalance: input.startingBalanceMilliunits.toString(),
      unclearedBalance: "0",
      workingBalance: input.startingBalanceMilliunits.toString(),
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
