import crypto from "node:crypto";
import { and, asc, desc, eq, gte, inArray } from "drizzle-orm";
import { db } from "@/db";
import {
  accounts,
  budgetMonths,
  categories,
  categoryGroups,
  categoryMonthBudgets,
  focusedViews,
  moneyMoveLogs,
  payees,
  plans,
  scheduledSubTransactions,
  scheduledTransactions,
  subTransactions,
  targets,
  transactions,
} from "@/db/schema";
import {
  computeAccountBalances,
  computeBudgetState,
  computeMaxAccessibleMonth,
  type EngineSubTransaction,
  type EngineTransaction,
} from "@/domain/budget-engine";
import {
  evaluateCategoryTarget,
  resolveTargetCycleStartMonth,
  type TargetBehavior,
  type TargetCadence,
} from "@/domain/target-engine";
import { isSystemCreditBalanceRow } from "@/domain/register-search";
import {
  addMonths,
  currentMonthKey,
  dateToMonthKey,
  parseMonthKey,
  todayIsoDate,
} from "@/domain/formatting";
import { computeDaysOfBuffering } from "@/domain/reports-engine";
import {
  countOccurrencesInMonthRange,
  getOccurrencesInMonth,
} from "@/domain/scheduled-dates";
import { absBigInt, maxBigInt, minBigInt } from "@/domain/milliunits";
import type {
  AutoAssignStrategy,
  BudgetMonthViewDTO,
  CategoryAutoAssignMetricsDTO,
  CategoryBudgetRowDTO,
  CategoryGroupBudgetDTO,
  CategoryOptionDTO,
  CategoryScheduledItemDTO,
  CreditCardCategoryDetailsDTO,
  FocusedViewDTO,
  MoneyMoveLogDTO,
  PairedLoanSummaryDTO,
} from "@/lib/types";
import { HttpError } from "@/lib/http";

