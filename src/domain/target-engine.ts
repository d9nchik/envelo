import type { CategoryMonthComputed } from "./budget-engine";
import { absBigInt, maxBigInt, minBigInt } from "./milliunits";

export type TargetCadence = "weekly" | "monthly" | "yearly" | "custom";
export type TargetBehavior = "set_aside" | "refill" | "balance";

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

export interface TargetEvaluation {
  hasTarget: boolean;
  status: TargetStatus;
  totalToAssign: bigint;
  assignedSoFar: bigint;
  toGo: bigint;
  underfunded: bigint;
  progressPct: number; // 0..100
  spentMilliunits: bigint; // >= 0n
}

/**
 * Evaluates a category's Target progress for the viewed month (docs/02 §5).
 * Phase 1 implements Monthly (`set_aside` and `refill`); Weekly/Yearly/Custom
 * cadences plug into the switch below in Phase 2 without changing callers.
 */
export function evaluateCategoryTarget(
  category: CategoryMonthComputed,
  target: EngineTarget | null | undefined,
): TargetEvaluation {
  const spentMilliunits = category.activity < 0n ? absBigInt(category.activity) : 0n;

  if (category.cashOverspent < 0n) {
    return {
      hasTarget: Boolean(target),
      status: "overspent_cash",
      totalToAssign: target?.targetAmountMilliunits ?? 0n,
      assignedSoFar: maxBigInt(0n, category.assigned),
      toGo: absBigInt(category.cashOverspent),
      underfunded: absBigInt(category.cashOverspent),
      progressPct: 100,
      spentMilliunits,
    };
  }

  if (category.creditOverspent < 0n) {
    return {
      hasTarget: Boolean(target),
      status: "overspent_credit",
      totalToAssign: target?.targetAmountMilliunits ?? 0n,
      assignedSoFar: maxBigInt(0n, category.assigned),
      toGo: absBigInt(category.creditOverspent),
      underfunded: absBigInt(category.creditOverspent),
      progressPct: 100,
      spentMilliunits,
    };
  }

  if (!target) {
    return {
      hasTarget: false,
      status: "none",
      totalToAssign: 0n,
      assignedSoFar: maxBigInt(0n, category.assigned),
      toGo: 0n,
      underfunded: 0n,
      progressPct: 0,
      spentMilliunits,
    };
  }

  if (category.targetSnoozed) {
    return {
      hasTarget: true,
      status: "snoozed",
      totalToAssign: target.targetAmountMilliunits,
      assignedSoFar: maxBigInt(0n, category.assigned),
      toGo: 0n,
      underfunded: 0n,
      progressPct: 100,
      spentMilliunits,
    };
  }

  const T = maxBigInt(0n, target.targetAmountMilliunits);
  let totalToAssign = T;
  let fundedTowardGoal = maxBigInt(0n, category.assigned);

  switch (target.cadence) {
    case "monthly": {
      if (target.behavior === "refill") {
        // Refill up to T: needed this month = max(0, T - Carryover)
        totalToAssign = maxBigInt(0n, T - category.carryover);
        fundedTowardGoal = maxBigInt(0n, category.assigned);
      } else {
        // Set aside another T: needed this month = T
        totalToAssign = T;
        fundedTowardGoal = maxBigInt(0n, category.assigned);
      }
      break;
    }
    default: {
      // Fallback for future Phase 2 cadences
      totalToAssign =
        target.behavior === "refill" ? maxBigInt(0n, T - category.carryover) : T;
      fundedTowardGoal = maxBigInt(0n, category.assigned);
      break;
    }
  }

  const underfunded = maxBigInt(0n, totalToAssign - fundedTowardGoal);
  const progressPct =
    totalToAssign === 0n
      ? 100
      : Number(minBigInt(100n, (fundedTowardGoal * 100n) / totalToAssign));

  const status: TargetStatus = underfunded > 0n ? "underfunded" : "funded";

  return {
    hasTarget: true,
    status,
    totalToAssign,
    assignedSoFar: fundedTowardGoal,
    toGo: underfunded,
    underfunded,
    progressPct,
    spentMilliunits,
  };
}
