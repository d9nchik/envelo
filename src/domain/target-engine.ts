import type { CategoryMonthComputed } from "./budget-engine";
import { addMonths, dateToMonthKey, parseMonthKey } from "./formatting";
import { absBigInt, maxBigInt, minBigInt } from "./milliunits";
import {
  countWeekdaysInMonth,
  monthsBetweenInclusive,
} from "./scheduled-dates";

export type TargetCadence = "weekly" | "monthly" | "yearly" | "custom";
export type TargetBehavior =
  | "set_aside"
  | "refill"
  | "balance"
  | "debt_payoff_by_date"
  | "debt_pay_monthly";

export interface EngineTarget {
  id: string;
  categoryId: string;
  cadence: TargetCadence;
  behavior: TargetBehavior;
  targetAmountMilliunits: bigint;
  dayOfWeek: number | null;
  dayOfMonth: number | null;
  isLastDayOfMonth: boolean;
  dueDate: string | null;
  repeatEveryN: number | null;
  repeatUnit: "month" | "year" | null;
}

export type TargetStatus =
  | "none"
  | "funded"
  | "on_track"
  | "underfunded"
  | "overspent_cash"
  | "overspent_credit"
  | "snoozed";

export interface TargetEvalContext {
  /** Sum of upcoming unentered scheduled outflows in this category during viewedMonth (>= 0n) */
  scheduledOutflowsMilliunits?: bigint;
  /** Sum of upcoming unentered scheduled outflows in earlier months [currentMonth..viewedMonth-1] (>= 0n) */
  priorScheduledOutflowsMilliunits?: bigint;
  /** Whether viewedMonth is strictly after the current calendar month (YNAB ignores Refill carryover in future months) */
  isFutureMonth?: boolean;
  /** Total assigned in earlier months of the current target cycle (for yearly/custom set_aside) */
  assignedPriorInCycleMilliunits?: bigint;
  /** Carryover at start of target cycle (for yearly/custom refill) */
  cycleStartCarryoverMilliunits?: bigint;
  /** Current absolute debt balance (>= 0n) for CC Payment or Loan-paired debt paydown targets */
  debtBalanceMilliunits?: bigint;
}

export interface TargetEvaluation {
  hasTarget: boolean;
  status: TargetStatus;
  totalToAssign: bigint;
  assignedSoFar: bigint;
  toGo: bigint;
  underfunded: bigint;
  scheduledNeed: bigint;
  progressPct: number; // 0..100
  spentMilliunits: bigint; // >= 0n
  isEventually?: boolean;
  occurrencesInMonth?: number;
  /** Full-cycle metrics for Yearly and multi-month Custom targets */
  cycleTarget?: bigint;
  cycleFunded?: bigint;
  cycleToGo?: bigint;
  cycleProgressPct?: number; // 0..100
  cycleDueDate?: string | null;
}

function resolveActiveDueDate(
  target: EngineTarget,
  activeDueMonth: string,
): string | null {
  if (!target.dueDate) return null;
  const m = /^\d{4}-\d{2}-(\d{2})$/.exec(target.dueDate);
  const { year, month } = parseMonthKey(activeDueMonth);
  const daysInActiveMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const day = m ? Math.min(Number(m[1]), daysInActiveMonth) : daysInActiveMonth;
  return `${activeDueMonth}-${day.toString().padStart(2, "0")}`;
}

function ceilDivMilliunits(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n || numerator <= 0n) return 0n;
  // Round up to nearest 10 milliunits (1 cent) when > 0, or exact milliunit ceil
  return (numerator + denominator - 1n) / denominator;
}

/**
 * Resolves the effective cycle due month (`YYYY-MM`) for a Yearly or repeating Custom target
 * relative to the viewed month `M`.
 */
