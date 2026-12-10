import crypto from "node:crypto";
import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import {
  accounts,
  budgetMonths,
  categories,
  categoryGroups,
  categoryMonthBudgets,
  flagLabels,
  focusedViews,
  payeeRenamingRules,
  payees,
  planMembers,
  plans,
  scheduledSubTransactions,
  scheduledTransactions,
  subTransactions,
  targets,
  transactions,
} from "@/db/schema";
import {
  encodePlanBackupGzip,
  parsePlanBackupBuffer,
  PLAN_BACKUP_FORMAT,
  PLAN_BACKUP_SCHEMA_VERSION,
  summarizePlanBackup,
  type PlanBackupSummary,
  type PlanBackupV1,
} from "@/domain/plan-backup";
import { todayIsoDate } from "@/domain/formatting";
import { HttpError } from "@/lib/http";
import { DEFAULT_FLAG_LABELS, FLAG_COLORS, type PlanDTO } from "@/lib/types";
import { toPlanDTO } from "./plan.service";

function slugify(name: string): string {
  const s = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return s || "envelo-plan";
}

/**
 * Exports 100% of plan state into a lossless, versioned JSON / gzipped backup (FR-126).
 */
export async function exportPlanBackup(planId: string): Promise<{
  fileName: string;
  jsonFileName: string;
  gzipBytes: Uint8Array;
  backup: PlanBackupV1;
}> {
  const [planRow] = await db
    .select()
    .from(plans)
    .where(eq(plans.id, planId))
    .limit(1);
  if (!planRow) {
    throw new HttpError(404, "Plan not found");
  }

  const [
    flagRows,
    viewRows,
    accRows,
    groupRows,
    catRows,
    targetRows,
    monthRows,
    cmbRows,
    payeeRows,
    ruleRows,
    txRows,
    subRows,
    schedRows,
    schedSubRows,
  ] = await Promise.all([
    db.select().from(flagLabels).where(eq(flagLabels.planId, planId)),
    db
      .select()
      .from(focusedViews)
      .where(eq(focusedViews.planId, planId))
      .orderBy(asc(focusedViews.sortOrder)),
    db
      .select()
      .from(accounts)
      .where(eq(accounts.planId, planId))
      .orderBy(asc(accounts.sortOrder)),
    db
      .select()
      .from(categoryGroups)
      .where(eq(categoryGroups.planId, planId))
      .orderBy(asc(categoryGroups.sortOrder)),
    db
      .select()
      .from(categories)
      .where(eq(categories.planId, planId))
      .orderBy(asc(categories.sortOrder)),
    db.select().from(targets).where(eq(targets.planId, planId)),
    db.select().from(budgetMonths).where(eq(budgetMonths.planId, planId)),
    db
      .select()
      .from(categoryMonthBudgets)
      .where(eq(categoryMonthBudgets.planId, planId)),
    db.select().from(payees).where(eq(payees.planId, planId)),
    db
      .select({
        id: payeeRenamingRules.id,
        payeeId: payeeRenamingRules.payeeId,
        matchType: payeeRenamingRules.matchType,
        matchValue: payeeRenamingRules.matchValue,
      })
      .from(payeeRenamingRules)
      .innerJoin(payees, eq(payeeRenamingRules.payeeId, payees.id))
      .where(eq(payees.planId, planId)),
    db
      .select()
      .from(transactions)
      .where(eq(transactions.planId, planId))
      .orderBy(asc(transactions.date), asc(transactions.createdAt)),
    db.select().from(subTransactions).where(eq(subTransactions.planId, planId)),
    db
      .select()
      .from(scheduledTransactions)
      .where(eq(scheduledTransactions.planId, planId)),
    db
      .select()
      .from(scheduledSubTransactions)
      .where(eq(scheduledSubTransactions.planId, planId)),
  ]);

  const backup: PlanBackupV1 = {
    format: PLAN_BACKUP_FORMAT,
    schemaVersion: PLAN_BACKUP_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    appVersion: "0.1.0",
    plan: {
      name: planRow.name,
      currencyCode: planRow.currencyCode,
      currencyPlacement: planRow.currencyPlacement,
      numberFormat: planRow.numberFormat,
      dateFormat: planRow.dateFormat,
      expectedMonthlyIncomeMilliunits:
        planRow.expectedMonthlyIncomeMilliunits.toString(),
    },
    flagLabels: flagRows.map((f) => ({ color: f.color, label: f.label })),
    focusedViews: viewRows.map((v) => ({
      id: v.id,
      name: v.name,
      icon: v.icon,
      sortOrder: v.sortOrder,
      categoryIds: v.categoryIds,
    })),
    accounts: accRows.map((a) => ({
      id: a.id,
      name: a.name,
      note: a.note,
      starred: a.starred,
      closed: a.closed,
      sortOrder: a.sortOrder,
      accountGroup: a.accountGroup,
      accountType: a.accountType,
      paymentCategoryId: a.paymentCategoryId,
      pairedCategoryId: a.pairedCategoryId,
      interestRateBps: a.interestRateBps,
      minimumPaymentMilliunits:
        a.minimumPaymentMilliunits !== null
          ? a.minimumPaymentMilliunits.toString()
          : null,
      escrowMilliunits:
        a.escrowMilliunits !== null ? a.escrowMilliunits.toString() : null,
      lastReconciledAt: a.lastReconciledAt
        ? a.lastReconciledAt.toISOString()
        : null,
    })),
    categoryGroups: groupRows.map((g) => ({
      id: g.id,
      name: g.name,
      isSystem: g.isSystem,
      systemType: g.systemType,
      sortOrder: g.sortOrder,
      collapsed: g.collapsed,
    })),
    categories: catRows.map((c) => ({
      id: c.id,
      groupId: c.groupId,
      name: c.name,
      note: c.note,
      hidden: c.hidden,
      sortOrder: c.sortOrder,
      isCreditCardPayment: c.isCreditCardPayment,
      linkedAccountId: c.linkedAccountId,
      systemType: c.systemType,
    })),
    targets: targetRows.map((t) => ({
      id: t.id,
      categoryId: t.categoryId,
      cadence: t.cadence,
      behavior: t.behavior,
      targetAmountMilliunits: t.targetAmountMilliunits.toString(),
      dayOfWeek: t.dayOfWeek,
      dayOfMonth: t.dayOfMonth,
      isLastDayOfMonth: t.isLastDayOfMonth,
      dueDate: t.dueDate,
      repeatEveryN: t.repeatEveryN,
      repeatUnit: t.repeatUnit,
    })),
    budgetMonths: monthRows.map((m) => ({
      monthKey: m.monthKey,
      note: m.note,
    })),
    categoryMonthBudgets: cmbRows.map((c) => ({
      categoryId: c.categoryId,
      monthKey: c.monthKey,
      assignedMilliunits: c.assignedMilliunits.toString(),
      targetSnoozed: c.targetSnoozed,
    })),
    payees: payeeRows.map((p) => ({
      id: p.id,
      name: p.name,
      isTransferPayee: p.isTransferPayee,
      transferAccountId: p.transferAccountId,
      autoCategoryId: p.autoCategoryId,
      autoCategorizeMode: p.autoCategorizeMode,
      includeInList: p.includeInList,
    })),
    payeeRenamingRules: ruleRows.map((r) => ({
      id: r.id,
      payeeId: r.payeeId,
      matchType: r.matchType,
      matchValue: r.matchValue,
    })),
    transactions: txRows.map((t) => ({
      id: t.id,
      accountId: t.accountId,
      date: t.date,
      payeeId: t.payeeId,
      categoryId: t.categoryId,
      memo: t.memo,
      amountMilliunits: t.amountMilliunits.toString(),
      cleared: t.cleared,
      approved: t.approved,
      flagColor: t.flagColor,
      isSplit: t.isSplit,
      transferTransactionId: t.transferTransactionId,
      transferSubTransactionId: t.transferSubTransactionId,
      importId: t.importId,
      matchedTransactionId: t.matchedTransactionId,
    })),
    subTransactions: subRows.map((s) => ({
      id: s.id,
      transactionId: s.transactionId,
      categoryId: s.categoryId,
      payeeId: s.payeeId,
      memo: s.memo,
      amountMilliunits: s.amountMilliunits.toString(),
      transferTransactionId: s.transferTransactionId,
    })),
    scheduledTransactions: schedRows.map((s) => ({
      id: s.id,
      accountId: s.accountId,
      nextOccurrenceDate: s.nextOccurrenceDate,
      frequency: s.frequency,
      payeeId: s.payeeId,
      categoryId: s.categoryId,
      memo: s.memo,
      amountMilliunits: s.amountMilliunits.toString(),
      flagColor: s.flagColor,
      isSplit: s.isSplit,
    })),
    scheduledSubTransactions: schedSubRows.map((s) => ({
      id: s.id,
      scheduledTransactionId: s.scheduledTransactionId,
      categoryId: s.categoryId,
      payeeId: s.payeeId,
      memo: s.memo,
      amountMilliunits: s.amountMilliunits.toString(),
    })),
  };

  const slug = slugify(planRow.name);
  const stamp = todayIsoDate();
  const gzipBytes = encodePlanBackupGzip(backup);

  return {
    fileName: `${slug}-backup-${stamp}.envelo.json.gz`,
    jsonFileName: `${slug}-backup-${stamp}.envelo.json`,
    gzipBytes,
    backup,
  };
}