export async function getBudgetMonthView(
  planId: string,
  monthKey: string,
): Promise<BudgetMonthViewDTO> {
  parseMonthKey(monthKey);

  const [
    planRows,
    accRows,
    groupRows,
    catRows,
    targetRows,
    assignmentRows,
    txRows,
    subRows,
    monthNoteRows,
    schedRows,
    schedSubRows,
    viewRows,
    payeeRows,
  ] = await Promise.all([
    db
      .select({
        expectedMonthlyIncomeMilliunits: plans.expectedMonthlyIncomeMilliunits,
      })
      .from(plans)
      .where(eq(plans.id, planId))
      .limit(1),
    db.select().from(accounts).where(eq(accounts.planId, planId)),
    db
      .select()
      .from(categoryGroups)
      .where(eq(categoryGroups.planId, planId))
      .orderBy(asc(categoryGroups.sortOrder), asc(categoryGroups.name)),
    db
      .select()
      .from(categories)
      .where(eq(categories.planId, planId))
      .orderBy(asc(categories.sortOrder), asc(categories.name)),
    db.select().from(targets).where(eq(targets.planId, planId)),
    db
      .select()
      .from(categoryMonthBudgets)
      .where(eq(categoryMonthBudgets.planId, planId)),
    db.select().from(transactions).where(eq(transactions.planId, planId)),
    db.select().from(subTransactions).where(eq(subTransactions.planId, planId)),
    db
      .select()
      .from(budgetMonths)
      .where(
        and(eq(budgetMonths.planId, planId), eq(budgetMonths.monthKey, monthKey)),
      )
      .limit(1),
    db
      .select()
      .from(scheduledTransactions)
      .where(eq(scheduledTransactions.planId, planId)),
    db
      .select()
      .from(scheduledSubTransactions)
      .where(eq(scheduledSubTransactions.planId, planId)),
    db
      .select()
      .from(focusedViews)
      .where(eq(focusedViews.planId, planId))
      .orderBy(asc(focusedViews.sortOrder), asc(focusedViews.name)),
    db.select().from(payees).where(eq(payees.planId, planId)),
  ]);

  const payeeNameById = new Map(payeeRows.map((p) => [p.id, p.name]));
  const catNameById = new Map(catRows.map((c) => [c.id, c.name]));
  const INTEREST_RE = /\b(interest|finance charge)\b/i;
  const looksLikeInterest = (
    payeeId: string | null,
    catId: string | null,
    memo: string,
  ): boolean => {
    const pName = payeeId ? (payeeNameById.get(payeeId) ?? "") : "";
    const cName = catId ? (catNameById.get(catId) ?? "") : "";
    return INTEREST_RE.test(pName) || INTEREST_RE.test(cName) || INTEREST_RE.test(memo);
  };

  const subsByTxId = new Map<string, EngineSubTransaction[]>();
  for (const s of subRows) {
    const arr = subsByTxId.get(s.transactionId) ?? [];
    arr.push({
      id: s.id,
      transactionId: s.transactionId,
      categoryId: s.categoryId,
      amountMilliunits: s.amountMilliunits,
      transferTransactionId: s.transferTransactionId,
      isInterestCharge: looksLikeInterest(s.payeeId, s.categoryId, s.memo),
    });
    subsByTxId.set(s.transactionId, arr);
  }

  const accById = new Map(accRows.map((a) => [a.id, a]));

  const engineTxs: EngineTransaction[] = txRows.map((t) => {
    const acc = accById.get(t.accountId);
    const pName = t.payeeId ? payeeNameById.get(t.payeeId) : undefined;
    return {
      id: t.id,
      accountId: t.accountId,
      date: t.date,
      categoryId: t.categoryId,
      amountMilliunits: t.amountMilliunits,
      cleared: t.cleared,
      isSplit: t.isSplit,
      transferTransactionId: t.transferTransactionId,
      transferSubTransactionId: t.transferSubTransactionId,
      isInterestCharge: looksLikeInterest(t.payeeId, t.categoryId, t.memo),
      isSystemBalanceAdjustment: isSystemCreditBalanceRow(
        acc?.accountGroup,
        pName,
      ),
      subTransactions: subsByTxId.get(t.id),
    };
  });

  const accountBalances = computeAccountBalances(accRows, engineTxs);
  const pairedLoanByCatId = new Map<string, PairedLoanSummaryDTO>();
  for (const acc of accRows) {
    if (acc.accountGroup === "loan" && acc.pairedCategoryId && !acc.closed) {
      pairedLoanByCatId.set(acc.pairedCategoryId, {
        accountId: acc.id,
        accountName: acc.name,
        workingBalance: (accountBalances[acc.id]?.workingBalance ?? 0n).toString(),
        interestRateBps: acc.interestRateBps ?? null,
        minimumPaymentMilliunits:
          acc.minimumPaymentMilliunits !== null &&
          acc.minimumPaymentMilliunits !== undefined
            ? acc.minimumPaymentMilliunits.toString()
            : null,
        escrowMilliunits:
          acc.escrowMilliunits !== null && acc.escrowMilliunits !== undefined
            ? acc.escrowMilliunits.toString()
            : null,
      });
    }
  }

  const engineResult = computeBudgetState({
    accounts: accRows,
    categories: catRows,
    transactions: engineTxs,
    assignments: assignmentRows,
    viewedMonth: monthKey,
  });

  // Compute next month state for Cost to Be Me next-month projection (FR-036)
  const nextMonthKey = addMonths(monthKey, 1);
  const nextMonthResult = computeBudgetState({
    accounts: accRows,
    categories: catRows,
    transactions: engineTxs,
    assignments: assignmentRows,
    viewedMonth: nextMonthKey,
  });

  const nowMonthKey = currentMonthKey();
  const isFutureViewedMonth = monthKey > nowMonthKey;
  const isFutureNextMonth = nextMonthKey > nowMonthKey;

  const computeCycleContext = (
    catId: string,
    target: (typeof targetRows)[number] | null | undefined,
    evalMonth: string,
    carryoverMap: Record<string, Record<string, bigint>>,
  ) => {
    if (!target || (target.cadence !== "yearly" && target.cadence !== "custom")) {
      return {};
    }
    const cycleStart = resolveTargetCycleStartMonth(target, evalMonth);
    let assignedPrior = 0n;
    for (const a of assignmentRows) {
      if (a.categoryId !== catId) continue;
      if (a.monthKey >= evalMonth) continue;
      if (cycleStart && a.monthKey < cycleStart) continue;
      assignedPrior += a.assignedMilliunits;
    }
    const cycleCarry =
      cycleStart && cycleStart <= nowMonthKey
        ? (carryoverMap[catId]?.[cycleStart] ?? 0n)
        : 0n;
    return {
      assignedPriorInCycleMilliunits: maxBigInt(0n, assignedPrior),
      cycleStartCarryoverMilliunits: maxBigInt(0n, cycleCarry),
    };
  };

  const targetByCatId = new Map(targetRows.map((t) => [t.categoryId, t]));

  // Scheduled outflows & upcoming occurrence badges in viewedMonth and nextMonth per category (FR-047, FR-094, FR-103)
  const schedSubsBySchedId = new Map<string, typeof schedSubRows>();
  for (const sub of schedSubRows) {
    const arr = schedSubsBySchedId.get(sub.scheduledTransactionId) ?? [];
    arr.push(sub);
    schedSubsBySchedId.set(sub.scheduledTransactionId, arr);
  }

  const scheduledOutflowsThisMonth = new Map<string, bigint>();
  const scheduledOutflowsNextMonth = new Map<string, bigint>();
  const priorScheduledOutflowsThisMonth = new Map<string, bigint>();
  const priorScheduledOutflowsNextMonth = new Map<string, bigint>();
  const scheduledCountThisMonth = new Map<string, number>();
  const scheduledItemsThisMonth = new Map<string, CategoryScheduledItemDTO[]>();
  const priorEndForViewedMonth = isFutureViewedMonth
    ? addMonths(monthKey, -1)
    : null;
  const priorEndForNextMonth = isFutureNextMonth ? monthKey : null;

  const recordSchedLeaf = (
    catId: string | null,
    amountMilli: bigint,
    curOcc: string[],
    nxtOcc: string[],
    priorCurCount: number,
    priorNxtCount: number,
    schedId: string,
    payeeName: string | null,
  ) => {
    if (!catId) return;
    if (curOcc.length > 0) {
      scheduledCountThisMonth.set(
        catId,
        (scheduledCountThisMonth.get(catId) ?? 0) + curOcc.length,
      );
      const items = scheduledItemsThisMonth.get(catId) ?? [];
      for (const dt of curOcc) {
        items.push({
          id: `${schedId}:${dt}`,
          date: dt,
          payeeName,
          amountMilliunits: amountMilli.toString(),
        });
      }
      scheduledItemsThisMonth.set(catId, items);
      if (amountMilli < 0n) {
        const outflow = absBigInt(amountMilli);
        scheduledOutflowsThisMonth.set(
          catId,
          (scheduledOutflowsThisMonth.get(catId) ?? 0n) +
            outflow * BigInt(curOcc.length),
        );
      }
    }
    if (nxtOcc.length > 0 && amountMilli < 0n) {
      const outflow = absBigInt(amountMilli);
      scheduledOutflowsNextMonth.set(
        catId,
        (scheduledOutflowsNextMonth.get(catId) ?? 0n) +
          outflow * BigInt(nxtOcc.length),
      );
    }
    if (priorCurCount > 0 && amountMilli < 0n) {
      const outflow = absBigInt(amountMilli);
      priorScheduledOutflowsThisMonth.set(
        catId,
        (priorScheduledOutflowsThisMonth.get(catId) ?? 0n) +
          outflow * BigInt(priorCurCount),
      );
    }
    if (priorNxtCount > 0 && amountMilli < 0n) {
      const outflow = absBigInt(amountMilli);
      priorScheduledOutflowsNextMonth.set(
        catId,
        (priorScheduledOutflowsNextMonth.get(catId) ?? 0n) +
          outflow * BigInt(priorNxtCount),
      );
    }
  };

  for (const s of schedRows) {
    const curOcc = getOccurrencesInMonth(
      s.nextOccurrenceDate,
      s.frequency,
      monthKey,
    );
    const nxtOcc = getOccurrencesInMonth(
      s.nextOccurrenceDate,
      s.frequency,
      nextMonthKey,
    );
    const priorCurCount = priorEndForViewedMonth
      ? countOccurrencesInMonthRange(
          s.nextOccurrenceDate,
          s.frequency,
          nowMonthKey,
          priorEndForViewedMonth,
        )
      : 0;
    const priorNxtCount = priorEndForNextMonth
      ? countOccurrencesInMonthRange(
          s.nextOccurrenceDate,
          s.frequency,
          nowMonthKey,
          priorEndForNextMonth,
        )
      : 0;
    if (
      curOcc.length === 0 &&
      nxtOcc.length === 0 &&
      priorCurCount === 0 &&
      priorNxtCount === 0
    ) {
      continue;
    }
    const pName = s.payeeId ? (payeeNameById.get(s.payeeId) ?? null) : null;
    if (s.isSplit) {
      for (const sub of schedSubsBySchedId.get(s.id) ?? []) {
        recordSchedLeaf(
          sub.categoryId,
          sub.amountMilliunits,
          curOcc,
          nxtOcc,
          priorCurCount,
          priorNxtCount,
          s.id,
          pName,
        );
      }
    } else {
      recordSchedLeaf(
        s.categoryId,
        s.amountMilliunits,
        curOcc,
        nxtOcc,
        priorCurCount,
        priorNxtCount,
        s.id,
        pName,
      );
    }
  }

  // Historical metrics for Auto-Assign (Last Month & 12-Month Averages, FR-039)
  const prevMonthKey = addMonths(monthKey, -1);
  const avgStartMonth = addMonths(monthKey, -12);

  const assignedLastMonthByCat = new Map<string, bigint>();
  const assignedHistorySumByCat = new Map<string, bigint>();
  const assignedHistoryMonthsByCat = new Map<string, Set<string>>();

  for (const a of assignmentRows) {
    if (a.monthKey === prevMonthKey) {
      assignedLastMonthByCat.set(
        a.categoryId,
        (assignedLastMonthByCat.get(a.categoryId) ?? 0n) + a.assignedMilliunits,
      );
    }
    if (a.monthKey >= avgStartMonth && a.monthKey < monthKey && a.assignedMilliunits > 0n) {
      assignedHistorySumByCat.set(
        a.categoryId,
        (assignedHistorySumByCat.get(a.categoryId) ?? 0n) + a.assignedMilliunits,
      );
      const s = assignedHistoryMonthsByCat.get(a.categoryId) ?? new Set<string>();
      s.add(a.monthKey);
      assignedHistoryMonthsByCat.set(a.categoryId, s);
    }
  }

  const spentLastMonthByCat = new Map<string, bigint>();
  const spentHistorySumByCat = new Map<string, bigint>();
  const spentHistoryMonthsByCat = new Map<string, Set<string>>();

  const trackSpendingLeaf = (mk: string, catId: string | null, amt: bigint) => {
    if (!catId || amt >= 0n) return;
    const spent = absBigInt(amt);
    if (mk === prevMonthKey) {
      spentLastMonthByCat.set(catId, (spentLastMonthByCat.get(catId) ?? 0n) + spent);
    }
    if (mk >= avgStartMonth && mk < monthKey) {
      spentHistorySumByCat.set(catId, (spentHistorySumByCat.get(catId) ?? 0n) + spent);
      const s = spentHistoryMonthsByCat.get(catId) ?? new Set<string>();
      s.add(mk);
      spentHistoryMonthsByCat.set(catId, s);
    }
  };

  for (const t of txRows) {
    const acc = accById.get(t.accountId);
    if (!acc || (acc.accountGroup !== "cash" && acc.accountGroup !== "credit")) continue;
    const mk = dateToMonthKey(t.date);
    if (mk >= monthKey || mk < avgStartMonth) continue;
    if (t.isSplit) {
      for (const s of subsByTxId.get(t.id) ?? []) {
        trackSpendingLeaf(mk, s.categoryId, s.amountMilliunits);
      }
    } else {
      trackSpendingLeaf(mk, t.categoryId, t.amountMilliunits);
    }
  }

  // Max accessible month calculation
  let latestActivityMonth = currentMonthKey();
  for (const a of assignmentRows) {
    if (a.assignedMilliunits !== 0n && a.monthKey > latestActivityMonth) {
      latestActivityMonth = a.monthKey;
    }
  }
  for (const t of txRows) {
    const mk = dateToMonthKey(t.date);
    if (mk > latestActivityMonth) latestActivityMonth = mk;
  }

  // Build DTO helper for any category
  const buildCategoryRowDTO = (cat: (typeof catRows)[number]): CategoryBudgetRowDTO => {
    const comp = engineResult.categoriesById[cat.id] ?? {
      categoryId: cat.id,
      monthKey,
      isCreditCardPayment: cat.isCreditCardPayment,
      linkedAccountId: cat.linkedAccountId,
      carryover: 0n,
      assigned: 0n,
      cashActivity: 0n,
      creditActivity: 0n,
      activity: 0n,
      available: 0n,
      cashOverspent: 0n,
      creditOverspent: 0n,
      targetSnoozed: false,
    };
    const target = targetByCatId.get(cat.id) ?? null;
    const schedOut = scheduledOutflowsThisMonth.get(cat.id) ?? 0n;
    const schedCount = scheduledCountThisMonth.get(cat.id) ?? 0;
    const schedItems = scheduledItemsThisMonth.get(cat.id) ?? [];

    // Credit Card Payment Inspector details & historical payments (FR-092)
    let ccDetails: CreditCardCategoryDetailsDTO | null = null;
    let paidLastMonth = 0n;
    let averagePaid = 0n;
    let debtBalanceForTarget: bigint | undefined;

    if (cat.isCreditCardPayment && cat.linkedAccountId) {
      const bd = engineResult.ccBreakdownsByAccountId[cat.linkedAccountId];
      const currentBal = bd?.currentBalance ?? 0n;
      const debtBalance = currentBal < 0n ? absBigInt(currentBal) : 0n;
      debtBalanceForTarget = debtBalance;
      const shortfall = maxBigInt(0n, debtBalance - maxBigInt(0n, comp.available));
      const payHistory =
        engineResult.ccPaymentsByAccountAndMonth[cat.linkedAccountId] ?? {};
      paidLastMonth = maxBigInt(0n, payHistory[prevMonthKey] ?? 0n);

      let paidSum = 0n;
      let paidMonths = 0;
      for (const [mk, amt] of Object.entries(payHistory)) {
        if (mk >= avgStartMonth && mk < monthKey && amt > 0n) {
          paidSum += amt;
          paidMonths++;
        }
      }
      averagePaid = paidMonths > 0 ? paidSum / BigInt(paidMonths) : 0n;

      ccDetails = {
        currentBalance: currentBal.toString(),
        priorBalance: (bd?.priorBalance ?? 0n).toString(),
        spendingOutflows: (bd?.spendingOutflows ?? 0n).toString(),
        interestCharges: (bd?.interestCharges ?? 0n).toString(),
        paymentsInflows: (bd?.paymentsInflows ?? 0n).toString(),
        debtBalance: debtBalance.toString(),
        paymentShortfall: shortfall.toString(),
        paidLastMonth: paidLastMonth.toString(),
        averagePaid: averagePaid.toString(),
        isPaidInFull: shortfall === 0n,
      };
    }

    const pairedLoan = pairedLoanByCatId.get(cat.id) ?? null;
    if (pairedLoan) {
      debtBalanceForTarget = absBigInt(BigInt(pairedLoan.workingBalance));
    }

    const targetEval = evaluateCategoryTarget(comp, target, {
      scheduledOutflowsMilliunits: schedOut,
      priorScheduledOutflowsMilliunits:
        priorScheduledOutflowsThisMonth.get(cat.id) ?? 0n,
      isFutureMonth: isFutureViewedMonth,
      debtBalanceMilliunits: debtBalanceForTarget,
      ...computeCycleContext(
        cat.id,
        target,
        monthKey,
        engineResult.carryoverByCategoryAndMonth,
      ),
    });

    const assignedLast = maxBigInt(0n, assignedLastMonthByCat.get(cat.id) ?? 0n);
    const spentLast = maxBigInt(0n, spentLastMonthByCat.get(cat.id) ?? 0n);
    const avgAssignedCount = BigInt(
      Math.max(1, assignedHistoryMonthsByCat.get(cat.id)?.size ?? 0),
    );
    const avgAssigned =
      (assignedHistorySumByCat.get(cat.id) ?? 0n) / avgAssignedCount;
    const avgSpentCount = BigInt(
      Math.max(1, spentHistoryMonthsByCat.get(cat.id)?.size ?? 0),
    );
    const avgSpent = (spentHistorySumByCat.get(cat.id) ?? 0n) / avgSpentCount;

    // FR-133: Reduce Overfunding surplus above target (and scheduled outflows),
    // capped to positive available balance so we never pull already-spent cash.
    let reduceOverfundingDelta = 0n;
    if (target && !comp.targetSnoozed && comp.available > 0n) {
      const needed = maxBigInt(targetEval.totalToAssign, schedOut);
      const surplus = maxBigInt(0n, comp.assigned - needed);
      const reclaimable = minBigInt(surplus, comp.available);
      reduceOverfundingDelta = -reclaimable;
    }

    const autoAssign: CategoryAutoAssignMetricsDTO = {
      underfunded: targetEval.underfunded.toString(),
      assignedLastMonth: assignedLast.toString(),
      spentLastMonth: spentLast.toString(),
      averageAssigned: avgAssigned.toString(),
      averageSpent: avgSpent.toString(),
      paidLastMonth: paidLastMonth.toString(),
      averagePaid: averagePaid.toString(),
      reduceOverfundingDelta: reduceOverfundingDelta.toString(),
      // Delta needed to bring Available to 0: -available
      resetAvailableDelta: (-comp.available).toString(),
      // Delta needed to bring Assigned to 0: -assigned
      resetAssignedDelta: (-comp.assigned).toString(),
    };

    return {
      id: cat.id,
      groupId: cat.groupId,
      name: cat.name,
      note: cat.note,
      hidden: cat.hidden,
      sortOrder: cat.sortOrder,
      isCreditCardPayment: cat.isCreditCardPayment,
      linkedAccountId: cat.linkedAccountId,
      carryover: comp.carryover.toString(),
      assigned: comp.assigned.toString(),
      cashActivity: comp.cashActivity.toString(),
      creditActivity: comp.creditActivity.toString(),
      activity: comp.activity.toString(),
      available: comp.available.toString(),
      cashOverspent: comp.cashOverspent.toString(),
      creditOverspent: comp.creditOverspent.toString(),
      targetSnoozed: comp.targetSnoozed,
      scheduledOutflows: schedOut.toString(),
      scheduledCount: schedCount,
      scheduledItems: schedItems,
      ccDetails,
      pairedLoan,
      target: target
        ? {
            id: target.id,
            categoryId: target.categoryId,
            cadence: target.cadence,
            behavior: target.behavior,
            targetAmountMilliunits: target.targetAmountMilliunits.toString(),
            dayOfWeek: target.dayOfWeek,
            dayOfMonth: target.dayOfMonth,
            isLastDayOfMonth: target.isLastDayOfMonth,
            dueDate: target.dueDate,
            repeatEveryN: target.repeatEveryN,
            repeatUnit: target.repeatUnit,
          }
        : null,
      targetEval: {
        hasTarget: targetEval.hasTarget,
        status: targetEval.status,
        totalToAssign: targetEval.totalToAssign.toString(),
        assignedSoFar: targetEval.assignedSoFar.toString(),
        toGo: targetEval.toGo.toString(),
        underfunded: targetEval.underfunded.toString(),
        scheduledNeed: targetEval.scheduledNeed.toString(),
        progressPct: targetEval.progressPct,
        spentMilliunits: targetEval.spentMilliunits.toString(),
        isEventually: targetEval.isEventually,
        occurrencesInMonth: targetEval.occurrencesInMonth,
        ...(targetEval.cycleTarget !== undefined
          ? {
              cycleTarget: targetEval.cycleTarget.toString(),
              cycleFunded: (targetEval.cycleFunded ?? 0n).toString(),
              cycleToGo: (targetEval.cycleToGo ?? 0n).toString(),
              cycleProgressPct: targetEval.cycleProgressPct ?? 0,
              cycleDueDate: targetEval.cycleDueDate ?? null,
            }
          : {}),
      },
      autoAssign,
    };
  };

  // Partition visible vs hidden categories
  const catsByGroupId = new Map<string, typeof catRows>();
  const hiddenCatRows: typeof catRows = [];
  for (const cat of catRows) {
    if (cat.systemType === "rta_inflow") continue;
    if (cat.hidden) {
      hiddenCatRows.push(cat);
      continue;
    }
    const list = catsByGroupId.get(cat.groupId) ?? [];
    list.push(cat);
    catsByGroupId.set(cat.groupId, list);
  }

  let targetsThisMonth = 0n;
  let targetsNextMonth = 0n;

  const groups: CategoryGroupBudgetDTO[] = [];
  for (const grp of groupRows) {
    if (grp.systemType === "internal" || grp.systemType === "hidden") continue;
    const childCats = catsByGroupId.get(grp.id) ?? [];
    if (grp.systemType === "credit_card_payments" && childCats.length === 0) {
      continue;
    }

    let grpAssigned = 0n;
    let grpActivity = 0n;
    let grpAvailable = 0n;

    const categoryDTOs = childCats.map((cat) => {
      const dto = buildCategoryRowDTO(cat);
      grpAssigned += BigInt(dto.assigned);
      grpActivity += BigInt(dto.activity);
      grpAvailable += BigInt(dto.available);

      // Cost to Be Me totals (active non-snoozed targets, CC targets & scheduled outflows, FR-136)
      const schedThisMonth = BigInt(dto.scheduledOutflows);
      if (!dto.targetSnoozed && (dto.target || schedThisMonth > 0n)) {
        targetsThisMonth += dto.target
          ? maxBigInt(BigInt(dto.targetEval.totalToAssign), schedThisMonth)
          : schedThisMonth;
      }
      const nxtComp = nextMonthResult.categoriesById[cat.id];
      const target = targetByCatId.get(cat.id);
      const schedNextMonth = scheduledOutflowsNextMonth.get(cat.id) ?? 0n;
      if (nxtComp && !nxtComp.targetSnoozed && (target || schedNextMonth > 0n)) {
        let nxtDebtBalance: bigint | undefined;
        if (cat.isCreditCardPayment && cat.linkedAccountId) {
          const bd = nextMonthResult.ccBreakdownsByAccountId[cat.linkedAccountId];
          const bal = bd?.currentBalance ?? 0n;
          nxtDebtBalance = bal < 0n ? -bal : 0n;
        } else if (dto.pairedLoan) {
          nxtDebtBalance = absBigInt(BigInt(dto.pairedLoan.workingBalance));
        }
        const nxtEval = evaluateCategoryTarget(nxtComp, target, {
          scheduledOutflowsMilliunits: schedNextMonth,
          priorScheduledOutflowsMilliunits:
            priorScheduledOutflowsNextMonth.get(cat.id) ?? 0n,
          isFutureMonth: isFutureNextMonth,
          debtBalanceMilliunits: nxtDebtBalance,
          ...computeCycleContext(
            cat.id,
            target,
            nextMonthKey,
            nextMonthResult.carryoverByCategoryAndMonth,
          ),
        });
        targetsNextMonth += target
          ? maxBigInt(nxtEval.totalToAssign, schedNextMonth)
          : schedNextMonth;
      }
      return dto;
    });

    groups.push({
      id: grp.id,
      name: grp.name,
      isSystem: grp.isSystem,
      systemType: grp.systemType,
      sortOrder: grp.sortOrder,
      collapsed: grp.collapsed,
      assigned: grpAssigned.toString(),
      activity: grpActivity.toString(),
      available: grpAvailable.toString(),
      categories: categoryDTOs,
    });
  }

  // Hidden categories summary (FR-025)
  let hidAssigned = 0n;
  let hidActivity = 0n;
  let hidAvailable = 0n;
  const hiddenCategoryDTOs = hiddenCatRows.map((cat) => {
    const dto = buildCategoryRowDTO(cat);
    hidAssigned += BigInt(dto.assigned);
    hidActivity += BigInt(dto.activity);
    hidAvailable += BigInt(dto.available);
    return dto;
  });

  const focusedViewDTOs: FocusedViewDTO[] = viewRows.map((v) => ({
    id: v.id,
    name: v.name,
    icon: v.icon,
    sortOrder: v.sortOrder,
    categoryIds: v.categoryIds,
  }));

  const dobQuick = computeDaysOfBuffering({
    accounts: accRows.map((a) => ({
      id: a.id,
      name: a.name,
      accountGroup: a.accountGroup,
      closed: a.closed,
    })),
    transactions: txRows.map((t) => ({
      id: t.id,
      accountId: t.accountId,
      date: t.date,
      payeeId: t.payeeId,
      categoryId: t.categoryId,
      memo: t.memo,
      amountMilliunits: t.amountMilliunits,
      isSplit: t.isSplit,
      transferTransactionId: t.transferTransactionId,
      subTransactions: (subsByTxId.get(t.id) ?? []).map((s) => ({
        id: s.id,
        transactionId: s.transactionId,
        categoryId: s.categoryId,
        payeeId: null,
        memo: "",
        amountMilliunits: s.amountMilliunits,
        transferTransactionId: s.transferTransactionId,
      })),
    })),
    lookback: "6M",
    todayIso: todayIsoDate(),
    rangeMonths: 6,
  });

  return {
    planId,
    monthKey,
    monthNote: monthNoteRows[0]?.note ?? "",
    maxAccessibleMonth: computeMaxAccessibleMonth(
      currentMonthKey(),
      latestActivityMonth,
    ),
    readyToAssign: engineResult.readyToAssign.toString(),
    rtaBreakdown: {
      leftOverFromPreviousMonth:
        engineResult.rtaBreakdown.leftOverFromPreviousMonth.toString(),
      inflowsInCurrentMonth:
        engineResult.rtaBreakdown.inflowsInCurrentMonth.toString(),
      cashOverspendingInPreviousMonth:
        engineResult.rtaBreakdown.cashOverspendingInPreviousMonth.toString(),
      assignedInCurrentMonth:
        engineResult.rtaBreakdown.assignedInCurrentMonth.toString(),
      assignedInFuture: engineResult.rtaBreakdown.assignedInFuture.toString(),
      totalReadyToAssign:
        engineResult.rtaBreakdown.totalReadyToAssign.toString(),
    },
    monthSummary: {
      leftOverFromLastMonth:
        engineResult.monthSummary.leftOverFromLastMonth.toString(),
      assignedInMonth: engineResult.monthSummary.assignedInMonth.toString(),
      activityInMonth: engineResult.monthSummary.activityInMonth.toString(),
      availableInMonth: engineResult.monthSummary.availableInMonth.toString(),
    },
    costToBeMe: {
      targetsThisMonth: targetsThisMonth.toString(),
      targetsNextMonth: targetsNextMonth.toString(),
      expectedMonthlyIncome: (
        planRows[0]?.expectedMonthlyIncomeMilliunits ?? 0n
      ).toString(),
    },
    uncategorized: {
      count: engineResult.uncategorized.count,
      cashActivity: engineResult.uncategorized.cashActivity.toString(),
      creditActivity: engineResult.uncategorized.creditActivity.toString(),
      activity: engineResult.uncategorized.activity.toString(),
      available: engineResult.uncategorized.available.toString(),
      cashOverspent: engineResult.uncategorized.cashOverspent.toString(),
      creditOverspent: engineResult.uncategorized.creditOverspent.toString(),
    },
    stealingFromFuture: engineResult.stealingFromFuture
      ? {
          stealingAmount: engineResult.stealingFromFuture.stealingAmount.toString(),
          firstNegativeMonth: engineResult.stealingFromFuture.firstNegativeMonth,
          worstNegativeMonth: engineResult.stealingFromFuture.worstNegativeMonth,
          worstNegativeRta: engineResult.stealingFromFuture.worstNegativeRta.toString(),
          affectedMonthCount: engineResult.stealingFromFuture.affectedMonthCount,
        }
      : null,
    daysOfBuffering: dobQuick.daysOfBuffering,
    groups,
    hiddenCategories: {
      assigned: hidAssigned.toString(),
      activity: hidActivity.toString(),
      available: hidAvailable.toString(),
      categories: hiddenCategoryDTOs,
    },
    focusedViews: focusedViewDTOs,
    futureAssignedByMonth: engineResult.futureAssignedByMonth.map((f) => ({
      monthKey: f.monthKey,
      assigned: f.assigned.toString(),
    })),
  };
}

