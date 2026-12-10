import { afterAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { payees, scheduledSubTransactions, transactions, users } from "@/db/schema";
import { hashPassword } from "@/lib/auth/password";
import { createPlan } from "@/server/services/plan.service";
import {
  createAccount,
  listAccountsWithBalances,
} from "@/server/services/account.service";
import {
  createCategory,
  createCategoryGroup,
  deleteCategoryGroup,
  executeAutoAssign,
  getBudgetMonthView,
  getCategoryActivityTransactions,
  setCategoryAssigned,
  upsertTarget,
} from "@/server/services/budget.service";
import {
  createTransaction,
  deleteTransaction,
  listTransactions,
  updateTransaction,
} from "@/server/services/transaction.service";
import { createScheduledTransaction } from "@/server/services/scheduled.service";
import {
  deletePayee,
  listPayeesDetailed,
  mergePayees,
  restorePayee,
  unmergePayees,
} from "@/server/services/payee.service";

const createdUserIds: string[] = [];

afterAll(async () => {
  for (const uid of createdUserIds) {
    await db.delete(users).where(eq(users.id, uid));
  }
});

describe("Final Polish PostgreSQL ACID services (FR-132..FR-142)", () => {
  it("verifies uncategorized tracking, CC activity & zero phantom triage, reduce_overfunding & negative RTA guard, safe group deletion, transfer peer preservation, and payee restore/unmerge", async () => {
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const hash = await hashPassword("FinalPolish123!");

    const [user] = await db
      .insert(users)
      .values({
        email: `polish-${suffix}@envelo.test`,
        passwordHash: hash,
        displayName: "Polish Tester",
      })
      .returning();
    createdUserIds.push(user!.id);

    const plan = await createPlan(user!.id, {
      name: "Final Polish Plan",
      currencyCode: "USD",
      currencyPlacement: "before",
      numberFormat: "comma_dot",
      dateFormat: "MM/DD/YYYY",
    });

    const ym = "2026-10";
    const checking = await createAccount(plan.id, {
      name: "Checking",
      accountType: "checking",
      startingBalanceMilliunits: 2_000_000n,
    });
    const visa = await createAccount(plan.id, {
      name: "Visa Card",
      accountType: "credit_card",
      startingBalanceMilliunits: -300_000n,
    });

    // FR-137: Credit Card Starting Balance must NOT trigger phantom attentionCount or triageCount
    const accsAfterStart = await listAccountsWithBalances(plan.id);
    const visaSummary = accsAfterStart.find((a) => a.id === visa.id);
    expect(visaSummary?.attentionCount).toBe(0);
    const visaTxList = await listTransactions(plan.id, { accountId: visa.id });
    expect(visaTxList.triageCount).toBe(0);
    expect(visaTxList.totalCount).toBe(1);

    // Create custom groups & categories
    const grpA = await createCategoryGroup(plan.id, "Temp Group");
    const catA = await createCategory(plan.id, grpA!.id, "Dining Out");
    const grpB = await createCategoryGroup(plan.id, "Keep Group");
    const catB = await createCategory(plan.id, grpB!.id, "Groceries");

    // FR-132: Uncategorized cash transaction shows in BudgetMonthView.uncategorized & ActivityModal
    const uncatTx = await createTransaction(plan.id, {
      accountId: checking.id,
      date: `${ym}-05`,
      payeeName: "Mystery Cafe",
      categoryId: null,
      amountMilliunits: -25_000n,
      cleared: "cleared",
    });
    const budgetWithUncat = await getBudgetMonthView(plan.id, ym);
    expect(budgetWithUncat.uncategorized.count).toBe(1);
    expect(budgetWithUncat.uncategorized.cashActivity).toBe("-25000");
    const uncatAct = await getCategoryActivityTransactions(plan.id, ym, {
      uncategorized: true,
    });
    expect(uncatAct.transactions.some((r) => r.transactionId === uncatTx.id)).toBe(true);

    // FR-134: Credit card budgeted spending + payment show up in CC Payment Activity Modal
    await setCategoryAssigned(plan.id, catB!.id, ym, 300_000n);
    await createTransaction(plan.id, {
      accountId: visa.id,
      date: `${ym}-08`,
      payeeName: "Fresh Mart",
      categoryId: catB!.id,
      amountMilliunits: -80_000n,
      cleared: "cleared",
    });
    const ccAct = await getCategoryActivityTransactions(plan.id, ym, {
      categoryId: visa.paymentCategoryId!,
    });
    expect(ccAct.isCreditCardPayment).toBe(true);
    expect(ccAct.transactions.some((r) => r.section === "spending")).toBe(true);

    // FR-133: Reduce Overfunding + block positive Auto-Assign when RTA < 0
    await upsertTarget(plan.id, catB!.id, {
      cadence: "monthly",
      behavior: "set_aside",
      targetAmountMilliunits: 200_000n,
    });
    const beforeReduce = await getBudgetMonthView(plan.id, ym);
    const catBRow = beforeReduce.groups
      .flatMap((g) => g.categories)
      .find((c) => c.id === catB!.id);
    expect(catBRow?.autoAssign.reduceOverfundingDelta).toBe("-100000");

    // Over-assign to push RTA negative and verify underfunded is blocked while reduce_overfunding succeeds
    await setCategoryAssigned(plan.id, catA!.id, ym, 2_500_000n);
    await expect(
      executeAutoAssign(plan.id, ym, "underfunded"),
    ).rejects.toThrow(/Ready to Assign is negative/);

    const reduced = await executeAutoAssign(plan.id, ym, "reduce_overfunding");
    expect(reduced.updatedCount).toBe(1);
    const afterReduce = await getBudgetMonthView(plan.id, ym);
    const catBAfter = afterReduce.groups
      .flatMap((g) => g.categories)
      .find((c) => c.id === catB!.id);
    expect(catBAfter?.assigned).toBe("200000");

    // FR-135: Safe Category Group Deletion throws REASSIGN_REQUIRED then reassigns cleanly
    await createTransaction(plan.id, {
      accountId: checking.id,
      date: `${ym}-11`,
      payeeName: "Bistro",
      categoryId: catA!.id,
      amountMilliunits: -40_000n,
      cleared: "cleared",
    });
    await expect(deleteCategoryGroup(plan.id, grpA!.id)).rejects.toThrow(
      /choose a destination category/,
    );
    await deleteCategoryGroup(plan.id, grpA!.id, catB!.id);
    const bistroRows = await db
      .select()
      .from(transactions)
      .where(eq(transactions.categoryId, catB!.id));
    expect(bistroRows.length).toBeGreaterThanOrEqual(2);

    // FR-139 & FR-140: Transfer peer cleared preservation on delete + loan payment edit preservation
    const loan = await createAccount(plan.id, {
      name: "Auto Loan",
      accountType: "auto_loan",
      startingBalanceMilliunits: -10_000_000n,
      pairedCategoryId: catB!.id,
    });
    const planPayees = await db
      .select()
      .from(payees)
      .where(eq(payees.planId, plan.id));
    const loanTransferPayee = planPayees.find(
      (p) => p.isTransferPayee && p.transferAccountId === loan.id,
    )!;
    const payTx = await createTransaction(plan.id, {
      accountId: checking.id,
      date: `${ym}-15`,
      payeeId: loanTransferPayee.id,
      categoryId: catB!.id,
      amountMilliunits: -400_000n,
      cleared: "cleared",
      peerCleared: "cleared",
    });
    const [srcRow] = await db
      .select()
      .from(transactions)
      .where(eq(transactions.id, payTx.id));
    const loanPeerId = srcRow!.transferTransactionId!;

    // Edit payment from the LOAN side (FR-140) without passing categoryId -> preserves cash-side categoryId & cleared!
    const chkTransferPayee = planPayees.find(
      (p) => p.isTransferPayee && p.transferAccountId === checking.id,
    )!;
    await updateTransaction(plan.id, loanPeerId, {
      accountId: loan.id,
      date: `${ym}-16`,
      payeeId: chkTransferPayee.id,
      amountMilliunits: 425_000n,
      cleared: "cleared",
    });
    const [updatedLoanSide] = await db
      .select()
      .from(transactions)
      .where(eq(transactions.id, loanPeerId));
    const [recreatedCashSide] = await db
      .select()
      .from(transactions)
      .where(eq(transactions.id, updatedLoanSide!.transferTransactionId!));
    expect(recreatedCashSide?.categoryId).toBe(catB!.id);
    expect(recreatedCashSide?.cleared).toBe("cleared");

    // Delete transfer -> returns peerCleared so Undo restores peer cleared state (FR-139)
    const { deletedPeer } = await deleteTransaction(plan.id, loanPeerId);
    expect(deletedPeer.peerCleared).toBe("cleared");

    // FR-142: mergePayees remaps scheduledSubTransactions + unmergePayees & restorePayee undo cleanly
    const [p1] = await db
      .insert(payees)
      .values({ planId: plan.id, name: "Coffee A" })
      .returning();
    const [p2] = await db
      .insert(payees)
      .values({ planId: plan.id, name: "Coffee B" })
      .returning();
    const schedSplit = await createScheduledTransaction(plan.id, {
      accountId: checking.id,
      nextOccurrenceDate: "2026-12-01",
      frequency: "monthly",
      payeeId: p1!.id,
      amountMilliunits: -50_000n,
      isSplit: true,
      subTransactions: [
        { categoryId: catB!.id, payeeId: p2!.id, amountMilliunits: -30_000n },
        { categoryId: catB!.id, payeeId: p1!.id, amountMilliunits: -20_000n },
      ],
    });

    const mergeSnap = await mergePayees(plan.id, {
      targetPayeeId: p1!.id,
      sourcePayeeIds: [p2!.id],
      newName: "Coffee Merged",
    });
    const subsAfterMerge = await db
      .select()
      .from(scheduledSubTransactions)
      .where(eq(scheduledSubTransactions.scheduledTransactionId, schedSplit.id));
    expect(subsAfterMerge.every((s) => s.payeeId === p1!.id)).toBe(true);

    await unmergePayees(plan.id, mergeSnap);
    const subsAfterUnmerge = await db
      .select()
      .from(scheduledSubTransactions)
      .where(eq(scheduledSubTransactions.scheduledTransactionId, schedSplit.id));
    expect(subsAfterUnmerge.some((s) => s.payeeId === p2!.id)).toBe(true);

    const delSnap = await deletePayee(plan.id, p2!.id);
    const detailedAfterDel = await listPayeesDetailed(plan.id);
    expect(detailedAfterDel.some((p) => p.id === p2!.id)).toBe(false);

    await restorePayee(plan.id, delSnap);
    const detailedAfterRestore = await listPayeesDetailed(plan.id);
    expect(detailedAfterRestore.some((p) => p.id === p2!.id)).toBe(true);
    const subsAfterRestore = await db
      .select()
      .from(scheduledSubTransactions)
      .where(eq(scheduledSubTransactions.scheduledTransactionId, schedSplit.id));
    expect(subsAfterRestore.some((s) => s.payeeId === p2!.id)).toBe(true);
  });
});
