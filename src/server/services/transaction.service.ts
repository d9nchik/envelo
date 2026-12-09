import { and, asc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import {
  accounts,
  categories,
  payees,
  subTransactions,
  transactions,
} from "@/db/schema";
import { isOnBudgetAccount } from "@/domain/budget-engine";
import type { PayeeOptionDTO, TransactionRowDTO } from "@/lib/types";
import { HttpError } from "@/lib/http";

export interface ListTransactionsFilter {
  accountId?: string;
  startDate?: string;
  endDate?: string;
  showReconciled?: boolean;
  search?: string;
  sortBy?:
    | "account"
    | "date"
    | "payee"
    | "category"
    | "memo"
    | "outflow"
    | "inflow"
    | "cleared";
  sortDir?: "asc" | "desc";
}

export async function listPayeeOptions(planId: string): Promise<PayeeOptionDTO[]> {
  const rows = await db
    .select()
    .from(payees)
    .where(and(eq(payees.planId, planId), eq(payees.includeInList, true)))
    .orderBy(asc(payees.isTransferPayee), asc(payees.name));

  return rows.map((p) => ({
    id: p.id,
    name: p.name,
    isTransferPayee: p.isTransferPayee,
    transferAccountId: p.transferAccountId,
    autoCategoryId: p.autoCategoryId,
  }));
}

export async function listTransactions(
  planId: string,
  filter: ListTransactionsFilter,
): Promise<{
  transactions: TransactionRowDTO[];
  clearedBalance: string;
  unclearedBalance: string;
  workingBalance: string;
}> {
  const [accRows, catRows, payeeRows, txRows, subRows] = await Promise.all([
    db.select().from(accounts).where(eq(accounts.planId, planId)),
    db.select().from(categories).where(eq(categories.planId, planId)),
    db.select().from(payees).where(eq(payees.planId, planId)),
    filter.accountId
      ? db
          .select()
          .from(transactions)
          .where(
            and(
              eq(transactions.planId, planId),
              eq(transactions.accountId, filter.accountId),
            ),
          )
      : db.select().from(transactions).where(eq(transactions.planId, planId)),
    db.select().from(subTransactions).where(eq(subTransactions.planId, planId)),
  ]);

  const accById = new Map(accRows.map((a) => [a.id, a]));
  const catById = new Map(catRows.map((c) => [c.id, c]));
  const payeeById = new Map(payeeRows.map((p) => [p.id, p]));
  const subsByTx = new Map<string, typeof subRows>();
  for (const s of subRows) {
    const arr = subsByTx.get(s.transactionId) ?? [];
    arr.push(s);
    subsByTx.set(s.transactionId, arr);
  }

  // Compute aggregate account balances across open accounts (or the selected account)
  let clearedBalance = 0n;
  let unclearedBalance = 0n;
  for (const t of txRows) {
    const acc = accById.get(t.accountId);
    if (!filter.accountId && acc?.closed) continue;
    if (t.cleared === "cleared" || t.cleared === "reconciled") {
      clearedBalance += t.amountMilliunits;
    } else {
      unclearedBalance += t.amountMilliunits;
    }
  }
  const workingBalance = clearedBalance + unclearedBalance;

  // Running balance for single-account register (chronological oldest -> newest)
  const runningBalanceById = new Map<string, bigint>();
  if (filter.accountId) {
    const chrono = [...txRows].sort((a, b) => {
      const d = a.date.localeCompare(b.date);
      if (d !== 0) return d;
      return a.createdAt.getTime() - b.createdAt.getTime();
    });
    let running = 0n;
    for (const t of chrono) {
      running += t.amountMilliunits;
      runningBalanceById.set(t.id, running);
    }
  }

  const searchLower = filter.search?.trim().toLowerCase() ?? "";

  let dtos: TransactionRowDTO[] = [];
  for (const t of txRows) {
    const acc = accById.get(t.accountId);
    if (!acc) continue;
    if (!filter.accountId && acc.closed) continue;
    if (filter.showReconciled === false && t.cleared === "reconciled") continue;
    if (filter.startDate && t.date < filter.startDate) continue;
    if (filter.endDate && t.date > filter.endDate) continue;

    const payee = t.payeeId ? payeeById.get(t.payeeId) : undefined;
    const cat = t.categoryId ? catById.get(t.categoryId) : undefined;
    const subs = (subsByTx.get(t.id) ?? []).map((s) => {
      const sCat = s.categoryId ? catById.get(s.categoryId) : undefined;
      const sPayee = s.payeeId ? payeeById.get(s.payeeId) : undefined;
      return {
        id: s.id,
        categoryId: s.categoryId,
        categoryName: sCat?.name ?? null,
        payeeId: s.payeeId,
        payeeName: sPayee?.name ?? null,
        memo: s.memo,
        amountMilliunits: s.amountMilliunits.toString(),
        transferTransactionId: s.transferTransactionId,
      };
    });

    const row: TransactionRowDTO = {
      id: t.id,
      accountId: t.accountId,
      accountName: acc.name,
      accountOnBudget: isOnBudgetAccount(acc.accountGroup),
      date: t.date,
      payeeId: t.payeeId,
      payeeName: payee?.name ?? null,
      isTransfer: Boolean(payee?.isTransferPayee || t.transferTransactionId),
      transferAccountId: payee?.transferAccountId ?? null,
      categoryId: t.categoryId,
      categoryName: t.isSplit
        ? "Split (Multiple Categories)"
        : (cat?.name ?? null),
      memo: t.memo,
      amountMilliunits: t.amountMilliunits.toString(),
      cleared: t.cleared,
      approved: t.approved,
      flagColor: t.flagColor,
      isSplit: t.isSplit,
      runningBalance: filter.accountId
        ? (runningBalanceById.get(t.id) ?? 0n).toString()
        : undefined,
      subTransactions: subs,
    };

    if (searchLower) {
      const haystack = [
        row.accountName,
        row.date,
        row.payeeName ?? "",
        row.categoryName ?? "",
        row.memo,
        row.cleared,
        row.flagColor ?? "",
        ...row.subTransactions.flatMap((s) => [
          s.categoryName ?? "",
          s.payeeName ?? "",
          s.memo,
        ]),
      ]
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(searchLower)) continue;
    }

    dtos.push(row);
  }

  // Sort
  const sortBy = filter.sortBy ?? "date";
  const dir = filter.sortDir === "asc" ? 1 : -1;
  dtos = dtos.sort((a, b) => {
    let cmp = 0;
    switch (sortBy) {
      case "account":
        cmp = a.accountName.localeCompare(b.accountName);
        break;
      case "date":
        cmp = a.date.localeCompare(b.date);
        break;
      case "payee":
        cmp = (a.payeeName ?? "").localeCompare(b.payeeName ?? "");
        break;
      case "category":
        cmp = (a.categoryName ?? "").localeCompare(b.categoryName ?? "");
        break;
      case "memo":
        cmp = a.memo.localeCompare(b.memo);
        break;
      case "outflow": {
        const ao = BigInt(a.amountMilliunits) < 0n ? -BigInt(a.amountMilliunits) : 0n;
        const bo = BigInt(b.amountMilliunits) < 0n ? -BigInt(b.amountMilliunits) : 0n;
        cmp = ao < bo ? -1 : ao > bo ? 1 : 0;
        break;
      }
      case "inflow": {
        const ai = BigInt(a.amountMilliunits) > 0n ? BigInt(a.amountMilliunits) : 0n;
        const bi = BigInt(b.amountMilliunits) > 0n ? BigInt(b.amountMilliunits) : 0n;
        cmp = ai < bi ? -1 : ai > bi ? 1 : 0;
        break;
      }
      case "cleared":
        cmp = a.cleared.localeCompare(b.cleared);
        break;
    }
    if (cmp !== 0) return cmp * dir;
    return b.date.localeCompare(a.date);
  });

  return {
    transactions: dtos,
    clearedBalance: clearedBalance.toString(),
    unclearedBalance: unclearedBalance.toString(),
    workingBalance: workingBalance.toString(),
  };
}

