import { describe, expect, it } from "vitest";
import { evaluateCategoryTarget, type EngineTarget } from "../target-engine";
import type { CategoryMonthComputed } from "../budget-engine";

const M = (n: number) => BigInt(n * 1000);

function makeCat(overrides: Partial<CategoryMonthComputed>): CategoryMonthComputed {
  return {
    categoryId: "c1",
    monthKey: "2026-12",
    isCreditCardPayment: false,
    linkedAccountId: null,
    carryover: 0n,
    assigned: 0n,
    cashActivity: 0n,
    creditActivity: 0n,
    activity: 0n,
    available: 0n,
    cashOverspent: 0n,
    creditOverspent: 0n,
    targetSnoozed: false,
    ...overrides,
  };
}

const monthlySetAside: EngineTarget = {
  id: "t1",
  categoryId: "c1",
  cadence: "monthly",
  behavior: "set_aside",
  targetAmountMilliunits: M(400),
  dayOfWeek: null,
  dayOfMonth: 1,
  isLastDayOfMonth: false,
  dueDate: null,
  repeatEveryN: null,
  repeatUnit: null,
};

const monthlyRefill: EngineTarget = {
  ...monthlySetAside,
  id: "t2",
  behavior: "refill",
};

describe("target engine (FR-042, FR-045)", () => {
  it("evaluates Monthly Set Aside Another regardless of carryover", () => {
    const cat = makeCat({ carryover: M(100), assigned: M(250), available: M(350) });
    const ev = evaluateCategoryTarget(cat, monthlySetAside);
    expect(ev.status).toBe("underfunded");
    expect(ev.totalToAssign).toBe(M(400));
    expect(ev.underfunded).toBe(M(150));
    expect(ev.progressPct).toBe(62);
  });

  it("evaluates Monthly Refill Up To factoring in carryover", () => {
    const cat = makeCat({ carryover: M(150), assigned: M(250), available: M(400) });
    const ev = evaluateCategoryTarget(cat, monthlyRefill);
    expect(ev.status).toBe("funded");
    expect(ev.totalToAssign).toBe(M(250));
    expect(ev.underfunded).toBe(0n);
    expect(ev.progressPct).toBe(100);
  });

  it("flags overspending above target status", () => {
    const cashOver = makeCat({ available: M(-20), cashOverspent: M(-20) });
    expect(evaluateCategoryTarget(cashOver, monthlySetAside).status).toBe("overspent_cash");

    const ccOver = makeCat({ available: M(-20), creditOverspent: M(-20) });
    expect(evaluateCategoryTarget(ccOver, monthlySetAside).status).toBe("overspent_credit");
  });
});
