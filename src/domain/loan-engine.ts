import { addMonths, currentMonthKey } from "./formatting";
import { absBigInt, minBigInt } from "./milliunits";

export interface LoanSimulationInput {
  /** Current loan balance in milliunits (either negative debt like -250000000n or positive magnitude) */
  balanceMilliunits: bigint;
  /** Annual Percentage Rate in basis points (e.g., 650 = 6.50%, 0 = 0%) */
  interestRateBps: number;
  /** Scheduled monthly payment in milliunits (positive magnitude) */
  monthlyPaymentMilliunits: bigint;
  /** Extra monthly payment in milliunits (positive magnitude, default 0n) */
  extraMonthlyMilliunits?: bigint;
  /** One-time lump sum payment applied immediately (default 0n) */
  oneTimeExtraMilliunits?: bigint;
  /** Start month YYYY-MM (defaults to current month) */
  startMonth?: string;
  /** Safety cap on months simulated (default 600 = 50 years) */
  maxMonths?: number;
}

export interface LoanScheduleRow {
  monthIndex: number; // 1-based
  monthKey: string;
  paymentMilliunits: bigint;
  principalMilliunits: bigint;
  interestMilliunits: bigint;
  remainingBalanceMilliunits: bigint; // positive remaining debt
  cumulativeInterestMilliunits: bigint;
}

export interface LoanPayoffResult {
  startingDebtMilliunits: bigint;
  interestRateBps: number;
  effectiveMonthlyPaymentMilliunits: bigint;
  monthlyInterestAtStartMilliunits: bigint;
  willPayOff: boolean;
  monthsToPayoff: number;
  payoffMonthKey: string | null;
  totalInterestMilliunits: bigint;
  totalPaidMilliunits: bigint;
  schedule: LoanScheduleRow[];
}

export interface LoanComparisonResult {
  baseline: LoanPayoffResult;
  accelerated: LoanPayoffResult;
  monthsSaved: number;
  interestSavedMilliunits: bigint;
}

/**
 * Computes monthly interest in exact bigint milliunits, rounded half-up to the nearest
 * cent (10 milliunits) so amortization matches standard banking schedules without floats.
 * Monthly rate = interestRateBps / 10000 / 12 = interestRateBps / 120000.
 */
export function computeMonthlyInterestMilliunits(
  remainingDebtMilliunits: bigint,
  interestRateBps: number,
): bigint {
  if (remainingDebtMilliunits <= 0n || interestRateBps <= 0) return 0n;
  const bps = BigInt(Math.round(interestRateBps));
  // Multiply by bps, divide by 120_000, rounded half-up to nearest 10 milliunits (1 cent):
  // cents = round(remainingDebt * bps / (120_000 * 10))
  const denom = 1_200_000n;
  const num = remainingDebtMilliunits * bps;
  const cents = (num + denom / 2n) / denom;
  return cents * 10n;
}

/**
 * Runs a deterministic month-by-month loan amortization schedule using pure BigInt milliunits.
 */
