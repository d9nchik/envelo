import { and, asc, eq, inArray, lte } from "drizzle-orm";
import { db } from "@/db";
import {
  accounts,
  categories,
  categoryGroups,
  payees,
  scheduledSubTransactions,
  scheduledTransactions,
  subTransactions,
  transactions,
} from "@/db/schema";
import {
  advanceScheduledDate,
  type ScheduledFrequency,
} from "@/domain/scheduled-dates";
import { formatCategoryLabel, todayIsoDate } from "@/domain/formatting";
import type {
  FlagColor,
  ScheduledTransactionDTO,
  SubTransactionDTO,
} from "@/lib/types";
import { HttpError } from "@/lib/http";

export async function listScheduledTransactions(
  planId: string,
  accountId?: string,
): Promise<ScheduledTransactionDTO[]> {
  const schedRows = await (accountId
    ? db
        .select()
        .from(scheduledTransactions)
        .where(
          and(
            eq(scheduledTransactions.planId, planId),
            eq(scheduledTransactions.accountId, accountId),
          ),
        )
        .orderBy(asc(scheduledTransactions.nextOccurrenceDate))
    : db
        .select()
        .from(scheduledTransactions)
        .where(eq(scheduledTransactions.planId, planId))
        .orderBy(asc(scheduledTransactions.nextOccurrenceDate)));

  if (schedRows.length === 0) {
    return [];
  }

  const splitSchedIds = schedRows.filter((s) => s.isSplit).map((s) => s.id);
  const [accRows, groupRows, catRows, payeeRows, schedSubRows] =
    await Promise.all([
      db
        .select({ id: accounts.id, name: accounts.name })
        .from(accounts)
        .where(eq(accounts.planId, planId)),
      db
        .select({ id: categoryGroups.id, name: categoryGroups.name })
        .from(categoryGroups)
        .where(eq(categoryGroups.planId, planId)),
      db
        .select({
          id: categories.id,
          groupId: categories.groupId,
          name: categories.name,
          systemType: categories.systemType,
        })
        .from(categories)
        .where(eq(categories.planId, planId)),
      db
        .select({ id: payees.id, name: payees.name })
        .from(payees)
        .where(eq(payees.planId, planId)),
      splitSchedIds.length > 0
        ? db
            .select()
            .from(scheduledSubTransactions)
            .where(
              and(
                eq(scheduledSubTransactions.planId, planId),
                inArray(
                  scheduledSubTransactions.scheduledTransactionId,
                  splitSchedIds,
                ),
              ),
            )
        : Promise.resolve([]),
    ]);

  const accMap = new Map(accRows.map((a) => [a.id, a]));
  const groupNameMap = new Map(groupRows.map((g) => [g.id, g.name]));
  const catMap = new Map(catRows.map((c) => [c.id, c]));
  const getCatDisplayName = (catId: string | null): string | null => {
    if (!catId) return null;
    const c = catMap.get(catId);
    if (!c) return null;
    return formatCategoryLabel(
      groupNameMap.get(c.groupId),
      c.name,
      c.systemType === "rta_inflow",
    );
  };
  const payeeMap = new Map(payeeRows.map((p) => [p.id, p]));
  const subsBySched = new Map<string, SubTransactionDTO[]>();
  for (const sub of schedSubRows) {
    const arr = subsBySched.get(sub.scheduledTransactionId) ?? [];
    arr.push({
      id: sub.id,
      categoryId: sub.categoryId,
      categoryName: getCatDisplayName(sub.categoryId),
      payeeId: sub.payeeId,
      payeeName: sub.payeeId ? (payeeMap.get(sub.payeeId)?.name ?? null) : null,
      memo: sub.memo,
      amountMilliunits: sub.amountMilliunits.toString(),
      transferTransactionId: null,
    });
    subsBySched.set(sub.scheduledTransactionId, arr);
  }

  return schedRows.map((s) => {
    const subs = subsBySched.get(s.id) ?? [];
    return {
      id: s.id,
      accountId: s.accountId,
      accountName: accMap.get(s.accountId)?.name ?? "",
      nextOccurrenceDate: s.nextOccurrenceDate,
      frequency: s.frequency,
      payeeId: s.payeeId,
      payeeName: s.payeeId ? (payeeMap.get(s.payeeId)?.name ?? null) : null,
      categoryId: s.categoryId,
      categoryName: s.isSplit
        ? "Split (Multiple Categories)"
        : getCatDisplayName(s.categoryId),
      memo: s.memo,
      amountMilliunits: s.amountMilliunits.toString(),
      flagColor: s.flagColor,
      isSplit: s.isSplit,
      subTransactions: subs,
    };
  });
}