export async function setBudgetMonthNote(
  planId: string,
  monthKey: string,
  note: string,
): Promise<void> {
  parseMonthKey(monthKey);
  const [existing] = await db
    .select()
    .from(budgetMonths)
    .where(
      and(eq(budgetMonths.planId, planId), eq(budgetMonths.monthKey, monthKey)),
    )
    .limit(1);

  if (existing) {
    await db
      .update(budgetMonths)
      .set({ note })
      .where(eq(budgetMonths.id, existing.id));
  } else {
    await db.insert(budgetMonths).values({ planId, monthKey, note });
  }
}

export async function setTargetSnoozed(
  planId: string,
  categoryId: string,
  monthKey: string,
  snoozed: boolean,
): Promise<void> {
  parseMonthKey(monthKey);
  const [existing] = await db
    .select()
    .from(categoryMonthBudgets)
    .where(
      and(
        eq(categoryMonthBudgets.planId, planId),
        eq(categoryMonthBudgets.categoryId, categoryId),
        eq(categoryMonthBudgets.monthKey, monthKey),
      ),
    )
    .limit(1);

  if (existing) {
    await db
      .update(categoryMonthBudgets)
      .set({ targetSnoozed: snoozed })
      .where(eq(categoryMonthBudgets.id, existing.id));
  } else {
    await db.insert(categoryMonthBudgets).values({
      planId,
      categoryId,
      monthKey,
      assignedMilliunits: 0n,
      targetSnoozed: snoozed,
    });
  }
}

