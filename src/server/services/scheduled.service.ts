import { and, asc, eq, lte } from "drizzle-orm";
import { db } from "@/db";
import {
  accounts,
  categories,
  payees,
  scheduledTransactions,
  transactions,
} from "@/db/schema";
import {
  advanceScheduledDate,
  type ScheduledFrequency,
} from "@/domain/scheduled-dates";
import { todayIsoDate } from "@/domain/formatting";
import type { FlagColor, ScheduledTransactionDTO } from "@/lib/types";
import { HttpError } from "@/lib/http";

export async function listScheduledTransactions(
  planId: string,
  accountId?: string,
): Promise<ScheduledTransactionDTO[]> {
  const [accRows, catRows, payeeRows, schedRows] = await Promise.all([
    db.select().from(accounts).where(eq(accounts.planId, planId)),
    db.select().from(categories).where(eq(categories.planId, planId)),
    db.select().from(payees).where(eq(payees.planId, planId)),
    accountId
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
          .orderBy(asc(scheduledTransactions.nextOccurrenceDate)),
  ]);

  const accMap = new Map(accRows.map((a) => [a.id, a]));
  const catMap = new Map(catRows.map((c) => [c.id, c]));
  const payeeMap = new Map(payeeRows.map((p) => [p.id, p]));

  return schedRows.map((s) => ({
    id: s.id,
    accountId: s.accountId,
    accountName: accMap.get(s.accountId)?.name ?? "",
    nextOccurrenceDate: s.nextOccurrenceDate,
    frequency: s.frequency,
    payeeId: s.payeeId,
    payeeName: s.payeeId ? (payeeMap.get(s.payeeId)?.name ?? null) : null,
    categoryId: s.categoryId,
    categoryName: s.categoryId ? (catMap.get(s.categoryId)?.name ?? null) : null,
    memo: s.memo,
    amountMilliunits: s.amountMilliunits.toString(),
    flagColor: s.flagColor,
  }));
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
        categoryId: input.categoryId ?? null,
        memo: input.memo ?? "",
        amountMilliunits: input.amountMilliunits,
        flagColor: input.flagColor ?? null,
      })
      .returning({ id: scheduledTransactions.id });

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

    await tx
      .update(scheduledTransactions)
      .set({
        ...(input.accountId !== undefined ? { accountId: input.accountId } : {}),
        ...(input.nextOccurrenceDate !== undefined
          ? { nextOccurrenceDate: input.nextOccurrenceDate }
          : {}),
        ...(input.frequency !== undefined ? { frequency: input.frequency } : {}),
        ...(resolvedPayeeId !== undefined ? { payeeId: resolvedPayeeId } : {}),
        ...(input.categoryId !== undefined
          ? { categoryId: input.categoryId }
          : {}),
        ...(input.memo !== undefined ? { memo: input.memo } : {}),
        ...(input.amountMilliunits !== undefined
          ? { amountMilliunits: input.amountMilliunits }
          : {}),
        ...(input.flagColor !== undefined ? { flagColor: input.flagColor } : {}),
      })
      .where(eq(scheduledTransactions.id, scheduledId));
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
 * Posts a scheduled transaction immediately (FR-063 / Flow 5):
 * creates a posted register transaction with `approved = false` (`Needs Approval`)
 * and `cleared = 'uncleared'`, and advances `next_occurrence_date` (or deletes if `never`).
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

    const [posted] = await tx
      .insert(transactions)
      .values({
        planId,
        accountId: sched.accountId,
        date: sched.nextOccurrenceDate,
        payeeId: sched.payeeId,
        categoryId: sched.categoryId,
        memo: sched.memo,
        amountMilliunits: sched.amountMilliunits,
        cleared: "uncleared",
        approved: false, // Needs Approval per Flow 5
        flagColor: sched.flagColor,
        isSplit: false,
      })
      .returning({ id: transactions.id });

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
    // Cap at 12 catch-up iterations per scheduled template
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