export function resolveActiveDueMonth(
  target: EngineTarget,
  viewedMonth: string,
): string | null {
  if (!target.dueDate) return null;
  const baseDueMonth = dateToMonthKey(target.dueDate);
  if (baseDueMonth >= viewedMonth) return baseDueMonth;

  if (target.cadence === "yearly") {
    const v = parseMonthKey(viewedMonth);
    const d = parseMonthKey(baseDueMonth);
    const nextYear = d.month >= v.month ? v.year : v.year + 1;
    return `${nextYear.toString().padStart(4, "0")}-${d.month
      .toString()
      .padStart(2, "0")}`;
  }

  if (target.cadence === "custom" && target.repeatEveryN && target.repeatUnit) {
    const stepMonths =
      target.repeatUnit === "year"
        ? target.repeatEveryN * 12
        : target.repeatEveryN;
    if (stepMonths <= 0) return baseDueMonth;
    const diff = monthsBetweenInclusive(baseDueMonth, viewedMonth) - 1;
    const cycles = Math.ceil(diff / stepMonths);
    const base = parseMonthKey(baseDueMonth);
    const total = base.year * 12 + (base.month - 1) + cycles * stepMonths;
    const ny = Math.floor(total / 12);
    const nm = ((total % 12) + 12) % 12 + 1;
    return `${ny.toString().padStart(4, "0")}-${nm.toString().padStart(2, "0")}`;
  }

  return baseDueMonth;
}

/**
 * Resolves the inclusive start month (`YYYY-MM`) of the active target cycle
 * for a Yearly or repeating Custom target relative to `viewedMonth`.
 * Returns `null` for non-repeating Custom targets (all months before `viewedMonth`)
 * or when no due date applies.
 */
export function resolveTargetCycleStartMonth(
  target: EngineTarget,
  viewedMonth: string,
): string | null {
  if (target.cadence !== "yearly" && target.cadence !== "custom") return null;
  const activeDueMonth = resolveActiveDueMonth(target, viewedMonth);
  if (!activeDueMonth) return null;

  if (target.cadence === "yearly") {
    return addMonths(activeDueMonth, -11);
  }

  if (target.cadence === "custom" && target.repeatEveryN && target.repeatUnit) {
    const stepMonths =
      target.repeatUnit === "year"
        ? target.repeatEveryN * 12
        : target.repeatEveryN;
    if (stepMonths <= 0) return null;
    return addMonths(activeDueMonth, -(stepMonths - 1));
  }

  // Non-repeating custom target with a due date: all prior assignments count
  return null;
}

/**
 * Evaluates a category's unified Target & Scheduled Transaction progress (docs/02 §5, FR-041–FR-047).
 */