export interface SaveScheduledSubInput {
  categoryId?: string | null;
  payeeId?: string | null;
  memo?: string;
  amountMilliunits: bigint;
}

export interface SaveScheduledInput {
  accountId: string;
  nextOccurrenceDate: string;
  frequency: ScheduledFrequency;
  payeeId?: string | null;
  payeeName?: string | null;
  categoryId?: string | null;
  memo?: string;
  amountMilliunits: bigint;
  flagColor?: FlagColor | null;
  isSplit?: boolean;
  subTransactions?: SaveScheduledSubInput[];
}

export async function createScheduledTransaction(
  planId: string,
  input: SaveScheduledInput,
): Promise<{ id: string }> {
  return db.transaction(async (tx) => {
    const [acc] = await tx
      .select({ id: accounts.id })
      .from(accounts)
      .where(and(eq(accounts.id, input.accountId), eq(accounts.planId, planId)))
      .limit(1);
    if (!acc) throw new HttpError(404, "Account not found");

    const isSplit = Boolean(
      input.isSplit && input.subTransactions && input.subTransactions.length > 0,
    );
    if (isSplit) {
      const sum = input.subTransactions!.reduce(
        (accSum, s) => accSum + s.amountMilliunits,
        0n,
      );
      if (sum !== input.amountMilliunits) {
        throw new HttpError(
          400,
          "Split sub-transactions must sum to the scheduled transaction amount",
          "SPLIT_SUM_MISMATCH",
        );
      }
    }

    let resolvedPayeeId = input.payeeId ?? null;
    if (!resolvedPayeeId && input.payeeName?.trim()) {
      const name = input.payeeName.trim();
      const [existing] = await tx
        .select({ id: payees.id })
        .from(payees)
        .where(and(eq(payees.planId, planId), eq(payees.name, name)))
        .limit(1);
      if (existing) {
        resolvedPayeeId = existing.id;
      } else {
        const [createdPayee] = await tx
          .insert(payees)
          .values({
            planId,
            name,
            isTransferPayee: false,
            includeInList: true,
          })
          .returning({ id: payees.id });
        resolvedPayeeId = createdPayee?.id ?? null;
      }
    }

    const [created] = await tx
      .insert(scheduledTransactions)
      .values({
        planId,
        accountId: input.accountId,
        nextOccurrenceDate: input.nextOccurrenceDate,
        frequency: input.frequency,
        payeeId: resolvedPayeeId,
        categoryId: isSplit ? null : (input.categoryId ?? null),
        memo: input.memo ?? "",
        amountMilliunits: input.amountMilliunits,
        flagColor: input.flagColor ?? null,
        isSplit,
      })
      .returning({ id: scheduledTransactions.id });

    if (isSplit && input.subTransactions && created) {
      await tx.insert(scheduledSubTransactions).values(
        input.subTransactions.map((s) => ({
          planId,
          scheduledTransactionId: created.id,
          categoryId: s.categoryId ?? null,
          payeeId: s.payeeId ?? null,
          memo: s.memo ?? "",
          amountMilliunits: s.amountMilliunits,
        })),
      );
    }

    return { id: created!.id };
  });
}

