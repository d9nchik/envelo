import { afterAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { moneyMoveLogs, transactions, users } from "@/db/schema";
import { hashPassword } from "@/lib/auth/password";
import { requirePlanAccess } from "@/lib/auth/plan-guard";
import { createPlan } from "@/server/services/plan.service";
import {
  createAccount,
  listAccountsWithBalances,
  reconcileAccount,
  updateAccount,
} from "@/server/services/account.service";
import {
  getBudgetMonthView,
  moveMoney,
  setCategoryAssigned,
} from "@/server/services/budget.service";
import {
  createTransaction,
  deleteTransaction,
  listPayeeOptions,
  toggleTransactionCleared,
} from "@/server/services/transaction.service";
import { currentMonthKey, todayIsoDate } from "@/domain/formatting";

const createdUserIds: string[] = [];

afterAll(async () => {
  for (const uid of createdUserIds) {
    await db.delete(users).where(eq(users.id, uid));
  }
});

describe("PostgreSQL ACID services & tenant isolation", () => {
  it("runs Flows 1-4 & 7 end-to-end against PostgreSQL and enforces tenant isolation", async () => {
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const hash = await hashPassword("TestPass123!");

    const [userA] = await db
      .insert(users)
      .values({
        email: `alice-${suffix}@envelo.test`,
        passwordHash: hash,
        displayName: "Alice",
      })
      .returning();
    const [userB] = await db
      .insert(users)
      .values({
        email: `bob-${suffix}@envelo.test`,
        passwordHash: hash,
        displayName: "Bob",
      })
      .returning();

    createdUserIds.push(userA!.id, userB!.id);

    // 1. Create Plan & verify tenant isolation (NFR-009)
    const plan = await createPlan(userA!.id, {
      name: "Alice Household",
      currencyCode: "USD",
      currencyPlacement: "before",
      numberFormat: "comma_dot",
      dateFormat: "MM/DD/YYYY",
    });

    await expect(requirePlanAccess(userA!.id, plan.id)).resolves.toBeDefined();
    await expect(requirePlanAccess(userB!.id, plan.id)).rejects.toMatchObject({
      status: 404,
    });

    // 2. Flow 1: Add Checking ($5,000) & Visa (-$300)
    const checking = await createAccount(plan.id, {
      name: "Checking",
      accountType: "checking",
      startingBalanceMilliunits: 5_000_000n,
    });
    const visa = await createAccount(plan.id, {
      name: "Visa",
      accountType: "credit_card",
      startingBalanceMilliunits: -300_000n,
    });
    expect(visa.paymentCategoryId).toBeTruthy();

    const ym = currentMonthKey();
    const initialBudget = await getBudgetMonthView(plan.id, ym);
    expect(initialBudget.readyToAssign).toBe("5000000");

    const groceries = initialBudget.groups
      .flatMap((g) => g.categories)
      .find((c) => c.name === "Groceries")!;
    const dining = initialBudget.groups
      .flatMap((g) => g.categories)
      .find((c) => c.name === "Dining Out")!;

    // Assign $200 to Groceries, $120 to Dining Out
    await setCategoryAssigned(plan.id, groceries.id, ym, 200_000n);
    await setCategoryAssigned(plan.id, dining.id, ym, 120_000n);

    // 3. Flow 2: Cash overspending ($250 on Groceries) -> Cover $50 from Dining Out
    const spendTx = await createTransaction(plan.id, {
      accountId: checking.id,
      date: todayIsoDate(),
      payeeName: "Fresh Market",
      categoryId: groceries.id,
      amountMilliunits: -250_000n,
      cleared: "cleared",
    });

    const overspentBudget = await getBudgetMonthView(plan.id, ym);
    const overGroc = overspentBudget.groups
      .flatMap((g) => g.categories)
      .find((c) => c.id === groceries.id)!;
    expect(overGroc.available).toBe("-50000");
    expect(overGroc.cashOverspent).toBe("-50000");

    await moveMoney(plan.id, ym, {
      sourceCategoryId: dining.id,
      targetCategoryId: groceries.id,
      amountMilliunits: 50_000n,
    });

    const coveredBudget = await getBudgetMonthView(plan.id, ym);
    const covGroc = coveredBudget.groups
      .flatMap((g) => g.categories)
      .find((c) => c.id === groceries.id)!;
    expect(covGroc.available).toBe("0");

    const moveLogs = await db
      .select()
      .from(moneyMoveLogs)
      .where(eq(moneyMoveLogs.planId, plan.id));
    expect(moveLogs.some((l) => l.moveType === "moved")).toBe(true);

    // 4. Flow 3: Budgeted Credit Card Spending ($60 from Dining Out) + Card Payment Transfer
    await createTransaction(plan.id, {
      accountId: visa.id,
      date: todayIsoDate(),
      payeeName: "Bistro",
      categoryId: dining.id,
      amountMilliunits: -60_000n,
      cleared: "cleared",
    });

    const afterCcSpend = await getBudgetMonthView(plan.id, ym);
    const ccPayCat = afterCcSpend.groups
      .flatMap((g) => g.categories)
      .find((c) => c.id === visa.paymentCategoryId)!;
    expect(ccPayCat.available).toBe("60000");

    const payees = await listPayeeOptions(plan.id);
    const visaTransferPayee = payees.find(
      (p) => p.isTransferPayee && p.transferAccountId === visa.id,
    )!;
    const payTx = await createTransaction(plan.id, {
      accountId: checking.id,
      date: todayIsoDate(),
      payeeId: visaTransferPayee.id,
      amountMilliunits: -60_000n,
      cleared: "cleared",
    });

    const afterCcPay = await getBudgetMonthView(plan.id, ym);
    const ccPayCatAfter = afterCcPay.groups
      .flatMap((g) => g.categories)
      .find((c) => c.id === visa.paymentCategoryId)!;
    expect(ccPayCatAfter.available).toBe("0");

    // Verify paired transfer exists in Visa register
    const visaTxs = await db
      .select()
      .from(transactions)
      .where(eq(transactions.accountId, visa.id));
    expect(visaTxs.some((t) => t.transferTransactionId === payTx.id)).toBe(true);

    // 5. Flow 4: Split transaction sum validation rejects mismatch
    await expect(
      createTransaction(plan.id, {
        accountId: checking.id,
        date: todayIsoDate(),
        payeeName: "Superstore",
        amountMilliunits: -150_000n,
        isSplit: true,
        subTransactions: [
          { categoryId: groceries.id, amountMilliunits: -100_000n },
          { categoryId: dining.id, amountMilliunits: -40_000n }, // mismatch!
        ],
      }),
    ).rejects.toMatchObject({ code: "SPLIT_SUM_MISMATCH" });

    // 6. Flow 7: Reconcile Checking locks cleared txns & enforces Reconciled guard
    const balancesBeforeRec = await listAccountsWithBalances(plan.id);
    const chkBal = balancesBeforeRec.find((a) => a.id === checking.id)!;
    const recRes = await reconcileAccount(plan.id, checking.id, {
      actualClearedBalanceMilliunits: BigInt(chkBal.clearedBalance),
      createAdjustment: false,
    });
    expect(recRes.reconciledCount).toBeGreaterThanOrEqual(3);

    // Attempting to unlock or delete reconciled tx without confirm throws 409
    await expect(
      toggleTransactionCleared(plan.id, spendTx.id, false),
    ).rejects.toMatchObject({ code: "RECONCILED_CONFIRM_REQUIRED" });

    await expect(
      deleteTransaction(plan.id, spendTx.id, false),
    ).rejects.toMatchObject({ code: "RECONCILED_CONFIRM_REQUIRED" });

    // 7. Closed accounts are excluded from selectable transfer payees and restored on reopen
    await updateAccount(plan.id, visa.id, { closed: true });
    const payeesAfterClose = await listPayeeOptions(plan.id);
    expect(
      payeesAfterClose.some(
        (p) => p.isTransferPayee && p.transferAccountId === visa.id,
      ),
    ).toBe(false);
    expect(
      payeesAfterClose.some(
        (p) => p.isTransferPayee && p.transferAccountId === checking.id,
      ),
    ).toBe(true);

    await updateAccount(plan.id, visa.id, { closed: false });
    const payeesAfterReopen = await listPayeeOptions(plan.id);
    expect(
      payeesAfterReopen.some(
        (p) => p.isTransferPayee && p.transferAccountId === visa.id,
      ),
    ).toBe(true);
  });
});