export async function setCategoryAssigned(
  planId: string,
  categoryId: string,
  monthKey: string,
  assignedMilliunits: bigint,
): Promise<void> {
  parseMonthKey(monthKey);

  await db.transaction(async (tx) => {
    const [cat] = await tx
      .select({ id: categories.id })
      .from(categories)
      .where(and(eq(categories.id, categoryId), eq(categories.planId, planId)))
      .limit(1);

    if (!cat) throw new HttpError(404, "Category not found");

    const [existing] = await tx
      .select()
      .from(categoryMonthBudgets)
      .where(
        and(
          eq(categoryMonthBudgets.planId, planId),
          eq(categoryMonthBudgets.categoryId, categoryId),
          eq(categoryMonthBudgets.monthKey, monthKey),
        ),
      )
      .limit(1);

    const prevAssigned = existing?.assignedMilliunits ?? 0n;
    const delta = assignedMilliunits - prevAssigned;

    if (existing) {
      await tx
        .update(categoryMonthBudgets)
        .set({ assignedMilliunits })
        .where(eq(categoryMonthBudgets.id, existing.id));
    } else {
      await tx.insert(categoryMonthBudgets).values({
        planId,
        categoryId,
        monthKey,
        assignedMilliunits,
      });
    }

    if (delta !== 0n) {
      await tx.insert(moneyMoveLogs).values({
        planId,
        monthKey,
        moveType: delta > 0n ? "assigned" : "removed",
        sourceCategoryId: delta > 0n ? null : categoryId,
        targetCategoryId: delta > 0n ? categoryId : null,
        amountMilliunits: delta > 0n ? delta : -delta,
      });
    }
  });
}

export async function moveMoney(
  planId: string,
  monthKey: string,
  params: {
    sourceCategoryId: string | null;
    targetCategoryId: string | null;
    amountMilliunits: bigint;
  },
): Promise<void> {
  parseMonthKey(monthKey);
  if (params.amountMilliunits <= 0n) {
    throw new HttpError(400, "Move amount must be positive");
  }
  if (params.sourceCategoryId === params.targetCategoryId) {
    throw new HttpError(400, "Source and target must be different");
  }

  await db.transaction(async (tx) => {
    const adjustCategory = async (catId: string, delta: bigint) => {
      const [cat] = await tx
        .select({ id: categories.id })
        .from(categories)
        .where(and(eq(categories.id, catId), eq(categories.planId, planId)))
        .limit(1);
      if (!cat) throw new HttpError(404, "Category not found");

      const [existing] = await tx
        .select()
        .from(categoryMonthBudgets)
        .where(
          and(
            eq(categoryMonthBudgets.planId, planId),
            eq(categoryMonthBudgets.categoryId, catId),
            eq(categoryMonthBudgets.monthKey, monthKey),
          ),
        )
        .limit(1);

      if (existing) {
        await tx
          .update(categoryMonthBudgets)
          .set({ assignedMilliunits: existing.assignedMilliunits + delta })
          .where(eq(categoryMonthBudgets.id, existing.id));
      } else {
        await tx.insert(categoryMonthBudgets).values({
          planId,
          categoryId: catId,
          monthKey,
          assignedMilliunits: delta,
        });
      }
    };

    if (params.sourceCategoryId) {
      await adjustCategory(params.sourceCategoryId, -params.amountMilliunits);
    }
    if (params.targetCategoryId) {
      await adjustCategory(params.targetCategoryId, params.amountMilliunits);
    }

    await tx.insert(moneyMoveLogs).values({
      planId,
      monthKey,
      moveType:
        params.sourceCategoryId && params.targetCategoryId
          ? "moved"
          : params.targetCategoryId
            ? "assigned"
            : "removed",
      sourceCategoryId: params.sourceCategoryId,
      targetCategoryId: params.targetCategoryId,
      amountMilliunits: params.amountMilliunits,
    });
  });
}

/**
 * Executes any of the 7 Auto-Assign strategies globally or scoped to selected categories (FR-039).
 * Returns previous assignments so the client can push an exact multi-category Undo entry!
 */
export async function executeAutoAssign(
  planId: string,
  monthKey: string,
  strategy: AutoAssignStrategy,
  categoryIds?: string[],
  options?: { capToRta?: boolean },
): Promise<{
  previousAssignments: Array<{ categoryId: string; assignedMilliunits: string }>;
  updatedCount: number;
  cappedByRta?: boolean;
}> {
  const view = await getBudgetMonthView(planId, monthKey);
  const RECLAIM_STRATEGIES = new Set<AutoAssignStrategy>([
    "reduce_overfunding",
    "reset_available",
    "reset_assigned",
  ]);
  if (BigInt(view.readyToAssign) < 0n && !RECLAIM_STRATEGIES.has(strategy)) {
    throw new HttpError(
      400,
      "Ready to Assign is negative. Fix over-assignment before auto-assigning more money.",
    );
  }
  const allCats = view.groups.flatMap((g) => g.categories);
  const idSet = categoryIds && categoryIds.length > 0 ? new Set(categoryIds) : null;
  let targetsToRun = allCats.filter((c) => {
    if (idSet) return idSet.has(c.id);
    if (strategy === "reduce_overfunding") return true;
    return !c.isCreditCardPayment;
  });

  // FR-091: Priority ordering when RTA capping is enabled for Underfunded
  let remainingRta: bigint | null = null;
  let cappedByRta = false;
  if (strategy === "underfunded" && options?.capToRta) {
    const rta = BigInt(view.readyToAssign);
    if (rta > 0n) {
      remainingRta = rta;
      const priorityScore = (c: CategoryBudgetRowDTO): [number, string] => {
        const cashOver = BigInt(c.cashOverspent) < 0n;
        const creditOver = BigInt(c.creditOverspent) < 0n;
        if (cashOver) return [0, "0000-00-00"];
        if (creditOver) return [1, "0000-00-00"];
        if (BigInt(c.targetEval.scheduledNeed) > 0n) {
          const earliest = c.scheduledItems?.[0]?.date ?? "9999-12-31";
          return [2, earliest];
        }
        if (c.target) {
          const due =
            c.target.dueDate ??
            (c.target.isLastDayOfMonth
              ? `${monthKey}-31`
              : `${monthKey}-${String(c.target.dayOfMonth ?? 31).padStart(2, "0")}`);
          return [3, due];
        }
        return [4, "9999-12-31"];
      };
      targetsToRun = [...targetsToRun].sort((a, b) => {
        const pa = priorityScore(a);
        const pb = priorityScore(b);
        if (pa[0] !== pb[0]) return pa[0] - pb[0];
        return pa[1].localeCompare(pb[1]);
      });
    }
  }

  const previousAssignments: Array<{
    categoryId: string;
    assignedMilliunits: string;
  }> = [];
  const changes: Array<{
    categoryId: string;
    prevAssigned: bigint;
    nextAssigned: bigint;
    delta: bigint;
  }> = [];

  for (const cat of targetsToRun) {
    const prevAssigned = BigInt(cat.assigned);
    let nextAssigned = prevAssigned;

    switch (strategy) {
      case "underfunded": {
        let need = BigInt(cat.autoAssign.underfunded);
        if (need > 0n) {
          if (remainingRta !== null) {
            if (remainingRta <= 0n) {
              cappedByRta = true;
              need = 0n;
            } else if (need > remainingRta) {
              need = remainingRta;
              remainingRta = 0n;
              cappedByRta = true;
            } else {
              remainingRta -= need;
            }
          }
          if (need > 0n) nextAssigned = prevAssigned + need;
        }
        break;
      }
      case "assigned_last_month": {
        const val = BigInt(cat.autoAssign.assignedLastMonth);
        if (val > 0n) nextAssigned = val;
        break;
      }
      case "spent_last_month": {
        const val = BigInt(cat.autoAssign.spentLastMonth);
        if (val > 0n) nextAssigned = val;
        break;
      }
      case "average_assigned": {
        const val = BigInt(cat.autoAssign.averageAssigned);
        if (val > 0n) nextAssigned = val;
        break;
      }
      case "average_spent": {
        const val = BigInt(cat.autoAssign.averageSpent);
        if (val > 0n) nextAssigned = val;
        break;
      }
      case "paid_last_month": {
        const val = BigInt(cat.autoAssign.paidLastMonth ?? "0");
        if (val > 0n) nextAssigned = val;
        break;
      }
      case "average_paid": {
        const val = BigInt(cat.autoAssign.averagePaid ?? "0");
        if (val > 0n) nextAssigned = val;
        break;
      }
      case "reduce_overfunding": {
        const delta = BigInt(cat.autoAssign.reduceOverfundingDelta ?? "0");
        if (delta < 0n) nextAssigned = prevAssigned + delta;
        break;
      }
      case "reset_available": {
        const delta = BigInt(cat.autoAssign.resetAvailableDelta);
        nextAssigned = prevAssigned + delta;
        break;
      }
      case "reset_assigned": {
        nextAssigned = 0n;
        break;
      }
    }

    const delta = nextAssigned - prevAssigned;
    if (delta !== 0n) {
      previousAssignments.push({
        categoryId: cat.id,
        assignedMilliunits: prevAssigned.toString(),
      });
      changes.push({ categoryId: cat.id, prevAssigned, nextAssigned, delta });
    }
  }

  if (changes.length === 0) {
    return { previousAssignments: [], updatedCount: 0, cappedByRta };
  }

  const batchId = crypto.randomUUID();
  await db.transaction(async (tx) => {
    for (const ch of changes) {
      const [existing] = await tx
        .select()
        .from(categoryMonthBudgets)
        .where(
          and(
            eq(categoryMonthBudgets.planId, planId),
            eq(categoryMonthBudgets.categoryId, ch.categoryId),
            eq(categoryMonthBudgets.monthKey, monthKey),
          ),
        )
        .limit(1);

      if (existing) {
        await tx
          .update(categoryMonthBudgets)
          .set({ assignedMilliunits: ch.nextAssigned })
          .where(eq(categoryMonthBudgets.id, existing.id));
      } else {
        await tx.insert(categoryMonthBudgets).values({
          planId,
          categoryId: ch.categoryId,
          monthKey,
          assignedMilliunits: ch.nextAssigned,
        });
      }

      await tx.insert(moneyMoveLogs).values({
        planId,
        monthKey,
        moveType: "auto_assigned",
        method: strategy,
        sourceCategoryId: ch.delta > 0n ? null : ch.categoryId,
        targetCategoryId: ch.delta > 0n ? ch.categoryId : null,
        amountMilliunits: ch.delta > 0n ? ch.delta : -ch.delta,
        batchId,
      });
    }
  });

  return { previousAssignments, updatedCount: changes.length, cappedByRta };
}