export function computeLoanPayoff(input: LoanSimulationInput): LoanPayoffResult {
  const startMonth = input.startMonth ?? currentMonthKey();
  const maxMonths = input.maxMonths ?? 600;
  const startingDebt = absBigInt(input.balanceMilliunits);
  const bps = Math.max(0, Math.round(input.interestRateBps));
  const basePayment = input.monthlyPaymentMilliunits > 0n ? input.monthlyPaymentMilliunits : 0n;
  const extraMonthly = input.extraMonthlyMilliunits && input.extraMonthlyMilliunits > 0n
    ? input.extraMonthlyMilliunits
    : 0n;
  const oneTimeExtra = input.oneTimeExtraMilliunits && input.oneTimeExtraMilliunits > 0n
    ? input.oneTimeExtraMilliunits
    : 0n;

  const effectiveMonthlyPayment = basePayment + extraMonthly;
  const monthlyInterestAtStart = computeMonthlyInterestMilliunits(startingDebt, bps);

  if (startingDebt === 0n) {
    return {
      startingDebtMilliunits: 0n,
      interestRateBps: bps,
      effectiveMonthlyPaymentMilliunits: effectiveMonthlyPayment,
      monthlyInterestAtStartMilliunits: 0n,
      willPayOff: true,
      monthsToPayoff: 0,
      payoffMonthKey: startMonth,
      totalInterestMilliunits: 0n,
      totalPaidMilliunits: 0n,
      schedule: [],
    };
  }

  let remaining = startingDebt > oneTimeExtra ? startingDebt - oneTimeExtra : 0n;
  let totalPaid = minBigInt(startingDebt, oneTimeExtra);
  let totalInterest = 0n;
  const schedule: LoanScheduleRow[] = [];

  if (remaining === 0n) {
    return {
      startingDebtMilliunits: startingDebt,
      interestRateBps: bps,
      effectiveMonthlyPaymentMilliunits: effectiveMonthlyPayment,
      monthlyInterestAtStartMilliunits: monthlyInterestAtStart,
      willPayOff: true,
      monthsToPayoff: 0,
      payoffMonthKey: startMonth,
      totalInterestMilliunits: 0n,
      totalPaidMilliunits: totalPaid,
      schedule: [],
    };
  }

  // If monthly payment does not even cover first month's interest, loan cannot amortize.
  const firstInterest = computeMonthlyInterestMilliunits(remaining, bps);
  if (effectiveMonthlyPayment <= firstInterest) {
    return {
      startingDebtMilliunits: startingDebt,
      interestRateBps: bps,
      effectiveMonthlyPaymentMilliunits: effectiveMonthlyPayment,
      monthlyInterestAtStartMilliunits: monthlyInterestAtStart,
      willPayOff: false,
      monthsToPayoff: maxMonths,
      payoffMonthKey: null,
      totalInterestMilliunits: 0n,
      totalPaidMilliunits: totalPaid,
      schedule: [],
    };
  }

  for (let m = 1; m <= maxMonths && remaining > 0n; m++) {
    const interest = computeMonthlyInterestMilliunits(remaining, bps);
    const totalDue = remaining + interest;
    const payment = minBigInt(effectiveMonthlyPayment, totalDue);
    const principal = payment - interest;
    remaining = remaining - principal;
    totalInterest += interest;
    totalPaid += payment;

    schedule.push({
      monthIndex: m,
      monthKey: addMonths(startMonth, m),
      paymentMilliunits: payment,
      principalMilliunits: principal,
      interestMilliunits: interest,
      remainingBalanceMilliunits: remaining,
      cumulativeInterestMilliunits: totalInterest,
    });
  }

  const willPayOff = remaining === 0n;
  const lastRow = schedule[schedule.length - 1];

  return {
    startingDebtMilliunits: startingDebt,
    interestRateBps: bps,
    effectiveMonthlyPaymentMilliunits: effectiveMonthlyPayment,
    monthlyInterestAtStartMilliunits: monthlyInterestAtStart,
    willPayOff,
    monthsToPayoff: schedule.length,
    payoffMonthKey: willPayOff && lastRow ? lastRow.monthKey : null,
    totalInterestMilliunits: totalInterest,
    totalPaidMilliunits: totalPaid,
    schedule,
  };
}

/**
 * Compares baseline scheduled payoff against an accelerated payoff with extra monthly
 * and/or one-time lump-sum payments.
 */
export function compareLoanPayoff(
  input: LoanSimulationInput,
): LoanComparisonResult {
  const baseline = computeLoanPayoff({
    balanceMilliunits: input.balanceMilliunits,
    interestRateBps: input.interestRateBps,
    monthlyPaymentMilliunits: input.monthlyPaymentMilliunits,
    startMonth: input.startMonth,
    maxMonths: input.maxMonths,
  });

  const accelerated = computeLoanPayoff(input);

  const monthsSaved =
    baseline.willPayOff && accelerated.willPayOff
      ? Math.max(0, baseline.monthsToPayoff - accelerated.monthsToPayoff)
      : 0;
  const interestSavedMilliunits =
    baseline.willPayOff && accelerated.willPayOff
      ? baseline.totalInterestMilliunits > accelerated.totalInterestMilliunits
        ? baseline.totalInterestMilliunits - accelerated.totalInterestMilliunits
        : 0n
      : 0n;

  return {
    baseline,
    accelerated,
    monthsSaved,
    interestSavedMilliunits,
  };
}
