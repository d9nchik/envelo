import { describe, expect, it } from "vitest";
import {
  evaluateCategoryTarget,
  resolveTargetCycleStartMonth,
  type EngineTarget,
} from "../target-engine";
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

  it("FR-092: evaluates Pay Off Balance by Date and Pay Specific Amount Monthly CC debt targets", () => {
    const payoffByDate: EngineTarget = {
      id: "td1",
      categoryId: "cc_visa",
      cadence: "monthly",
      behavior: "debt_payoff_by_date",
      targetAmountMilliunits: M(1200),
      dayOfWeek: null,
      dayOfMonth: null,
      isLastDayOfMonth: false,
      dueDate: "2027-03-01", // Dec 2026 -> Mar 2027 = 4 months remaining
      repeatEveryN: null,
      repeatUnit: null,
    };

    // Debt balance = $1,200, CC available = $400 (from $200 assigned + $200 prior/activity)
    // Remaining to cover = 1200 - (400 - 200) = 1000 over 4 months = 250/mo; assigned 200 -> 50 underfunded
    const evDate = evaluateCategoryTarget(
      makeCat({
        categoryId: "cc_visa",
        monthKey: "2026-12",
        isCreditCardPayment: true,
        assigned: M(200),
        available: M(400),
      }),
      payoffByDate,
      { debtBalanceMilliunits: M(1200) },
    );
    expect(evDate.totalToAssign).toBe(M(250));
    expect(evDate.underfunded).toBe(M(50));
    expect(evDate.status).toBe("underfunded");

    const payMonthly: EngineTarget = {
      ...payoffByDate,
      id: "td2",
      behavior: "debt_pay_monthly",
      targetAmountMilliunits: M(300),
      dueDate: null,
    };
    const evMonthly = evaluateCategoryTarget(
      makeCat({
        categoryId: "cc_visa",
        monthKey: "2026-12",
        isCreditCardPayment: true,
        assigned: M(300),
        available: M(300),
      }),
      payMonthly,
      { debtBalanceMilliunits: M(1200) },
    );
    expect(evMonthly.totalToAssign).toBe(M(300));
    expect(evMonthly.underfunded).toBe(0n);
    expect(evMonthly.status).toBe("funded");
  });

  it("FR-136: resolveTargetCycleStartMonth and multi-month set_aside/refill credit prior cycle progress", () => {
    const yearlyTarget: EngineTarget = {
      id: "ty1",
      categoryId: "c1",
      cadence: "yearly",
      behavior: "set_aside",
      targetAmountMilliunits: M(1200),
      dayOfWeek: null,
      dayOfMonth: null,
      isLastDayOfMonth: false,
      dueDate: "2026-12-31",
      repeatEveryN: null,
      repeatUnit: null,
    };

    expect(resolveTargetCycleStartMonth(yearlyTarget, "2026-07")).toBe("2026-01");
    expect(resolveTargetCycleStartMonth(yearlyTarget, "2027-02")).toBe("2027-01");

    // 6 months remaining (Jul..Dec), $600 already assigned in Jan..Jun -> $600 remaining / 6 = $100/mo
    const evSetAside = evaluateCategoryTarget(
      makeCat({ monthKey: "2026-07", assigned: M(100), available: M(700) }),
      yearlyTarget,
      { assignedPriorInCycleMilliunits: M(600) },
    );
    expect(evSetAside.totalToAssign).toBe(M(100));
    expect(evSetAside.underfunded).toBe(0n);
    expect(evSetAside.status).toBe("funded");

    // Custom repeating every 3 months (Q4: Oct..Dec), refill $300 with $120 cycle start carryover & $60 prior assigned
    const quarterlyRefill: EngineTarget = {
      ...yearlyTarget,
      id: "tq1",
      cadence: "custom",
      behavior: "refill",
      targetAmountMilliunits: M(300),
      dueDate: "2026-12-31",
      repeatEveryN: 3,
      repeatUnit: "month",
    };
    expect(resolveTargetCycleStartMonth(quarterlyRefill, "2026-11")).toBe("2026-10");
    // Remaining = 300 - (120 + 60) = 120 over 2 months (Nov, Dec) => 60/mo
    const evRefill = evaluateCategoryTarget(
      makeCat({ monthKey: "2026-11", assigned: M(40), available: M(220) }),
      quarterlyRefill,
      {
        assignedPriorInCycleMilliunits: M(60),
        cycleStartCarryoverMilliunits: M(120),
      },
    );
    expect(evRefill.totalToAssign).toBe(M(60));
    expect(evRefill.underfunded).toBe(M(20));
  });
});
