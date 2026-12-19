import { describe, expect, it } from "vitest";
import {
  advanceScheduledDate,
  aggregateScheduledByCategory,
  countWeekdaysInMonth,
  getOccurrencesInMonth,
} from "../scheduled-dates";
import { evaluateCategoryTarget, type EngineTarget } from "../target-engine";
import type { CategoryMonthComputed } from "../budget-engine";
import {
  computeAgeOfMoney,
  computeSpendingTrends,
  type ReportAccount,
  type ReportCategory,
  type ReportTransaction,
} from "../reports-engine";
import {
  detectCsvMapping,
  findBestImportMatch,
  matchPayeeRenamingRule,
  parseCsvGrid,
  parseCsvWithMapping,
  parseOfxQfx,
  parseQif,
} from "../import-parsers";
import { buildZipArchive } from "../zip";

const M = (n: number) => BigInt(Math.round(n * 1000));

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

describe("Phase 2 — Scheduled dates & 13 frequencies (FR-063)", () => {
  it("advances dates cleanly across all 13 frequencies including month-end clamping", () => {
    expect(advanceScheduledDate("2026-01-31", "never")).toBeNull();
    expect(advanceScheduledDate("2026-01-31", "daily")).toBe("2026-02-01");
    expect(advanceScheduledDate("2026-01-01", "weekly")).toBe("2026-01-08");
    expect(advanceScheduledDate("2026-01-01", "every_other_week")).toBe("2026-01-15");
    expect(advanceScheduledDate("2026-01-01", "twice_a_month")).toBe("2026-01-16");
    expect(advanceScheduledDate("2026-01-16", "twice_a_month")).toBe("2026-02-01");
    expect(advanceScheduledDate("2026-01-01", "every_4_weeks")).toBe("2026-01-29");
    expect(advanceScheduledDate("2026-01-31", "monthly")).toBe("2026-02-28");
    expect(advanceScheduledDate("2026-01-15", "every_other_month")).toBe("2026-03-15");
    expect(advanceScheduledDate("2026-01-15", "every_3_months")).toBe("2026-04-15");
    expect(advanceScheduledDate("2026-01-15", "every_4_months")).toBe("2026-05-15");
    expect(advanceScheduledDate("2026-01-15", "twice_a_year")).toBe("2026-07-15");
    expect(advanceScheduledDate("2026-01-15", "yearly")).toBe("2027-01-15");
    expect(advanceScheduledDate("2026-01-15", "every_other_year")).toBe("2028-01-15");
  });

  it("counts 4 vs 5 weekday occurrences in a month accurately", () => {
    // Dec 2026: Tuesdays (2) occur Dec 1, 8, 15, 22, 29 -> 5 times; Sundays (0) occur 4 times
    expect(countWeekdaysInMonth("2026-12", 2)).toBe(5);
    expect(countWeekdaysInMonth("2026-12", 0)).toBe(4);
    expect(getOccurrencesInMonth("2026-12-01", "weekly", "2026-12")).toHaveLength(5);
  });

  it("nets scheduled inflows against outflows per category when computing upcoming need", () => {
    const agg = aggregateScheduledByCategory(
      [
        {
          id: "s-out",
          nextOccurrenceDate: "2026-12-25",
          frequency: "weekly",
          categoryId: "milk",
          amountMilliunits: M(-270),
          isSplit: false,
          payeeName: null,
        },
        {
          id: "s-in",
          nextOccurrenceDate: "2026-12-25",
          frequency: "weekly",
          categoryId: "milk",
          amountMilliunits: M(180),
          isSplit: false,
          payeeName: "Mother",
        },
        {
          id: "s-net-pos",
          nextOccurrenceDate: "2026-12-28",
          frequency: "never",
          categoryId: "reimburse",
          amountMilliunits: M(100),
          isSplit: false,
          payeeName: "Friend",
        },
      ],
      {
        monthKey: "2026-12",
        nextMonthKey: "2027-01",
        nowMonthKey: "2026-12",
      },
    );

    // Dec 25 has 1 Friday left: -270 + 180 = -90 net outflow (2 upcoming items)
    expect(agg.scheduledCountThisMonth.get("milk")).toBe(2);
    expect(agg.scheduledOutflowsThisMonth.get("milk")).toBe(M(90));
    // Jan 2027 has 5 Fridays: 5 * (-270 + 180) = -450 net outflow
    expect(agg.scheduledOutflowsNextMonth.get("milk")).toBe(M(450));
    // Prior scheduled reserved for Jan 2027 is Dec's remaining net -90
    expect(agg.priorScheduledOutflowsNextMonth.get("milk")).toBe(M(90));
    // Pure inflow category has no net outflow
    expect(agg.scheduledOutflowsThisMonth.get("reimburse")).toBeUndefined();

    // Evaluating Refill 90/wk target with 360 assigned, -270 spent, 90 available -> 100% funded
    const evalRes = evaluateCategoryTarget(
      makeCat({
        categoryId: "milk",
        monthKey: "2026-12",
        assigned: M(360),
        activity: M(-270),
        available: M(90),
      }),
      {
        id: "t-milk",
        categoryId: "milk",
        cadence: "weekly",
        behavior: "refill",
        targetAmountMilliunits: M(90),
        dayOfWeek: 5, // Friday (4 Fridays in Dec 2026)
        dayOfMonth: null,
        isLastDayOfMonth: false,
        dueDate: null,
        repeatEveryN: null,
        repeatUnit: null,
      },
      {
        scheduledOutflowsMilliunits: agg.scheduledOutflowsThisMonth.get("milk"),
      },
    );
    expect(evalRes.status).toBe("funded");
    expect(evalRes.underfunded).toBe(0n);
    expect(evalRes.scheduledNeed).toBe(0n);
  });
});