/**
 * Batch restores exact assignments (used by Global Undo/Redo for Auto-Assign batches).
 */
export async function restoreBatchAssignments(
  planId: string,
  monthKey: string,
  entries: Array<{ categoryId: string; assignedMilliunits: bigint }>,
): Promise<void> {
  parseMonthKey(monthKey);
  await db.transaction(async (tx) => {
    for (const entry of entries) {
      const [existing] = await tx
        .select()
        .from(categoryMonthBudgets)
        .where(
          and(
            eq(categoryMonthBudgets.planId, planId),
            eq(categoryMonthBudgets.categoryId, entry.categoryId),
            eq(categoryMonthBudgets.monthKey, monthKey),
          ),
        )
        .limit(1);

      if (existing) {
        await tx
          .update(categoryMonthBudgets)
          .set({ assignedMilliunits: entry.assignedMilliunits })
          .where(eq(categoryMonthBudgets.id, existing.id));
      } else {
        await tx.insert(categoryMonthBudgets).values({
          planId,
          categoryId: entry.categoryId,
          monthKey,
          assignedMilliunits: entry.assignedMilliunits,
        });
      }
    }
  });
}

/**
 * Rolling 34-day Recent Moves audit log (FR-034, NFR-008).
 */
export async function listRecentMoves(planId: string): Promise<MoneyMoveLogDTO[]> {
  const cutoff = new Date(Date.now() - 34 * 24 * 60 * 60 * 1000);
  const [logRows, catRows] = await Promise.all([
    db
      .select()
      .from(moneyMoveLogs)
      .where(
        and(
          eq(moneyMoveLogs.planId, planId),
          gte(moneyMoveLogs.timestamp, cutoff),
        ),
      )
      .orderBy(desc(moneyMoveLogs.timestamp))
      .limit(500),
    db
      .select({ id: categories.id, name: categories.name })
      .from(categories)
      .where(eq(categories.planId, planId)),
  ]);

  const catMap = new Map(catRows.map((c) => [c.id, c.name]));

  return logRows.map((l) => ({
    id: l.id,
    timestamp: l.timestamp.toISOString(),
    monthKey: l.monthKey,
    moveType: l.moveType,
    method: l.method,
    sourceCategoryId: l.sourceCategoryId,
    sourceCategoryName: l.sourceCategoryId
      ? (catMap.get(l.sourceCategoryId) ?? "Deleted Category")
      : "Ready to Assign",
    targetCategoryId: l.targetCategoryId,
    targetCategoryName: l.targetCategoryId
      ? (catMap.get(l.targetCategoryId) ?? "Deleted Category")
      : "Ready to Assign",
    amountMilliunits: l.amountMilliunits.toString(),
    batchId: l.batchId,
  }));
}

// Focused Views CRUD (FR-033)
export async function createFocusedView(
  planId: string,
  input: { name: string; icon?: string | null; categoryIds: string[] },
): Promise<FocusedViewDTO> {
  const existing = await db
    .select({ id: focusedViews.id })
    .from(focusedViews)
    .where(eq(focusedViews.planId, planId));

  const [created] = await db
    .insert(focusedViews)
    .values({
      planId,
      name: input.name.trim(),
      icon: input.icon?.trim() || null,
      sortOrder: (existing.length + 1) * 10,
      categoryIds: input.categoryIds,
    })
    .returning();

  return {
    id: created!.id,
    name: created!.name,
    icon: created!.icon,
    sortOrder: created!.sortOrder,
    categoryIds: created!.categoryIds,
  };
}

export async function updateFocusedView(
  planId: string,
  viewId: string,
  input: { name?: string; icon?: string | null; categoryIds?: string[]; sortOrder?: number },
): Promise<FocusedViewDTO> {
  const [updated] = await db
    .update(focusedViews)
    .set({
      ...(input.name !== undefined ? { name: input.name.trim() } : {}),
      ...(input.icon !== undefined ? { icon: input.icon } : {}),
      ...(input.categoryIds !== undefined ? { categoryIds: input.categoryIds } : {}),
      ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
    })
    .where(and(eq(focusedViews.id, viewId), eq(focusedViews.planId, planId)))
    .returning();

  if (!updated) throw new HttpError(404, "Focused view not found");
  return {
    id: updated.id,
    name: updated.name,
    icon: updated.icon,
    sortOrder: updated.sortOrder,
    categoryIds: updated.categoryIds,
  };
}

export async function deleteFocusedView(
  planId: string,
  viewId: string,
): Promise<void> {
  await db
    .delete(focusedViews)
    .where(and(eq(focusedViews.id, viewId), eq(focusedViews.planId, planId)));
}

export async function reorderFocusedViews(
  planId: string,
  viewOrder: string[],
): Promise<void> {
  await db.transaction(async (tx) => {
    for (let idx = 0; idx < viewOrder.length; idx++) {
      const vid = viewOrder[idx]!;
      await tx
        .update(focusedViews)
        .set({ sortOrder: (idx + 1) * 10 })
        .where(and(eq(focusedViews.id, vid), eq(focusedViews.planId, planId)));
    }
  });
}

export async function createCategoryGroup(planId: string, name: string) {
  const existing = await db
    .select({ id: categoryGroups.id })
    .from(categoryGroups)
    .where(eq(categoryGroups.planId, planId));

  const [created] = await db
    .insert(categoryGroups)
    .values({
      planId,
      name: name.trim(),
      isSystem: false,
      sortOrder: (existing.length + 1) * 10,
    })
    .returning();

  return created;
}

export async function updateCategoryGroup(
  planId: string,
  groupId: string,
  input: { name?: string; collapsed?: boolean; hideCategories?: boolean },
) {
  const [grp] = await db
    .select()
    .from(categoryGroups)
    .where(
      and(eq(categoryGroups.id, groupId), eq(categoryGroups.planId, planId)),
    )
    .limit(1);
  if (!grp) throw new HttpError(404, "Category group not found");
  if (grp.isSystem && (input.name !== undefined || input.hideCategories)) {
    throw new HttpError(400, "Cannot modify a system category group");
  }

  return db.transaction(async (tx) => {
    if (input.hideCategories) {
      await tx
        .update(categories)
        .set({ hidden: true })
        .where(
          and(
            eq(categories.planId, planId),
            eq(categories.groupId, groupId),
            eq(categories.isCreditCardPayment, false),
          ),
        );
    }

    const [updated] = await tx
      .update(categoryGroups)
      .set({
        ...(input.name !== undefined ? { name: input.name.trim() } : {}),
        ...(input.collapsed !== undefined ? { collapsed: input.collapsed } : {}),
      })
      .where(eq(categoryGroups.id, groupId))
      .returning();
    return updated;
  });
}

export async function setAllGroupsCollapsed(planId: string, collapsed: boolean) {
  await db
    .update(categoryGroups)
    .set({ collapsed })
    .where(eq(categoryGroups.planId, planId));
}