export function evaluateCategoryTarget(
  category: CategoryMonthComputed,
  target: EngineTarget | null | undefined,
  ctx?: TargetEvalContext,
): TargetEvaluation {
  const spentMilliunits = category.activity < 0n ? absBigInt(category.activity) : 0n;
  const scheduledOutflows = maxBigInt(0n, ctx?.scheduledOutflowsMilliunits ?? 0n);
  const priorScheduledOutflows = maxBigInt(
    0n,
    ctx?.priorScheduledOutflowsMilliunits ?? 0n,
  );
  const availableAfterPriorScheduled =
    category.available > 0n
      ? maxBigInt(0n, category.available - priorScheduledOutflows)
      : category.available;
  const scheduledNeed =
    scheduledOutflows > 0n
      ? maxBigInt(0n, scheduledOutflows - availableAfterPriorScheduled)
      : 0n;
  const refillCarryover = ctx?.isFutureMonth ? 0n : category.carryover;

  // Compute raw target monthly requirement first so Weekly/Yearly/Custom targets
  // report accurate totalToAssign & underfunded even when overspent or snoozed.
  let totalToAssign = 0n;
  let assignedSoFar = maxBigInt(0n, category.assigned);
  let targetUnderfunded = 0n;
  let isEventually = false;
  let occurrencesInMonth: number | undefined;
  let cycleTarget: bigint | undefined;
  let cycleFunded: bigint | undefined;
  let cycleToGo: bigint | undefined;
  let cycleProgressPct: number | undefined;
  let cycleDueDate: string | null | undefined;

  if (target) {
    const T = maxBigInt(0n, target.targetAmountMilliunits);
    totalToAssign = T;

    if (target.behavior === "debt_pay_monthly") {
      // Pay Specific Amount Monthly toward CC or Loan debt (FR-092, FR-096)
      const debt = ctx?.debtBalanceMilliunits;
      if (debt !== undefined && category.isCreditCardPayment) {
        const unfundedDebtBeforeAssigned = maxBigInt(
          0n,
          debt - maxBigInt(0n, category.available - category.assigned),
        );
        totalToAssign = minBigInt(T, unfundedDebtBeforeAssigned);
      } else {
        totalToAssign = T;
      }
      targetUnderfunded = maxBigInt(0n, totalToAssign - assignedSoFar);
    } else if (target.behavior === "debt_payoff_by_date") {
      // Pay Off Balance by Date (FR-092)
      const debt = maxBigInt(0n, ctx?.debtBalanceMilliunits ?? T);
      const unfundedDebtBeforeAssigned = maxBigInt(
        0n,
        debt - maxBigInt(0n, category.available - category.assigned),
      );
      if (unfundedDebtBeforeAssigned === 0n) {
        totalToAssign = 0n;
        targetUnderfunded = 0n;
      } else if (!target.dueDate) {
        isEventually = true;
        totalToAssign = unfundedDebtBeforeAssigned;
        targetUnderfunded = maxBigInt(0n, totalToAssign - assignedSoFar);
      } else {
        const dueMonth = dateToMonthKey(target.dueDate);
        const nMonths = BigInt(
          Math.max(1, monthsBetweenInclusive(category.monthKey, dueMonth)),
        );
        totalToAssign = ceilDivMilliunits(unfundedDebtBeforeAssigned, nMonths);
        targetUnderfunded = maxBigInt(0n, totalToAssign - assignedSoFar);
      }
    } else {
      switch (target.cadence) {
        case "weekly": {
          const dow = target.dayOfWeek ?? 0;
          const k = countWeekdaysInMonth(category.monthKey, dow);
          occurrencesInMonth = k;
          const monthlyNeed = T * BigInt(k);
          if (target.behavior === "refill") {
            totalToAssign = maxBigInt(0n, monthlyNeed - refillCarryover);
          } else {
            totalToAssign = monthlyNeed;
          }
          targetUnderfunded = maxBigInt(0n, totalToAssign - assignedSoFar);
          break;
        }

        case "monthly": {
          if (target.behavior === "refill") {
            totalToAssign = maxBigInt(0n, T - refillCarryover);
          } else {
            totalToAssign = T;
          }
          targetUnderfunded = maxBigInt(0n, totalToAssign - assignedSoFar);
          break;
        }

        case "yearly":
        case "custom": {
          const activeDueMonth = resolveActiveDueMonth(target, category.monthKey);

          // Custom: Have a balance of T (No Due Date / Eventually)
          if (!activeDueMonth) {
            isEventually = true;
            if (target.behavior === "balance") {
              totalToAssign = T;
              assignedSoFar = maxBigInt(0n, category.available);
              targetUnderfunded = maxBigInt(0n, T - category.available);
            } else if (target.behavior === "refill") {
              totalToAssign = maxBigInt(0n, T - refillCarryover);
              targetUnderfunded = maxBigInt(0n, totalToAssign - assignedSoFar);
            } else {
              totalToAssign = T;
              targetUnderfunded = maxBigInt(0n, T - assignedSoFar);
            }
            break;
          }

          const nMonths = BigInt(
            Math.max(1, monthsBetweenInclusive(category.monthKey, activeDueMonth)),
          );
          const priorAssigned = maxBigInt(0n, ctx?.assignedPriorInCycleMilliunits ?? 0n);
          const cycleCarry = maxBigInt(0n, ctx?.cycleStartCarryoverMilliunits ?? 0n);

          cycleTarget = T;
          cycleDueDate = resolveActiveDueDate(target, activeDueMonth);

          if (target.behavior === "balance") {
            const remaining = maxBigInt(
              0n,
              T - (category.carryover + category.activity),
            );
            totalToAssign = ceilDivMilliunits(remaining, nMonths);
            targetUnderfunded = maxBigInt(0n, totalToAssign - assignedSoFar);
            cycleFunded = maxBigInt(0n, category.available);
          } else if (target.behavior === "refill") {
            const fundedPrior = priorAssigned + cycleCarry;
            const remaining = maxBigInt(0n, T - fundedPrior);
            totalToAssign = ceilDivMilliunits(remaining, nMonths);
            targetUnderfunded = maxBigInt(0n, totalToAssign - assignedSoFar);
            cycleFunded = maxBigInt(0n, fundedPrior + category.assigned);
          } else {
            const remaining = maxBigInt(0n, T - priorAssigned);
            totalToAssign = ceilDivMilliunits(remaining, nMonths);
            targetUnderfunded = maxBigInt(0n, totalToAssign - assignedSoFar);
            cycleFunded = maxBigInt(0n, priorAssigned + category.assigned);
          }

          cycleToGo = maxBigInt(0n, cycleTarget - cycleFunded);
          cycleProgressPct =
            cycleTarget === 0n
              ? 100
              : Number(minBigInt(100n, (cycleFunded * 100n) / cycleTarget));
          break;
        }
      }
    }
  }

  const cycleFields =
    cycleTarget !== undefined
      ? {
          cycleTarget,
          cycleFunded: cycleFunded ?? 0n,
          cycleToGo: cycleToGo ?? 0n,
          cycleProgressPct: cycleProgressPct ?? 0,
          cycleDueDate: cycleDueDate ?? null,
        }
      : {};

  if (category.cashOverspent < 0n) {
    const deficit = absBigInt(category.cashOverspent);
    const need = maxBigInt(maxBigInt(deficit, targetUnderfunded), scheduledNeed);
    return {
      hasTarget: Boolean(target),
      status: "overspent_cash",
      totalToAssign: target ? totalToAssign : deficit,
      assignedSoFar: maxBigInt(0n, category.assigned),
      toGo: need,
      underfunded: need,
      scheduledNeed,
      progressPct: 100,
      spentMilliunits,
      isEventually,
      occurrencesInMonth,
      ...cycleFields,
    };
  }

  if (category.creditOverspent < 0n) {
    const deficit = absBigInt(category.creditOverspent);
    const need = maxBigInt(maxBigInt(deficit, targetUnderfunded), scheduledNeed);
    return {
      hasTarget: Boolean(target),
      status: "overspent_credit",
      totalToAssign: target ? totalToAssign : deficit,
      assignedSoFar: maxBigInt(0n, category.assigned),
      toGo: need,
      underfunded: need,
      scheduledNeed,
      progressPct: 100,
      spentMilliunits,
      isEventually,
      occurrencesInMonth,
      ...cycleFields,
    };
  }

  if (category.targetSnoozed && target) {
    return {
      hasTarget: true,
      status: "snoozed",
      totalToAssign,
      assignedSoFar: maxBigInt(0n, category.assigned),
      toGo: 0n,
      underfunded: scheduledNeed,
      scheduledNeed,
      progressPct: 100,
      spentMilliunits,
      isEventually,
      occurrencesInMonth,
      ...cycleFields,
    };
  }

  // No explicit target — still honor scheduled outflows (FR-047)
  if (!target) {
    if (scheduledOutflows > 0n) {
      const fundedTowardScheduled = maxBigInt(0n, availableAfterPriorScheduled);
      const progressPct =
        scheduledOutflows === 0n
          ? 100
          : Number(
              minBigInt(
                100n,
                (fundedTowardScheduled * 100n) / scheduledOutflows,
              ),
            );
      return {
        hasTarget: false,
        status: scheduledNeed > 0n ? "underfunded" : "funded",
        totalToAssign: scheduledOutflows,
        assignedSoFar: fundedTowardScheduled,
        toGo: scheduledNeed,
        underfunded: scheduledNeed,
        scheduledNeed,
        progressPct,
        spentMilliunits,
      };
    }
    return {
      hasTarget: false,
      status: "none",
      totalToAssign: 0n,
      assignedSoFar: maxBigInt(0n, category.assigned),
      toGo: 0n,
      underfunded: 0n,
      scheduledNeed: 0n,
      progressPct: 0,
      spentMilliunits,
    };
  }

  const effectiveUnderfunded = maxBigInt(targetUnderfunded, scheduledNeed);
  const progressBase = maxBigInt(totalToAssign, scheduledOutflows);
  const progressPct =
    progressBase === 0n
      ? 100
      : Number(minBigInt(100n, (assignedSoFar * 100n) / progressBase));

  const status: TargetStatus =
    effectiveUnderfunded > 0n
      ? isEventually && scheduledNeed === 0n
        ? "on_track"
        : "underfunded"
      : cycleTarget !== undefined && cycleToGo !== undefined && cycleToGo > 0n
        ? "on_track"
        : "funded";

  return {
    hasTarget: true,
    status,
    totalToAssign,
    assignedSoFar,
    toGo: effectiveUnderfunded,
    underfunded: effectiveUnderfunded,
    scheduledNeed,
    progressPct,
    spentMilliunits,
    isEventually,
    occurrencesInMonth,
    ...cycleFields,
  };
}
