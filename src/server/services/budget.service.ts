import { and, asc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import {
  accounts,
  budgetMonths,
  categories,
  categoryGroups,
  categoryMonthBudgets,
  moneyMoveLogs,
  payees,
  subTransactions,
  targets,
  transactions,
} from "@/db/schema";
import {
  computeBudgetState,
  computeMaxAccessibleMonth,
  type EngineSubTransaction,
  type EngineTransaction,
} from "@/domain/budget-engine";
import { evaluateCategoryTarget } from "@/domain/target-engine";
import { currentMonthKey, dateToMonthKey, parseMonthKey } from "@/domain/formatting";
import type {
  BudgetMonthViewDTO,
  CategoryBudgetRowDTO,
  CategoryGroupBudgetDTO,
  CategoryOptionDTO,
} from "@/lib/types";
import { HttpError } from "@/lib/http";

export async function getBudgetMonthView(
  planId: string,
  monthKey: string,
): Promise<BudgetMonthViewDTO> {
  // Validate YYYY-MM
  parseMonthKey(monthKey);

  const [
    accRows,
    groupRows,
    catRows,
    targetRows,
    assignmentRows,
    txRows,
    subRows,
    monthNoteRows,
  ] = await Promise.all([
    db.select().from(accounts).where(eq(accounts.planId, planId)),
    db
      .select()
      .from(categoryGroups)
      .where(eq(categoryGroups.planId, planId))
      .orderBy(asc(categoryGroups.sortOrder), asc(categoryGroups.name)),
    db
      .select()
      .from(categories)
      .where(eq(categories.planId, planId))
      .orderBy(asc(categories.sortOrder), asc(categories.name)),
    db.select().from(targets).where(eq(targets.planId, planId)),
    db
      .select()
      .from(categoryMonthBudgets)
      .where(eq(categoryMonthBudgets.planId, planId)),
    db.select().from(transactions).where(eq(transactions.planId, planId)),
    db.select().from(subTransactions).where(eq(subTransactions.planId, planId)),
    db
      .select()
      .from(budgetMonths)
      .where(
        and(eq(budgetMonths.planId, planId), eq(budgetMonths.monthKey, monthKey)),
      )
      .limit(1),
  ]);

  const subsByTxId = new Map<string, EngineSubTransaction[]>();
  for (const s of subRows) {
    const arr = subsByTxId.get(s.transactionId) ?? [];
    arr.push({
      id: s.id,
      transactionId: s.transactionId,
      categoryId: s.categoryId,
      amountMilliunits: s.amountMilliunits,
      transferTransactionId: s.transferTransactionId,
    });
    subsByTxId.set(s.transactionId, arr);
  }

  const engineTxs: EngineTransaction[] = txRows.map((t) => ({
    id: t.id,
    accountId: t.accountId,
    date: t.date,
    categoryId: t.categoryId,
    amountMilliunits: t.amountMilliunits,
    cleared: t.cleared,
    isSplit: t.isSplit,
    transferTransactionId: t.transferTransactionId,
    transferSubTransactionId: t.transferSubTransactionId,
    subTransactions: subsByTxId.get(t.id),
  }));

  const engineResult = computeBudgetState({
    accounts: accRows,
    categories: catRows,
    transactions: engineTxs,
    assignments: assignmentRows,
    viewedMonth: monthKey,
  });

  const targetByCatId = new Map(targetRows.map((t) => [t.categoryId, t]));

  // Find latest month with assignments or transactions for maxAccessibleMonth
  let latestActivityMonth = currentMonthKey();
  for (const a of assignmentRows) {
    if (a.assignedMilliunits !== 0n && a.monthKey > latestActivityMonth) {
      latestActivityMonth = a.monthKey;
    }
  }
  for (const t of txRows) {
    const mk = dateToMonthKey(t.date);
    if (mk > latestActivityMonth) latestActivityMonth = mk;
  }

  // Group visible categories into their Category Groups (exclude internal RTA group; hide empty CC Payments group)
  const catsByGroupId = new Map<string, typeof catRows>();
  for (const cat of catRows) {
    if (cat.systemType === "rta_inflow" || cat.hidden) continue;
    const list = catsByGroupId.get(cat.groupId) ?? [];
    list.push(cat);
    catsByGroupId.set(cat.groupId, list);
  }

  const groups: CategoryGroupBudgetDTO[] = [];
  for (const grp of groupRows) {
    if (grp.systemType === "internal" || grp.systemType === "hidden") continue;
    const childCats = catsByGroupId.get(grp.id) ?? [];
    if (grp.systemType === "credit_card_payments" && childCats.length === 0) {
      continue;
    }

    let grpAssigned = 0n;
    let grpActivity = 0n;
    let grpAvailable = 0n;

    const categoryDTOs: CategoryBudgetRowDTO[] = childCats.map((cat) => {
      const comp = engineResult.categoriesById[cat.id] ?? {
        categoryId: cat.id,
        monthKey,
        isCreditCardPayment: cat.isCreditCardPayment,
        linkedAccountId: cat.linkedAccountId,
        carryover: 0n,
        assigned: 0n,
        cashActivity: 0n,
        creditActivity: 0n,
        activity: 0n,
        available: 0n,
        cashOverspent: 0n,
        creditOverspent: 0n,
        targetSnoozed: false,
      };
      const target = targetByCatId.get(cat.id) ?? null;
      const targetEval = evaluateCategoryTarget(comp, target);

      grpAssigned += comp.assigned;
      grpActivity += comp.activity;
      grpAvailable += comp.available;

      return {
        id: cat.id,
        groupId: cat.groupId,
        name: cat.name,
        note: cat.note,
        hidden: cat.hidden,
        sortOrder: cat.sortOrder,
        isCreditCardPayment: cat.isCreditCardPayment,
        linkedAccountId: cat.linkedAccountId,
        carryover: comp.carryover.toString(),
        assigned: comp.assigned.toString(),
        cashActivity: comp.cashActivity.toString(),
        creditActivity: comp.creditActivity.toString(),
        activity: comp.activity.toString(),
        available: comp.available.toString(),
        cashOverspent: comp.cashOverspent.toString(),
        creditOverspent: comp.creditOverspent.toString(),
        target: target
          ? {
              id: target.id,
              categoryId: target.categoryId,
              cadence: target.cadence,
              behavior: target.behavior,
              targetAmountMilliunits: target.targetAmountMilliunits.toString(),
              dayOfMonth: target.dayOfMonth,
              isLastDayOfMonth: target.isLastDayOfMonth,
            }
          : null,
        targetEval: {
          hasTarget: targetEval.hasTarget,
          status: targetEval.status,
          totalToAssign: targetEval.totalToAssign.toString(),
          assignedSoFar: targetEval.assignedSoFar.toString(),
          toGo: targetEval.toGo.toString(),
          underfunded: targetEval.underfunded.toString(),
          progressPct: targetEval.progressPct,
          spentMilliunits: targetEval.spentMilliunits.toString(),
        },
      };
    });

    groups.push({
      id: grp.id,
      name: grp.name,
      isSystem: grp.isSystem,
      systemType: grp.systemType,
      sortOrder: grp.sortOrder,
      collapsed: grp.collapsed,
      assigned: grpAssigned.toString(),
      activity: grpActivity.toString(),
      available: grpAvailable.toString(),
      categories: categoryDTOs,
    });
  }

  return {
    planId,
    monthKey,
    monthNote: monthNoteRows[0]?.note ?? "",
    maxAccessibleMonth: computeMaxAccessibleMonth(
      currentMonthKey(),
      latestActivityMonth,
    ),
    readyToAssign: engineResult.readyToAssign.toString(),
    rtaBreakdown: {
      leftOverFromPreviousMonth:
        engineResult.rtaBreakdown.leftOverFromPreviousMonth.toString(),
      inflowsInCurrentMonth:
        engineResult.rtaBreakdown.inflowsInCurrentMonth.toString(),
      cashOverspendingInPreviousMonth:
        engineResult.rtaBreakdown.cashOverspendingInPreviousMonth.toString(),
      assignedInCurrentMonth:
        engineResult.rtaBreakdown.assignedInCurrentMonth.toString(),
      assignedInFuture: engineResult.rtaBreakdown.assignedInFuture.toString(),
      totalReadyToAssign:
        engineResult.rtaBreakdown.totalReadyToAssign.toString(),
    },
    monthSummary: {
      leftOverFromLastMonth:
        engineResult.monthSummary.leftOverFromLastMonth.toString(),
      assignedInMonth: engineResult.monthSummary.assignedInMonth.toString(),
      activityInMonth: engineResult.monthSummary.activityInMonth.toString(),
      availableInMonth: engineResult.monthSummary.availableInMonth.toString(),
    },
    groups,
    futureAssignedByMonth: engineResult.futureAssignedByMonth.map((f) => ({
      monthKey: f.monthKey,
      assigned: f.assigned.toString(),
    })),
  };
}

export async function setCategoryAssigned(
  planId: string,
  categoryId: string,
  monthKey: string,
  assignedMilliunits: bigint,
): Promise<void> {
  parseMonthKey(monthKey);

  await db.transaction(async (tx) => {
    const [cat] = await tx
      .select({ id: categories.id })
      .from(categories)
      .where(and(eq(categories.id, categoryId), eq(categories.planId, planId)))
      .limit(1);

    if (!cat) throw new HttpError(404, "Category not found");

    const [existing] = await tx
      .select()
      .from(categoryMonthBudgets)
      .where(
        and(
          eq(categoryMonthBudgets.planId, planId),
          eq(categoryMonthBudgets.categoryId, categoryId),
          eq(categoryMonthBudgets.monthKey, monthKey),
        ),
      )
      .limit(1);

    const prevAssigned = existing?.assignedMilliunits ?? 0n;
    const delta = assignedMilliunits - prevAssigned;

    if (existing) {
      await tx
        .update(categoryMonthBudgets)
        .set({ assignedMilliunits })
        .where(eq(categoryMonthBudgets.id, existing.id));
    } else {
      await tx.insert(categoryMonthBudgets).values({
        planId,
        categoryId,
        monthKey,
        assignedMilliunits,
      });
    }

    if (delta !== 0n) {
      await tx.insert(moneyMoveLogs).values({
        planId,
        monthKey,
        moveType: delta > 0n ? "assigned" : "removed",
        sourceCategoryId: delta > 0n ? null : categoryId,
        targetCategoryId: delta > 0n ? categoryId : null,
        amountMilliunits: delta > 0n ? delta : -delta,
      });
    }
  });
}

export async function moveMoney(
  planId: string,
  monthKey: string,
  params: {
    sourceCategoryId: string | null; // null = Ready to Assign
    targetCategoryId: string | null; // null = Ready to Assign
    amountMilliunits: bigint;
  },
): Promise<void> {
  parseMonthKey(monthKey);
  if (params.amountMilliunits <= 0n) {
    throw new HttpError(400, "Move amount must be positive");
  }
  if (params.sourceCategoryId === params.targetCategoryId) {
    throw new HttpError(400, "Source and target must be different");
  }

  await db.transaction(async (tx) => {
    const adjustCategory = async (catId: string, delta: bigint) => {
      const [cat] = await tx
        .select({ id: categories.id })
        .from(categories)
        .where(and(eq(categories.id, catId), eq(categories.planId, planId)))
        .limit(1);
      if (!cat) throw new HttpError(404, "Category not found");

      const [existing] = await tx
        .select()
        .from(categoryMonthBudgets)
        .where(
          and(
            eq(categoryMonthBudgets.planId, planId),
            eq(categoryMonthBudgets.categoryId, catId),
            eq(categoryMonthBudgets.monthKey, monthKey),
          ),
        )
        .limit(1);

      if (existing) {
        await tx
          .update(categoryMonthBudgets)
          .set({ assignedMilliunits: existing.assignedMilliunits + delta })
          .where(eq(categoryMonthBudgets.id, existing.id));
      } else {
        await tx.insert(categoryMonthBudgets).values({
          planId,
          categoryId: catId,
          monthKey,
          assignedMilliunits: delta,
        });
      }
    };

    if (params.sourceCategoryId) {
      await adjustCategory(params.sourceCategoryId, -params.amountMilliunits);
    }
    if (params.targetCategoryId) {
      await adjustCategory(params.targetCategoryId, params.amountMilliunits);
    }

    await tx.insert(moneyMoveLogs).values({
      planId,
      monthKey,
      moveType:
        params.sourceCategoryId && params.targetCategoryId
          ? "moved"
          : params.targetCategoryId
            ? "assigned"
            : "removed",
      sourceCategoryId: params.sourceCategoryId,
      targetCategoryId: params.targetCategoryId,
      amountMilliunits: params.amountMilliunits,
    });
  });
}

export async function createCategoryGroup(planId: string, name: string) {
  const existing = await db
    .select({ id: categoryGroups.id })
    .from(categoryGroups)
    .where(eq(categoryGroups.planId, planId));

  const [created] = await db
    .insert(categoryGroups)
    .values({
      planId,
      name: name.trim(),
      isSystem: false,
      sortOrder: (existing.length + 1) * 10,
    })
    .returning();

  return created;
}

export async function updateCategoryGroup(
  planId: string,
  groupId: string,
  input: { name?: string; collapsed?: boolean },
) {
  const [grp] = await db
    .select()
    .from(categoryGroups)
    .where(
      and(eq(categoryGroups.id, groupId), eq(categoryGroups.planId, planId)),
    )
    .limit(1);
  if (!grp) throw new HttpError(404, "Category group not found");
  if (grp.isSystem && input.name !== undefined) {
    throw new HttpError(400, "Cannot rename a system category group");
  }

  const [updated] = await db
    .update(categoryGroups)
    .set({
      ...(input.name !== undefined ? { name: input.name.trim() } : {}),
      ...(input.collapsed !== undefined ? { collapsed: input.collapsed } : {}),
    })
    .where(eq(categoryGroups.id, groupId))
    .returning();
  return updated;
}

export async function setAllGroupsCollapsed(planId: string, collapsed: boolean) {
  await db
    .update(categoryGroups)
    .set({ collapsed })
    .where(eq(categoryGroups.planId, planId));
}

export async function deleteCategoryGroup(
  planId: string,
  groupId: string,
  reassignCategoryId?: string | null,
) {
  await db.transaction(async (tx) => {
    const [grp] = await tx
      .select()
      .from(categoryGroups)
      .where(
        and(eq(categoryGroups.id, groupId), eq(categoryGroups.planId, planId)),
      )
      .limit(1);
    if (!grp) throw new HttpError(404, "Category group not found");
    if (grp.isSystem) {
      throw new HttpError(400, "Cannot delete a system category group");
    }

    const childCats = await tx
      .select({ id: categories.id })
      .from(categories)
      .where(eq(categories.groupId, groupId));
    const childIds = childCats.map((c) => c.id);

    if (childIds.length > 0 && reassignCategoryId) {
      await tx
        .update(transactions)
        .set({ categoryId: reassignCategoryId })
        .where(inArray(transactions.categoryId, childIds));
      await tx
        .update(subTransactions)
        .set({ categoryId: reassignCategoryId })
        .where(inArray(subTransactions.categoryId, childIds));
    }

    await tx.delete(categoryGroups).where(eq(categoryGroups.id, groupId));
  });
}

export async function createCategory(
  planId: string,
  groupId: string,
  name: string,
) {
  const [grp] = await db
    .select()
    .from(categoryGroups)
    .where(
      and(eq(categoryGroups.id, groupId), eq(categoryGroups.planId, planId)),
    )
    .limit(1);
  if (!grp || grp.isSystem) {
    throw new HttpError(400, "Invalid category group");
  }

  const existing = await db
    .select({ id: categories.id })
    .from(categories)
    .where(eq(categories.groupId, groupId));

  const [created] = await db
    .insert(categories)
    .values({
      planId,
      groupId,
      name: name.trim(),
      sortOrder: (existing.length + 1) * 10,
    })
    .returning();
  return created;
}

export async function updateCategory(
  planId: string,
  categoryId: string,
  input: { name?: string; note?: string; hidden?: boolean; groupId?: string },
) {
  const [cat] = await db
    .select()
    .from(categories)
    .where(and(eq(categories.id, categoryId), eq(categories.planId, planId)))
    .limit(1);
  if (!cat) throw new HttpError(404, "Category not found");

  const [updated] = await db
    .update(categories)
    .set({
      ...(input.name !== undefined ? { name: input.name.trim() } : {}),
      ...(input.note !== undefined ? { note: input.note } : {}),
      ...(input.hidden !== undefined ? { hidden: input.hidden } : {}),
      ...(input.groupId !== undefined ? { groupId: input.groupId } : {}),
    })
    .where(eq(categories.id, categoryId))
    .returning();
  return updated;
}

export async function deleteCategory(
  planId: string,
  categoryId: string,
  reassignCategoryId?: string | null,
) {
  await db.transaction(async (tx) => {
    const [cat] = await tx
      .select()
      .from(categories)
      .where(and(eq(categories.id, categoryId), eq(categories.planId, planId)))
      .limit(1);
    if (!cat) throw new HttpError(404, "Category not found");
    if (cat.isCreditCardPayment || cat.systemType) {
      throw new HttpError(400, "Cannot delete a system category");
    }

    const usedTx = await tx
      .select({ id: transactions.id })
      .from(transactions)
      .where(eq(transactions.categoryId, categoryId))
      .limit(1);
    const usedSub = await tx
      .select({ id: subTransactions.id })
      .from(subTransactions)
      .where(eq(subTransactions.categoryId, categoryId))
      .limit(1);

    if ((usedTx.length > 0 || usedSub.length > 0) && !reassignCategoryId) {
      throw new HttpError(
        409,
        "Category has existing transactions; choose a category to reassign them to.",
        "REASSIGN_REQUIRED",
      );
    }

    if (reassignCategoryId) {
      await tx
        .update(transactions)
        .set({ categoryId: reassignCategoryId })
        .where(eq(transactions.categoryId, categoryId));
      await tx
        .update(subTransactions)
        .set({ categoryId: reassignCategoryId })
        .where(eq(subTransactions.categoryId, categoryId));
    }

    await tx.delete(categories).where(eq(categories.id, categoryId));
  });
}

export async function reorderBudgetStructure(
  planId: string,
  input: {
    groupOrder?: string[];
    categoryMoves?: Array<{ categoryId: string; groupId: string; sortOrder: number }>;
  },
) {
  await db.transaction(async (tx) => {
    if (input.groupOrder) {
      for (let idx = 0; idx < input.groupOrder.length; idx++) {
        const gid = input.groupOrder[idx]!;
        await tx
          .update(categoryGroups)
          .set({ sortOrder: (idx + 1) * 10 })
          .where(
            and(
              eq(categoryGroups.id, gid),
              eq(categoryGroups.planId, planId),
              eq(categoryGroups.isSystem, false),
            ),
          );
      }
    }
    if (input.categoryMoves) {
      for (const m of input.categoryMoves) {
        await tx
          .update(categories)
          .set({ groupId: m.groupId, sortOrder: m.sortOrder })
          .where(
            and(
              eq(categories.id, m.categoryId),
              eq(categories.planId, planId),
              eq(categories.isCreditCardPayment, false),
            ),
          );
      }
    }
  });
}

export async function upsertMonthlyTarget(
  planId: string,
  categoryId: string,
  input: {
    behavior: "set_aside" | "refill";
    targetAmountMilliunits: bigint;
    dayOfMonth: number | null;
    isLastDayOfMonth: boolean;
  },
) {
  if (input.targetAmountMilliunits <= 0n) {
    throw new HttpError(400, "Target amount must be greater than zero");
  }

  const [cat] = await db
    .select({ id: categories.id })
    .from(categories)
    .where(and(eq(categories.id, categoryId), eq(categories.planId, planId)))
    .limit(1);
  if (!cat) throw new HttpError(404, "Category not found");

  const [existing] = await db
    .select()
    .from(targets)
    .where(eq(targets.categoryId, categoryId))
    .limit(1);

  if (existing) {
    const [updated] = await db
      .update(targets)
      .set({
        cadence: "monthly",
        behavior: input.behavior,
        targetAmountMilliunits: input.targetAmountMilliunits,
        dayOfMonth: input.isLastDayOfMonth ? null : input.dayOfMonth,
        isLastDayOfMonth: input.isLastDayOfMonth,
        updatedAt: new Date(),
      })
      .where(eq(targets.id, existing.id))
      .returning();
    return updated;
  }

  const [created] = await db
    .insert(targets)
    .values({
      planId,
      categoryId,
      cadence: "monthly",
      behavior: input.behavior,
      targetAmountMilliunits: input.targetAmountMilliunits,
      dayOfMonth: input.isLastDayOfMonth ? null : input.dayOfMonth,
      isLastDayOfMonth: input.isLastDayOfMonth,
    })
    .returning();
  return created;
}

export async function deleteTarget(planId: string, categoryId: string) {
  await db
    .delete(targets)
    .where(and(eq(targets.planId, planId), eq(targets.categoryId, categoryId)));
}

export async function getCategoryActivityTransactions(
  planId: string,
  monthKey: string,
  opts: { categoryId?: string; groupId?: string },
) {
  parseMonthKey(monthKey);
  const startDate = `${monthKey}-01`;
  const endDate = `${monthKey}-31`;

  let targetCategoryIds: string[] = [];
  if (opts.categoryId) {
    targetCategoryIds = [opts.categoryId];
  } else if (opts.groupId) {
    const cats = await db
      .select({ id: categories.id })
      .from(categories)
      .where(
        and(eq(categories.planId, planId), eq(categories.groupId, opts.groupId)),
      );
    targetCategoryIds = cats.map((c) => c.id);
  }
  if (targetCategoryIds.length === 0) return [];

  const targetSet = new Set(targetCategoryIds);

  const [accRows, payeeRows, txRows, subRows] = await Promise.all([
    db.select().from(accounts).where(eq(accounts.planId, planId)),
    db.select().from(payees).where(eq(payees.planId, planId)),
    db.select().from(transactions).where(eq(transactions.planId, planId)),
    db.select().from(subTransactions).where(eq(subTransactions.planId, planId)),
  ]);

  const accById = new Map(accRows.map((a) => [a.id, a]));
  const payeeById = new Map(payeeRows.map((p) => [p.id, p]));
  const subsByTx = new Map<string, typeof subRows>();
  for (const s of subRows) {
    const arr = subsByTx.get(s.transactionId) ?? [];
    arr.push(s);
    subsByTx.set(s.transactionId, arr);
  }

  const results: Array<{
    id: string;
    accountId: string;
    accountName: string;
    date: string;
    payeeName: string;
    memo: string;
    amountMilliunits: string;
  }> = [];

  for (const tx of txRows) {
    if (tx.date < startDate || tx.date > endDate) continue;
    const acc = accById.get(tx.accountId);
    if (!acc || (acc.accountGroup !== "cash" && acc.accountGroup !== "credit")) {
      continue;
    }

    if (tx.isSplit) {
      const subs = subsByTx.get(tx.id) ?? [];
      for (const s of subs) {
        if (s.categoryId && targetSet.has(s.categoryId)) {
          results.push({
            id: `${tx.id}:${s.id}`,
            accountId: acc.id,
            accountName: acc.name,
            date: tx.date,
            payeeName:
              (s.payeeId ? payeeById.get(s.payeeId)?.name : undefined) ??
              (tx.payeeId ? payeeById.get(tx.payeeId)?.name : undefined) ??
              "",
            memo: s.memo || tx.memo,
            amountMilliunits: s.amountMilliunits.toString(),
          });
        }
      }
    } else if (tx.categoryId && targetSet.has(tx.categoryId)) {
      results.push({
        id: tx.id,
        accountId: acc.id,
        accountName: acc.name,
        date: tx.date,
        payeeName: (tx.payeeId ? payeeById.get(tx.payeeId)?.name : undefined) ?? "",
        memo: tx.memo,
        amountMilliunits: tx.amountMilliunits.toString(),
      });
    }
  }

  results.sort((a, b) => b.date.localeCompare(a.date));
  return results;
}

export async function listCategoryOptions(
  planId: string,
): Promise<CategoryOptionDTO[]> {
  const [groups, cats] = await Promise.all([
    db
      .select()
      .from(categoryGroups)
      .where(eq(categoryGroups.planId, planId))
      .orderBy(asc(categoryGroups.sortOrder), asc(categoryGroups.name)),
    db
      .select()
      .from(categories)
      .where(eq(categories.planId, planId))
      .orderBy(asc(categories.sortOrder), asc(categories.name)),
  ]);

  const groupMap = new Map(groups.map((g) => [g.id, g]));
  return cats
    .filter((c) => !c.hidden)
    .map((c) => ({
      id: c.id,
      groupId: c.groupId,
      groupName: groupMap.get(c.groupId)?.name ?? "",
      name: c.name,
      isRta: c.systemType === "rta_inflow",
      isCreditCardPayment: c.isCreditCardPayment,
      hidden: c.hidden,
    }));
}