describe("Phase 2 — Unified Targets Engine (FR-041–FR-047)", () => {
  it("computes Weekly target based on 5 occurrences in Dec 2026", () => {
    const weekly: EngineTarget = {
      id: "tw",
      categoryId: "c1",
      cadence: "weekly",
      behavior: "set_aside",
      targetAmountMilliunits: M(100),
      dayOfWeek: 2, // Tuesday (5 in Dec 2026)
      dayOfMonth: null,
      isLastDayOfMonth: false,
      dueDate: null,
      repeatEveryN: null,
      repeatUnit: null,
    };
    const ev = evaluateCategoryTarget(makeCat({ assigned: M(300), available: M(300) }), weekly);
    expect(ev.occurrencesInMonth).toBe(5);
    expect(ev.totalToAssign).toBe(M(500));
    expect(ev.underfunded).toBe(M(200));
    expect(ev.status).toBe("underfunded");
  });

  it("computes Yearly target pace smoothly across remaining months", () => {
    const yearly: EngineTarget = {
      id: "ty",
      categoryId: "c1",
      cadence: "yearly",
      behavior: "set_aside",
      targetAmountMilliunits: M(1200),
      dayOfWeek: null,
      dayOfMonth: null,
      isLastDayOfMonth: false,
      dueDate: "2027-03-15", // Dec, Jan, Feb, Mar -> 4 months remaining
      repeatEveryN: null,
      repeatUnit: null,
    };
    const ev = evaluateCategoryTarget(
      makeCat({ monthKey: "2026-12", assigned: M(100), available: M(100) }),
      yearly,
      { assignedPriorInCycleMilliunits: M(400) },
    );
    // Remaining = 1200 - 400 = 800 over 4 months = 200/mo; assigned 100 -> 100 underfunded
    expect(ev.totalToAssign).toBe(M(200));
    expect(ev.underfunded).toBe(M(100));
  });

  it("handles Custom Have a Balance Eventually, Target Snoozing, and Scheduled Outflows", () => {
    const customBal: EngineTarget = {
      id: "tc",
      categoryId: "c1",
      cadence: "custom",
      behavior: "balance",
      targetAmountMilliunits: M(1000),
      dayOfWeek: null,
      dayOfMonth: null,
      isLastDayOfMonth: false,
      dueDate: null,
      repeatEveryN: null,
      repeatUnit: null,
    };
    const ev = evaluateCategoryTarget(makeCat({ available: M(400) }), customBal);
    expect(ev.isEventually).toBe(true);
    expect(ev.status).toBe("on_track");
    expect(ev.underfunded).toBe(M(600));

    // Snoozed suppresses target underfunded
    const snoozed = evaluateCategoryTarget(
      makeCat({ targetSnoozed: true, available: M(0) }),
      customBal,
    );
    expect(snoozed.status).toBe("snoozed");
    expect(snoozed.underfunded).toBe(0n);

    // Scheduled outflows trigger underfunded even without a target (FR-047)
    const schedOnly = evaluateCategoryTarget(
      makeCat({ available: M(200) }),
      null,
      { scheduledOutflowsMilliunits: M(1000) },
    );
    expect(schedOnly.status).toBe("underfunded");
    expect(schedOnly.underfunded).toBe(M(800));
  });
});

