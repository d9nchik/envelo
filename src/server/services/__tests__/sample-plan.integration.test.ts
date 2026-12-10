import crypto from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { addMonths, currentMonthKey } from "@/domain/formatting";
import { hashPassword } from "@/lib/auth/password";
import { listAccountsWithBalances } from "@/server/services/account.service";
import { getBudgetMonthView } from "@/server/services/budget.service";
import {
  getAgeOfMoneyReport,
  getNetWorthReport,
  getSpendingBreakdownReport,
} from "@/server/services/report.service";
import {
  createSampleTestPlan,
  SAMPLE_TEST_PLAN_NAME,
} from "@/server/services/sample-plan.service";
import { listScheduledTransactions } from "@/server/services/scheduled.service";

describe("Sample Test Plan seeding (PostgreSQL integration)", () => {
  const runId = crypto.randomBytes(4).toString("hex");
  let userId = "";

  beforeAll(async () => {
    const pwHash = await hashPassword("SamplePlanTest123!");
    const [u] = await db
      .insert(users)
      .values({
        email: `sample-${runId}@envelo.test`,
        passwordHash: pwHash,
        displayName: "Sample Tester",
        isAdmin: false,
      })
      .returning();
    userId = u!.id;
  });

  afterAll(async () => {
    if (userId) {
      await db.delete(users).where(eq(users.id, userId));
    }
  });

  it("seeds a rich demo plan with all 4 account groups, targets, reports, scheduled items & name deduplication", async () => {
    const plan = await createSampleTestPlan(userId);
    expect(plan.name).toBe(SAMPLE_TEST_PLAN_NAME);

    // All 4 account groups populated
    const accs = await listAccountsWithBalances(plan.id);
    const groups = new Set(accs.map((a) => a.accountGroup));
    expect(groups.has("cash")).toBe(true);
    expect(groups.has("credit")).toBe(true);
    expect(groups.has("loan")).toBe(true);
    expect(groups.has("tracking")).toBe(true);
    expect(accs.some((a) => a.starred)).toBe(true);

    // Budget month view has positive Ready to Assign, targets, underfunded & overspent categories, and focused views
    const ym = currentMonthKey();
    const view = await getBudgetMonthView(plan.id, ym);
    expect(BigInt(view.readyToAssign)).toBeGreaterThan(0n);
    expect(view.focusedViews.length).toBeGreaterThanOrEqual(1);
    const allCats = view.groups.flatMap((g) => g.categories);
    expect(allCats.some((c) => c.target !== null)).toBe(true);
    expect(allCats.some((c) => BigInt(c.available) < 0n)).toBe(true); // overspent category ready to test

    // Scheduled transactions populated
    const scheduled = await listScheduledTransactions(plan.id);
    expect(scheduled.length).toBeGreaterThanOrEqual(3);

    // Reflect reports have multi-month data
    const startMonth = addMonths(ym, -2);
    const netWorth = await getNetWorthReport(plan.id, {
      startMonth,
      endMonth: ym,
    });
    expect(netWorth.months.length).toBeGreaterThanOrEqual(3);
    const spending = await getSpendingBreakdownReport(plan.id, {
      startDate: `${startMonth}-01`,
      endDate: `${ym}-28`,
    });
    expect(spending.byCategory.length).toBeGreaterThan(0);
    const aom = await getAgeOfMoneyReport(plan.id, {
      endMonth: ym,
      rangeMonths: 6,
    });
    expect(aom.currentAgeDays).toBeGreaterThan(0);

    // Creating a second test plan deduplicates its name cleanly
    const second = await createSampleTestPlan(userId);
    expect(second.name).toBe(`${SAMPLE_TEST_PLAN_NAME} #2`);
  });
});