export async function updateScheduledTransaction(
  planId: string,
  scheduledId: string,
  input: Partial<SaveScheduledInput>,
): Promise<void> {
  await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(scheduledTransactions)
      .where(
        and(
          eq(scheduledTransactions.id, scheduledId),
          eq(scheduledTransactions.planId, planId),
        ),
      )
      .limit(1);
    if (!existing) throw new HttpError(404, "Scheduled transaction not found");

    let resolvedPayeeId = input.payeeId;
    if (resolvedPayeeId === undefined && input.payeeName !== undefined) {
      const name = input.payeeName?.trim() ?? "";
      if (!name) {
        resolvedPayeeId = null;
      } else {
        const [found] = await tx
          .select({ id: payees.id })
          .from(payees)
          .where(and(eq(payees.planId, planId), eq(payees.name, name)))
          .limit(1);
        if (found) {
          resolvedPayeeId = found.id;
        } else {
          const [createdPayee] = await tx
            .insert(payees)
            .values({
              planId,
              name,
              isTransferPayee: false,
              includeInList: true,
            })
            .returning({ id: payees.id });
          resolvedPayeeId = createdPayee?.id ?? null;
        }
      }
    }

    const nextIsSplit =
      input.isSplit !== undefined
        ? Boolean(
            input.isSplit &&
              input.subTransactions &&
              input.subTransactions.length > 0,
          )
        : existing.isSplit;

    const targetAmt = input.amountMilliunits ?? existing.amountMilliunits;
    if (input.isSplit !== undefined && nextIsSplit && input.subTransactions) {
      const sum = input.subTransactions.reduce(
        (accSum, s) => accSum + s.amountMilliunits,
        0n,
      );
      if (sum !== targetAmt) {
        throw new HttpError(
          400,
          "Split sub-transactions must sum to the scheduled transaction amount",
          "SPLIT_SUM_MISMATCH",
        );
      }
    }

    await tx
      .update(scheduledTransactions)
      .set({
        ...(input.accountId !== undefined ? { accountId: input.accountId } : {}),
        ...(input.nextOccurrenceDate !== undefined
          ? { nextOccurrenceDate: input.nextOccurrenceDate }
          : {}),
        ...(input.frequency !== undefined ? { frequency: input.frequency } : {}),
        ...(resolvedPayeeId !== undefined ? { payeeId: resolvedPayeeId } : {}),
        ...(nextIsSplit
          ? { categoryId: null }
          : input.categoryId !== undefined
            ? { categoryId: input.categoryId }
            : {}),
        ...(input.memo !== undefined ? { memo: input.memo } : {}),
        ...(input.amountMilliunits !== undefined
          ? { amountMilliunits: input.amountMilliunits }
          : {}),
        ...(input.flagColor !== undefined ? { flagColor: input.flagColor } : {}),
        ...(input.isSplit !== undefined ? { isSplit: nextIsSplit } : {}),
      })
      .where(eq(scheduledTransactions.id, scheduledId));

    if (input.isSplit !== undefined) {
      await tx
        .delete(scheduledSubTransactions)
        .where(eq(scheduledSubTransactions.scheduledTransactionId, scheduledId));
      if (nextIsSplit && input.subTransactions && input.subTransactions.length > 0) {
        await tx.insert(scheduledSubTransactions).values(
          input.subTransactions.map((s) => ({
            planId,
            scheduledTransactionId: scheduledId,
            categoryId: s.categoryId ?? null,
            payeeId: s.payeeId ?? null,
            memo: s.memo ?? "",
            amountMilliunits: s.amountMilliunits,
          })),
        );
      }
    }
  });
}

export async function deleteScheduledTransaction(
  planId: string,
  scheduledId: string,
): Promise<void> {
  await db
    .delete(scheduledTransactions)
    .where(
      and(
        eq(scheduledTransactions.id, scheduledId),
        eq(scheduledTransactions.planId, planId),
      ),
    );
}

/**
 * Skips the current occurrence of a scheduled transaction (FR-103):
 * advances `next_occurrence_date` without creating a register transaction,
 * or deletes the scheduled row if `frequency === 'never'`.
 */
export async function skipScheduledOccurrence(
  planId: string,
  scheduledId: string,
): Promise<{ nextDate: string | null }> {
  return db.transaction(async (tx) => {
    const [sched] = await tx
      .select()
      .from(scheduledTransactions)
      .where(
        and(
          eq(scheduledTransactions.id, scheduledId),
          eq(scheduledTransactions.planId, planId),
        ),
      )
      .limit(1);
    if (!sched) throw new HttpError(404, "Scheduled transaction not found");

    const nextDate = advanceScheduledDate(
      sched.nextOccurrenceDate,
      sched.frequency,
    );

    if (nextDate) {
      await tx
        .update(scheduledTransactions)
        .set({ nextOccurrenceDate: nextDate })
        .where(eq(scheduledTransactions.id, sched.id));
    } else {
      await tx
        .delete(scheduledTransactions)
        .where(eq(scheduledTransactions.id, sched.id));
    }

    return { nextDate };
  });
}

/**
 * Posts a scheduled transaction immediately (FR-063 / Flow 5 / FR-103 splits):
 * creates a posted register transaction (cloning any split sub-transactions)
 * with `approved = false` (`Needs Approval`) and `cleared = 'uncleared'`,
 * and advances `next_occurrence_date` (or deletes if `never`).
 */