export interface SubTransactionInput {
  categoryId?: string | null;
  payeeId?: string | null;
  payeeName?: string | null;
  memo?: string;
  amountMilliunits: bigint;
}

export interface SaveTransactionInput {
  accountId: string;
  date: string; // YYYY-MM-DD
  payeeId?: string | null;
  payeeName?: string | null;
  categoryId?: string | null;
  memo?: string;
  amountMilliunits: bigint;
  cleared?: "uncleared" | "cleared" | "reconciled";
  approved?: boolean;
  flagColor?: "red" | "orange" | "yellow" | "green" | "blue" | "purple" | null;
  isSplit?: boolean;
  subTransactions?: SubTransactionInput[];
  confirmReconciledEdit?: boolean;
}

type DbTx = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function resolvePayee(
  tx: DbTx,
  planId: string,
  payeeId?: string | null,
  payeeName?: string | null,
): Promise<typeof payees.$inferSelect | null> {
  if (payeeId) {
    const [found] = await tx
      .select()
      .from(payees)
      .where(and(eq(payees.id, payeeId), eq(payees.planId, planId)))
      .limit(1);
    if (found) return found;
  }

  const trimmed = payeeName?.trim();
  if (!trimmed) return null;

  const existing = await tx
    .select()
    .from(payees)
    .where(and(eq(payees.planId, planId), eq(payees.name, trimmed)))
    .limit(1);
  if (existing[0]) return existing[0];

  const [created] = await tx
    .insert(payees)
    .values({
      planId,
      name: trimmed,
      isTransferPayee: false,
      includeInList: true,
    })
    .returning();
  return created ?? null;
}

