import { deflateRawSync } from "node:zlib";
import { afterAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { hashPassword } from "@/lib/auth/password";
import { createPlan } from "@/server/services/plan.service";
import {
  createAccount,
  listAccountsWithBalances,
} from "@/server/services/account.service";
import {
  createCategory,
  createCategoryGroup,
  getBudgetMonthView,
  setCategoryAssigned,
  upsertTarget,
} from "@/server/services/budget.service";
import {
  createTransaction,
  listTransactions,
} from "@/server/services/transaction.service";
import { createScheduledTransaction } from "@/server/services/scheduled.service";
import {
  getDaysOfBufferingReport,
  getFinancialHealthReport,
} from "@/server/services/report.service";
import {
  exportPlanBackup,
  previewPlanBackup,
  restorePlanBackup,
} from "@/server/services/backup.service";
import {
  commitYnabExportZip,
  previewYnabExportZip,
} from "@/server/services/ynab-import.service";

const createdUserIds: string[] = [];

afterAll(async () => {
  for (const uid of createdUserIds) {
    await db.delete(users).where(eq(users.id, uid));
  }
});

function buildDeflateZip(entries: Array<{ name: string; content: string }>): Uint8Array {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const rawBytes = encoder.encode(entry.content);
    const compBuf = deflateRawSync(rawBytes);
    const compBytes = new Uint8Array(compBuf.buffer, compBuf.byteOffset, compBuf.byteLength);

    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, 8, true);
    lv.setUint32(18, compBytes.length, true);
    lv.setUint32(22, rawBytes.length, true);
    lv.setUint16(26, nameBytes.length, true);
    localHeader.set(nameBytes, 30);
    localParts.push(localHeader, compBytes);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 8, true);
    cv.setUint32(20, compBytes.length, true);
    cv.setUint32(24, rawBytes.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);
    centralParts.push(centralHeader);
    offset += localHeader.length + compBytes.length;
  }

  const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);

  const out = new Uint8Array(offset + centralSize + eocd.length);
  let pos = 0;
  for (const p of [...localParts, ...centralParts, eocd]) {
    out.set(p, pos);
    pos += p.length;
  }
  return out;
}