export function previewPlanBackup(bytes: Uint8Array): PlanBackupSummary {
  try {
    const backup = parsePlanBackupBuffer(bytes);
    return summarizePlanBackup(backup);
  } catch (err) {
    throw new HttpError(
      400,
      err instanceof Error ? err.message : "Invalid backup file",
      "INVALID_BACKUP",
    );
  }
}

/**
 * Restores a validated Envelo JSON / gzipped backup into a brand-new Plan owned by
 * `userId`, remapping all UUIDs and internal cross-references atomically (FR-126).
 */
export async function restorePlanBackup(
  userId: string,
  bytes: Uint8Array,
  options?: { newPlanName?: string },
): Promise<{ plan: PlanDTO; summary: PlanBackupSummary }> {
  let backup: PlanBackupV1;
  try {
    backup = parsePlanBackupBuffer(bytes);
  } catch (err) {
    throw new HttpError(
      400,
      err instanceof Error ? err.message : "Invalid backup file",
      "INVALID_BACKUP",
    );
  }

  const summary = summarizePlanBackup(backup);
  const finalPlanName =
    options?.newPlanName?.trim() || `${backup.plan.name} (Restored)`;

  const createdPlan = await db.transaction(async (tx) => {
    const [plan] = await tx
      .insert(plans)
      .values({
        ownerId: userId,
        name: finalPlanName,
        currencyCode: backup.plan.currencyCode.toUpperCase(),
        currencyPlacement: backup.plan.currencyPlacement,
        numberFormat: backup.plan.numberFormat,
        dateFormat: backup.plan.dateFormat,
        expectedMonthlyIncomeMilliunits: BigInt(
          backup.plan.expectedMonthlyIncomeMilliunits,
        ),
      })
      .returning();

    if (!plan) {
      throw new HttpError(500, "Failed to create restored plan");
    }

    await tx.insert(planMembers).values({
      planId: plan.id,
      userId,
      role: "owner",
    });

    // Flag labels (ensure all 6 colors exist)
    const flagMap = new Map(backup.flagLabels.map((f) => [f.color, f.label]));
    await tx.insert(flagLabels).values(
      FLAG_COLORS.map((color) => ({
        planId: plan.id,
        color,
        label: flagMap.get(color) ?? DEFAULT_FLAG_LABELS[color],
      })),
    );

    // Pre-generate UUID maps for every entity so FK & self-references remap cleanly
    const groupIdMap = new Map<string, string>();
    const accountIdMap = new Map<string, string>();
    const categoryIdMap = new Map<string, string>();
    const payeeIdMap = new Map<string, string>();
    const txIdMap = new Map<string, string>();
    const subTxIdMap = new Map<string, string>();
    const schedIdMap = new Map<string, string>();

    for (const g of backup.categoryGroups) groupIdMap.set(g.id, crypto.randomUUID());
    for (const a of backup.accounts) accountIdMap.set(a.id, crypto.randomUUID());
    for (const c of backup.categories) categoryIdMap.set(c.id, crypto.randomUUID());
    for (const p of backup.payees) payeeIdMap.set(p.id, crypto.randomUUID());
    for (const t of backup.transactions) txIdMap.set(t.id, crypto.randomUUID());
    for (const s of backup.subTransactions) subTxIdMap.set(s.id, crypto.randomUUID());
    for (const s of backup.scheduledTransactions) {
      schedIdMap.set(s.id, crypto.randomUUID());
    }

    // 1. Category Groups
    if (backup.categoryGroups.length > 0) {
      await tx.insert(categoryGroups).values(
        backup.categoryGroups.map((g) => ({
          id: groupIdMap.get(g.id)!,
          planId: plan.id,
          name: g.name,
          isSystem: g.isSystem,
          systemType: g.systemType,
          sortOrder: g.sortOrder,
          collapsed: g.collapsed,
        })),
      );
    }

    // Ensure essential system groups exist if omitted from a minimal backup
    let internalGroupId = backup.categoryGroups.find(
      (g) => g.systemType === "internal",
    )
      ? groupIdMap.get(
          backup.categoryGroups.find((g) => g.systemType === "internal")!.id,
        )!
      : null;

    if (!internalGroupId) {
      internalGroupId = crypto.randomUUID();
      await tx.insert(categoryGroups).values({
        id: internalGroupId,
        planId: plan.id,
        name: "Internal Master Category",
        isSystem: true,
        systemType: "internal",
        sortOrder: -20,
      });
    }

    if (!backup.categoryGroups.some((g) => g.systemType === "credit_card_payments")) {
      await tx.insert(categoryGroups).values({
        id: crypto.randomUUID(),
        planId: plan.id,
        name: "Credit Card Payments",
        isSystem: true,
        systemType: "credit_card_payments",
        sortOrder: -10,
      });
    }

    // 2. Accounts (insert with paymentCategoryId / pairedCategoryId remapped — no FK constraint on those two columns)
    if (backup.accounts.length > 0) {
      await tx.insert(accounts).values(
        backup.accounts.map((a) => ({
          id: accountIdMap.get(a.id)!,
          planId: plan.id,
          name: a.name,
          note: a.note,
          starred: a.starred,
          closed: a.closed,
          sortOrder: a.sortOrder,
          accountGroup: a.accountGroup,
          accountType: a.accountType,
          paymentCategoryId: a.paymentCategoryId
            ? (categoryIdMap.get(a.paymentCategoryId) ?? null)
            : null,
          pairedCategoryId: a.pairedCategoryId
            ? (categoryIdMap.get(a.pairedCategoryId) ?? null)
            : null,
          interestRateBps: a.interestRateBps,
          minimumPaymentMilliunits:
            a.minimumPaymentMilliunits !== null
              ? BigInt(a.minimumPaymentMilliunits)
              : null,
          escrowMilliunits:
            a.escrowMilliunits !== null ? BigInt(a.escrowMilliunits) : null,
          lastReconciledAt: a.lastReconciledAt
            ? new Date(a.lastReconciledAt)
            : null,
        })),
      );
    }

    // 3. Categories
    const validCategories = backup.categories.filter((c) =>
      groupIdMap.has(c.groupId),
    );
    if (validCategories.length > 0) {
      await tx.insert(categories).values(
        validCategories.map((c) => ({
          id: categoryIdMap.get(c.id)!,
          planId: plan.id,
          groupId: groupIdMap.get(c.groupId)!,
          name: c.name,
          note: c.note,
          hidden: c.hidden,
          sortOrder: c.sortOrder,
          isCreditCardPayment: c.isCreditCardPayment,
          linkedAccountId: c.linkedAccountId
            ? (accountIdMap.get(c.linkedAccountId) ?? null)
            : null,
          systemType: c.systemType,
        })),
      );
    }

    if (!validCategories.some((c) => c.systemType === "rta_inflow")) {
      await tx.insert(categories).values({
        id: crypto.randomUUID(),
        planId: plan.id,
        groupId: internalGroupId,
        name: "Inflow: Ready to Assign",
        systemType: "rta_inflow",
        sortOrder: 0,
      });
    }

    // 4. Focused Views
    if (backup.focusedViews.length > 0) {
      await tx.insert(focusedViews).values(
        backup.focusedViews.map((v) => ({
          planId: plan.id,
          name: v.name,
          icon: v.icon,
          sortOrder: v.sortOrder,
          categoryIds: v.categoryIds
            .map((cid) => categoryIdMap.get(cid))
            .filter((cid): cid is string => Boolean(cid)),
        })),
      );
    }

    // 5. Targets
    const validTargets = backup.targets.filter((t) =>
      categoryIdMap.has(t.categoryId),
    );
    if (validTargets.length > 0) {
      await tx.insert(targets).values(
        validTargets.map((t) => ({
          planId: plan.id,
          categoryId: categoryIdMap.get(t.categoryId)!,
          cadence: t.cadence,
          behavior: t.behavior,
          targetAmountMilliunits: BigInt(t.targetAmountMilliunits),
          dayOfWeek: t.dayOfWeek,
          dayOfMonth: t.dayOfMonth,
          isLastDayOfMonth: t.isLastDayOfMonth,
          dueDate: t.dueDate,
          repeatEveryN: t.repeatEveryN,
          repeatUnit: t.repeatUnit,
        })),
      );
    }

    // 6. Budget Months & Category Month Budgets
    if (backup.budgetMonths.length > 0) {
      await tx.insert(budgetMonths).values(
        backup.budgetMonths.map((m) => ({
          planId: plan.id,
          monthKey: m.monthKey,
          note: m.note,
        })),
      );
    }

    const validCmbs = backup.categoryMonthBudgets.filter((c) =>
      categoryIdMap.has(c.categoryId),
    );
    if (validCmbs.length > 0) {
      // Chunk inserts to avoid PG parameter limits on huge multi-year plans
      const CHUNK = 500;
      for (let i = 0; i < validCmbs.length; i += CHUNK) {
        const slice = validCmbs.slice(i, i + CHUNK);
        await tx.insert(categoryMonthBudgets).values(
          slice.map((c) => ({
            planId: plan.id,
            categoryId: categoryIdMap.get(c.categoryId)!,
            monthKey: c.monthKey,
            assignedMilliunits: BigInt(c.assignedMilliunits),
            targetSnoozed: c.targetSnoozed,
          })),
        );
      }
    }

    // 7. Payees & Renaming Rules
    if (backup.payees.length > 0) {
      const CHUNK = 500;
      for (let i = 0; i < backup.payees.length; i += CHUNK) {
        const slice = backup.payees.slice(i, i + CHUNK);
        await tx.insert(payees).values(
          slice.map((p) => ({
            id: payeeIdMap.get(p.id)!,
            planId: plan.id,
            name: p.name,
            isTransferPayee: p.isTransferPayee,
            transferAccountId: p.transferAccountId
              ? (accountIdMap.get(p.transferAccountId) ?? null)
              : null,
            autoCategoryId: p.autoCategoryId
              ? (categoryIdMap.get(p.autoCategoryId) ?? null)
              : null,
            autoCategorizeMode: p.autoCategorizeMode,
            includeInList: p.includeInList,
          })),
        );
      }
    }

    const validRules = backup.payeeRenamingRules.filter((r) =>
      payeeIdMap.has(r.payeeId),
    );
    if (validRules.length > 0) {
      await tx.insert(payeeRenamingRules).values(
        validRules.map((r) => ({
          payeeId: payeeIdMap.get(r.payeeId)!,
          matchType: r.matchType,
          matchValue: r.matchValue,
        })),
      );
    }

    // 8. Transactions & SubTransactions (preserving transfer & matched UUID remaps)
    const validTxs = backup.transactions.filter((t) =>
      accountIdMap.has(t.accountId),
    );
    if (validTxs.length > 0) {
      const CHUNK = 500;
      for (let i = 0; i < validTxs.length; i += CHUNK) {
        const slice = validTxs.slice(i, i + CHUNK);
        await tx.insert(transactions).values(
          slice.map((t) => ({
            id: txIdMap.get(t.id)!,
            planId: plan.id,
            accountId: accountIdMap.get(t.accountId)!,
            date: t.date,
            payeeId: t.payeeId ? (payeeIdMap.get(t.payeeId) ?? null) : null,
            categoryId: t.categoryId
              ? (categoryIdMap.get(t.categoryId) ?? null)
              : null,
            memo: t.memo,
            amountMilliunits: BigInt(t.amountMilliunits),
            cleared: t.cleared,
            approved: t.approved,
            flagColor: t.flagColor,
            isSplit: t.isSplit,
            transferTransactionId: t.transferTransactionId
              ? (txIdMap.get(t.transferTransactionId) ?? null)
              : null,
            transferSubTransactionId: t.transferSubTransactionId
              ? (subTxIdMap.get(t.transferSubTransactionId) ?? null)
              : null,
            importId: t.importId,
            matchedTransactionId: t.matchedTransactionId
              ? (txIdMap.get(t.matchedTransactionId) ?? null)
              : null,
          })),
        );
      }
    }

    const validSubs = backup.subTransactions.filter((s) =>
      txIdMap.has(s.transactionId),
    );
    if (validSubs.length > 0) {
      const CHUNK = 500;
      for (let i = 0; i < validSubs.length; i += CHUNK) {
        const slice = validSubs.slice(i, i + CHUNK);
        await tx.insert(subTransactions).values(
          slice.map((s) => ({
            id: subTxIdMap.get(s.id)!,
            planId: plan.id,
            transactionId: txIdMap.get(s.transactionId)!,
            categoryId: s.categoryId
              ? (categoryIdMap.get(s.categoryId) ?? null)
              : null,
            payeeId: s.payeeId ? (payeeIdMap.get(s.payeeId) ?? null) : null,
            memo: s.memo,
            amountMilliunits: BigInt(s.amountMilliunits),
            transferTransactionId: s.transferTransactionId
              ? (txIdMap.get(s.transferTransactionId) ?? null)
              : null,
          })),
        );
      }
    }

    // 9. Scheduled Transactions & Scheduled SubTransactions
    const validScheds = backup.scheduledTransactions.filter((s) =>
      accountIdMap.has(s.accountId),
    );
    if (validScheds.length > 0) {
      await tx.insert(scheduledTransactions).values(
        validScheds.map((s) => ({
          id: schedIdMap.get(s.id)!,
          planId: plan.id,
          accountId: accountIdMap.get(s.accountId)!,
          nextOccurrenceDate: s.nextOccurrenceDate,
          frequency: s.frequency,
          payeeId: s.payeeId ? (payeeIdMap.get(s.payeeId) ?? null) : null,
          categoryId: s.categoryId
            ? (categoryIdMap.get(s.categoryId) ?? null)
            : null,
          memo: s.memo,
          amountMilliunits: BigInt(s.amountMilliunits),
          flagColor: s.flagColor,
          isSplit: s.isSplit,
        })),
      );
    }

    const validSchedSubs = backup.scheduledSubTransactions.filter((s) =>
      schedIdMap.has(s.scheduledTransactionId),
    );
    if (validSchedSubs.length > 0) {
      await tx.insert(scheduledSubTransactions).values(
        validSchedSubs.map((s) => ({
          planId: plan.id,
          scheduledTransactionId: schedIdMap.get(s.scheduledTransactionId)!,
          categoryId: s.categoryId
            ? (categoryIdMap.get(s.categoryId) ?? null)
            : null,
          payeeId: s.payeeId ? (payeeIdMap.get(s.payeeId) ?? null) : null,
          memo: s.memo,
          amountMilliunits: BigInt(s.amountMilliunits),
        })),
      );
    }

    return toPlanDTO(plan);
  });

  return { plan: createdPlan, summary };
}