async function getTransferPayeeForAccount(
  tx: DbTx,
  planId: string,
  accountId: string,
): Promise<string | null> {
  const [p] = await tx
    .select({ id: payees.id })
    .from(payees)
    .where(
      and(
        eq(payees.planId, planId),
        eq(payees.transferAccountId, accountId),
        eq(payees.isTransferPayee, true),
      ),
    )
    .limit(1);
  return p?.id ?? null;
}

export async function createTransaction(
  planId: string,
  input: SaveTransactionInput,
): Promise<{ id: string }> {
  return db.transaction(async (tx) => {
    const [srcAcc] = await tx
      .select()
      .from(accounts)
      .where(and(eq(accounts.id, input.accountId), eq(accounts.planId, planId)))
      .limit(1);
    if (!srcAcc) throw new HttpError(404, "Account not found");

    const srcOnBudget = isOnBudgetAccount(srcAcc.accountGroup);
    const isSplit = Boolean(
      input.isSplit && input.subTransactions && input.subTransactions.length > 0,
    );

    if (isSplit) {
      const sum = input.subTransactions!.reduce(
        (acc, s) => acc + s.amountMilliunits,
        0n,
      );
      if (sum !== input.amountMilliunits) {
        throw new HttpError(
          400,
          "Split sub-transactions must sum to the parent transaction amount",
          "SPLIT_SUM_MISMATCH",
        );
      }
    }

    const resolvedPayee = await resolvePayee(
      tx,
      planId,
      input.payeeId,
      input.payeeName,
    );

    // Single (non-split) Transfer between accounts (FR-062)
    if (!isSplit && resolvedPayee?.isTransferPayee && resolvedPayee.transferAccountId) {
      const dstAccountId = resolvedPayee.transferAccountId;
      if (dstAccountId === srcAcc.id) {
        throw new HttpError(400, "Cannot transfer to the same account");
      }

      const [dstAcc] = await tx
        .select()
        .from(accounts)
        .where(and(eq(accounts.id, dstAccountId), eq(accounts.planId, planId)))
        .limit(1);
      if (!dstAcc) throw new HttpError(404, "Destination account not found");

      const dstOnBudget = isOnBudgetAccount(dstAcc.accountGroup);
      const needsCategory = srcOnBudget !== dstOnBudget;
      const srcCategoryId = needsCategory && srcOnBudget ? (input.categoryId ?? null) : null;
      const dstCategoryId = needsCategory && dstOnBudget ? (input.categoryId ?? null) : null;

      const reversePayeeId = await getTransferPayeeForAccount(tx, planId, srcAcc.id);

      const [srcTx] = await tx
        .insert(transactions)
        .values({
          planId,
          accountId: srcAcc.id,
          date: input.date,
          payeeId: resolvedPayee.id,
          categoryId: srcCategoryId,
          memo: input.memo ?? "",
          amountMilliunits: input.amountMilliunits,
          cleared: input.cleared ?? "uncleared",
          approved: input.approved ?? true,
          flagColor: input.flagColor ?? null,
          isSplit: false,
        })
        .returning();

      const [dstTx] = await tx
        .insert(transactions)
        .values({
          planId,
          accountId: dstAcc.id,
          date: input.date,
          payeeId: reversePayeeId,
          categoryId: dstCategoryId,
          memo: input.memo ?? "",
          amountMilliunits: -input.amountMilliunits,
          cleared: "uncleared",
          approved: true,
          flagColor: input.flagColor ?? null,
          isSplit: false,
          transferTransactionId: srcTx!.id,
        })
        .returning();

      await tx
        .update(transactions)
        .set({ transferTransactionId: dstTx!.id })
        .where(eq(transactions.id, srcTx!.id));

      return { id: srcTx!.id };
    }

    // Standard or Split transaction
    const [created] = await tx
      .insert(transactions)
      .values({
        planId,
        accountId: srcAcc.id,
        date: input.date,
        payeeId: resolvedPayee?.id ?? null,
        categoryId: isSplit || !srcOnBudget ? null : (input.categoryId ?? null),
        memo: input.memo ?? "",
        amountMilliunits: input.amountMilliunits,
        cleared: input.cleared ?? "uncleared",
        approved: input.approved ?? true,
        flagColor: input.flagColor ?? null,
        isSplit,
      })
      .returning();

    if (isSplit && input.subTransactions) {
      const reversePayeeId = await getTransferPayeeForAccount(tx, planId, srcAcc.id);

      for (const sub of input.subTransactions) {
        const subPayee = await resolvePayee(
          tx,
          planId,
          sub.payeeId,
          sub.payeeName,
        );

        let peerTxId: string | null = null;
        let subCategoryId: string | null = srcOnBudget
          ? (sub.categoryId ?? null)
          : null;

        if (subPayee?.isTransferPayee && subPayee.transferAccountId) {
          if (subPayee.transferAccountId === srcAcc.id) {
            throw new HttpError(400, "Cannot transfer split row to the same account");
          }
          const [dstAcc] = await tx
            .select()
            .from(accounts)
            .where(
              and(
                eq(accounts.id, subPayee.transferAccountId),
                eq(accounts.planId, planId),
              ),
            )
            .limit(1);

          if (dstAcc) {
            const dstOnBudget = isOnBudgetAccount(dstAcc.accountGroup);
            const bothOnBudget = srcOnBudget && dstOnBudget;
            if (bothOnBudget) subCategoryId = null;

            const [insertedSub] = await tx
              .insert(subTransactions)
              .values({
                planId,
                transactionId: created!.id,
                categoryId: subCategoryId,
                payeeId: subPayee.id,
                memo: sub.memo ?? "",
                amountMilliunits: sub.amountMilliunits,
              })
              .returning();

            const [dstTx] = await tx
              .insert(transactions)
              .values({
                planId,
                accountId: dstAcc.id,
                date: input.date,
                payeeId: reversePayeeId,
                categoryId: !srcOnBudget && dstOnBudget ? (sub.categoryId ?? null) : null,
                memo: sub.memo || input.memo || "",
                amountMilliunits: -sub.amountMilliunits,
                cleared: "uncleared",
                approved: true,
                isSplit: false,
                transferTransactionId: created!.id,
                transferSubTransactionId: insertedSub!.id,
              })
              .returning();

            peerTxId = dstTx!.id;
            await tx
              .update(subTransactions)
              .set({ transferTransactionId: peerTxId })
              .where(eq(subTransactions.id, insertedSub!.id));
            continue;
          }
        }

        await tx.insert(subTransactions).values({
          planId,
          transactionId: created!.id,
          categoryId: subCategoryId,
          payeeId: subPayee?.id ?? null,
          memo: sub.memo ?? "",
          amountMilliunits: sub.amountMilliunits,
          transferTransactionId: peerTxId,
        });
      }
    }

    return { id: created!.id };
  });
}

