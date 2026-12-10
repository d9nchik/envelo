import {
  addMonths,
  compareMonthKeys,
  dateToMonthKey,
  getMonthSequence,
} from "./formatting";
import { maxBigInt, minBigInt } from "./milliunits";

export type AccountGroup = "cash" | "credit" | "loan" | "tracking";

export interface EngineAccount {
  id: string;
  name: string;
  accountGroup: AccountGroup;
  closed: boolean;
  paymentCategoryId: string | null;
}

export interface EngineCategory {
  id: string;
  groupId: string;
  name: string;
  hidden: boolean;
  isCreditCardPayment: boolean;
  linkedAccountId: string | null;
  systemType: "rta_inflow" | null;
}

export interface EngineSubTransaction {
  id: string;
  transactionId: string;
  categoryId: string | null;
  amountMilliunits: bigint;
  transferTransactionId: string | null;
  isInterestCharge?: boolean;
}

export interface EngineTransaction {
  id: string;
  accountId: string;
  date: string; // YYYY-MM-DD
  categoryId: string | null;
  amountMilliunits: bigint;
  cleared: "uncleared" | "cleared" | "reconciled";
  isSplit: boolean;
  transferTransactionId: string | null;
  transferSubTransactionId?: string | null;
  isInterestCharge?: boolean;
  isSystemBalanceAdjustment?: boolean;
  subTransactions?: EngineSubTransaction[];
}

export interface EngineMonthAssignment {
  categoryId: string;
  monthKey: string; // YYYY-MM
  assignedMilliunits: bigint;
  targetSnoozed: boolean;
}

export interface AccountBalanceSummary {
  accountId: string;
  clearedBalance: bigint;
  unclearedBalance: bigint;
  workingBalance: bigint;
}

export interface CategoryMonthComputed {
  categoryId: string;
  monthKey: string;
  isCreditCardPayment: boolean;
  linkedAccountId: string | null;
  carryover: bigint;
  assigned: bigint;
  cashActivity: bigint;
  creditActivity: bigint;
  activity: bigint;
  available: bigint;
  cashOverspent: bigint;   // <= 0n
  creditOverspent: bigint; // <= 0n
  targetSnoozed: boolean;
}

export interface ReadyToAssignBreakdown {
  leftOverFromPreviousMonth: bigint;
  inflowsInCurrentMonth: bigint;
  cashOverspendingInPreviousMonth: bigint; // <= 0n
  assignedInCurrentMonth: bigint;
  assignedInFuture: bigint;
  totalReadyToAssign: bigint;
}

export interface BudgetMonthSummary {
  leftOverFromLastMonth: bigint;
  assignedInMonth: bigint;
  activityInMonth: bigint;
  availableInMonth: bigint;
}

export interface BudgetEngineInput {
  accounts: EngineAccount[];
  categories: EngineCategory[];
  transactions: EngineTransaction[];
  assignments: EngineMonthAssignment[];
  viewedMonth: string; // YYYY-MM
}

export interface CreditCardMonthBreakdown {
  accountId: string;
  priorBalance: bigint;
  spendingOutflows: bigint; // <= 0n (non-interest outflows on card)
  interestCharges: bigint;  // <= 0n (interest / finance charge outflows)
  paymentsInflows: bigint;  // >= 0n (transfers, payments, refunds)
  currentBalance: bigint;   // priorBalance + spendingOutflows + interestCharges + paymentsInflows
  paymentsFromCash: bigint; // >= 0n (cash -> CC transfers in viewedMonth)
}

export interface UncategorizedMonthSummary {
  count: number;
  cashActivity: bigint;
  creditActivity: bigint;
  activity: bigint;
  available: bigint;
  cashOverspent: bigint;   // <= 0n
  creditOverspent: bigint; // <= 0n
}

export interface StealingFromFutureAlert {
  stealingAmount: bigint;      // > 0n magnitude of worst negative future RTA
  firstNegativeMonth: string;  // earliest future YYYY-MM with RTA < 0
  worstNegativeMonth: string;  // future YYYY-MM with lowest RTA
  worstNegativeRta: bigint;    // < 0n
  affectedMonthCount: number;
}