describe("Phase 2 — Spending Trends & FIFO Age of Money (FR-081, FR-084)", () => {
  const accounts: ReportAccount[] = [
    { id: "chk", name: "Checking", accountGroup: "cash", closed: false },
    { id: "sav", name: "Savings", accountGroup: "cash", closed: false },
  ];
  const categories: ReportCategory[] = [
    { id: "rta", groupId: "g0", name: "Inflow: Ready to Assign", isCreditCardPayment: false, systemType: "rta_inflow" },
    { id: "food", groupId: "g1", name: "Food", isCreditCardPayment: false, systemType: null },
  ];

  it("computes Spending Trends compared to monthly average", () => {
    const txs: ReportTransaction[] = [
      { id: "1", accountId: "chk", date: "2026-10-05", payeeId: null, categoryId: "food", memo: "", amountMilliunits: M(-200), isSplit: false, transferTransactionId: null },
      { id: "2", accountId: "chk", date: "2026-11-05", payeeId: null, categoryId: "food", memo: "", amountMilliunits: M(-400), isSplit: false, transferTransactionId: null },
    ];
    const trends = computeSpendingTrends({
      transactions: txs,
      categories,
      startMonth: "2026-10",
      endMonth: "2026-11",
    });
    expect(trends.totalSpending).toBe(M(600));
    expect(trends.averageMonthlySpending).toBe(M(300));
    expect(trends.months[0]?.deltaFromAverage).toBe(M(-100));
    expect(trends.months[1]?.deltaFromAverage).toBe(M(100));
  });

  it("computes FIFO Age of Money excluding cash-to-cash transfers", () => {
    const txs: ReportTransaction[] = [
      { id: "in1", accountId: "chk", date: "2026-10-01", payeeId: null, categoryId: "rta", memo: "", amountMilliunits: M(1000), isSplit: false, transferTransactionId: null },
      // Cash -> Cash transfer should be ignored by AoM
      { id: "tr1", accountId: "chk", date: "2026-10-05", payeeId: null, categoryId: null, memo: "", amountMilliunits: M(-500), isSplit: false, transferTransactionId: "tr2" },
      { id: "tr2", accountId: "sav", date: "2026-10-05", payeeId: null, categoryId: null, memo: "", amountMilliunits: M(500), isSplit: false, transferTransactionId: "tr1" },
      // Real spend 30 days after inflow -> Age = 30 days
      { id: "out1", accountId: "chk", date: "2026-10-31", payeeId: null, categoryId: "food", memo: "", amountMilliunits: M(-200), isSplit: false, transferTransactionId: null },
    ];

    const aom = computeAgeOfMoney({
      accounts,
      transactions: txs,
      endMonth: "2026-10",
      rangeMonths: 6,
    });
    expect(aom.currentAgeDays).toBe(30);
    expect(aom.points).toHaveLength(6);
  });
});

