import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { accounts, categories, payees, plans } from "@/db/schema";
import { addMonths, currentMonthKey } from "@/domain/formatting";
import type { PlanDTO } from "@/lib/types";
import { createAccount } from "./account.service";
import {
  createCategory,
  createCategoryGroup,
  createFocusedView,
  setBudgetMonthNote,
  setCategoryAssigned,
  upsertTarget,
} from "./budget.service";
import { createPlan, listUserPlans } from "./plan.service";
import { createScheduledTransaction } from "./scheduled.service";
import { createTransaction } from "./transaction.service";

const M = (dollars: number) => BigInt(Math.round(dollars * 1000));

function dateIn(monthKey: string, day: number): string {
  const clamped = Math.min(28, Math.max(1, day));
  return `${monthKey}-${clamped.toString().padStart(2, "0")}`;
}

export const SAMPLE_TEST_PLAN_NAME = "Test Plan (Demo)";

/**
 * Creates a rich, realistic, fully interactive Test Plan populated with:
 * - All 4 account groups (Cash, Credit Card, Loan with APR/min payment, Tracking 401k)
 * - 3 months of realistic income, bills, credit-card spending, splits, flags & transfers
 * - Monthly, Weekly, Yearly & Custom targets (Funded, Underfunded, Overspent states)
 * - Unassigned Ready-to-Assign cash so Auto-Assign & Move Money can be tested immediately
 * - Recurring scheduled transactions & a Focused View
 */