export interface BudgetEngineOutput {
  viewedMonth: string;
  readyToAssign: bigint;
  rtaBreakdown: ReadyToAssignBreakdown;
  monthSummary: BudgetMonthSummary;
  uncategorized: UncategorizedMonthSummary;
  stealingFromFuture: StealingFromFutureAlert | null;
  categoriesById: Record<string, CategoryMonthComputed>;
  carryoverByCategoryAndMonth: Record<string, Record<string, bigint>>;
  futureAssignedByMonth: Array<{ monthKey: string; assigned: bigint }>;
  ccBreakdownsByAccountId: Record<string, CreditCardMonthBreakdown>;
  ccPaymentsByAccountAndMonth: Record<string, Record<string, bigint>>;
}

export function isOnBudgetAccount(accountGroup: AccountGroup): boolean {
  return accountGroup === "cash" || accountGroup === "credit";
}

/**
 * Computes Cleared, Uncleared, and Working balances for every account
 * (docs/02 §4.1). Future-dated transactions (date > today) are excluded if
 * treated as scheduled, or included if already posted—here we exclude strictly
 * future dates only when caller requests it; default includes all posted rows.
 */
export function computeAccountBalances(
  accounts: EngineAccount[],
  transactions: EngineTransaction[],
  asOfDate?: string,
): Record<string, AccountBalanceSummary> {
  const result: Record<string, AccountBalanceSummary> = {};
  for (const acc of accounts) {
    result[acc.id] = {
      accountId: acc.id,
      clearedBalance: 0n,
      unclearedBalance: 0n,
      workingBalance: 0n,
    };
  }

  for (const tx of transactions) {
    if (asOfDate && tx.date > asOfDate) continue;
    const summary = result[tx.accountId];
    if (!summary) continue;
    if (tx.cleared === "cleared" || tx.cleared === "reconciled") {
      summary.clearedBalance += tx.amountMilliunits;
    } else {
      summary.unclearedBalance += tx.amountMilliunits;
    }
    summary.workingBalance = summary.clearedBalance + summary.unclearedBalance;
  }

  return result;
}

interface FlattenedPosting {
  accountId: string;
  accountGroup: AccountGroup;
  monthKey: string;
  categoryId: string | null;
  amount: bigint;
  transferPeerAccountId: string | null;
  isInterestCharge: boolean;
  isSystemBalanceAdjustment: boolean;
}

/**
 * Deterministic month-by-month zero-based budget engine (docs/02 §4.2–§4.5).
 */