export async function enterScheduledNow(
  planId: string,
  scheduledId: string,
): Promise<{ transactionId: string; nextDate: string | null }> {
  return db.transaction(async (tx) => {
    const [sched] = await tx
      .select()
      .from(scheduledTransactions)
      .where(
        and(
          eq(scheduledTransactions.id, scheduledId),
          eq(scheduledTransactions.planId, planId),
        ),
      )
      .limit(1);
    if (!sched) throw new HttpError(404, "Scheduled transaction not found");

    const schedSubs = sched.isSplit
      ? await tx
          .select()
          .from(scheduledSubTransactions)
          .where(eq(scheduledSubTransactions.scheduledTransactionId, sched.id))
      : [];

    const hasSplits = sched.isSplit && schedSubs.length > 0;

    const [posted] = await tx
      .insert(transactions)
      .values({
        planId,
        accountId: sched.accountId,
        date: sched.nextOccurrenceDate,
        payeeId: sched.payeeId,
        categoryId: hasSplits ? null : sched.categoryId,
        memo: sched.memo,
        amountMilliunits: sched.amountMilliunits,
        cleared: "uncleared",
        approved: false, // Needs Approval per Flow 5
        flagColor: sched.flagColor,
        isSplit: hasSplits,
      })
      .returning({ id: transactions.id });

    if (hasSplits && posted) {
      await tx.insert(subTransactions).values(
        schedSubs.map((s) => ({
          planId,
          transactionId: posted.id,
          categoryId: s.categoryId,
          payeeId: s.payeeId,
          memo: s.memo,
          amountMilliunits: s.amountMilliunits,
        })),
      );
    }

    const nextDate = advanceScheduledDate(
      sched.nextOccurrenceDate,
      sched.frequency,
    );

    if (nextDate) {
      await tx
        .update(scheduledTransactions)
        .set({ nextOccurrenceDate: nextDate })
        .where(eq(scheduledTransactions.id, sched.id));
    } else {
      await tx
        .delete(scheduledTransactions)
        .where(eq(scheduledTransactions.id, sched.id));
    }

    return { transactionId: posted!.id, nextDate };
  });
}

/**
 * Bulk-creates repeating scheduled transactions from existing register transactions (FR-103).
 */
export async function makeTransactionsRepeating(
  planId: string,
  transactionIds: string[],
  frequency: ScheduledFrequency,
): Promise<{ createdCount: number; createdIds: string[] }> {
  if (transactionIds.length === 0) return { createdCount: 0, createdIds: [] };
  const rows = await db
    .select()
    .from(transactions)
    .where(and(eq(transactions.planId, planId), inArray(transactions.id, transactionIds)));

  const subRows = await db
    .select()
    .from(subTransactions)
    .where(
      and(
        eq(subTransactions.planId, planId),
        inArray(subTransactions.transactionId, transactionIds),
      ),
    );
  const subsByTx = new Map<string, typeof subRows>();
  for (const s of subRows) {
    const arr = subsByTx.get(s.transactionId) ?? [];
    arr.push(s);
    subsByTx.set(s.transactionId, arr);
  }

  const createdIds: string[] = [];
  for (const row of rows) {
    const nextDate =
      advanceScheduledDate(row.date, frequency) ?? row.date;
    const subs = row.isSplit ? (subsByTx.get(row.id) ?? []) : [];
    const created = await createScheduledTransaction(planId, {
      accountId: row.accountId,
      nextOccurrenceDate: nextDate,
      frequency,
      payeeId: row.payeeId,
      categoryId: row.isSplit ? null : row.categoryId,
      memo: row.memo,
      amountMilliunits: row.amountMilliunits,
      flagColor: row.flagColor,
      isSplit: row.isSplit && subs.length > 0,
      subTransactions: subs.map((s) => ({
        categoryId: s.categoryId,
        payeeId: s.payeeId,
        memo: s.memo,
        amountMilliunits: s.amountMilliunits,
      })),
    });
    createdIds.push(created.id);
  }
  return { createdCount: createdIds.length, createdIds };
}

/**
 * Auto-posts any scheduled transactions whose `nextOccurrenceDate <= today`.
 */
export async function postDueScheduledTransactions(
  planId: string,
): Promise<number> {
  const today = todayIsoDate();
  let postedCount = 0;

  const dueRows = await db
    .select({ id: scheduledTransactions.id })
    .from(scheduledTransactions)
    .where(
      and(
        eq(scheduledTransactions.planId, planId),
        lte(scheduledTransactions.nextOccurrenceDate, today),
      ),
    );

  for (const row of dueRows) {
    for (let i = 0; i < 12; i++) {
      const [cur] = await db
        .select({
          id: scheduledTransactions.id,
          nextOccurrenceDate: scheduledTransactions.nextOccurrenceDate,
        })
        .from(scheduledTransactions)
        .where(eq(scheduledTransactions.id, row.id))
        .limit(1);
      if (!cur || cur.nextOccurrenceDate > today) break;
      await enterScheduledNow(planId, cur.id);
      postedCount++;
    }
  }

  return postedCount;
}