describe("Beyond YNAB Wave 1 Integration (FR-117, FR-119, FR-125, FR-126, FR-116)", () => {
  it("verifies Stealing from the Future, Days of Buffering, Financial Health, lossless JSON Backup/Restore parity, and YNAB ZIP import", async () => {
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const hash = await hashPassword("BeyondYnab123!");

    const [user] = await db
      .insert(users)
      .values({
        email: `beyond-${suffix}@envelo.test`,
        passwordHash: hash,
        displayName: "Beyond Tester",
      })
      .returning();
    createdUserIds.push(user!.id);

    const plan = await createPlan(user!.id, {
      name: "Original Master Plan",
      currencyCode: "USD",
      currencyPlacement: "before",
      numberFormat: "comma_dot",
      dateFormat: "MM/DD/YYYY",
    });

    const checking = await createAccount(plan.id, {
      name: "Main Checking",
      accountType: "checking",
      startingBalanceMilliunits: 0n,
    });
    const visa = await createAccount(plan.id, {
      name: "Rewards Visa",
      accountType: "credit_card",
      startingBalanceMilliunits: 0n,
    });

    const group = (await createCategoryGroup(plan.id, "Essentials"))!;
    const rentCat = (await createCategory(plan.id, group.id, "Rent"))!;
    const grocCat = (await createCategory(plan.id, group.id, "Groceries"))!;

    // Get RTA category id
    const initView = await getBudgetMonthView(plan.id, "2026-10");
    expect(initView.stealingFromFuture).toBeNull();

    // Seed 3 prior months (Aug, Sep, Oct) + current month (Nov 2026)
    const { categories } = await import("@/db/schema");
    const catRows = await db
      .select()
      .from(categories)
      .where(eq(categories.planId, plan.id));
    const rtaCatId = catRows.find((c) => c.systemType === "rta_inflow")!.id;

    for (const mk of ["2026-08", "2026-09", "2026-10"]) {
      await createTransaction(plan.id, {
        accountId: checking.id,
        date: `${mk}-01`,
        payeeName: "Acme Corp",
        categoryId: rtaCatId,
        amountMilliunits: 3_000_000n,
        cleared: "cleared",
        approved: true,
      });
      await createTransaction(plan.id, {
        accountId: checking.id,
        date: `${mk}-05`,
        payeeName: "Landlord",
        categoryId: rentCat.id,
        amountMilliunits: -1_000_000n,
        cleared: "cleared",
        approved: true,
      });
      await createTransaction(plan.id, {
        accountId: checking.id,
        date: `${mk}-12`,
        payeeName: "Market",
        categoryId: grocCat.id,
        amountMilliunits: -300_000n,
        cleared: "cleared",
        approved: true,
      });
      await setCategoryAssigned(plan.id, rentCat.id, mk, 1_000_000n);
      await setCategoryAssigned(plan.id, grocCat.id, mk, 300_000n);
    }

    // Add target & scheduled item so FR-126 backup verifies full state preservation
    await upsertTarget(plan.id, rentCat.id, {
      cadence: "monthly",
      behavior: "set_aside",
      targetAmountMilliunits: 1_000_000n,
      dayOfMonth: 1,
    });
    await createScheduledTransaction(plan.id, {
      accountId: checking.id,
      nextOccurrenceDate: "2027-01-01",
      frequency: "monthly",
      payeeName: "Landlord",
      categoryId: rentCat.id,
      memo: "Monthly rent",
      amountMilliunits: -1_000_000n,
    });

    // Nov 2026: Income $3,000, Rent $1,000, Groceries anomaly $600 (+100% over $300 avg!)
    await createTransaction(plan.id, {
      accountId: checking.id,
      date: "2026-11-01",
      payeeName: "Acme Corp",
      categoryId: rtaCatId,
      amountMilliunits: 3_000_000n,
      cleared: "cleared",
      approved: true,
    });
    await createTransaction(plan.id, {
      accountId: checking.id,
      date: "2026-11-05",
      payeeName: "Landlord",
      categoryId: rentCat.id,
      amountMilliunits: -1_000_000n,
      cleared: "cleared",
      approved: true,
    });
    await createTransaction(plan.id, {
      accountId: checking.id,
      date: "2026-11-12",
      payeeName: "Market",
      categoryId: grocCat.id,
      amountMilliunits: -600_000n,
      cleared: "cleared",
      approved: true,
    });

    // Assign all available cash in Nov + Dec, then cause cash overspending in Nov -> triggers FR-117!
    await setCategoryAssigned(plan.id, rentCat.id, "2026-11", 1_000_000n);
    // Only assign $400 to Groceries while spending $600 -> -$200 cash overspending
    await setCategoryAssigned(plan.id, grocCat.id, "2026-11", 400_000n);
    const beforeFutureView = await getBudgetMonthView(plan.id, "2026-11");
    const remainingForDec = BigInt(beforeFutureView.readyToAssign);
    expect(remainingForDec).toBeGreaterThan(0n);

    // Assign 100% of remaining RTA into Dec 2026 -> Nov RTA becomes 0, Dec RTA becomes -200!
    await setCategoryAssigned(plan.id, rentCat.id, "2026-12", remainingForDec);

    const novView = await getBudgetMonthView(plan.id, "2026-11");
    expect(novView.readyToAssign).toBe("0");
    expect(novView.stealingFromFuture).not.toBeNull();
    expect(novView.stealingFromFuture?.stealingAmount).toBe("200000");
    expect(novView.stealingFromFuture?.firstNegativeMonth).toBe("2026-12");

    // FR-119: Days of Buffering report
    const dob = await getDaysOfBufferingReport(plan.id, {
      lookback: "6M",
      rangeMonths: 6,
    });
    expect(dob.daysOfBuffering).not.toBeNull();
    expect(dob.daysOfBuffering!).toBeGreaterThan(0);

    // FR-125: Financial Health report
    const health = await getFinancialHealthReport(plan.id, {
      targetMonth: "2026-11",
      essentialCategoryIds: [rentCat.id],
    });
    expect(health.currentMonth.savingsRatePct).toBeCloseTo(46.7, 1);
    expect(health.essentialRunway.runwayMonths).toBeGreaterThan(5);
    expect(health.anomalies.some((a) => a.categoryId === grocCat.id)).toBe(true);

    // FR-126: Export lossless gzip backup -> dry-run preview -> restore into a brand-new plan -> verify 100% parity!
    const exported = await exportPlanBackup(plan.id);
    const preview = previewPlanBackup(exported.gzipBytes);
    expect(preview.planName).toBe("Original Master Plan");
    expect(preview.accountCount).toBe(2);
    expect(preview.targetCount).toBe(1);
    expect(preview.scheduledCount).toBe(1);

    const restored = await restorePlanBackup(user!.id, exported.gzipBytes, {
      newPlanName: "Restored Parity Plan",
    });
    expect(restored.plan.id).not.toBe(plan.id);
    expect(restored.plan.name).toBe("Restored Parity Plan");

    const restoredNov = await getBudgetMonthView(restored.plan.id, "2026-11");
    expect(restoredNov.readyToAssign).toBe(novView.readyToAssign);
    expect(restoredNov.monthSummary).toEqual(novView.monthSummary);
    expect(restoredNov.stealingFromFuture).toEqual(novView.stealingFromFuture);

    const restoredAccounts = await listAccountsWithBalances(restored.plan.id);
    const origAccounts = await listAccountsWithBalances(plan.id);
    expect(restoredAccounts.map((a) => [a.name, a.workingBalance])).toEqual(
      origAccounts.map((a) => [a.name, a.workingBalance]),
    );

    // FR-116: YNAB Export ZIP dry-run + commit into brand-new plan
    const ynabPlanCsv = [
      "Month,Category Group/Category,Category Group,Category,Assigned,Activity,Available",
      "Nov 2026,Housing: Rent,Housing,Rent,$1200.00,-$1200.00,$0.00",
      "Nov 2026,Living: Groceries,Living,Groceries,$450.00,-$200.00,$250.00",
      "Nov 2026,Credit Card Payments: Travel Card,Credit Card Payments,Travel Card,$0.00,$150.00,$150.00",
    ].join("\r\n");

    const ynabRegCsv = [
      "Account,Flag,Date,Payee,Category Group/Category,Category Group,Category,Memo,Outflow,Inflow,Cleared",
      "Everyday Checking,,11/01/2026,Paycheck,Inflow: Ready to Assign,Inflow,Ready to Assign,,$0.00,$2500.00,Reconciled",
      "Everyday Checking,Green,11/02/2026,Apt Mgmt,Housing: Rent,Housing,Rent,Nov,$1200.00,$0.00,Cleared",
      "Everyday Checking,,11/04/2026,Superstore,Living: Groceries,Living,Groceries,Split (1/2) Pantry,$120.00,$0.00,Cleared",
      "Everyday Checking,,11/04/2026,Superstore,Housing: Rent,Housing,Rent,Split (2/2) Bulbs,$30.00,$0.00,Cleared",
      "Travel Card,,11/06/2026,Whole Foods,Living: Groceries,Living,Groceries,,$80.00,$0.00,Cleared",
      "Everyday Checking,,11/10/2026,Transfer : Travel Card,,,,Pay card,$80.00,$0.00,Cleared",
      "Travel Card,,11/10/2026,Transfer : Everyday Checking,,,,Pay card,$0.00,$80.00,Cleared",
    ].join("\r\n");

    const zipBytes = buildDeflateZip([
      { name: "Migrated YNAB - Plan.csv", content: ynabPlanCsv },
      { name: "Migrated YNAB - Register.csv", content: ynabRegCsv },
    ]);

    const ynabPreview = previewYnabExportZip(zipBytes);
    expect(ynabPreview.accounts).toHaveLength(2);
    expect(ynabPreview.splitCount).toBe(1);
    expect(ynabPreview.transferPairCount).toBe(1);

    const committed = await commitYnabExportZip(user!.id, zipBytes, {
      planName: "Migrated From YNAB",
    });
    expect(committed.plan.name).toBe("Migrated From YNAB");

    const migratedAccs = await listAccountsWithBalances(committed.plan.id);
    const migChk = migratedAccs.find((a) => a.name === "Everyday Checking");
    const migCard = migratedAccs.find((a) => a.name === "Travel Card");
    expect(migChk?.accountGroup).toBe("cash");
    // 2500 - 1200 - 150 - 80 = 1070
    expect(migChk?.workingBalance).toBe("1070000");
    expect(migCard?.accountGroup).toBe("credit");
    expect(migCard?.workingBalance).toBe("0");

    const { transactions: migTxs } = await listTransactions(committed.plan.id, {});
    expect(migTxs.some((t) => t.isSplit && t.subTransactions.length === 2)).toBe(true);
    expect(migTxs.filter((t) => t.isTransfer)).toHaveLength(2);

    const migBudget = await getBudgetMonthView(committed.plan.id, "2026-11");
    const rentRow = migBudget.groups
      .flatMap((g) => g.categories)
      .find((c) => c.name === "Rent");
    expect(rentRow?.assigned).toBe("1200000");

    void visa;
  });
});