async function cleanupPairedTransfers(
  tx: DbTx,
  planId: string,
  txRow: typeof transactions.$inferSelect,
) {
  if (txRow.transferTransactionId) {
    // If peer was a split parent's subtransaction, unlink; otherwise delete paired transfer tx
    if (txRow.transferSubTransactionId) {
      await tx
        .update(subTransactions)
        .set({ transferTransactionId: null })
        .where(eq(subTransactions.id, txRow.transferSubTransactionId));
    } else {
      await tx
        .delete(transactions)
        .where(
          and(
            eq(transactions.id, txRow.transferTransactionId),
            eq(transactions.planId, planId),
          ),
        );
    }
  }

  // Delete any peer transactions spawned by split transfer sub-rows
  const subs = await tx
    .select()
    .from(subTransactions)
    .where(eq(subTransactions.transactionId, txRow.id));
  const peerIds = subs
    .map((s) => s.transferTransactionId)
    .filter((id): id is string => Boolean(id));
  if (peerIds.length > 0) {
    await tx
      .delete(transactions)
      .where(and(eq(transactions.planId, planId), inArray(transactions.id, peerIds)));
  }
}

export async function updateTransaction(
  planId: string,
  transactionId: string,
  input: SaveTransactionInput,
): Promise<{ id: string }> {
  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(transactions)
      .where(
        and(eq(transactions.id, transactionId), eq(transactions.planId, planId)),
      )
      .limit(1);

    if (!existing) throw new HttpError(404, "Transaction not found");

    if (existing.cleared === "reconciled" && !input.confirmReconciledEdit) {
      throw new HttpError(
        409,
        "This transaction is reconciled. Confirm before editing.",
        "RECONCILED_CONFIRM_REQUIRED",
      );
    }

    // Remove old paired transfers and old sub-transactions cleanly, then rebuild in place
    await cleanupPairedTransfers(tx, planId, existing);
    await tx
      .delete(subTransactions)
      .where(eq(subTransactions.transactionId, existing.id));

    const [srcAcc] = await tx
      .select()
      .from(accounts)
      .where(and(eq(accounts.id, input.accountId), eq(accounts.planId, planId)))
      .limit(1);
    if (!srcAcc) throw new HttpError(404, "Account not found");

    const srcOnBudget = isOnBudgetAccount(srcAcc.accountGroup);
    const isSplit = Boolean(
      input.isSplit && input.subTransactions && input.subTransactions.length > 0,
    );

    if (isSplit) {
      const sum = input.subTransactions!.reduce(
        (acc, s) => acc + s.amountMilliunits,
        0n,
      );
      if (sum !== input.amountMilliunits) {
        throw new HttpError(
          400,
          "Split sub-transactions must sum to the parent transaction amount",
          "SPLIT_SUM_MISMATCH",
        );
      }
    }

    const resolvedPayee = await resolvePayee(
      tx,
      planId,
      input.payeeId,
      input.payeeName,
    );

    if (!isSplit && resolvedPayee?.isTransferPayee && resolvedPayee.transferAccountId) {
      const dstAccountId = resolvedPayee.transferAccountId;
      if (dstAccountId === srcAcc.id) {
        throw new HttpError(400, "Cannot transfer to the same account");
      }
      const [dstAcc] = await tx
        .select()
        .from(accounts)
        .where(and(eq(accounts.id, dstAccountId), eq(accounts.planId, planId)))
        .limit(1);
      if (!dstAcc) throw new HttpError(404, "Destination account not found");

      const dstOnBudget = isOnBudgetAccount(dstAcc.accountGroup);
      const needsCategory = srcOnBudget !== dstOnBudget;
      const srcCategoryId = needsCategory && srcOnBudget ? (input.categoryId ?? null) : null;
      const dstCategoryId = needsCategory && dstOnBudget ? (input.categoryId ?? null) : null;
      const reversePayeeId = await getTransferPayeeForAccount(tx, planId, srcAcc.id);

      const [dstTx] = await tx
        .insert(transactions)
        .values({
          planId,
          accountId: dstAcc.id,
          date: input.date,
          payeeId: reversePayeeId,
          categoryId: dstCategoryId,
          memo: input.memo ?? "",
          amountMilliunits: -input.amountMilliunits,
          cleared: "uncleared",
          approved: true,
          flagColor: input.flagColor ?? null,
          isSplit: false,
          transferTransactionId: existing.id,
        })
        .returning();

      await tx
        .update(transactions)
        .set({
          accountId: srcAcc.id,
          date: input.date,
          payeeId: resolvedPayee.id,
          categoryId: srcCategoryId,
          memo: input.memo ?? "",
          amountMilliunits: input.amountMilliunits,
          cleared: input.cleared ?? existing.cleared,
          approved: input.approved ?? existing.approved,
          flagColor: input.flagColor !== undefined ? input.flagColor : existing.flagColor,
          isSplit: false,
          transferTransactionId: dstTx!.id,
          transferSubTransactionId: null,
          updatedAt: new Date(),
        })
        .where(eq(transactions.id, existing.id));

      return { id: existing.id };
    }

    await tx
      .update(transactions)
      .set({
        accountId: srcAcc.id,
        date: input.date,
        payeeId: resolvedPayee?.id ?? null,
        categoryId: isSplit || !srcOnBudget ? null : (input.categoryId ?? null),
        memo: input.memo ?? "",
        amountMilliunits: input.amountMilliunits,
        cleared: input.cleared ?? existing.cleared,
        approved: input.approved ?? existing.approved,
        flagColor: input.flagColor !== undefined ? input.flagColor : existing.flagColor,
        isSplit,
        transferTransactionId: null,
        transferSubTransactionId: null,
        updatedAt: new Date(),
      })
      .where(eq(transactions.id, existing.id));

    if (isSplit && input.subTransactions) {
      const reversePayeeId = await getTransferPayeeForAccount(tx, planId, srcAcc.id);
      for (const sub of input.subTransactions) {
        const subPayee = await resolvePayee(tx, planId, sub.payeeId, sub.payeeName);
        let subCategoryId: string | null = srcOnBudget
          ? (sub.categoryId ?? null)
          : null;

        if (subPayee?.isTransferPayee && subPayee.transferAccountId) {
          if (subPayee.transferAccountId === srcAcc.id) {
            throw new HttpError(400, "Cannot transfer split row to the same account");
          }
          const [dstAcc] = await tx
            .select()
            .from(accounts)
            .where(
              and(
                eq(accounts.id, subPayee.transferAccountId),
                eq(accounts.planId, planId),
              ),
            )
            .limit(1);
          if (dstAcc) {
            const dstOnBudget = isOnBudgetAccount(dstAcc.accountGroup);
            if (srcOnBudget && dstOnBudget) subCategoryId = null;

            const [insertedSub] = await tx
              .insert(subTransactions)
              .values({
                planId,
                transactionId: existing.id,
                categoryId: subCategoryId,
                payeeId: subPayee.id,
                memo: sub.memo ?? "",
                amountMilliunits: sub.amountMilliunits,
              })
              .returning();

            const [dstTx] = await tx
              .insert(transactions)
              .values({
                planId,
                accountId: dstAcc.id,
                date: input.date,
                payeeId: reversePayeeId,
                categoryId: !srcOnBudget && dstOnBudget ? (sub.categoryId ?? null) : null,
                memo: sub.memo || input.memo || "",
                amountMilliunits: -sub.amountMilliunits,
                cleared: "uncleared",
                approved: true,
                isSplit: false,
                transferTransactionId: existing.id,
                transferSubTransactionId: insertedSub!.id,
              })
              .returning();

            await tx
              .update(subTransactions)
              .set({ transferTransactionId: dstTx!.id })
              .where(eq(subTransactions.id, insertedSub!.id));
            continue;
          }
        }

        await tx.insert(subTransactions).values({
          planId,
          transactionId: existing.id,
          categoryId: subCategoryId,
          payeeId: subPayee?.id ?? null,
          memo: sub.memo ?? "",
          amountMilliunits: sub.amountMilliunits,
        });
      }
    }

    return { id: existing.id };
  });
}