export async function deleteCategoryGroup(
  planId: string,
  groupId: string,
  reassignCategoryId?: string | null,
) {
  await db.transaction(async (tx) => {
    const [grp] = await tx
      .select()
      .from(categoryGroups)
      .where(
        and(eq(categoryGroups.id, groupId), eq(categoryGroups.planId, planId)),
      )
      .limit(1);
    if (!grp) throw new HttpError(404, "Category group not found");
    if (grp.isSystem) {
      throw new HttpError(400, "Cannot delete a system category group");
    }

    const childCats = await tx
      .select({ id: categories.id })
      .from(categories)
      .where(eq(categories.groupId, groupId));
    const childIds = childCats.map((c) => c.id);
    const childIdSet = new Set(childIds);

    if (childIds.length > 0) {
      const [usedTx, usedSub, usedSched, usedSchedSub, usedBudgets] =
        await Promise.all([
          tx
            .select({ id: transactions.id })
            .from(transactions)
            .where(inArray(transactions.categoryId, childIds))
            .limit(1),
          tx
            .select({ id: subTransactions.id })
            .from(subTransactions)
            .where(inArray(subTransactions.categoryId, childIds))
            .limit(1),
          tx
            .select({ id: scheduledTransactions.id })
            .from(scheduledTransactions)
            .where(inArray(scheduledTransactions.categoryId, childIds))
            .limit(1),
          tx
            .select({ id: scheduledSubTransactions.id })
            .from(scheduledSubTransactions)
            .where(inArray(scheduledSubTransactions.categoryId, childIds))
            .limit(1),
          tx
            .select()
            .from(categoryMonthBudgets)
            .where(inArray(categoryMonthBudgets.categoryId, childIds)),
        ]);

      const hasNonZeroBudget = usedBudgets.some(
        (b) => b.assignedMilliunits !== 0n,
      );
      const needsReassign =
        usedTx.length > 0 ||
        usedSub.length > 0 ||
        usedSched.length > 0 ||
        usedSchedSub.length > 0 ||
        hasNonZeroBudget;

      if (needsReassign && !reassignCategoryId) {
        throw new HttpError(
          409,
          "Category group has child categories with historical transactions, scheduled items, or assigned balances; choose a destination category or Ready to Assign.",
          "REASSIGN_REQUIRED",
        );
      }

      if (reassignCategoryId) {
        let targetCatId: string | null = null;
        const isRtaTarget = reassignCategoryId === "rta";

        if (isRtaTarget) {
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
          targetCatId = rtaCat?.id ?? null;
        } else {
          if (childIdSet.has(reassignCategoryId)) {
            throw new HttpError(
              400,
              "Destination category cannot belong to the group being deleted",
            );
          }
          const [destCat] = await tx
            .select({ id: categories.id })
            .from(categories)
            .where(
              and(
                eq(categories.id, reassignCategoryId),
                eq(categories.planId, planId),
              ),
            )
            .limit(1);
          if (!destCat) {
            throw new HttpError(404, "Destination category not found");
          }
          targetCatId = destCat.id;
        }

        await tx
          .update(transactions)
          .set({ categoryId: targetCatId })
          .where(inArray(transactions.categoryId, childIds));
        await tx
          .update(subTransactions)
          .set({ categoryId: targetCatId })
          .where(inArray(subTransactions.categoryId, childIds));
        await tx
          .update(scheduledTransactions)
          .set({ categoryId: targetCatId })
          .where(inArray(scheduledTransactions.categoryId, childIds));
        await tx
          .update(scheduledSubTransactions)
          .set({ categoryId: targetCatId })
          .where(inArray(scheduledSubTransactions.categoryId, childIds));
        await tx
          .update(payees)
          .set({ autoCategoryId: isRtaTarget ? null : targetCatId })
          .where(inArray(payees.autoCategoryId, childIds));

        if (!isRtaTarget && targetCatId && usedBudgets.length > 0) {
          const sumByMonth = new Map<string, bigint>();
          for (const row of usedBudgets) {
            if (row.assignedMilliunits === 0n) continue;
            sumByMonth.set(
              row.monthKey,
              (sumByMonth.get(row.monthKey) ?? 0n) + row.assignedMilliunits,
            );
          }
          for (const [mKey, delta] of sumByMonth.entries()) {
            const [destBudget] = await tx
              .select()
              .from(categoryMonthBudgets)
              .where(
                and(
                  eq(categoryMonthBudgets.planId, planId),
                  eq(categoryMonthBudgets.categoryId, targetCatId),
                  eq(categoryMonthBudgets.monthKey, mKey),
                ),
              )
              .limit(1);
            if (destBudget) {
              await tx
                .update(categoryMonthBudgets)
                .set({
                  assignedMilliunits: destBudget.assignedMilliunits + delta,
                })
                .where(eq(categoryMonthBudgets.id, destBudget.id));
            } else {
              await tx.insert(categoryMonthBudgets).values({
                planId,
                categoryId: targetCatId,
                monthKey: mKey,
                assignedMilliunits: delta,
              });
            }
          }
        }
      }

      // Clear any paired loan references and prune from focused views
      await tx
        .update(accounts)
        .set({ pairedCategoryId: null })
        .where(
          and(
            eq(accounts.planId, planId),
            inArray(accounts.pairedCategoryId, childIds),
          ),
        );

      const views = await tx
        .select()
        .from(focusedViews)
        .where(eq(focusedViews.planId, planId));
      for (const v of views) {
        if (v.categoryIds.some((id) => childIdSet.has(id))) {
          await tx
            .update(focusedViews)
            .set({
              categoryIds: v.categoryIds.filter((id) => !childIdSet.has(id)),
            })
            .where(eq(focusedViews.id, v.id));
        }
      }
    }

    await tx.delete(categoryGroups).where(eq(categoryGroups.id, groupId));
  });
}

export async function createCategory(
  planId: string,
  groupId: string,
  name: string,
) {
  const [grp] = await db
    .select()
    .from(categoryGroups)
    .where(
      and(eq(categoryGroups.id, groupId), eq(categoryGroups.planId, planId)),
    )
    .limit(1);
  if (!grp || grp.isSystem) {
    throw new HttpError(400, "Invalid category group");
  }

  const existing = await db
    .select({ id: categories.id })
    .from(categories)
    .where(eq(categories.groupId, groupId));

  const [created] = await db
    .insert(categories)
    .values({
      planId,
      groupId,
      name: name.trim(),
      sortOrder: (existing.length + 1) * 10,
    })
    .returning();
  return created;
}

export async function updateCategory(
  planId: string,
  categoryId: string,
  input: { name?: string; note?: string; hidden?: boolean; groupId?: string },
) {
  const [cat] = await db
    .select()
    .from(categories)
    .where(and(eq(categories.id, categoryId), eq(categories.planId, planId)))
    .limit(1);
  if (!cat) throw new HttpError(404, "Category not found");

  let resolvedGroupId = input.groupId;
  if (input.hidden === false && resolvedGroupId === undefined) {
    const [curGroup] = await db
      .select({ systemType: categoryGroups.systemType })
      .from(categoryGroups)
      .where(eq(categoryGroups.id, cat.groupId))
      .limit(1);
    if (curGroup?.systemType === "hidden") {
      const [firstUserGroup] = await db
        .select({ id: categoryGroups.id })
        .from(categoryGroups)
        .where(
          and(
            eq(categoryGroups.planId, planId),
            eq(categoryGroups.isSystem, false),
          ),
        )
        .orderBy(asc(categoryGroups.sortOrder), asc(categoryGroups.name))
        .limit(1);
      if (firstUserGroup) {
        resolvedGroupId = firstUserGroup.id;
      } else {
        const [created] = await db
          .insert(categoryGroups)
          .values({
            planId,
            name: "Restored Categories",
            isSystem: false,
            sortOrder: 10,
          })
          .returning({ id: categoryGroups.id });
        if (created) resolvedGroupId = created.id;
      }
    }
  }

  const [updated] = await db
    .update(categories)
    .set({
      ...(input.name !== undefined ? { name: input.name.trim() } : {}),
      ...(input.note !== undefined ? { note: input.note } : {}),
      ...(input.hidden !== undefined ? { hidden: input.hidden } : {}),
      ...(resolvedGroupId !== undefined ? { groupId: resolvedGroupId } : {}),
    })
    .where(eq(categories.id, categoryId))
    .returning();
  return updated;
}

export async function deleteCategory(
  planId: string,
  categoryId: string,
  reassignCategoryId?: string | null,
) {
  await db.transaction(async (tx) => {
    const [cat] = await tx
      .select()
      .from(categories)
      .where(and(eq(categories.id, categoryId), eq(categories.planId, planId)))
      .limit(1);
    if (!cat) throw new HttpError(404, "Category not found");
    if (cat.isCreditCardPayment || cat.systemType) {
      throw new HttpError(400, "Cannot delete a system category");
    }

    const [usedTx, usedSub, usedSched, usedSchedSub, usedBudgets] =
      await Promise.all([
        tx
          .select({ id: transactions.id })
          .from(transactions)
          .where(eq(transactions.categoryId, categoryId))
          .limit(1),
        tx
          .select({ id: subTransactions.id })
          .from(subTransactions)
          .where(eq(subTransactions.categoryId, categoryId))
          .limit(1),
        tx
          .select({ id: scheduledTransactions.id })
          .from(scheduledTransactions)
          .where(eq(scheduledTransactions.categoryId, categoryId))
          .limit(1),
        tx
          .select({ id: scheduledSubTransactions.id })
          .from(scheduledSubTransactions)
          .where(eq(scheduledSubTransactions.categoryId, categoryId))
          .limit(1),
        tx
          .select()
          .from(categoryMonthBudgets)
          .where(eq(categoryMonthBudgets.categoryId, categoryId)),
      ]);

    const hasNonZeroBudget = usedBudgets.some(
      (b) => b.assignedMilliunits !== 0n,
    );
    const needsReassign =
      usedTx.length > 0 ||
      usedSub.length > 0 ||
      usedSched.length > 0 ||
      usedSchedSub.length > 0 ||
      hasNonZeroBudget;

    if (needsReassign && !reassignCategoryId) {
      throw new HttpError(
        409,
        "Category has historical transactions, scheduled items, or assigned balance; choose a destination category or Ready to Assign.",
        "REASSIGN_REQUIRED",
      );
    }

    if (reassignCategoryId) {
      let targetCatId: string | null = null;
      const isRtaTarget = reassignCategoryId === "rta";

      if (isRtaTarget) {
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
        targetCatId = rtaCat?.id ?? null;
      } else {
        if (reassignCategoryId === categoryId) {
          throw new HttpError(400, "Destination category must be different");
        }
        const [destCat] = await tx
          .select({ id: categories.id })
          .from(categories)
          .where(
            and(
              eq(categories.id, reassignCategoryId),
              eq(categories.planId, planId),
            ),
          )
          .limit(1);
        if (!destCat) {
          throw new HttpError(404, "Destination category not found");
        }
        targetCatId = destCat.id;
      }

      await tx
        .update(transactions)
        .set({ categoryId: targetCatId })
        .where(eq(transactions.categoryId, categoryId));
      await tx
        .update(subTransactions)
        .set({ categoryId: targetCatId })
        .where(eq(subTransactions.categoryId, categoryId));
      await tx
        .update(scheduledTransactions)
        .set({ categoryId: targetCatId })
        .where(eq(scheduledTransactions.categoryId, categoryId));
      await tx
        .update(scheduledSubTransactions)
        .set({ categoryId: targetCatId })
        .where(eq(scheduledSubTransactions.categoryId, categoryId));
      await tx
        .update(payees)
        .set({ autoCategoryId: isRtaTarget ? null : targetCatId })
        .where(eq(payees.autoCategoryId, categoryId));

      // Merge monthly assigned amounts into destination category (when not releasing to RTA)
      if (!isRtaTarget && targetCatId && usedBudgets.length > 0) {
        for (const row of usedBudgets) {
          if (row.assignedMilliunits === 0n) continue;
          const [destBudget] = await tx
            .select()
            .from(categoryMonthBudgets)
            .where(
              and(
                eq(categoryMonthBudgets.planId, planId),
                eq(categoryMonthBudgets.categoryId, targetCatId),
                eq(categoryMonthBudgets.monthKey, row.monthKey),
              ),
            )
            .limit(1);
          if (destBudget) {
            await tx
              .update(categoryMonthBudgets)
              .set({
                assignedMilliunits:
                  destBudget.assignedMilliunits + row.assignedMilliunits,
              })
              .where(eq(categoryMonthBudgets.id, destBudget.id));
          } else {
            await tx.insert(categoryMonthBudgets).values({
              planId,
              categoryId: targetCatId,
              monthKey: row.monthKey,
              assignedMilliunits: row.assignedMilliunits,
            });
          }
        }
      }
    }

    // Clear any paired loan reference and remove from focused views
    await tx
      .update(accounts)
      .set({ pairedCategoryId: null })
      .where(
        and(eq(accounts.planId, planId), eq(accounts.pairedCategoryId, categoryId)),
      );

    const views = await tx
      .select()
      .from(focusedViews)
      .where(eq(focusedViews.planId, planId));
    for (const v of views) {
      if (v.categoryIds.includes(categoryId)) {
        await tx
          .update(focusedViews)
          .set({ categoryIds: v.categoryIds.filter((id) => id !== categoryId) })
          .where(eq(focusedViews.id, v.id));
      }
    }

    await tx.delete(categories).where(eq(categories.id, categoryId));
  });
}

