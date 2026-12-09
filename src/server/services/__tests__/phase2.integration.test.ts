import { afterAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { moneyMoveLogs, plans, transactions, users } from "@/db/schema";
import { hashPassword } from "@/lib/auth/password";
import {
  createPlan,
  exportPlanZip,
  getFlagLabels,
  makeFreshStart,
  updateFlagLabels,
} from "@/server/services/plan.service";
import {
  createAccount,
  listAccountsWithBalances,
} from "@/server/services/account.service";
import {
  createFocusedView,
  executeAutoAssign,
  getBudgetMonthView,
  listRecentMoves,
  restoreBatchAssignments,
  setBudgetMonthNote,
  setTargetSnoozed,
  upsertTarget,
} from "@/server/services/budget.service";
import {
  bulkActionTransactions,
  createTransaction,
  listTransactions,
} from "@/server/services/transaction.service";
import {
  createScheduledTransaction,
  enterScheduledNow,
  listScheduledTransactions,
} from "@/server/services/scheduled.service";
import {
  addPayeeRenamingRule,
  listPayeesDetailed,
  mergePayees,
  updatePayee,
} from "@/server/services/payee.service";
import {
  commitImportRows,
  previewImportFile,
} from "@/server/services/import.service";
import {
  getAgeOfMoneyReport,
  getSpendingTrendsReport,
} from "@/server/services/report.service";
import { currentMonthKey, todayIsoDate } from "@/domain/formatting";

const createdUserIds: string[] = [];

afterAll(async () => {
  for (const uid of createdUserIds) {
    await db.delete(users).where(eq(users.id, uid));
  }
});

describe("Phase 2 PostgreSQL ACID services", () => {
  it("exercises unified targets, snooze, scheduled outflows, auto-assign, file import, payee merge, bulk ops, reports, export & fresh start", async () => {
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const hash = await hashPassword("Phase2Pass123!");
    const [user] = await db
      .insert(users)
      .values({
        email: `phase2-${suffix}@envelo.test`,
        passwordHash: hash,
        displayName: "Phase2Tester",
      })
      .returning();
    createdUserIds.push(user!.id);

    const plan = await createPlan(user!.id, {
      name: "Phase2 Plan",
      currencyCode: "USD",
      currencyPlacement: "before",
      numberFormat: "comma_dot",
      dateFormat: "MM/DD/YYYY",
    });

    const checking = await createAccount(plan.id, {
      name: "Checking",
      accountType: "checking",
      startingBalanceMilliunits: 6_000_000n, // $6,000
    });
    const savings = await createAccount(plan.id, {
      name: "Savings",
      accountType: "savings",
      startingBalanceMilliunits: 2_000_000n,
    });

    const ym = currentMonthKey();
    const today = todayIsoDate();
    const budget0 = await getBudgetMonthView(plan.id, ym);
    const allCats = budget0.groups.flatMap((g) => g.categories);
    const groceries = allCats.find((c) => c.name === "Groceries")!;
    const rent = allCats.find((c) => c.name === "Rent / Mortgage")!;
    const dining = allCats.find((c) => c.name === "Dining Out")!;

    // 1. Month Note + Unified Targets (Weekly + Monthly) + Snooze
    await setBudgetMonthNote(plan.id, ym, "Focus on saving for trip");
    await upsertTarget(plan.id, groceries.id, {
      cadence: "weekly",
      behavior: "set_aside",
      targetAmountMilliunits: 100_000n, // $100/week -> $400 or $500 depending on weekdays
      dayOfWeek: 5, // Friday
    });
    await upsertTarget(plan.id, rent.id, {
      cadence: "monthly",
      behavior: "refill",
      targetAmountMilliunits: 1_500_000n,
      dayOfMonth: 1,
    });

    // Scheduled transaction for Dining Out in this month (no explicit target -> still drives underfunded!)
    const sched = await createScheduledTransaction(plan.id, {
      accountId: checking.id,
      nextOccurrenceDate: `${ym}-28`,
      frequency: "monthly",
      payeeName: "Monthly Dinner Club",
      categoryId: dining.id,
      memo: "Upcoming bill",
      amountMilliunits: -120_000n,
    });
    const schedList = await listScheduledTransactions(plan.id);
    expect(schedList.length).toBe(1);

    const budget1 = await getBudgetMonthView(plan.id, ym);
    expect(budget1.monthNote).toBe("Focus on saving for trip");
    const diningRow = budget1.groups
      .flatMap((g) => g.categories)
      .find((c) => c.id === dining.id)!;
    expect(diningRow.scheduledOutflows).toBe("120000");
    expect(diningRow.autoAssign.underfunded).toBe("120000");

    // Snooze Rent target -> underfunded becomes 0 for Rent
    await setTargetSnoozed(plan.id, rent.id, ym, true);
    const budgetSnoozed = await getBudgetMonthView(plan.id, ym);
    const rentSnoozed = budgetSnoozed.groups
      .flatMap((g) => g.categories)
      .find((c) => c.id === rent.id)!;
    expect(rentSnoozed.targetSnoozed).toBe(true);
    expect(rentSnoozed.autoAssign.underfunded).toBe("0");

    // Unsnooze Rent and run Auto-Assign Underfunded globally
    await setTargetSnoozed(plan.id, rent.id, ym, false);
    const autoRes = await executeAutoAssign(plan.id, ym, "underfunded");
    expect(autoRes.updatedCount).toBeGreaterThanOrEqual(3); // Groceries, Rent, Dining

    // Verify shared batchId in money_move_logs & Recent Moves API
    const logs = await db
      .select()
      .from(moneyMoveLogs)
      .where(eq(moneyMoveLogs.planId, plan.id));
    const autoLogs = logs.filter((l) => l.moveType === "auto_assigned");
    expect(autoLogs.length).toBe(autoRes.updatedCount);
    const uniqueBatches = new Set(autoLogs.map((l) => l.batchId));
    expect(uniqueBatches.size).toBe(1);

    const recentMoves = await listRecentMoves(plan.id);
    expect(recentMoves.length).toBeGreaterThanOrEqual(3);

    // Undo via restoreBatchAssignments and verify Groceries returns to 0
    await restoreBatchAssignments(
      plan.id,
      ym,
      autoRes.previousAssignments.map((p) => ({
        categoryId: p.categoryId,
        assignedMilliunits: BigInt(p.assignedMilliunits),
      })),
    );
    const afterUndo = await getBudgetMonthView(plan.id, ym);
    const grocAfterUndo = afterUndo.groups
      .flatMap((g) => g.categories)
      .find((c) => c.id === groceries.id)!;
    expect(grocAfterUndo.assigned).toBe("0");

    // Re-apply auto-assign so funds exist for spending tests
    await executeAutoAssign(plan.id, ym, "underfunded");

    // 2. Focused Views CRUD
    const fv = await createFocusedView(plan.id, {
      name: "Essentials",
      categoryIds: [groceries.id, rent.id],
    });
    const budgetWithViews = await getBudgetMonthView(plan.id, ym);
    expect(
      budgetWithViews.focusedViews.some(
        (v) => v.id === fv.id && v.categoryIds.length === 2,
      ),
    ).toBe(true);

    // 3. Enter Scheduled Now -> creates unapproved tx & advances scheduled next date
    const entered = await enterScheduledNow(plan.id, sched.id);
    expect(entered.transactionId).toBeTruthy();
    const schedAfter = await listScheduledTransactions(plan.id);
    expect(schedAfter[0]!.nextOccurrenceDate > `${ym}-28`).toBe(true);

    const txAfterEnter = await listTransactions(plan.id, {
      accountId: checking.id,
    });
    const enteredRow = txAfterEnter.transactions.find(
      (t) => t.id === entered.transactionId,
    )!;
    expect(enteredRow.approved).toBe(false);

    // 4. Payee Manager: create 2 payees, merge them, add renaming rule & auto-category
    await createTransaction(plan.id, {
      accountId: checking.id,
      date: today,
      payeeName: "WHOLE FOODS #102",
      categoryId: groceries.id,
      amountMilliunits: -64_500n,
      cleared: "uncleared",
    });
    await createTransaction(plan.id, {
      accountId: checking.id,
      date: today,
      payeeName: "Whole Foods Market",
      categoryId: groceries.id,
      amountMilliunits: -40_000n,
      cleared: "cleared",
    });

    const payeesBefore = await listPayeesDetailed(plan.id);
    const wfA = payeesBefore.find((p) => p.name === "WHOLE FOODS #102")!;
    const wfB = payeesBefore.find((p) => p.name === "Whole Foods Market")!;

    await mergePayees(plan.id, {
      targetPayeeId: wfB.id,
      sourcePayeeIds: [wfA.id],
      newName: "Whole Foods",
    });
    await updatePayee(plan.id, wfB.id, { autoCategoryId: groceries.id });
    await addPayeeRenamingRule(plan.id, wfB.id, {
      matchType: "contains",
      matchValue: "WHOLEFDS",
    });

    const payeesAfter = await listPayeesDetailed(plan.id);
    const wfMerged = payeesAfter.find((p) => p.id === wfB.id)!;
    expect(wfMerged.name).toBe("Whole Foods");
    expect(wfMerged.transactionCount).toBe(2);
    expect(wfMerged.rules.length).toBe(1);

    // 5. File Import (CSV): renaming rule, auto-categorize, ±10-day manual match & import_id dedup
    const csvContent = [
      "Date,Payee,Memo,Outflow,Inflow",
      `${today},WHOLEFDS #999,Weekly run,64.50,`, // matches manual -$64.50 tx!
      `${today},WHOLEFDS #999,Extra veggies,22.00,`, // new row renamed to Whole Foods & auto-categorized to Groceries!
    ].join("\n");

    const preview1 = await previewImportFile(plan.id, checking.id, {
      fileName: "bank.csv",
      content: csvContent,
    });
    expect(preview1.counts.matchedCount).toBe(1);
    expect(preview1.counts.newCount).toBe(1);
    expect(preview1.items[1]!.resolvedPayeeName).toBe("Whole Foods");
    expect(preview1.items[1]!.categoryId).toBe(groceries.id);

    const committed = await commitImportRows(
      plan.id,
      checking.id,
      preview1.items.map((item) => ({
        date: item.date,
        resolvedPayeeId: item.resolvedPayeeId,
        resolvedPayeeName: item.resolvedPayeeName,
        categoryId: item.categoryId,
        memo: item.memo,
        amountMilliunits: BigInt(item.amountMilliunits),
        importId: item.importId,
        status: item.status,
        matchedTransactionId: item.matchedTransactionId,
      })),
    );
    expect(committed.matchedCount).toBe(1);
    expect(committed.importedCount).toBe(1);

    // Re-importing the exact same file should mark both as duplicate
    const preview2 = await previewImportFile(plan.id, checking.id, {
      fileName: "bank.csv",
      content: csvContent,
    });
    expect(preview2.counts.duplicateCount).toBeGreaterThanOrEqual(1);

    // 6. Bulk Operations: set_flag, duplicate, approve_all, move_account
    const allTxNow = await listTransactions(plan.id, { accountId: checking.id });
    const unapprovedTxs = allTxNow.transactions.filter((t) => !t.approved);
    expect(unapprovedTxs.length).toBeGreaterThanOrEqual(2);

    await bulkActionTransactions(plan.id, {
      action: "set_flag",
      transactionIds: [unapprovedTxs[0]!.id],
      flagColor: "purple",
    });
    await bulkActionTransactions(plan.id, {
      action: "approve_all",
      accountId: checking.id,
    });

    const afterApprove = await listTransactions(plan.id, {
      accountId: checking.id,
    });
    expect(afterApprove.transactions.filter((t) => !t.approved).length).toBe(0);
    expect(
      afterApprove.transactions.find((t) => t.id === unapprovedTxs[0]!.id)
        ?.flagColor,
    ).toBe("purple");

    // 7. Custom Flag Labels
    const updatedFlags = await updateFlagLabels(plan.id, {
      purple: "Reimbursable",
    });
    expect(updatedFlags.purple).toBe("Reimbursable");
    const fetchedFlags = await getFlagLabels(plan.id);
    expect(fetchedFlags.purple).toBe("Reimbursable");

    // 8. Phase 2 Reflect Reports (Spending Trends & Age of Money)
    const trends = await getSpendingTrendsReport(plan.id, {
      startMonth: ym,
      endMonth: ym,
    });
    expect(trends.months.some((m) => m.monthKey === ym)).toBe(true);
    expect(BigInt(trends.totalSpending)).toBeGreaterThan(0n);

    const aom = await getAgeOfMoneyReport(plan.id, {
      endMonth: ym,
      rangeMonths: 6,
    });
    expect(aom.currentAgeDays).not.toBeNull();
    expect(aom.points.length).toBeGreaterThanOrEqual(1);

    // 9. Export Plan ZIP (valid PK header)
    const zipExport = await exportPlanZip(plan.id);
    expect(zipExport.fileName.endsWith(".zip")).toBe(true);
    expect(zipExport.zipBytes[0]).toBe(0x50); // 'P'
    expect(zipExport.zipBytes[1]).toBe(0x4b); // 'K'
    expect(zipExport.zipBytes.length).toBeGreaterThan(200);

    // 10. Make a Fresh Start (Flow 8)
    const freshPlan = await makeFreshStart(plan.id, user!.id, {
      newPlanName: "Phase2 Fresh 2026",
    });
    expect(freshPlan.id).not.toBe(plan.id);
    expect(freshPlan.name).toBe("Phase2 Fresh 2026");

    // Old plan is archived and retains its transactions
    const [archivedRow] = await db
      .select()
      .from(plans)
      .where(eq(plans.id, plan.id));
    expect(archivedRow?.isArchived).toBe(true);
    const oldTxs = await db
      .select()
      .from(transactions)
      .where(eq(transactions.planId, plan.id));
    expect(oldTxs.length).toBeGreaterThan(0);

    // Fresh plan has zeroed accounts, preserved flags, targets, views, scheduled, and payees
    const freshAccounts = await listAccountsWithBalances(freshPlan.id);
    expect(freshAccounts.length).toBe(2);
    expect(freshAccounts.every((a) => a.workingBalance === "0")).toBe(true);

    const freshFlags = await getFlagLabels(freshPlan.id);
    expect(freshFlags.purple).toBe("Reimbursable");

    const freshSched = await listScheduledTransactions(freshPlan.id);
    expect(freshSched.length).toBe(1);

    const freshBudget = await getBudgetMonthView(freshPlan.id, ym);
    expect(
      freshBudget.focusedViews.some((v) => v.name === "Essentials"),
    ).toBe(true);
    const freshGroc = freshBudget.groups
      .flatMap((g) => g.categories)
      .find((c) => c.name === "Groceries")!;
    expect(freshGroc.target?.cadence).toBe("weekly");
    expect(freshGroc.assigned).toBe("0");

    // Ensure unused variable warning doesn't happen for savings
    expect(savings.id).toBeTruthy();
  });
});