export async function createSampleTestPlan(
  userId: string,
  options?: { name?: string },
): Promise<PlanDTO> {
  // De-duplicate name gracefully if user creates another test plan
  let planName = options?.name?.trim() || SAMPLE_TEST_PLAN_NAME;
  if (!options?.name) {
    const existing = await listUserPlans(userId);
    const existingNames = new Set(existing.map((p) => p.name.toLowerCase()));
    if (existingNames.has(planName.toLowerCase())) {
      let n = 2;
      while (existingNames.has(`${SAMPLE_TEST_PLAN_NAME} #${n}`.toLowerCase())) {
        n += 1;
      }
      planName = `${SAMPLE_TEST_PLAN_NAME} #${n}`;
    }
  }

  const plan = await createPlan(userId, {
    name: planName,
    currencyCode: "USD",
    currencyPlacement: "before",
    numberFormat: "comma_dot",
    dateFormat: "MM/DD/YYYY",
  });

  // Set realistic expected monthly income ($6,200)
  await db
    .update(plans)
    .set({ expectedMonthlyIncomeMilliunits: M(6200) })
    .where(eq(plans.id, plan.id));

  const m0 = currentMonthKey();
  const m1 = addMonths(m0, -1);
  const m2 = addMonths(m0, -2);
  const mNext = addMonths(m0, 1);

  // 1. Add a Savings Goals category group
  const savingsGroup = await createCategoryGroup(plan.id, "Savings Goals");
  const emergencyCat = await createCategory(
    plan.id,
    savingsGroup!.id,
    "Emergency Fund",
  );
  const laptopCat = await createCategory(
    plan.id,
    savingsGroup!.id,
    "New Laptop",
  );

  // Look up all categories in this plan by name
  const allCats = await db
    .select()
    .from(categories)
    .where(eq(categories.planId, plan.id));

  const catByName = new Map<string, string>();
  let rtaCatId: string | null = null;
  for (const c of allCats) {
    if (c.systemType === "rta_inflow") {
      rtaCatId = c.id;
    } else {
      catByName.set(c.name, c.id);
    }
  }

  const emergencyId = emergencyCat!.id;
  const laptopId = laptopCat!.id;

  const rentId = catByName.get("Rent / Mortgage")!;
  const utilitiesId = catByName.get("Utilities")!;
  const internetId = catByName.get("Internet")!;
  const phoneId = catByName.get("Phone")!;
  const groceriesId = catByName.get("Groceries")!;
  const transportId = catByName.get("Transportation")!;
  const healthId = catByName.get("Healthcare")!;
  const householdId = catByName.get("Household")!;
  const diningId = catByName.get("Dining Out")!;
  const entertainmentId = catByName.get("Entertainment")!;
  const shoppingId = catByName.get("Shopping")!;
  const vacationId = catByName.get("Vacation")!;

  // 2. Create Accounts across all 4 groups (with 0n initial so we backdate Starting Balances to m2-01)
  const checking = await createAccount(plan.id, {
    name: "Checking",
    accountType: "checking",
    startingBalanceMilliunits: 0n,
    note: "Primary household checking account",
  });
  const savings = await createAccount(plan.id, {
    name: "High-Yield Savings",
    accountType: "savings",
    startingBalanceMilliunits: 0n,
    note: "4.5% APY emergency savings",
  });
  const cashWallet = await createAccount(plan.id, {
    name: "Cash Wallet",
    accountType: "cash",
    startingBalanceMilliunits: 0n,
  });
  const creditCard = await createAccount(plan.id, {
    name: "Sapphire Rewards Card",
    accountType: "credit_card",
    startingBalanceMilliunits: 0n,
    note: "Everyday rewards card — paid in full monthly",
  });
  const autoLoan = await createAccount(plan.id, {
    name: "Auto Loan",
    accountType: "auto_loan",
    startingBalanceMilliunits: 0n,
    interestRateBps: 549, // 5.49% APR
    minimumPaymentMilliunits: M(340),
    note: "5.49% APR — try the Loan Payoff Simulator!",
  });
  const retirement = await createAccount(plan.id, {
    name: "401(k) Retirement",
    accountType: "asset",
    startingBalanceMilliunits: 0n,
    note: "Off-budget tracking asset for Net Worth reports",
  });

  // Star Checking & Savings so the STARRED sidebar section is showcased
  await db
    .update(accounts)
    .set({ starred: true })
    .where(and(eq(accounts.planId, plan.id), eq(accounts.id, checking.id)));
  await db
    .update(accounts)
    .set({ starred: true })
    .where(and(eq(accounts.planId, plan.id), eq(accounts.id, savings.id)));

  // Look up transfer payee for Sapphire Rewards Card so we can seed a real CC payment transfer
  const [ccTransferPayee] = await db
    .select({ id: payees.id })
    .from(payees)
    .where(
      and(
        eq(payees.planId, plan.id),
        eq(payees.isTransferPayee, true),
        eq(payees.transferAccountId, creditCard.id),
      ),
    )
    .limit(1);

  // 3. Seed Starting Balances at the start of m2 (2 months ago)
  await createTransaction(plan.id, {
    accountId: checking.id,
    date: dateIn(m2, 1),
    payeeName: "Starting Balance",
    categoryId: rtaCatId,
    amountMilliunits: M(3400),
    cleared: "reconciled",
  });
  await createTransaction(plan.id, {
    accountId: savings.id,
    date: dateIn(m2, 1),
    payeeName: "Starting Balance",
    categoryId: rtaCatId,
    amountMilliunits: M(8500),
    cleared: "reconciled",
  });
  await createTransaction(plan.id, {
    accountId: cashWallet.id,
    date: dateIn(m2, 1),
    payeeName: "Starting Balance",
    categoryId: rtaCatId,
    amountMilliunits: M(160),
    cleared: "reconciled",
  });
  await createTransaction(plan.id, {
    accountId: autoLoan.id,
    date: dateIn(m2, 1),
    payeeName: "Starting Balance",
    categoryId: null,
    amountMilliunits: M(-14880),
    cleared: "reconciled",
  });
  await createTransaction(plan.id, {
    accountId: retirement.id,
    date: dateIn(m2, 1),
    payeeName: "Starting Balance",
    categoryId: null,
    amountMilliunits: M(30200),
    cleared: "reconciled",
  });

  // 4. Seed 2 historical months (m2 and m1) for rich Reflect charts & Age of Money
  for (const [idx, ym] of [m2, m1].entries()) {
    const isPrev = idx === 1;
    // Bi-weekly paychecks
    await createTransaction(plan.id, {
      accountId: checking.id,
      date: dateIn(ym, 1),
      payeeName: "Employer Payroll",
      categoryId: rtaCatId,
      memo: "Direct Deposit",
      amountMilliunits: M(3100),
      cleared: "reconciled",
    });
    await createTransaction(plan.id, {
      accountId: checking.id,
      date: dateIn(ym, 15),
      payeeName: "Employer Payroll",
      categoryId: rtaCatId,
      memo: "Direct Deposit",
      amountMilliunits: M(3100),
      cleared: "reconciled",
    });

    // Monthly bills
    await createTransaction(plan.id, {
      accountId: checking.id,
      date: dateIn(ym, 2),
      payeeName: "Oakwood Apartments",
      categoryId: rentId,
      amountMilliunits: M(-1850),
      cleared: "reconciled",
    });
    await createTransaction(plan.id, {
      accountId: checking.id,
      date: dateIn(ym, 10),
      payeeName: "FiberNet Internet",
      categoryId: internetId,
      amountMilliunits: M(-75),
      cleared: "reconciled",
    });
    await createTransaction(plan.id, {
      accountId: checking.id,
      date: dateIn(ym, 14),
      payeeName: "City Power & Water",
      categoryId: utilitiesId,
      amountMilliunits: isPrev ? M(-154.2) : M(-142.8),
      cleared: "reconciled",
    });
    await createTransaction(plan.id, {
      accountId: creditCard.id,
      date: dateIn(ym, 12),
      payeeName: "T-Mobile Wireless",
      categoryId: phoneId,
      amountMilliunits: M(-65),
      cleared: "reconciled",
    });

    // Groceries & everyday spending (mix of Checking & Credit Card)
    await createTransaction(plan.id, {
      accountId: creditCard.id,
      date: dateIn(ym, 6),
      payeeName: "Trader Joe's",
      categoryId: groceriesId,
      amountMilliunits: isPrev ? M(-178.45) : M(-162.3),
      cleared: "reconciled",
    });
    await createTransaction(plan.id, {
      accountId: creditCard.id,
      date: dateIn(ym, 19),
      payeeName: "Whole Foods Market",
      categoryId: groceriesId,
      amountMilliunits: isPrev ? M(-212.9) : M(-195.4),
      cleared: "reconciled",
    });
    await createTransaction(plan.id, {
      accountId: checking.id,
      date: dateIn(ym, 23),
      payeeName: "Costco Wholesale",
      categoryId: groceriesId,
      amountMilliunits: M(-148.0),
      cleared: "reconciled",
    });
    await createTransaction(plan.id, {
      accountId: creditCard.id,
      date: dateIn(ym, 8),
      payeeName: "Shell Gas Station",
      categoryId: transportId,
      amountMilliunits: M(-62.5),
      cleared: "reconciled",
    });
    await createTransaction(plan.id, {
      accountId: creditCard.id,
      date: dateIn(ym, 16),
      payeeName: "Local Bistro",
      categoryId: diningId,
      amountMilliunits: isPrev ? M(-94.0) : M(-86.5),
      cleared: "reconciled",
    });
    await createTransaction(plan.id, {
      accountId: creditCard.id,
      date: dateIn(ym, 21),
      payeeName: "Streaming & Movies",
      categoryId: entertainmentId,
      amountMilliunits: M(-48.99),
      cleared: "reconciled",
    });
    await createTransaction(plan.id, {
      accountId: checking.id,
      date: dateIn(ym, 22),
      payeeName: "Pharmacy Care",
      categoryId: healthId,
      amountMilliunits: M(-45.0),
      cleared: "reconciled",
    });

    // Credit Card Payment Transfer (Checking -> Sapphire Rewards Card)
    if (ccTransferPayee) {
      await createTransaction(plan.id, {
        accountId: checking.id,
        date: dateIn(ym, 26),
        payeeId: ccTransferPayee.id,
        amountMilliunits: M(-600),
        memo: "Monthly credit card autopay",
        cleared: "reconciled",
      });
    }

    // Tracking updates: Auto Loan principal paydown + 401(k) monthly contribution
    await createTransaction(plan.id, {
      accountId: autoLoan.id,
      date: dateIn(ym, 18),
      payeeName: "Auto Loan Payment",
      categoryId: null,
      amountMilliunits: M(340),
      memo: "Monthly loan payment",
      cleared: "reconciled",
    });
    await createTransaction(plan.id, {
      accountId: retirement.id,
      date: dateIn(ym, 28),
      payeeName: "401(k) Contribution & Growth",
      categoryId: null,
      amountMilliunits: isPrev ? M(1150) : M(1050),
      cleared: "reconciled",
    });

    // Assign envelopes in historical months so carryovers are healthy
    await setCategoryAssigned(plan.id, rentId, ym, M(1850));
    await setCategoryAssigned(plan.id, utilitiesId, ym, M(160));
    await setCategoryAssigned(plan.id, internetId, ym, M(75));
    await setCategoryAssigned(plan.id, phoneId, ym, M(65));
    await setCategoryAssigned(plan.id, groceriesId, ym, M(600));
    await setCategoryAssigned(plan.id, transportId, ym, M(150));
    await setCategoryAssigned(plan.id, healthId, ym, M(100));
    await setCategoryAssigned(plan.id, householdId, ym, M(100));
    await setCategoryAssigned(plan.id, diningId, ym, M(200));
    await setCategoryAssigned(plan.id, entertainmentId, ym, M(100));
    await setCategoryAssigned(plan.id, shoppingId, ym, M(150));
    await setCategoryAssigned(plan.id, vacationId, ym, M(250));
    await setCategoryAssigned(plan.id, emergencyId, ym, M(500));
    await setCategoryAssigned(plan.id, laptopId, ym, M(200));
  }

  // Reserve initial savings balance into Emergency Fund in m2
  await setCategoryAssigned(plan.id, emergencyId, m2, M(9000));

  // 5. Current Month (m0) Transactions — including a Split Transaction, Flags, and Overspending!
  await createTransaction(plan.id, {
    accountId: checking.id,
    date: dateIn(m0, 1),
    payeeName: "Employer Payroll",
    categoryId: rtaCatId,
    memo: "First paycheck of the month",
    amountMilliunits: M(3100),
    cleared: "cleared",
  });
  await createTransaction(plan.id, {
    accountId: checking.id,
    date: dateIn(m0, 2),
    payeeName: "Oakwood Apartments",
    categoryId: rentId,
    memo: "Monthly rent",
    amountMilliunits: M(-1850),
    cleared: "cleared",
    flagColor: "green",
  });
  await createTransaction(plan.id, {
    accountId: checking.id,
    date: dateIn(m0, 5),
    payeeName: "FiberNet Internet",
    categoryId: internetId,
    amountMilliunits: M(-75),
    cleared: "cleared",
  });
  // Split transaction at Target (Groceries + Household)
  await createTransaction(plan.id, {
    accountId: creditCard.id,
    date: dateIn(m0, 6),
    payeeName: "Target",
    memo: "Split receipt: groceries & home supplies",
    amountMilliunits: M(-142.5),
    cleared: "cleared",
    flagColor: "blue",
    isSplit: true,
    subTransactions: [
      { categoryId: groceriesId, memo: "Pantry & produce", amountMilliunits: M(-94.5) },
      { categoryId: householdId, memo: "Paper towels & soap", amountMilliunits: M(-48.0) },
    ],
  });
  await createTransaction(plan.id, {
    accountId: creditCard.id,
    date: dateIn(m0, 8),
    payeeName: "Trader Joe's",
    categoryId: groceriesId,
    amountMilliunits: M(-138.2),
    cleared: "cleared",
  });
  // Intentional slight overspending in Dining Out (so red pill & Cover Overspending can be tested)
  await createTransaction(plan.id, {
    accountId: checking.id,
    date: dateIn(m0, 9),
    payeeName: "Celebration Dinner",
    categoryId: diningId,
    memo: "Birthday dinner — try covering overspending on the Plan screen!",
    amountMilliunits: M(-285.0),
    cleared: "uncleared",
    flagColor: "orange",
  });
  await createTransaction(plan.id, {
    accountId: cashWallet.id,
    date: dateIn(m0, 10),
    payeeName: "Corner Coffee Shop",
    categoryId: diningId,
    amountMilliunits: M(-14.5),
    cleared: "cleared",
  });

  // 6. Current Month (m0) Budget Assignments — intentionally leave a mix of Funded, Underfunded & RTA
  await setCategoryAssigned(plan.id, rentId, m0, M(1850)); // Funded (Green)
  await setCategoryAssigned(plan.id, utilitiesId, m0, M(160)); // Funded (Green)
  await setCategoryAssigned(plan.id, internetId, m0, M(75)); // Funded (Green)
  await setCategoryAssigned(plan.id, phoneId, m0, M(65)); // Funded (Green)
  await setCategoryAssigned(plan.id, groceriesId, m0, M(350)); // Underfunded vs $600 weekly target (Yellow)
  await setCategoryAssigned(plan.id, transportId, m0, M(100));
  await setCategoryAssigned(plan.id, diningId, m0, M(50)); // Leaves Dining Out slightly overspent (Red)
  await setCategoryAssigned(plan.id, emergencyId, m0, M(250)); // Progress toward $10,000 goal
  // Leave remaining cash in Ready to Assign so user can try Auto-Assign & Move Money!

  await setBudgetMonthNote(
    plan.id,
    m0,
    "Welcome to your interactive Test Plan! Try Auto-Assign for Underfunded targets, click the red Dining Out pill to cover overspending, explore Reflect charts, or open Auto Loan to run the Payoff Simulator.",
  );

  // 7. Targets covering Monthly, Weekly, Yearly & Custom cadences
  await upsertTarget(plan.id, rentId, {
    cadence: "monthly",
    behavior: "refill",
    targetAmountMilliunits: M(1850),
    dayOfMonth: 1,
  });
  await upsertTarget(plan.id, utilitiesId, {
    cadence: "monthly",
    behavior: "refill",
    targetAmountMilliunits: M(160),
    dayOfMonth: 15,
  });
  await upsertTarget(plan.id, internetId, {
    cadence: "monthly",
    behavior: "refill",
    targetAmountMilliunits: M(75),
    dayOfMonth: 10,
  });
  await upsertTarget(plan.id, groceriesId, {
    cadence: "weekly",
    behavior: "set_aside",
    targetAmountMilliunits: M(150),
    dayOfWeek: 5, // Friday
  });
  await upsertTarget(plan.id, diningId, {
    cadence: "monthly",
    behavior: "refill",
    targetAmountMilliunits: M(250),
    dayOfMonth: 28,
  });
  await upsertTarget(plan.id, vacationId, {
    cadence: "yearly",
    behavior: "set_aside",
    targetAmountMilliunits: M(2400),
    dueDate: dateIn(addMonths(m0, 6), 1),
  });
  await upsertTarget(plan.id, emergencyId, {
    cadence: "custom",
    behavior: "balance",
    targetAmountMilliunits: M(10000),
    dueDate: dateIn(addMonths(m0, 12), 1),
  });

  // 8. Recurring Scheduled Transactions
  await createScheduledTransaction(plan.id, {
    accountId: checking.id,
    nextOccurrenceDate: dateIn(mNext, 1),
    frequency: "monthly",
    payeeName: "Oakwood Apartments",
    categoryId: rentId,
    memo: "Recurring monthly rent",
    amountMilliunits: M(-1850),
    flagColor: "green",
  });
  await createScheduledTransaction(plan.id, {
    accountId: checking.id,
    nextOccurrenceDate: dateIn(mNext, 10),
    frequency: "monthly",
    payeeName: "FiberNet Internet",
    categoryId: internetId,
    memo: "Monthly gigabit internet",
    amountMilliunits: M(-75),
  });
  await createScheduledTransaction(plan.id, {
    accountId: checking.id,
    nextOccurrenceDate: dateIn(mNext, 1),
    frequency: "every_other_week",
    payeeName: "Employer Payroll",
    categoryId: rtaCatId,
    memo: "Biweekly salary deposit",
    amountMilliunits: M(3100),
  });

  // 9. Focused View ("Monthly Essentials")
  await createFocusedView(plan.id, {
    name: "Monthly Essentials",
    categoryIds: [rentId, utilitiesId, internetId, groceriesId],
  });

  return {
    ...plan,
    expectedMonthlyIncomeMilliunits: M(6200).toString(),
  };
}