export function computeBudgetState(input: BudgetEngineInput): BudgetEngineOutput {
  const accountById = new Map(input.accounts.map((a) => [a.id, a]));
  const txById = new Map(input.transactions.map((t) => [t.id, t]));
  const rtaCategoryIds = new Set(
    input.categories
      .filter((c) => c.systemType === "rta_inflow")
      .map((c) => c.id),
  );

  // Regular categories + Credit Card Payment categories (excluding RTA pseudo-category)
  const budgetCategories = input.categories.filter(
    (c) => c.systemType !== "rta_inflow",
  );
  const ccPaymentCatByAccountId = new Map<string, string>();
  for (const cat of budgetCategories) {
    if (cat.isCreditCardPayment && cat.linkedAccountId) {
      ccPaymentCatByAccountId.set(cat.linkedAccountId, cat.id);
    }
  }
  for (const acc of input.accounts) {
    if (acc.accountGroup === "credit" && acc.paymentCategoryId) {
      ccPaymentCatByAccountId.set(acc.id, acc.paymentCategoryId);
    }
  }

  // Flatten transactions & subtransactions for on-budget accounts
  const postings: FlattenedPosting[] = [];
  let minMonth = input.viewedMonth;
  let maxMonth = input.viewedMonth;

  const trackMonth = (m: string) => {
    if (compareMonthKeys(m, minMonth) < 0) minMonth = m;
    if (compareMonthKeys(m, maxMonth) > 0) maxMonth = m;
  };

  for (const tx of input.transactions) {
    const acc = accountById.get(tx.accountId);
    if (!acc || !isOnBudgetAccount(acc.accountGroup)) continue;

    const monthKey = dateToMonthKey(tx.date);
    trackMonth(monthKey);

    if (tx.isSplit && tx.subTransactions && tx.subTransactions.length > 0) {
      for (const sub of tx.subTransactions) {
        const peerTx = sub.transferTransactionId
          ? txById.get(sub.transferTransactionId)
          : undefined;
        postings.push({
          accountId: acc.id,
          accountGroup: acc.accountGroup,
          monthKey,
          categoryId: sub.categoryId,
          amount: sub.amountMilliunits,
          transferPeerAccountId: peerTx?.accountId ?? null,
          isInterestCharge: Boolean(sub.isInterestCharge ?? tx.isInterestCharge),
          isSystemBalanceAdjustment: Boolean(tx.isSystemBalanceAdjustment),
        });
      }
    } else {
      const peerTx = tx.transferTransactionId
        ? txById.get(tx.transferTransactionId)
        : undefined;
      postings.push({
        accountId: acc.id,
        accountGroup: acc.accountGroup,
        monthKey,
        categoryId: tx.categoryId,
        amount: tx.amountMilliunits,
        transferPeerAccountId: peerTx?.accountId ?? null,
        isInterestCharge: Boolean(tx.isInterestCharge),
        isSystemBalanceAdjustment: Boolean(tx.isSystemBalanceAdjustment),
      });
    }
  }

  // Index assignments by monthKey -> categoryId
  const assignedByMonth = new Map<string, Map<string, bigint>>();
  const snoozedByMonth = new Map<string, Set<string>>();
  for (const a of input.assignments) {
    trackMonth(a.monthKey);
    let mMap = assignedByMonth.get(a.monthKey);
    if (!mMap) {
      mMap = new Map();
      assignedByMonth.set(a.monthKey, mMap);
    }
    mMap.set(a.categoryId, (mMap.get(a.categoryId) ?? 0n) + a.assignedMilliunits);

    if (a.targetSnoozed) {
      let sSet = snoozedByMonth.get(a.monthKey);
      if (!sSet) {
        sSet = new Set();
        snoozedByMonth.set(a.monthKey, sSet);
      }
      sSet.add(a.categoryId);
    }
  }

  // Group postings by monthKey
  const postingsByMonth = new Map<string, FlattenedPosting[]>();
  for (const p of postings) {
    let arr = postingsByMonth.get(p.monthKey);
    if (!arr) {
      arr = [];
      postingsByMonth.set(p.monthKey, arr);
    }
    arr.push(p);
  }

  const months = getMonthSequence(minMonth, maxMonth);

  // Rolling state across months
  const prevAvailable = new Map<string, bigint>();
  const ccRunningBalance = new Map<string, bigint>(); // tracks cumulative CC balance to detect > 0n surplus
  let prevPoolBeforeFuture = 0n;
  let prevCashOverspending = 0n; // <= 0n

  // Snapshots needed for viewedMonth and future-month assignment totals
  const totalAssignedPerMonth = new Map<string, bigint>();
  const poolBeforeFutureByMonth = new Map<string, bigint>();
  let viewedCategories: Record<string, CategoryMonthComputed> = {};
  let viewedPoolBeforeFuture = 0n;
  let viewedLeftOverFromPrev = 0n;
  let viewedInflowsRTA = 0n;
  let viewedPrevCashOverspending = 0n;
  let viewedTotalAssigned = 0n;
  const viewedCcBreakdowns: Record<string, CreditCardMonthBreakdown> = {};
  const ccPaymentsByAccountAndMonth: Record<string, Record<string, bigint>> = {};
  const carryoverByCategoryAndMonth: Record<string, Record<string, bigint>> = {};
  let viewedUncategorized: UncategorizedMonthSummary = {
    count: 0,
    cashActivity: 0n,
    creditActivity: 0n,
    activity: 0n,
    available: 0n,
    cashOverspent: 0n,
    creditOverspent: 0n,
  };

  for (const monthKey of months) {
    const monthPostings = postingsByMonth.get(monthKey) ?? [];
    const monthAssignments = assignedByMonth.get(monthKey) ?? new Map<string, bigint>();
    const monthSnoozed = snoozedByMonth.get(monthKey) ?? new Set<string>();

    // Per regular category accumulators
    const cashActivityByCat = new Map<string, bigint>();
    const creditActivityByCat = new Map<string, bigint>();
    // categoryId -> (ccAccountId -> net amount on that credit card)
    const creditByCatAndCard = new Map<string, Map<string, bigint>>();
    // ccAccountId -> payments transferred from on-budget Cash accounts (positive = payment reducing CC debt)
    const ccPaymentsFromCash = new Map<string, bigint>();
    // ccAccountId -> net balance change in this month
    const ccMonthDelta = new Map<string, bigint>();
    const ccMonthSpendingOutflows = new Map<string, bigint>();
    const ccMonthInterestCharges = new Map<string, bigint>();
    const ccMonthPaymentsInflows = new Map<string, bigint>();

    let inflowsRTA = 0n;
    let uncatCount = 0;
    let uncatCashActivity = 0n;
    let uncatCreditActivity = 0n;

    for (const p of monthPostings) {
      if (p.accountGroup === "credit") {
        ccMonthDelta.set(p.accountId, (ccMonthDelta.get(p.accountId) ?? 0n) + p.amount);
        if (p.amount < 0n) {
          if (p.isInterestCharge) {
            ccMonthInterestCharges.set(
              p.accountId,
              (ccMonthInterestCharges.get(p.accountId) ?? 0n) + p.amount,
            );
          } else {
            ccMonthSpendingOutflows.set(
              p.accountId,
              (ccMonthSpendingOutflows.get(p.accountId) ?? 0n) + p.amount,
            );
          }
        } else if (p.amount > 0n) {
          ccMonthPaymentsInflows.set(
            p.accountId,
            (ccMonthPaymentsInflows.get(p.accountId) ?? 0n) + p.amount,
          );
        }
      }

      const peerAcc = p.transferPeerAccountId
        ? accountById.get(p.transferPeerAccountId)
        : undefined;

      // On-budget transfer handling
      if (peerAcc && isOnBudgetAccount(peerAcc.accountGroup)) {
        // Cash -> Credit transfer (payment to credit card)
        if (p.accountGroup === "credit" && peerAcc.accountGroup === "cash") {
          ccPaymentsFromCash.set(
            p.accountId,
            (ccPaymentsFromCash.get(p.accountId) ?? 0n) + p.amount,
          );
        }
        // Cash <-> Cash and Credit <-> Credit transfers do not change category activity
        continue;
      }

      // Inflow: Ready to Assign
      if (p.categoryId && rtaCategoryIds.has(p.categoryId)) {
        if (p.accountGroup === "cash") {
          inflowsRTA += p.amount;
        }
        // Credit card inflows to RTA reduce debt; any positive balance overflow is handled below.
        continue;
      }

      // Regular categorized posting (including on-budget <-> tracking transfers with a category)
      if (!p.categoryId) {
        if (!p.isSystemBalanceAdjustment) {
          uncatCount += 1;
          if (p.accountGroup === "cash") {
            uncatCashActivity += p.amount;
          } else if (p.accountGroup === "credit") {
            uncatCreditActivity += p.amount;
          }
        }
        continue;
      }

      if (p.accountGroup === "cash") {
        cashActivityByCat.set(
          p.categoryId,
          (cashActivityByCat.get(p.categoryId) ?? 0n) + p.amount,
        );
      } else if (p.accountGroup === "credit") {
        creditActivityByCat.set(
          p.categoryId,
          (creditActivityByCat.get(p.categoryId) ?? 0n) + p.amount,
        );
        let cardMap = creditByCatAndCard.get(p.categoryId);
        if (!cardMap) {
          cardMap = new Map();
          creditByCatAndCard.set(p.categoryId, cardMap);
        }
        cardMap.set(p.accountId, (cardMap.get(p.accountId) ?? 0n) + p.amount);
      }
    }

    // Detect positive credit card balance overflow entering Ready to Assign (docs/02 §4.5)
    for (const acc of input.accounts) {
      if (acc.accountGroup !== "credit") continue;
      const before = ccRunningBalance.get(acc.id) ?? 0n;
      const after = before + (ccMonthDelta.get(acc.id) ?? 0n);
      ccRunningBalance.set(acc.id, after);
      const prevPositive = maxBigInt(0n, before);
      const newPositive = maxBigInt(0n, after);
      const positiveDelta = newPositive - prevPositive;
      if (positiveDelta !== 0n) {
        inflowsRTA += positiveDelta;
      }

      const paidFromCash = ccPaymentsFromCash.get(acc.id) ?? 0n;
      if (paidFromCash > 0n) {
        if (!ccPaymentsByAccountAndMonth[acc.id]) {
          ccPaymentsByAccountAndMonth[acc.id] = {};
        }
        ccPaymentsByAccountAndMonth[acc.id]![monthKey] = paidFromCash;
      }

      if (monthKey === input.viewedMonth) {
        viewedCcBreakdowns[acc.id] = {
          accountId: acc.id,
          priorBalance: before,
          spendingOutflows: ccMonthSpendingOutflows.get(acc.id) ?? 0n,
          interestCharges: ccMonthInterestCharges.get(acc.id) ?? 0n,
          paymentsInflows: ccMonthPaymentsInflows.get(acc.id) ?? 0n,
          currentBalance: after,
          paymentsFromCash: paidFromCash,
        };
      }
    }

    // 1. Evaluate regular (non-CC-payment) categories & compute funded credit spending per CC
    const ccFundedSpending = new Map<string, bigint>();
    const monthComputed: Record<string, CategoryMonthComputed> = {};
    let monthCashOverspending = 0n; // <= 0n
    let totalAssigned = 0n;

    for (const cat of budgetCategories) {
      if (cat.isCreditCardPayment) continue;

      const carryover = maxBigInt(0n, prevAvailable.get(cat.id) ?? 0n);
      if (!carryoverByCategoryAndMonth[cat.id]) {
        carryoverByCategoryAndMonth[cat.id] = {};
      }
      carryoverByCategoryAndMonth[cat.id]![monthKey] = carryover;
      const assigned = monthAssignments.get(cat.id) ?? 0n;
      totalAssigned += assigned;

      const cashActivity = cashActivityByCat.get(cat.id) ?? 0n;
      const creditActivity = creditActivityByCat.get(cat.id) ?? 0n;
      const activity = cashActivity + creditActivity;
      const available = carryover + assigned + activity;

      const budgetedPlusCash = carryover + assigned + cashActivity;
      let cashOverspent = 0n;
      let creditOverspent = 0n;
      if (available < 0n) {
        cashOverspent = minBigInt(0n, budgetedPlusCash);
        creditOverspent = available - cashOverspent;
      }
      monthCashOverspending += cashOverspent;

      // Move funded credit spending to each credit card's payment category (docs/02 §4.4)
      const cardMap = creditByCatAndCard.get(cat.id);
      if (cardMap && cardMap.size > 0) {
        if (creditActivity < 0n) {
          const totalNetCreditOutflow = -creditActivity;
          const availableForCredit = maxBigInt(0n, budgetedPlusCash);
          const totalFunded = minBigInt(totalNetCreditOutflow, availableForCredit);

          if (totalFunded > 0n) {
            // Allocate funded amount across cards with net outflows in this category
            const outflowEntries: Array<[string, bigint]> = [];
            let sumOutflows = 0n;
            for (const [ccId, amt] of cardMap.entries()) {
              if (amt < 0n) {
                outflowEntries.push([ccId, -amt]);
                sumOutflows += -amt;
              } else if (amt > 0n) {
                // Refund on another card in same category
                ccFundedSpending.set(
                  ccId,
                  (ccFundedSpending.get(ccId) ?? 0n) - amt,
                );
              }
            }

            if (outflowEntries.length === 1) {
              const [ccId] = outflowEntries[0]!;
              ccFundedSpending.set(
                ccId,
                (ccFundedSpending.get(ccId) ?? 0n) + totalFunded,
              );
            } else if (outflowEntries.length > 1 && sumOutflows > 0n) {
              let remaining = totalFunded;
              for (let idx = 0; idx < outflowEntries.length; idx++) {
                const [ccId, cardOutflow] = outflowEntries[idx]!;
                const share =
                  idx === outflowEntries.length - 1
                    ? remaining
                    : (totalFunded * cardOutflow) / sumOutflows;
                remaining -= share;
                ccFundedSpending.set(
                  ccId,
                  (ccFundedSpending.get(ccId) ?? 0n) + share,
                );
              }
            }
          }
        } else if (creditActivity > 0n) {
          // Net credit refund into category frees reserved cash from CC payment category
          for (const [ccId, amt] of cardMap.entries()) {
            ccFundedSpending.set(ccId, (ccFundedSpending.get(ccId) ?? 0n) - amt);
          }
        }
      }

      monthComputed[cat.id] = {
        categoryId: cat.id,
        monthKey,
        isCreditCardPayment: false,
        linkedAccountId: null,
        carryover,
        assigned,
        cashActivity,
        creditActivity,
        activity,
        available,
        cashOverspent,
        creditOverspent,
        targetSnoozed: monthSnoozed.has(cat.id),
      };
    }

    // 2. Evaluate Credit Card Payment categories (docs/02 §4.4)
    for (const cat of budgetCategories) {
      if (!cat.isCreditCardPayment) continue;
      const ccAccountId = cat.linkedAccountId;
      const carryover = maxBigInt(0n, prevAvailable.get(cat.id) ?? 0n);
      if (!carryoverByCategoryAndMonth[cat.id]) {
        carryoverByCategoryAndMonth[cat.id] = {};
      }
      carryoverByCategoryAndMonth[cat.id]![monthKey] = carryover;
      const assigned = monthAssignments.get(cat.id) ?? 0n;
      totalAssigned += assigned;

      const fundedCredit = ccAccountId ? (ccFundedSpending.get(ccAccountId) ?? 0n) : 0n;
      const payments = ccAccountId ? (ccPaymentsFromCash.get(ccAccountId) ?? 0n) : 0n;
      const activity = fundedCredit - payments;
      const available = carryover + assigned + activity;

      // Overpaying a credit card (available < 0 on CC Payment category) counts as cash overspending
      const cashOverspent = available < 0n ? available : 0n;
      monthCashOverspending += cashOverspent;

      monthComputed[cat.id] = {
        categoryId: cat.id,
        monthKey,
        isCreditCardPayment: true,
        linkedAccountId: ccAccountId,
        carryover,
        assigned,
        cashActivity: -payments,
        creditActivity: fundedCredit,
        activity,
        available,
        cashOverspent,
        creditOverspent: 0n,
        targetSnoozed: monthSnoozed.has(cat.id),
      };
    }

    // Uncategorized cash overspending deducts from next month's Ready to Assign (FR-132)
    const uncatActivity = uncatCashActivity + uncatCreditActivity;
    const uncatAvailable = uncatActivity;
    const uncatCashOverspent =
      uncatAvailable < 0n ? minBigInt(0n, uncatCashActivity) : 0n;
    const uncatCreditOverspent =
      uncatAvailable < 0n ? uncatAvailable - uncatCashOverspent : 0n;
    monthCashOverspending += uncatCashOverspent;

    // Update rolling carryover for next month
    for (const cat of budgetCategories) {
      const comp = monthComputed[cat.id];
      if (comp) {
        prevAvailable.set(cat.id, comp.available);
      }
    }

    totalAssignedPerMonth.set(monthKey, totalAssigned);

    const leftOverFromPrev = prevPoolBeforeFuture;
    const poolBeforeFuture =
      leftOverFromPrev + inflowsRTA + prevCashOverspending - totalAssigned;
    poolBeforeFutureByMonth.set(monthKey, poolBeforeFuture);

    if (monthKey === input.viewedMonth) {
      viewedCategories = monthComputed;
      viewedPoolBeforeFuture = poolBeforeFuture;
      viewedLeftOverFromPrev = leftOverFromPrev;
      viewedInflowsRTA = inflowsRTA;
      viewedPrevCashOverspending = prevCashOverspending;
      viewedTotalAssigned = totalAssigned;
      viewedUncategorized = {
        count: uncatCount,
        cashActivity: uncatCashActivity,
        creditActivity: uncatCreditActivity,
        activity: uncatActivity,
        available: uncatAvailable,
        cashOverspent: uncatCashOverspent,
        creditOverspent: uncatCreditOverspent,
      };
    }

    prevPoolBeforeFuture = poolBeforeFuture;
    prevCashOverspending = monthCashOverspending;
  }

  // Compute AssignedInFuture(viewedMonth) = sum_{k > viewedMonth} max(0, TotalAssigned(k))
  let assignedInFuture = 0n;
  const futureAssignedByMonth: Array<{ monthKey: string; assigned: bigint }> = [];
  for (const monthKey of months) {
    if (compareMonthKeys(monthKey, input.viewedMonth) > 0) {
      const assigned = totalAssignedPerMonth.get(monthKey) ?? 0n;
      const positiveAssigned = maxBigInt(0n, assigned);
      if (positiveAssigned > 0n) {
        assignedInFuture += positiveAssigned;
        futureAssignedByMonth.push({ monthKey, assigned: positiveAssigned });
      }
    }
  }

  const readyToAssign = viewedPoolBeforeFuture - assignedInFuture;

  // Detect Stealing from the Future (FR-117):
  // When future months have assignments and any future month's RTA drops below 0
  // while viewedMonth RTA looks >= 0 (or is less negative than the future deficit).
  let stealingFromFuture: StealingFromFutureAlert | null = null;
  if (assignedInFuture > 0n) {
    let firstNegativeMonth: string | null = null;
    let worstNegativeMonth: string | null = null;
    let worstNegativeRta = 0n;
    let affectedMonthCount = 0;

    // Precompute suffix sums of positive future assignments
    let suffixPositiveAssigned = 0n;
    const futureAfterByMonth = new Map<string, bigint>();
    for (let i = months.length - 1; i >= 0; i--) {
      const mk = months[i]!;
      futureAfterByMonth.set(mk, suffixPositiveAssigned);
      const assigned = totalAssignedPerMonth.get(mk) ?? 0n;
      if (assigned > 0n) {
        suffixPositiveAssigned += assigned;
      }
    }

    for (const mk of months) {
      if (compareMonthKeys(mk, input.viewedMonth) <= 0) continue;
      const pbf = poolBeforeFutureByMonth.get(mk) ?? 0n;
      const futureAfter = futureAfterByMonth.get(mk) ?? 0n;
      const rtaK = pbf - futureAfter;
      if (rtaK < 0n) {
        affectedMonthCount += 1;
        if (!firstNegativeMonth) firstNegativeMonth = mk;
        if (!worstNegativeMonth || rtaK < worstNegativeRta) {
          worstNegativeMonth = mk;
          worstNegativeRta = rtaK;
        }
      }
    }

    if (
      firstNegativeMonth &&
      worstNegativeMonth &&
      worstNegativeRta < 0n &&
      (readyToAssign >= 0n || worstNegativeRta < readyToAssign)
    ) {
      stealingFromFuture = {
        stealingAmount: -worstNegativeRta,
        firstNegativeMonth,
        worstNegativeMonth,
        worstNegativeRta,
        affectedMonthCount,
      };
    }
  }

  // Month Summary totals across all budget categories (docs/01 FR-035)
  let leftOverFromLastMonth = 0n;
  let assignedInMonth = 0n;
  let activityInMonth = 0n;
  let availableInMonth = 0n;
  for (const comp of Object.values(viewedCategories)) {
    leftOverFromLastMonth += comp.carryover;
    assignedInMonth += comp.assigned;
    activityInMonth += comp.activity;
    availableInMonth += comp.available;
  }

  return {
    viewedMonth: input.viewedMonth,
    readyToAssign,
    rtaBreakdown: {
      leftOverFromPreviousMonth: viewedLeftOverFromPrev,
      inflowsInCurrentMonth: viewedInflowsRTA,
      cashOverspendingInPreviousMonth: viewedPrevCashOverspending,
      assignedInCurrentMonth: viewedTotalAssigned,
      assignedInFuture,
      totalReadyToAssign: readyToAssign,
    },
    monthSummary: {
      leftOverFromLastMonth,
      assignedInMonth,
      activityInMonth,
      availableInMonth,
    },
    uncategorized: viewedUncategorized,
    stealingFromFuture,
    categoriesById: viewedCategories,
    carryoverByCategoryAndMonth,
    futureAssignedByMonth,
    ccBreakdownsByAccountId: viewedCcBreakdowns,
    ccPaymentsByAccountAndMonth,
  };
}

/**
 * Computes the farthest future month reachable in the Month Picker (FR-018):
 * at least 1 month beyond the latest assigned/transacted month or current month.
 */
export function computeMaxAccessibleMonth(
  currentMonth: string,
  latestActivityMonth?: string,
): string {
  const baseline =
    latestActivityMonth && compareMonthKeys(latestActivityMonth, currentMonth) > 0
      ? latestActivityMonth
      : currentMonth;
  return addMonths(baseline, 1);
}
