import { describe, expect, it } from "vitest";
import {
  compareLoanPayoff,
  computeLoanPayoff,
  computeMonthlyInterestMilliunits,
} from "../loan-engine";

describe("Loan Payoff Simulator Engine (Phase 3)", () => {
  it("computes exact monthly interest in milliunits rounded to nearest cent", () => {
    // $100,000 at 6.00% APR => $500.00/mo = 500_000n milliunits
    expect(computeMonthlyInterestMilliunits(100_000_000n, 600)).toBe(500_000n);
    // $20,000 at 0% APR => $0
    expect(computeMonthlyInterestMilliunits(20_000_000n, 0)).toBe(0n);
  });

  it("amortizes a 5-year auto loan accurately and computes savings from extra payments", () => {
    // $20,000 auto loan at 6.00% APR, $386.66/mo -> ~60 months
    const comparison = compareLoanPayoff({
      balanceMilliunits: -20_000_000n,
      interestRateBps: 600,
      monthlyPaymentMilliunits: 386_660n,
      extraMonthlyMilliunits: 100_000n, // +$100/mo
      startMonth: "2026-12",
    });

    expect(comparison.baseline.willPayOff).toBe(true);
    expect(comparison.baseline.monthsToPayoff).toBe(60);
    expect(comparison.baseline.payoffMonthKey).toBe("2031-12");

    expect(comparison.accelerated.willPayOff).toBe(true);
    expect(comparison.accelerated.monthsToPayoff).toBeLessThan(50);
    expect(comparison.monthsSaved).toBeGreaterThanOrEqual(12);
    expect(comparison.interestSavedMilliunits).toBeGreaterThan(600_000n);
  });

  it("flags negative amortization when monthly payment does not exceed interest", () => {
    const res = computeLoanPayoff({
      balanceMilliunits: -100_000_000n, // $100,000
      interestRateBps: 600, // $500/mo interest
      monthlyPaymentMilliunits: 400_000n, // $400/mo payment
      startMonth: "2026-12",
    });
    expect(res.willPayOff).toBe(false);
    expect(res.payoffMonthKey).toBeNull();
  });

  it("supports one-time lump sum payoff", () => {
    const res = computeLoanPayoff({
      balanceMilliunits: -5_000_000n,
      interestRateBps: 750,
      monthlyPaymentMilliunits: 200_000n,
      oneTimeExtraMilliunits: 5_000_000n,
      startMonth: "2026-12",
    });
    expect(res.willPayOff).toBe(true);
    expect(res.monthsToPayoff).toBe(0);
    expect(res.totalInterestMilliunits).toBe(0n);
  });
});