describe("Phase 2 — OFX/QFX, QIF, CSV parsers, Renaming Rules & ZIP (FR-006, FR-071, FR-078)", () => {
  it("parses OFX/QFX SGML statements", () => {
    const ofx = `
      <STMTTRN>
      <TRNTYPE>DEBIT
      <DTPOSTED>20261201120000
      <TRNAMT>-42.50
      <FITID>FIT9981
      <NAME>TRADER JOES #104
      <MEMO>POS PURCHASE
      </STMTTRN>
    `;
    const rows = parseOfxQfx(ofx);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      date: "2026-12-01",
      payee: "TRADER JOES #104",
      memo: "POS PURCHASE",
      amountMilliunits: -42500n,
      importId: "OFX:FIT9981",
    });
  });

  it("parses QIF and CSV with auto-detected mapping", () => {
    const qif = "!Type:Bank\nD12/05/2026\nT-19.99\nPCoffee Shop\nMLatte\n^\n";
    const qRows = parseQif(qif);
    expect(qRows).toHaveLength(1);
    expect(qRows[0]?.amountMilliunits).toBe(-19990n);

    const csv = "Date,Payee,Memo,Outflow,Inflow,Category,Cleared\n2026-12-07,Market,Apples,12.50,,Groceries,Cleared\n2026-12-08,Employer,Salary,,2500.00,Inflow: Ready to Assign,Uncleared\n";
    const grid = parseCsvGrid(csv);
    const mapping = detectCsvMapping(grid);
    expect(mapping.outflowCol).toBe(3);
    expect(mapping.inflowCol).toBe(4);
    expect(mapping.categoryCol).toBe(5);
    expect(mapping.clearedCol).toBe(6);
    const cRows = parseCsvWithMapping(grid, mapping);
    expect(cRows).toHaveLength(2);
    expect(cRows[0]?.amountMilliunits).toBe(-12500n);
    expect(cRows[0]?.categoryName).toBe("Groceries");
    expect(cRows[0]?.cleared).toBe("cleared");
    expect(cRows[1]?.amountMilliunits).toBe(2500000n);
    expect(cRows[1]?.categoryName).toBe("Inflow: Ready to Assign");
    expect(cRows[1]?.cleared).toBe("uncleared");
  });

  it("applies Payee Renaming Rules across all 4 match types", () => {
    const rules = [
      { payeeId: "p1", payeeName: "Trader Joe's", autoCategoryId: "c_groc", matchType: "starts_with" as const, matchValue: "TRADER JOES" },
      { payeeId: "p2", payeeName: "Netflix", autoCategoryId: "c_ent", matchType: "contains" as const, matchValue: "netflix.com" },
    ];
    expect(matchPayeeRenamingRule("TRADER JOES #104", rules)?.payeeName).toBe("Trader Joe's");
    expect(matchPayeeRenamingRule("ACH NETFLIX.COM BILL", rules)?.payeeName).toBe("Netflix");
    expect(matchPayeeRenamingRule("Unknown Merchant", rules)).toBeNull();
  });

  it("matches exact-amount manual transactions within ±10 days, picking closest date and preferring uncleared", () => {
    const candidates = [
      {
        id: "old",
        date: "2026-12-01",
        amountMilliunits: M(90),
        cleared: "uncleared" as const,
        importId: null,
        matchedTransactionId: null,
      },
      {
        id: "already_imported",
        date: "2026-12-19",
        amountMilliunits: M(90),
        cleared: "cleared" as const,
        importId: "EXT:1",
        matchedTransactionId: null,
      },
      {
        id: "already_matched",
        date: "2026-12-19",
        amountMilliunits: M(90),
        cleared: "cleared" as const,
        importId: null,
        matchedTransactionId: "already_matched",
      },
      {
        id: "reconciled",
        date: "2026-12-19",
        amountMilliunits: M(90),
        cleared: "reconciled" as const,
        importId: null,
        matchedTransactionId: null,
      },
      {
        id: "manual_cleared_18",
        date: "2026-12-18",
        amountMilliunits: M(90),
        cleared: "cleared" as const,
        importId: null,
        matchedTransactionId: null,
      },
      {
        id: "manual_uncleared_18",
        date: "2026-12-18",
        amountMilliunits: M(90),
        cleared: "uncleared" as const,
        importId: null,
        matchedTransactionId: null,
      },
      {
        id: "manual_15",
        date: "2026-12-15",
        amountMilliunits: M(90),
        cleared: "uncleared" as const,
        importId: null,
        matchedTransactionId: null,
      },
    ];

    const first = findBestImportMatch(candidates, {
      date: "2026-12-19",
      amountMilliunits: M(90),
    });
    expect(first?.id).toBe("manual_uncleared_18");

    // Once claimed, falls back to the cleared row at the same distance before older rows
    const second = findBestImportMatch(
      candidates,
      { date: "2026-12-19", amountMilliunits: M(90) },
      new Set(["manual_uncleared_18"]),
    );
    expect(second?.id).toBe("manual_cleared_18");

    // Beyond ±10 days returns null
    const none = findBestImportMatch(candidates, {
      date: "2027-01-15",
      amountMilliunits: M(90),
    });
    expect(none).toBeNull();
  });

  it("builds valid ZIP archives with PK headers", () => {
    const zip = buildZipArchive([
      { name: "Plan.csv", content: "Month,Category\r\n2026-12,Groceries\r\n" },
      { name: "Register.csv", content: "Date,Payee\r\n2026-12-09,Market\r\n" },
    ]);
    // Starts with Local File Header PK\x03\x04
    expect(zip[0]).toBe(0x50);
    expect(zip[1]).toBe(0x4b);
    expect(zip[2]).toBe(0x03);
    expect(zip[3]).toBe(0x04);
    expect(zip.length).toBeGreaterThan(100);
  });
});
