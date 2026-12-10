import { describe, expect, it } from "vitest";
import {
  buildSearchSuggestions,
  matchesRegisterSearch,
  parseRegisterSearchQuery,
} from "../register-search";
import { DEFAULT_FLAG_LABELS, type TransactionRowDTO } from "@/lib/types";

function makeTx(overrides: Partial<TransactionRowDTO> = {}): TransactionRowDTO {
  return {
    id: "tx-1",
    accountId: "acc-1",
    accountName: "Main Checking",
    accountOnBudget: true,
    date: "2026-03-15",
    payeeId: "p-1",
    payeeName: "Whole Foods Market",
    isTransfer: false,
    transferAccountId: null,
    categoryId: "cat-1",
    categoryName: "Groceries",
    memo: "Weekly produce",
    amountMilliunits: "-125500",
    cleared: "cleared",
    approved: true,
    flagColor: "blue",
    isSplit: false,
    matchedTransactionId: null,
    subTransactions: [],
    attachments: [],
    ...overrides,
  };
}

describe("register-search (FR-098)", () => {
  it("matches status operators (is:uncleared, is:cleared, is:reconciled, is:unapproved, is:uncategorized)", () => {
    const uncleared = makeTx({ cleared: "uncleared", approved: false, categoryId: null, categoryName: null });
    const reconciled = makeTx({ cleared: "reconciled" });

    expect(matchesRegisterSearch(uncleared, parseRegisterSearchQuery("is:uncleared"))).toBe(true);
    expect(matchesRegisterSearch(uncleared, parseRegisterSearchQuery("is:unapproved is:uncategorized"))).toBe(true);
    expect(matchesRegisterSearch(uncleared, parseRegisterSearchQuery("is:reconciled"))).toBe(false);
    expect(matchesRegisterSearch(reconciled, parseRegisterSearchQuery("is:reconciled"))).toBe(true);
  });

  it("matches outflow and inflow numeric operators", () => {
    const out = makeTx({ amountMilliunits: "-125500" }); // $125.50 outflow
    const inf = makeTx({ amountMilliunits: "2500000" }); // $2500.00 inflow

    expect(matchesRegisterSearch(out, parseRegisterSearchQuery("outflow:=125.50"))).toBe(true);
    expect(matchesRegisterSearch(out, parseRegisterSearchQuery("outflow:>=100"))).toBe(true);
    expect(matchesRegisterSearch(out, parseRegisterSearchQuery("outflow:<=125.50"))).toBe(true);
    expect(matchesRegisterSearch(out, parseRegisterSearchQuery("outflow:>=200"))).toBe(false);
    expect(matchesRegisterSearch(out, parseRegisterSearchQuery("inflow:>=1"))).toBe(false);

    expect(matchesRegisterSearch(inf, parseRegisterSearchQuery("inflow:=2500"))).toBe(true);
    expect(matchesRegisterSearch(inf, parseRegisterSearchQuery("inflow:>=2000 inflow:<=3000"))).toBe(true);
    expect(matchesRegisterSearch(inf, parseRegisterSearchQuery("outflow:>=1"))).toBe(false);
  });

  it("matches field operators including custom flag labels and quoted phrases", () => {
    const tx = makeTx({ flagColor: "blue" });
    const flagLabels = { ...DEFAULT_FLAG_LABELS, blue: "Reimbursable" };

    expect(
      matchesRegisterSearch(
        tx,
        parseRegisterSearchQuery('payee:"Whole Foods" category:Groc memo:produce account:Checking flag:Reimbursable'),
        { flagLabels },
      ),
    ).toBe(true);

    expect(
      matchesRegisterSearch(tx, parseRegisterSearchQuery("flag:blue"), { flagLabels }),
    ).toBe(true);
    expect(
      matchesRegisterSearch(tx, parseRegisterSearchQuery("flag:red"), { flagLabels }),
    ).toBe(false);
  });

  it("matches income:<Month YYYY> and date operators on/before/after", () => {
    const paycheck = makeTx({
      date: "2026-03-01",
      categoryId: "rta-id",
      categoryName: "Inflow: Ready to Assign",
      amountMilliunits: "3000000",
    });

    expect(
      matchesRegisterSearch(paycheck, parseRegisterSearchQuery("income:March 2026"), {
        rtaCategoryId: "rta-id",
      }),
    ).toBe(true);
    expect(
      matchesRegisterSearch(paycheck, parseRegisterSearchQuery('income:"April 2026"'), {
        rtaCategoryId: "rta-id",
      }),
    ).toBe(false);
    expect(matchesRegisterSearch(paycheck, parseRegisterSearchQuery("on:2026-03-01"))).toBe(true);
    expect(matchesRegisterSearch(paycheck, parseRegisterSearchQuery("after:2026-02-28 before:2026-03-02"))).toBe(true);
    expect(matchesRegisterSearch(paycheck, parseRegisterSearchQuery("before:2026-03-01"))).toBe(false);
  });

  it("matches amounts in plain text search queries", () => {
    const tx = makeTx({ amountMilliunits: "-125500" });
    expect(matchesRegisterSearch(tx, parseRegisterSearchQuery("125.50"))).toBe(true);
    expect(matchesRegisterSearch(tx, parseRegisterSearchQuery("$125.5"))).toBe(true);
    expect(matchesRegisterSearch(tx, parseRegisterSearchQuery("999.00"))).toBe(false);
  });

  it("generates interactive amount and field suggestions for numeric input", () => {
    const suggestions = buildSearchSuggestions("100", {
      payees: [{ name: "100 Main St Cafe" }],
      categories: [{ name: "Groceries" }],
      accounts: [{ name: "Checking" }],
      flagLabels: DEFAULT_FLAG_LABELS,
    });
    const tokens = suggestions.map((s) => s.token);
    expect(tokens).toContain("outflow:=100.00");
    expect(tokens).toContain("outflow:>=100.00");
    expect(tokens).toContain("outflow:<=100.00");
    expect(tokens).toContain("inflow:=100.00");
    expect(tokens).toContain('payee:"100 Main St Cafe"');
  });
});
