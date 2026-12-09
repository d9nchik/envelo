import { eq } from "drizzle-orm";
import { db } from "@/db";
import {
  accounts,
  categories,
  categoryGroups,
  payees,
  subTransactions,
  transactions,
} from "@/db/schema";
import {
  computeAgeOfMoney,
  computeIncomeVsExpense,
  computeNetWorth,
  computeSpendingBreakdown,
  computeSpendingTrends,
  type ReportSubTransaction,
  type ReportTransaction,
} from "@/domain/reports-engine";

async function loadReportDataset(planId: string) {
  const [accRows, grpRows, catRows, payeeRows, txRows, subRows] =
    await Promise.all([
      db.select().from(accounts).where(eq(accounts.planId, planId)),
      db.select().from(categoryGroups).where(eq(categoryGroups.planId, planId)),
      db.select().from(categories).where(eq(categories.planId, planId)),
      db.select().from(payees).where(eq(payees.planId, planId)),
      db.select().from(transactions).where(eq(transactions.planId, planId)),
      db
        .select()
        .from(subTransactions)
        .where(eq(subTransactions.planId, planId)),
    ]);

  const subsByTx = new Map<string, ReportSubTransaction[]>();
  for (const s of subRows) {
    const arr = subsByTx.get(s.transactionId) ?? [];
    arr.push({
      id: s.id,
      transactionId: s.transactionId,
      categoryId: s.categoryId,
      payeeId: s.payeeId,
      memo: s.memo,
      amountMilliunits: s.amountMilliunits,
      transferTransactionId: s.transferTransactionId,
    });
    subsByTx.set(s.transactionId, arr);
  }

  const reportTxs: ReportTransaction[] = txRows.map((t) => ({
    id: t.id,
    accountId: t.accountId,
    date: t.date,
    payeeId: t.payeeId,
    categoryId: t.categoryId,
    memo: t.memo,
    amountMilliunits: t.amountMilliunits,
    isSplit: t.isSplit,
    transferTransactionId: t.transferTransactionId,
    subTransactions: subsByTx.get(t.id),
  }));

  return { accRows, grpRows, catRows, payeeRows, reportTxs };
}

export async function getSpendingBreakdownReport(
  planId: string,
  params: {
    startDate: string;
    endDate: string;
    accountIds?: string[];
    categoryIds?: string[];
  },
) {
  const { grpRows, catRows, payeeRows, reportTxs } =
    await loadReportDataset(planId);
  const res = computeSpendingBreakdown({
    transactions: reportTxs,
    categories: catRows,
    categoryGroups: grpRows,
    payees: payeeRows,
    filter: params,
  });

  return {
    totalSpending: res.totalSpending.toString(),
    averageMonthlySpending: res.averageMonthlySpending.toString(),
    averageDailySpending: res.averageDailySpending.toString(),
    mostFrequentCategory: res.mostFrequentCategory,
    largestOutflow: res.largestOutflow
      ? {
          ...res.largestOutflow,
          amount: res.largestOutflow.amount.toString(),
        }
      : null,
    byCategory: res.byCategory.map((r) => ({
      ...r,
      totalMilliunits: r.totalMilliunits.toString(),
    })),
    byGroup: res.byGroup.map((r) => ({
      ...r,
      totalMilliunits: r.totalMilliunits.toString(),
    })),
    positiveInflowCategories: res.positiveInflowCategories.map((r) => ({
      ...r,
      totalMilliunits: r.totalMilliunits.toString(),
    })),
  };
}

export async function getNetWorthReport(
  planId: string,
  params: {
    startMonth: string;
    endMonth: string;
    accountIds?: string[];
  },
) {
  const { accRows, reportTxs } = await loadReportDataset(planId);
  const res = computeNetWorth({
    accounts: accRows,
    transactions: reportTxs,
    startMonth: params.startMonth,
    endMonth: params.endMonth,
    accountIds: params.accountIds,
  });

  return {
    currentNetWorth: res.currentNetWorth.toString(),
    currentAssets: res.currentAssets.toString(),
    currentDebts: res.currentDebts.toString(),
    changeInNetWorth: res.changeInNetWorth.toString(),
    changeInNetWorthPct: res.changeInNetWorthPct,
    months: res.months.map((m) => ({
      monthKey: m.monthKey,
      assets: m.assets.toString(),
      debts: m.debts.toString(),
      netWorth: m.netWorth.toString(),
      monthlyChange: m.monthlyChange.toString(),
      monthlyChangePct: m.monthlyChangePct,
    })),
  };
}

export async function getIncomeVsExpenseReport(
  planId: string,
  params: {
    startMonth: string;
    endMonth: string;
    accountIds?: string[];
    categoryIds?: string[];
  },
) {
  const { grpRows, catRows, payeeRows, reportTxs } =
    await loadReportDataset(planId);
  const res = computeIncomeVsExpense({
    transactions: reportTxs,
    categories: catRows,
    categoryGroups: grpRows,
    payees: payeeRows,
    startMonth: params.startMonth,
    endMonth: params.endMonth,
    accountIds: params.accountIds,
    categoryIds: params.categoryIds,
  });

  const serializeRow = (r: typeof res.totalIncome) => ({
    id: r.id,
    name: r.name,
    byMonth: Object.fromEntries(
      Object.entries(r.byMonth).map(([k, v]) => [k, v.toString()]),
    ),
    average: r.average.toString(),
    total: r.total.toString(),
  });

  return {
    months: res.months,
    incomeRows: res.incomeRows.map(serializeRow),
    totalIncome: serializeRow(res.totalIncome),
    expenseGroups: res.expenseGroups.map((g) => ({
      ...serializeRow(g),
      categories: g.categories.map(serializeRow),
    })),
    totalExpense: serializeRow(res.totalExpense),
    netIncome: serializeRow(res.netIncome),
  };
}

export async function getSpendingTrendsReport(
  planId: string,
  params: {
    startMonth: string;
    endMonth: string;
    accountIds?: string[];
    categoryIds?: string[];
  },
) {
  const { catRows, reportTxs } = await loadReportDataset(planId);
  const res = computeSpendingTrends({
    transactions: reportTxs,
    categories: catRows,
    startMonth: params.startMonth,
    endMonth: params.endMonth,
    accountIds: params.accountIds,
    categoryIds: params.categoryIds,
  });

  return {
    totalSpending: res.totalSpending.toString(),
    averageMonthlySpending: res.averageMonthlySpending.toString(),
    months: res.months.map((m) => ({
      monthKey: m.monthKey,
      totalSpending: m.totalSpending.toString(),
      deltaFromAverage: m.deltaFromAverage.toString(),
      deltaPct: m.deltaPct,
    })),
  };
}

export async function getAgeOfMoneyReport(
  planId: string,
  params: {
    endMonth: string;
    rangeMonths: 6 | 12 | 24;
  },
) {
  const { accRows, reportTxs } = await loadReportDataset(planId);
  return computeAgeOfMoney({
    accounts: accRows,
    transactions: reportTxs,
    endMonth: params.endMonth,
    rangeMonths: params.rangeMonths,
  });
}