export async function reorderBudgetStructure(
  planId: string,
  input: {
    groupOrder?: string[];
    categoryMoves?: Array<{ categoryId: string; groupId: string; sortOrder: number }>;
  },
) {
  await db.transaction(async (tx) => {
    if (input.groupOrder) {
      for (let idx = 0; idx < input.groupOrder.length; idx++) {
        const gid = input.groupOrder[idx]!;
        await tx
          .update(categoryGroups)
          .set({ sortOrder: (idx + 1) * 10 })
          .where(
            and(
              eq(categoryGroups.id, gid),
              eq(categoryGroups.planId, planId),
              eq(categoryGroups.isSystem, false),
            ),
          );
      }
    }
    if (input.categoryMoves) {
      for (const m of input.categoryMoves) {
        await tx
          .update(categories)
          .set({ groupId: m.groupId, sortOrder: m.sortOrder })
          .where(
            and(
              eq(categories.id, m.categoryId),
              eq(categories.planId, planId),
              eq(categories.isCreditCardPayment, false),
            ),
          );
      }
    }
  });
}

/**
 * Unified Target Upsert supporting Weekly, Monthly, Yearly, and Custom cadences (FR-041–FR-044).
 */
export async function upsertTarget(
  planId: string,
  categoryId: string,
  input: {
    cadence: TargetCadence;
    behavior: TargetBehavior;
    targetAmountMilliunits: bigint;
    dayOfWeek?: number | null;
    dayOfMonth?: number | null;
    isLastDayOfMonth?: boolean;
    dueDate?: string | null;
    repeatEveryN?: number | null;
    repeatUnit?: "month" | "year" | null;
  },
) {
  if (
    input.behavior !== "debt_payoff_by_date" &&
    input.targetAmountMilliunits <= 0n
  ) {
    throw new HttpError(400, "Target amount must be greater than zero");
  }
  if (input.behavior === "debt_payoff_by_date" && !input.dueDate) {
    throw new HttpError(400, "Payoff target date is required");
  }

  const [cat] = await db
    .select({ id: categories.id })
    .from(categories)
    .where(and(eq(categories.id, categoryId), eq(categories.planId, planId)))
    .limit(1);
  if (!cat) throw new HttpError(404, "Category not found");

  const values = {
    cadence: input.cadence,
    behavior: input.behavior,
    targetAmountMilliunits: input.targetAmountMilliunits,
    dayOfWeek: input.cadence === "weekly" ? (input.dayOfWeek ?? 0) : null,
    dayOfMonth:
      input.cadence === "monthly" && !input.isLastDayOfMonth
        ? (input.dayOfMonth ?? 1)
        : null,
    isLastDayOfMonth:
      input.cadence === "monthly" ? Boolean(input.isLastDayOfMonth) : false,
    dueDate:
      input.cadence === "yearly" ||
      input.cadence === "custom" ||
      input.behavior === "debt_payoff_by_date"
        ? (input.dueDate ?? null)
        : null,
    repeatEveryN:
      input.cadence === "custom" ? (input.repeatEveryN ?? null) : null,
    repeatUnit: input.cadence === "custom" ? (input.repeatUnit ?? null) : null,
  };

  const [existing] = await db
    .select()
    .from(targets)
    .where(eq(targets.categoryId, categoryId))
    .limit(1);

  if (existing) {
    const [updated] = await db
      .update(targets)
      .set({ ...values, updatedAt: new Date() })
      .where(eq(targets.id, existing.id))
      .returning();
    return updated;
  }

  const [created] = await db
    .insert(targets)
    .values({
      planId,
      categoryId,
      ...values,
    })
    .returning();
  return created;
}

export async function deleteTarget(planId: string, categoryId: string) {
  await db
    .delete(targets)
    .where(and(eq(targets.planId, planId), eq(targets.categoryId, categoryId)));
}

export interface ActivityModalRow {
  id: string;
  transactionId: string;
  accountId: string;
  accountName: string;
  date: string;
  payeeName: string;
  categoryName?: string | null;
  memo: string;
  amountMilliunits: string;
  section?: "spending" | "payment";
}

export async function getCategoryActivityTransactions(
  planId: string,
  monthKey: string,
  opts: { categoryId?: string; groupId?: string; uncategorized?: boolean },
): Promise<{
  transactions: ActivityModalRow[];
  isCreditCardPayment: boolean;
}> {
  parseMonthKey(monthKey);
  const startDate = `${monthKey}-01`;
  const endDate = `${monthKey}-31`;

  const [accRows, payeeRows, catRows, txRows, subRows] = await Promise.all([
    db.select().from(accounts).where(eq(accounts.planId, planId)),
    db.select().from(payees).where(eq(payees.planId, planId)),
    db.select().from(categories).where(eq(categories.planId, planId)),
    db.select().from(transactions).where(eq(transactions.planId, planId)),
    db.select().from(subTransactions).where(eq(subTransactions.planId, planId)),
  ]);

  const accById = new Map(accRows.map((a) => [a.id, a]));
  const payeeById = new Map(payeeRows.map((p) => [p.id, p]));
  const catById = new Map(catRows.map((c) => [c.id, c]));
  const txById = new Map(txRows.map((t) => [t.id, t]));
  const subsByTx = new Map<string, typeof subRows>();
  for (const s of subRows) {
    const arr = subsByTx.get(s.transactionId) ?? [];
    arr.push(s);
    subsByTx.set(s.transactionId, arr);
  }

  const results: ActivityModalRow[] = [];

  // FR-132: Uncategorized on-budget non-transfer transactions for the month
  if (opts.uncategorized) {
    for (const tx of txRows) {
      if (tx.date < startDate || tx.date > endDate) continue;
      const acc = accById.get(tx.accountId);
      if (!acc || (acc.accountGroup !== "cash" && acc.accountGroup !== "credit")) {
        continue;
      }
      const txPayeeName = tx.payeeId ? (payeeById.get(tx.payeeId)?.name ?? "") : "";
      if (isSystemCreditBalanceRow(acc.accountGroup, txPayeeName)) continue;

      if (tx.isSplit) {
        const subs = subsByTx.get(tx.id) ?? [];
        for (const s of subs) {
          if (s.categoryId) continue;
          const peerTx = s.transferTransactionId
            ? txById.get(s.transferTransactionId)
            : undefined;
          const peerAcc = peerTx ? accById.get(peerTx.accountId) : undefined;
          if (
            peerAcc &&
            (peerAcc.accountGroup === "cash" || peerAcc.accountGroup === "credit")
          ) {
            continue;
          }
          results.push({
            id: `${tx.id}:${s.id}`,
            transactionId: tx.id,
            accountId: acc.id,
            accountName: acc.name,
            date: tx.date,
            payeeName:
              (s.payeeId ? payeeById.get(s.payeeId)?.name : undefined) ??
              txPayeeName,
            memo: s.memo || tx.memo,
            amountMilliunits: s.amountMilliunits.toString(),
          });
        }
      } else if (!tx.categoryId) {
        const peerTx = tx.transferTransactionId
          ? txById.get(tx.transferTransactionId)
          : undefined;
        const peerAcc = peerTx ? accById.get(peerTx.accountId) : undefined;
        if (
          peerAcc &&
          (peerAcc.accountGroup === "cash" || peerAcc.accountGroup === "credit")
        ) {
          continue;
        }
        results.push({
          id: tx.id,
          transactionId: tx.id,
          accountId: acc.id,
          accountName: acc.name,
          date: tx.date,
          payeeName: txPayeeName,
          memo: tx.memo,
          amountMilliunits: tx.amountMilliunits.toString(),
        });
      }
    }
    results.sort((a, b) => b.date.localeCompare(a.date));
    return { transactions: results, isCreditCardPayment: false };
  }

  // Determine target categories and whether this is a Credit Card Payment view (FR-134)
  let targetCats: typeof catRows = [];
  if (opts.categoryId) {
    const found = catById.get(opts.categoryId);
    if (found) targetCats = [found];
  } else if (opts.groupId) {
    targetCats = catRows.filter((c) => c.groupId === opts.groupId);
  }
  if (targetCats.length === 0) {
    return { transactions: [], isCreditCardPayment: false };
  }

  const ccLinkedAccountIds = new Set(
    targetCats
      .filter((c) => c.isCreditCardPayment && c.linkedAccountId)
      .map((c) => c.linkedAccountId!),
  );
  const isCreditCardPayment =
    ccLinkedAccountIds.size > 0 &&
    targetCats.every((c) => c.isCreditCardPayment);

  if (isCreditCardPayment) {
    for (const tx of txRows) {
      if (tx.date < startDate || tx.date > endDate) continue;
      if (!ccLinkedAccountIds.has(tx.accountId)) continue;
      const acc = accById.get(tx.accountId);
      if (!acc) continue;
      const txPayeeName = tx.payeeId ? (payeeById.get(tx.payeeId)?.name ?? "") : "";
      if (isSystemCreditBalanceRow(acc.accountGroup, txPayeeName)) continue;

      if (tx.isSplit) {
        const subs = subsByTx.get(tx.id) ?? [];
        for (const s of subs) {
          const peerTx = s.transferTransactionId
            ? txById.get(s.transferTransactionId)
            : undefined;
          const peerAcc = peerTx ? accById.get(peerTx.accountId) : undefined;
          const subCat = s.categoryId ? catById.get(s.categoryId) : undefined;
          const isCashTransfer = peerAcc?.accountGroup === "cash";
          const isRtaInflow = subCat?.systemType === "rta_inflow";
          if (peerAcc?.accountGroup === "credit") continue;

          if (isCashTransfer || isRtaInflow) {
            results.push({
              id: `${tx.id}:${s.id}`,
              transactionId: tx.id,
              accountId: acc.id,
              accountName: acc.name,
              date: tx.date,
              payeeName:
                (s.payeeId ? payeeById.get(s.payeeId)?.name : undefined) ??
                txPayeeName,
              categoryName: subCat?.name ?? null,
              memo: s.memo || tx.memo,
              // Payments out of the CC Payment category reduce CC Payment available (-amount)
              amountMilliunits: (-s.amountMilliunits).toString(),
              section: "payment",
            });
          } else if (subCat) {
            results.push({
              id: `${tx.id}:${s.id}`,
              transactionId: tx.id,
              accountId: acc.id,
              accountName: acc.name,
              date: tx.date,
              payeeName:
                (s.payeeId ? payeeById.get(s.payeeId)?.name : undefined) ??
                txPayeeName,
              categoryName: subCat.name,
              memo: s.memo || tx.memo,
              // Spending on card (-amount) moves positive budgeted dollars into CC Payment (+(-amount))
              amountMilliunits: (-s.amountMilliunits).toString(),
              section: "spending",
            });
          }
        }
      } else {
        const peerTx = tx.transferTransactionId
          ? txById.get(tx.transferTransactionId)
          : undefined;
        const peerAcc = peerTx ? accById.get(peerTx.accountId) : undefined;
        const cat = tx.categoryId ? catById.get(tx.categoryId) : undefined;
        const isCashTransfer = peerAcc?.accountGroup === "cash";
        const isRtaInflow = cat?.systemType === "rta_inflow";
        if (peerAcc?.accountGroup === "credit") continue;

        if (isCashTransfer || isRtaInflow) {
          results.push({
            id: tx.id,
            transactionId: tx.id,
            accountId: acc.id,
            accountName: acc.name,
            date: tx.date,
            payeeName: txPayeeName,
            categoryName: cat?.name ?? null,
            memo: tx.memo,
            amountMilliunits: (-tx.amountMilliunits).toString(),
            section: "payment",
          });
        } else if (cat) {
          results.push({
            id: tx.id,
            transactionId: tx.id,
            accountId: acc.id,
            accountName: acc.name,
            date: tx.date,
            payeeName: txPayeeName,
            categoryName: cat.name,
            memo: tx.memo,
            amountMilliunits: (-tx.amountMilliunits).toString(),
            section: "spending",
          });
        }
      }
    }
    results.sort((a, b) => b.date.localeCompare(a.date));
    return { transactions: results, isCreditCardPayment: true };
  }

  const targetSet = new Set(targetCats.map((c) => c.id));

  for (const tx of txRows) {
    if (tx.date < startDate || tx.date > endDate) continue;
    const acc = accById.get(tx.accountId);
    if (!acc || (acc.accountGroup !== "cash" && acc.accountGroup !== "credit")) {
      continue;
    }

    if (tx.isSplit) {
      const subs = subsByTx.get(tx.id) ?? [];
      for (const s of subs) {
        if (s.categoryId && targetSet.has(s.categoryId)) {
          results.push({
            id: `${tx.id}:${s.id}`,
            transactionId: tx.id,
            accountId: acc.id,
            accountName: acc.name,
            date: tx.date,
            payeeName:
              (s.payeeId ? payeeById.get(s.payeeId)?.name : undefined) ??
              (tx.payeeId ? payeeById.get(tx.payeeId)?.name : undefined) ??
              "",
            memo: s.memo || tx.memo,
            amountMilliunits: s.amountMilliunits.toString(),
          });
        }
      }
    } else if (tx.categoryId && targetSet.has(tx.categoryId)) {
      results.push({
        id: tx.id,
        transactionId: tx.id,
        accountId: acc.id,
        accountName: acc.name,
        date: tx.date,
        payeeName:
          (tx.payeeId ? payeeById.get(tx.payeeId)?.name : undefined) ?? "",
        memo: tx.memo,
        amountMilliunits: tx.amountMilliunits.toString(),
      });
    }
  }

  results.sort((a, b) => b.date.localeCompare(a.date));
  return { transactions: results, isCreditCardPayment: false };
}