export async function toggleTransactionCleared(
  planId: string,
  transactionId: string,
  confirmReconciledEdit?: boolean,
): Promise<{ cleared: "uncleared" | "cleared" | "reconciled" }> {
  const [existing] = await db
    .select()
    .from(transactions)
    .where(and(eq(transactions.id, transactionId), eq(transactions.planId, planId)))
    .limit(1);

  if (!existing) throw new HttpError(404, "Transaction not found");

  if (existing.cleared === "reconciled" && !confirmReconciledEdit) {
    throw new HttpError(
      409,
      "This transaction is reconciled. Confirm before changing its cleared status.",
      "RECONCILED_CONFIRM_REQUIRED",
    );
  }

  const next: "uncleared" | "cleared" =
    existing.cleared === "uncleared" ? "cleared" : "uncleared";

  await db
    .update(transactions)
    .set({ cleared: next, updatedAt: new Date() })
    .where(eq(transactions.id, existing.id));

  return { cleared: next };
}

export async function deleteTransaction(
  planId: string,
  transactionId: string,
  confirmReconciledEdit?: boolean,
): Promise<void> {
  await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(transactions)
      .where(
        and(eq(transactions.id, transactionId), eq(transactions.planId, planId)),
      )
      .limit(1);

    if (!existing) throw new HttpError(404, "Transaction not found");

    if (existing.cleared === "reconciled" && !confirmReconciledEdit) {
      throw new HttpError(
        409,
        "This transaction is reconciled. Confirm before deleting.",
        "RECONCILED_CONFIRM_REQUIRED",
      );
    }

    await cleanupPairedTransfers(tx, planId, existing);
    await tx.delete(transactions).where(eq(transactions.id, existing.id));
  });
}
