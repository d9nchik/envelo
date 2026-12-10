import { and, asc, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import {
  accounts,
  categories,
  categoryGroups,
  categoryMonthBudgets,
  flagLabels,
  focusedViews,
  payeeRenamingRules,
  payees,
  planMembers,
  plans,
  scheduledTransactions,
  targets,
  transactions,
} from "@/db/schema";
import {
  DEFAULT_FLAG_LABELS,
  FLAG_COLORS,
  type FlagColor,
  type PlanDTO,
} from "@/lib/types";
import {
  formatDate,
  formatMoney,
  todayIsoDate,
  type CurrencyPlacement,
  type DateFormatId,
  type NumberFormatId,
} from "@/domain/formatting";
import { toCsv } from "@/domain/reports-engine";
import { buildZipArchive } from "@/domain/zip";
import { HttpError } from "@/lib/http";

export function toPlanDTO(row: typeof plans.$inferSelect): PlanDTO {
  return {
    id: row.id,
    name: row.name,
    currencyCode: row.currencyCode,
    currencyPlacement: row.currencyPlacement,
    numberFormat: row.numberFormat,
    dateFormat: row.dateFormat,
    expectedMonthlyIncomeMilliunits:
      row.expectedMonthlyIncomeMilliunits.toString(),
    isArchived: row.isArchived,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function listUserPlans(userId: string): Promise<PlanDTO[]> {
  const rows = await db
    .select({ plan: plans })
    .from(planMembers)
    .innerJoin(plans, eq(planMembers.planId, plans.id))
    .where(eq(planMembers.userId, userId))
    .orderBy(asc(plans.isArchived), desc(plans.updatedAt));

  return rows.map((r) => toPlanDTO(r.plan));
}

export interface CreatePlanInput {
  name: string;
  currencyCode: string;
  currencyPlacement: CurrencyPlacement;
  numberFormat: NumberFormatId;
  dateFormat: DateFormatId;
}

const STARTER_GROUPS: Array<{ name: string; categories: string[] }> = [
  {
    name: "Bills",
    categories: ["Rent / Mortgage", "Utilities", "Internet", "Phone"],
  },
  {
    name: "Needs",
    categories: ["Groceries", "Transportation", "Healthcare", "Household"],
  },
  {
    name: "Wants",
    categories: ["Dining Out", "Entertainment", "Shopping", "Vacation"],
  },
];

export async function createPlan(
  userId: string,
  input: CreatePlanInput,
): Promise<PlanDTO> {
  return db.transaction(async (tx) => {
    const [plan] = await tx
      .insert(plans)
      .values({
        ownerId: userId,
        name: input.name.trim(),
        currencyCode: input.currencyCode.toUpperCase(),
        currencyPlacement: input.currencyPlacement,
        numberFormat: input.numberFormat,
        dateFormat: input.dateFormat,
      })
      .returning();

    if (!plan) {
      throw new HttpError(500, "Failed to create plan");
    }

    await tx.insert(planMembers).values({
      planId: plan.id,
      userId,
      role: "owner",
    });

    const [internalGroup] = await tx
      .insert(categoryGroups)
      .values({
        planId: plan.id,
        name: "Internal Master Category",
        isSystem: true,
        systemType: "internal",
        sortOrder: -20,
      })
      .returning();

    if (internalGroup) {
      await tx.insert(categories).values({
        planId: plan.id,
        groupId: internalGroup.id,
        name: "Inflow: Ready to Assign",
        systemType: "rta_inflow",
        sortOrder: 0,
      });
    }

    await tx.insert(categoryGroups).values({
      planId: plan.id,
      name: "Credit Card Payments",
      isSystem: true,
      systemType: "credit_card_payments",
      sortOrder: -10,
    });

    for (let gIdx = 0; gIdx < STARTER_GROUPS.length; gIdx++) {
      const grp = STARTER_GROUPS[gIdx]!;
      const [createdGroup] = await tx
        .insert(categoryGroups)
        .values({
          planId: plan.id,
          name: grp.name,
          isSystem: false,
          sortOrder: (gIdx + 1) * 10,
        })
        .returning();

      if (createdGroup) {
        await tx.insert(categories).values(
          grp.categories.map((catName, cIdx) => ({
            planId: plan.id,
            groupId: createdGroup.id,
            name: catName,
            sortOrder: (cIdx + 1) * 10,
          })),
        );
      }
    }

    return toPlanDTO(plan);
  });
}

export interface UpdatePlanSettingsInput {
  name?: string;
  currencyCode?: string;
  currencyPlacement?: CurrencyPlacement;
  numberFormat?: NumberFormatId;
  dateFormat?: DateFormatId;
  expectedMonthlyIncomeMilliunits?: bigint;
}

export async function updatePlanSettings(
  planId: string,
  input: UpdatePlanSettingsInput,
): Promise<PlanDTO> {
  const [updated] = await db
    .update(plans)
    .set({
      ...(input.name !== undefined ? { name: input.name.trim() } : {}),
      ...(input.currencyCode !== undefined
        ? { currencyCode: input.currencyCode.toUpperCase() }
        : {}),
      ...(input.currencyPlacement !== undefined
        ? { currencyPlacement: input.currencyPlacement }
        : {}),
      ...(input.numberFormat !== undefined
        ? { numberFormat: input.numberFormat }
        : {}),
      ...(input.dateFormat !== undefined ? { dateFormat: input.dateFormat } : {}),
      ...(input.expectedMonthlyIncomeMilliunits !== undefined
        ? {
            expectedMonthlyIncomeMilliunits:
              input.expectedMonthlyIncomeMilliunits,
          }
        : {}),
      updatedAt: new Date(),
    })
    .where(eq(plans.id, planId))
    .returning();

  if (!updated) {
    throw new HttpError(404, "Plan not found");
  }
  return toPlanDTO(updated);
}

export async function deletePlan(planId: string, userId: string): Promise<void> {
  const [deleted] = await db
    .delete(plans)
    .where(and(eq(plans.id, planId), eq(plans.ownerId, userId)))
    .returning({ id: plans.id });

  if (!deleted) {
    throw new HttpError(403, "Only the plan owner can delete a plan");
  }
}

/**
 * Custom Flag Labels (FR-064).
 */
export async function getFlagLabels(
  planId: string,
): Promise<Record<FlagColor, string>> {
  const rows = await db
    .select()
    .from(flagLabels)
    .where(eq(flagLabels.planId, planId));

  const map: Record<FlagColor, string> = { ...DEFAULT_FLAG_LABELS };
  for (const r of rows) {
    map[r.color] = r.label;
  }
  return map;
}

export async function updateFlagLabels(
  planId: string,
  labels: Partial<Record<FlagColor, string>>,
): Promise<Record<FlagColor, string>> {
  await db.transaction(async (tx) => {
    for (const color of FLAG_COLORS) {
      const val = labels[color];
      if (val === undefined) continue;
      const clean = val.trim() || DEFAULT_FLAG_LABELS[color];
      await tx
        .insert(flagLabels)
        .values({ planId, color, label: clean })
        .onConflictDoUpdate({
          target: [flagLabels.planId, flagLabels.color],
          set: { label: clean },
        });
    }
  });
  return getFlagLabels(planId);
}

/**
 * Make a Fresh Start (FR-005, Flow 8):
 * Archives the current plan cleanly and creates a new plan with all Accounts (at 0.00),
 * Category Groups, Categories, Notes, Targets, Payees, Renaming Rules, Custom Flags,
 * Focused Views, and Scheduled Transactions preserved.
 */
export async function makeFreshStart(
  planId: string,
  userId: string,
  input: { newPlanName?: string },
): Promise<PlanDTO> {
  return db.transaction(async (tx) => {
    const [srcPlan] = await tx
      .select()
      .from(plans)
      .where(eq(plans.id, planId))
      .limit(1);
    if (!srcPlan) throw new HttpError(404, "Plan not found");

    const today = todayIsoDate();
    const newName = input.newPlanName?.trim() || srcPlan.name;

    // 1. Archive existing plan retaining all transactions & balances
    await tx
      .update(plans)
      .set({
        name: `${srcPlan.name} Archived ${today}`,
        isArchived: true,
        archivedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(plans.id, srcPlan.id));

    // 2. Create fresh plan with same localization & expected income
    const [freshPlan] = await tx
      .insert(plans)
      .values({
        ownerId: userId,
        name: newName,
        currencyCode: srcPlan.currencyCode,
        currencyPlacement: srcPlan.currencyPlacement,
        numberFormat: srcPlan.numberFormat,
        dateFormat: srcPlan.dateFormat,
        expectedMonthlyIncomeMilliunits: srcPlan.expectedMonthlyIncomeMilliunits,
      })
      .returning();

    const newPlanId = freshPlan!.id;
    await tx.insert(planMembers).values({
      planId: newPlanId,
      userId,
      role: "owner",
    });

    // 3. Clone Category Groups & map oldGroupId -> newGroupId
    const srcGroups = await tx
      .select()
      .from(categoryGroups)
      .where(eq(categoryGroups.planId, planId));
    const groupIdMap = new Map<string, string>();
    for (const g of srcGroups) {
      const [cg] = await tx
        .insert(categoryGroups)
        .values({
          planId: newPlanId,
          name: g.name,
          isSystem: g.isSystem,
          systemType: g.systemType,
          sortOrder: g.sortOrder,
          collapsed: g.collapsed,
        })
        .returning({ id: categoryGroups.id });
      groupIdMap.set(g.id, cg!.id);
    }

    // 4. Clone open Accounts (reset balance to 0.00) & map oldAccountId -> newAccountId
    const srcAccounts = await tx
      .select()
      .from(accounts)
      .where(eq(accounts.planId, planId));
    const accountIdMap = new Map<string, string>();
    for (const a of srcAccounts) {
      const [ca] = await tx
        .insert(accounts)
        .values({
          planId: newPlanId,
          name: a.name,
          note: a.note,
          starred: a.starred,
          closed: a.closed,
          sortOrder: a.sortOrder,
          accountGroup: a.accountGroup,
          accountType: a.accountType,
          interestRateBps: a.interestRateBps,
          minimumPaymentMilliunits: a.minimumPaymentMilliunits,
          escrowMilliunits: a.escrowMilliunits,
        })
        .returning({ id: accounts.id });
      accountIdMap.set(a.id, ca!.id);
    }

    // 5. Clone Categories & link CC payment categories
    const srcCats = await tx
      .select()
      .from(categories)
      .where(eq(categories.planId, planId));
    const catIdMap = new Map<string, string>();
    for (const c of srcCats) {
      const mappedGroup = groupIdMap.get(c.groupId);
      if (!mappedGroup) continue;
      const mappedAcc = c.linkedAccountId
        ? (accountIdMap.get(c.linkedAccountId) ?? null)
        : null;
      const [cc] = await tx
        .insert(categories)
        .values({
          planId: newPlanId,
          groupId: mappedGroup,
          name: c.name,
          note: c.note,
          hidden: c.hidden,
          sortOrder: c.sortOrder,
          isCreditCardPayment: c.isCreditCardPayment,
          linkedAccountId: mappedAcc,
          systemType: c.systemType,
        })
        .returning({ id: categories.id });
      catIdMap.set(c.id, cc!.id);

      if (c.isCreditCardPayment && mappedAcc) {
        await tx
          .update(accounts)
          .set({ paymentCategoryId: cc!.id })
          .where(eq(accounts.id, mappedAcc));
      }
    }

    // 5b. Re-link Loan paired categories
    for (const a of srcAccounts) {
      if (!a.pairedCategoryId) continue;
      const mappedAcc = accountIdMap.get(a.id);
      const mappedPairedCat = catIdMap.get(a.pairedCategoryId);
      if (mappedAcc && mappedPairedCat) {
        await tx
          .update(accounts)
          .set({ pairedCategoryId: mappedPairedCat })
          .where(eq(accounts.id, mappedAcc));
      }
    }

    // 6. Clone Targets
    const srcTargets = await tx
      .select()
      .from(targets)
      .where(eq(targets.planId, planId));
    for (const t of srcTargets) {
      const mappedCat = catIdMap.get(t.categoryId);
      if (!mappedCat) continue;
      await tx.insert(targets).values({
        planId: newPlanId,
        categoryId: mappedCat,
        cadence: t.cadence,
        behavior: t.behavior,
        targetAmountMilliunits: t.targetAmountMilliunits,
        dayOfWeek: t.dayOfWeek,
        dayOfMonth: t.dayOfMonth,
        isLastDayOfMonth: t.isLastDayOfMonth,
        dueDate: t.dueDate,
        repeatEveryN: t.repeatEveryN,
        repeatUnit: t.repeatUnit,
      });
    }

    // 7. Clone Payees & Renaming Rules
    const srcPayees = await tx
      .select()
      .from(payees)
      .where(eq(payees.planId, planId));
    const payeeIdMap = new Map<string, string>();
    for (const p of srcPayees) {
      const [cp] = await tx
        .insert(payees)
        .values({
          planId: newPlanId,
          name: p.name,
          isTransferPayee: p.isTransferPayee,
          transferAccountId: p.transferAccountId
            ? (accountIdMap.get(p.transferAccountId) ?? null)
            : null,
          autoCategoryId: p.autoCategoryId
            ? (catIdMap.get(p.autoCategoryId) ?? null)
            : null,
          autoCategorizeMode: p.autoCategorizeMode,
          includeInList: p.includeInList,
        })
        .returning({ id: payees.id });
      payeeIdMap.set(p.id, cp!.id);
    }

    if (payeeIdMap.size > 0) {
      const srcRules = await tx
        .select({
          payeeId: payeeRenamingRules.payeeId,
          matchType: payeeRenamingRules.matchType,
          matchValue: payeeRenamingRules.matchValue,
        })
        .from(payeeRenamingRules)
        .innerJoin(payees, eq(payeeRenamingRules.payeeId, payees.id))
        .where(eq(payees.planId, planId));
      for (const r of srcRules) {
        const mappedPayee = payeeIdMap.get(r.payeeId);
        if (!mappedPayee) continue;
        await tx.insert(payeeRenamingRules).values({
          payeeId: mappedPayee,
          matchType: r.matchType,
          matchValue: r.matchValue,
        });
      }
    }

    // 8. Clone Custom Flags, Focused Views, Scheduled Transactions
    const srcFlags = await tx
      .select()
      .from(flagLabels)
      .where(eq(flagLabels.planId, planId));
    for (const f of srcFlags) {
      await tx.insert(flagLabels).values({
        planId: newPlanId,
        color: f.color,
        label: f.label,
      });
    }

    const srcViews = await tx
      .select()
      .from(focusedViews)
      .where(eq(focusedViews.planId, planId));
    for (const v of srcViews) {
      await tx.insert(focusedViews).values({
        planId: newPlanId,
        name: v.name,
        icon: v.icon,
        sortOrder: v.sortOrder,
        categoryIds: v.categoryIds
          .map((cid) => catIdMap.get(cid))
          .filter((x): x is string => Boolean(x)),
      });
    }

    const srcSched = await tx
      .select()
      .from(scheduledTransactions)
      .where(eq(scheduledTransactions.planId, planId));
    for (const s of srcSched) {
      const mappedAcc = accountIdMap.get(s.accountId);
      if (!mappedAcc) continue;
      await tx.insert(scheduledTransactions).values({
        planId: newPlanId,
        accountId: mappedAcc,
        nextOccurrenceDate: s.nextOccurrenceDate,
        frequency: s.frequency,
        payeeId: s.payeeId ? (payeeIdMap.get(s.payeeId) ?? null) : null,
        categoryId: s.categoryId ? (catIdMap.get(s.categoryId) ?? null) : null,
        memo: s.memo,
        amountMilliunits: s.amountMilliunits,
        flagColor: s.flagColor,
      });
    }

    return toPlanDTO(freshPlan!);
  });
}

/**
 * Exports Plan budget assignments & transaction register as a ZIP bundle of CSVs (FR-006).
 */
export async function exportPlanZip(
  planId: string,
): Promise<{ fileName: string; zipBytes: Uint8Array }> {
  const [planRows, accRows, grpRows, catRows, payeeRows, budgetRows, txRows] =
    await Promise.all([
      db.select().from(plans).where(eq(plans.id, planId)).limit(1),
      db.select().from(accounts).where(eq(accounts.planId, planId)),
      db.select().from(categoryGroups).where(eq(categoryGroups.planId, planId)),
      db.select().from(categories).where(eq(categories.planId, planId)),
      db.select().from(payees).where(eq(payees.planId, planId)),
      db
        .select()
        .from(categoryMonthBudgets)
        .where(eq(categoryMonthBudgets.planId, planId))
        .orderBy(asc(categoryMonthBudgets.monthKey)),
      db
        .select()
        .from(transactions)
        .where(eq(transactions.planId, planId))
        .orderBy(desc(transactions.date)),
    ]);

  const plan = planRows[0];
  if (!plan) throw new HttpError(404, "Plan not found");

  const accMap = new Map(accRows.map((a) => [a.id, a.name]));
  const grpMap = new Map(grpRows.map((g) => [g.id, g.name]));
  const catMap = new Map(catRows.map((c) => [c.id, c]));
  const payeeMap = new Map(payeeRows.map((p) => [p.id, p.name]));

  const planCsv = toCsv(
    ["Month", "Category Group", "Category", "Assigned"],
    budgetRows.map((b) => {
      const cat = catMap.get(b.categoryId);
      return [
        b.monthKey,
        cat ? (grpMap.get(cat.groupId) ?? "") : "",
        cat?.name ?? "",
        formatMoney(b.assignedMilliunits, plan),
      ];
    }),
  );

  const registerCsv = toCsv(
    [
      "Account",
      "Flag",
      "Date",
      "Payee",
      "Category Group",
      "Category",
      "Memo",
      "Outflow",
      "Inflow",
      "Cleared",
    ],
    txRows.map((t) => {
      const cat = t.categoryId ? catMap.get(t.categoryId) : undefined;
      const outflow = t.amountMilliunits < 0n ? -t.amountMilliunits : 0n;
      const inflow = t.amountMilliunits > 0n ? t.amountMilliunits : 0n;
      return [
        accMap.get(t.accountId) ?? "",
        t.flagColor ?? "",
        formatDate(t.date, plan.dateFormat),
        t.payeeId ? (payeeMap.get(t.payeeId) ?? "") : "",
        cat ? (grpMap.get(cat.groupId) ?? "") : "",
        cat?.name ?? (t.isSplit ? "Split" : ""),
        t.memo,
        formatMoney(outflow, plan),
        formatMoney(inflow, plan),
        t.cleared,
      ];
    }),
  );

  const safeSlug = plan.name
    .replace(/[^a-z0-9-_]+/gi, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
  const dateStamp = todayIsoDate();

  const zipBytes = buildZipArchive([
    { name: `${safeSlug || "envelo"}-plan.csv`, content: planCsv },
    { name: `${safeSlug || "envelo"}-register.csv`, content: registerCsv },
  ]);

  return {
    fileName: `${safeSlug || "envelo"}-export-${dateStamp}.zip`,
    zipBytes,
  };
}