export async function listCategoryOptions(
  planId: string,
  options?: { includeBalances?: boolean; monthKey?: string },
): Promise<CategoryOptionDTO[]> {
  if (!options?.includeBalances) {
    const [groups, cats] = await Promise.all([
      db
        .select({
          id: categoryGroups.id,
          name: categoryGroups.name,
          sortOrder: categoryGroups.sortOrder,
        })
        .from(categoryGroups)
        .where(eq(categoryGroups.planId, planId))
        .orderBy(asc(categoryGroups.sortOrder), asc(categoryGroups.name)),
      db
        .select({
          id: categories.id,
          groupId: categories.groupId,
          name: categories.name,
          sortOrder: categories.sortOrder,
          hidden: categories.hidden,
          systemType: categories.systemType,
          isCreditCardPayment: categories.isCreditCardPayment,
        })
        .from(categories)
        .where(eq(categories.planId, planId))
        .orderBy(asc(categories.sortOrder), asc(categories.name)),
    ]);

    const groupOrderMap = new Map(groups.map((g, idx) => [g.id, idx]));
    const groupMap = new Map(groups.map((g) => [g.id, g]));

    return cats
      .filter((c) => !c.hidden)
      .sort((a, b) => {
        const ga = groupOrderMap.get(a.groupId) ?? 9999;
        const gb = groupOrderMap.get(b.groupId) ?? 9999;
        if (ga !== gb) return ga - gb;
        if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
        return a.name.localeCompare(b.name);
      })
      .map((c) => ({
        id: c.id,
        groupId: c.groupId,
        groupName: groupMap.get(c.groupId)?.name ?? "",
        name: c.name,
        isRta: c.systemType === "rta_inflow",
        isCreditCardPayment: c.isCreditCardPayment,
        hidden: c.hidden,
      }));
  }

  // Lean balance computation: fetch only the tables & columns required by
  // computeBudgetState once for the requested month (skipping targets,
  // scheduled outflows, next-month projection, focused views, and month notes).
  const ym = options.monthKey ?? currentMonthKey();
  parseMonthKey(ym);

  const [
    groups,
    cats,
    accRows,
    assignmentRows,
    txRows,
    subRows,
    payeeRows,
  ] = await Promise.all([
    db
      .select({
        id: categoryGroups.id,
        name: categoryGroups.name,
        sortOrder: categoryGroups.sortOrder,
      })
      .from(categoryGroups)
      .where(eq(categoryGroups.planId, planId))
      .orderBy(asc(categoryGroups.sortOrder), asc(categoryGroups.name)),
    db
      .select({
        id: categories.id,
        groupId: categories.groupId,
        name: categories.name,
        sortOrder: categories.sortOrder,
        hidden: categories.hidden,
        systemType: categories.systemType,
        isCreditCardPayment: categories.isCreditCardPayment,
        linkedAccountId: categories.linkedAccountId,
      })
      .from(categories)
      .where(eq(categories.planId, planId))
      .orderBy(asc(categories.sortOrder), asc(categories.name)),
    db
      .select({
        id: accounts.id,
        name: accounts.name,
        closed: accounts.closed,
        accountGroup: accounts.accountGroup,
        paymentCategoryId: accounts.paymentCategoryId,
      })
      .from(accounts)
      .where(eq(accounts.planId, planId)),
    db
      .select({
        categoryId: categoryMonthBudgets.categoryId,
        monthKey: categoryMonthBudgets.monthKey,
        assignedMilliunits: categoryMonthBudgets.assignedMilliunits,
        targetSnoozed: categoryMonthBudgets.targetSnoozed,
      })
      .from(categoryMonthBudgets)
      .where(eq(categoryMonthBudgets.planId, planId)),
    db
      .select({
        id: transactions.id,
        accountId: transactions.accountId,
        date: transactions.date,
        payeeId: transactions.payeeId,
        categoryId: transactions.categoryId,
        memo: transactions.memo,
        amountMilliunits: transactions.amountMilliunits,
        cleared: transactions.cleared,
        isSplit: transactions.isSplit,
        transferTransactionId: transactions.transferTransactionId,
        transferSubTransactionId: transactions.transferSubTransactionId,
      })
      .from(transactions)
      .where(eq(transactions.planId, planId)),
    db
      .select({
        id: subTransactions.id,
        transactionId: subTransactions.transactionId,
        categoryId: subTransactions.categoryId,
        payeeId: subTransactions.payeeId,
        memo: subTransactions.memo,
        amountMilliunits: subTransactions.amountMilliunits,
        transferTransactionId: subTransactions.transferTransactionId,
      })
      .from(subTransactions)
      .where(eq(subTransactions.planId, planId)),
    db
      .select({
        id: payees.id,
        name: payees.name,
      })
      .from(payees)
      .where(eq(payees.planId, planId)),
  ]);

  const payeeNameById = new Map(payeeRows.map((p) => [p.id, p.name]));
  const catNameById = new Map(cats.map((c) => [c.id, c.name]));
  const INTEREST_RE = /\b(interest|finance charge)\b/i;
  const looksLikeInterest = (
    payeeId: string | null,
    catId: string | null,
    memo: string,
  ): boolean => {
    const pName = payeeId ? (payeeNameById.get(payeeId) ?? "") : "";
    const cName = catId ? (catNameById.get(catId) ?? "") : "";
    return INTEREST_RE.test(pName) || INTEREST_RE.test(cName) || INTEREST_RE.test(memo);
  };

  const subsByTxId = new Map<string, EngineSubTransaction[]>();
  for (const s of subRows) {
    const arr = subsByTxId.get(s.transactionId) ?? [];
    arr.push({
      id: s.id,
      transactionId: s.transactionId,
      categoryId: s.categoryId,
      amountMilliunits: s.amountMilliunits,
      transferTransactionId: s.transferTransactionId,
      isInterestCharge: looksLikeInterest(s.payeeId, s.categoryId, s.memo),
    });
    subsByTxId.set(s.transactionId, arr);
  }

  const accById = new Map(accRows.map((a) => [a.id, a]));
  const engineTxs: EngineTransaction[] = txRows.map((t) => {
    const acc = accById.get(t.accountId);
    const pName = t.payeeId ? payeeNameById.get(t.payeeId) : undefined;
    return {
      id: t.id,
      accountId: t.accountId,
      date: t.date,
      categoryId: t.categoryId,
      amountMilliunits: t.amountMilliunits,
      cleared: t.cleared,
      isSplit: t.isSplit,
      transferTransactionId: t.transferTransactionId,
      transferSubTransactionId: t.transferSubTransactionId,
      isInterestCharge: looksLikeInterest(t.payeeId, t.categoryId, t.memo),
      isSystemBalanceAdjustment: isSystemCreditBalanceRow(
        acc?.accountGroup,
        pName,
      ),
      subTransactions: subsByTxId.get(t.id),
    };
  });

  const engineResult = computeBudgetState({
    accounts: accRows,
    categories: cats,
    transactions: engineTxs,
    assignments: assignmentRows,
    viewedMonth: ym,
  });

  const groupOrderMap = new Map(groups.map((g, idx) => [g.id, idx]));
  const groupMap = new Map(groups.map((g) => [g.id, g]));

  return cats
    .filter((c) => !c.hidden)
    .sort((a, b) => {
      const ga = groupOrderMap.get(a.groupId) ?? 9999;
      const gb = groupOrderMap.get(b.groupId) ?? 9999;
      if (ga !== gb) return ga - gb;
      if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
      return a.name.localeCompare(b.name);
    })
    .map((c) => {
      const comp = engineResult.categoriesById[c.id];
      return {
        id: c.id,
        groupId: c.groupId,
        groupName: groupMap.get(c.groupId)?.name ?? "",
        name: c.name,
        isRta: c.systemType === "rta_inflow",
        isCreditCardPayment: c.isCreditCardPayment,
        hidden: c.hidden,
        availableMilliunits: (comp?.available ?? 0n).toString(),
        cashOverspentMilliunits: (comp?.cashOverspent ?? 0n).toString(),
        creditOverspentMilliunits: (comp?.creditOverspent ?? 0n).toString(),
      };
    });
}
