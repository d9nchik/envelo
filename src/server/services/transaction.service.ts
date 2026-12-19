import { and, asc, eq, inArray, isNull, or } from "drizzle-orm";
import { db } from "@/db";
import {
  accounts,
  categories,
  categoryGroups,
  flagLabels,
  payees,
  subTransactions,
  transactionAttachments,
  transactions,
} from "@/db/schema";
import { isOnBudgetAccount } from "@/domain/budget-engine";
import { formatCategoryLabel } from "@/domain/formatting";
import {
  isTransactionTriage,
  matchesRegisterSearch,
  parseRegisterSearchQuery,
} from "@/domain/register-search";
import {
  DEFAULT_FLAG_LABELS,
  type FlagColor,
  type PayeeOptionDTO,
  type TransactionAttachmentDTO,
  type TransactionRowDTO,
} from "@/lib/types";
import { HttpError } from "@/lib/http";
import {
  computePayeeInferredCategories,
  resolveEffectiveAutoCategoryId,
} from "./payee.service";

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
  const [rows, inferredMap] = await Promise.all([
    db
      .select({
        payee: payees,
      })
      .from(payees)
      .leftJoin(accounts, eq(payees.transferAccountId, accounts.id))
      .where(
        and(
          eq(payees.planId, planId),
          eq(payees.includeInList, true),
          or(
            eq(payees.isTransferPayee, false),
            isNull(accounts.id),
            eq(accounts.closed, false),
          ),
        ),
      )
      .orderBy(asc(payees.isTransferPayee), asc(payees.name)),
    computePayeeInferredCategories(planId),
  ]);

  return rows.map(({ payee: p }) => {
    const mode = p.autoCategorizeMode ?? "history";
    const inf = inferredMap.get(p.id) ?? null;
    const effectiveAutoCategoryId = resolveEffectiveAutoCategoryId(
      mode,
      p.autoCategoryId,
      inf?.categoryId ?? null,
    );
    return {
      id: p.id,
      name: p.name,
      isTransferPayee: p.isTransferPayee,
      transferAccountId: p.transferAccountId,
      autoCategoryId: effectiveAutoCategoryId,
      autoCategorizeMode: mode,
      inferredCategoryId: inf?.categoryId ?? null,
      inferredCategoryName: inf?.categoryName ?? null,
      effectiveAutoCategoryId,
    };
  });
}

export async function listTransactions(
  planId: string,
  filter: ListTransactionsFilter,
): Promise<{
  transactions: TransactionRowDTO[];
  clearedBalance: string;
  unclearedBalance: string;
  workingBalance: string;
  triageCount: number;
  totalCount: number;
}> {
  const [accRows, groupRows, catRows, payeeRows, txRows, flagRows] =
    await Promise.all([
      db.select().from(accounts).where(eq(accounts.planId, planId)),
      db.select().from(categoryGroups).where(eq(categoryGroups.planId, planId)),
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
      db.select().from(flagLabels).where(eq(flagLabels.planId, planId)),
    ]);

  // Only query sub-transactions for split rows and attachments for returned transactions
  const splitTxIds = txRows.filter((t) => t.isSplit).map((t) => t.id);
  const allTxIds = filter.accountId ? txRows.map((t) => t.id) : null;

  const [subRows, attachmentRows] = await Promise.all([
    splitTxIds.length > 0
      ? db
          .select()
          .from(subTransactions)
          .where(
            and(
              eq(subTransactions.planId, planId),
              inArray(subTransactions.transactionId, splitTxIds),
            ),
          )
      : Promise.resolve([]),
    txRows.length === 0
      ? Promise.resolve([])
      : allTxIds
        ? db
            .select()
            .from(transactionAttachments)
            .where(
              and(
                eq(transactionAttachments.planId, planId),
                inArray(transactionAttachments.transactionId, allTxIds),
              ),
            )
            .orderBy(asc(transactionAttachments.createdAt))
        : db
            .select()
            .from(transactionAttachments)
            .where(eq(transactionAttachments.planId, planId))
            .orderBy(asc(transactionAttachments.createdAt)),
  ]);

  const accById = new Map(accRows.map((a) => [a.id, a]));
  const accOnBudgetById = new Map(
    accRows.map((a) => [a.id, isOnBudgetAccount(a.accountGroup)]),
  );
  const groupNameById = new Map(groupRows.map((g) => [g.id, g.name]));
  const catById = new Map(catRows.map((c) => [c.id, c]));
  const getCatDisplayName = (catId: string | null): string | null => {
    if (!catId) return null;
    const c = catById.get(catId);
    if (!c) return null;
    return formatCategoryLabel(
      groupNameById.get(c.groupId),
      c.name,
      c.systemType === "rta_inflow",
    );
  };
  const rtaCategoryId =
    catRows.find((c) => c.systemType === "rta_inflow")?.id ?? null;
  const payeeById = new Map(payeeRows.map((p) => [p.id, p]));
  const resolvedFlagLabels: Record<FlagColor, string> = { ...DEFAULT_FLAG_LABELS };
  for (const fl of flagRows) {
    resolvedFlagLabels[fl.color] = fl.label;
  }
  const subsByTx = new Map<string, typeof subRows>();
  for (const s of subRows) {
    const arr = subsByTx.get(s.transactionId) ?? [];
    arr.push(s);
    subsByTx.set(s.transactionId, arr);
  }
  const attachmentsByTx = new Map<string, TransactionAttachmentDTO[]>();
  for (const att of attachmentRows) {
    const arr = attachmentsByTx.get(att.transactionId) ?? [];
    arr.push({
      id: att.id,
      transactionId: att.transactionId,
      fileName: att.fileName,
      mimeType: att.mimeType,
      sizeBytes: att.sizeBytes,
      url: `/api/plans/${planId}/attachments/${att.id}`,
      createdAt: att.createdAt.toISOString(),
    });
    attachmentsByTx.set(att.transactionId, arr);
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

  const searchTokens = filter.search?.trim()
    ? parseRegisterSearchQuery(filter.search)
    : [];

  let triageCount = 0;
  let totalCount = 0;
  let dtos: TransactionRowDTO[] = [];
  for (const t of txRows) {
    const acc = accById.get(t.accountId);
    if (!acc) continue;
    if (!filter.accountId && acc.closed) continue;
    totalCount++;

    const payee = t.payeeId ? payeeById.get(t.payeeId) : undefined;
    const subs = (subsByTx.get(t.id) ?? []).map((s) => {
      const sPayee = s.payeeId ? payeeById.get(s.payeeId) : undefined;
      return {
        id: s.id,
        categoryId: s.categoryId,
        categoryName: getCatDisplayName(s.categoryId),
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
      accountGroup: acc.accountGroup,
      accountOnBudget: isOnBudgetAccount(acc.accountGroup),
      date: t.date,
      payeeId: t.payeeId,
      payeeName: payee?.name ?? null,
      isTransfer: Boolean(payee?.isTransferPayee || t.transferTransactionId),
      transferAccountId: payee?.transferAccountId ?? null,
      categoryId: t.categoryId,
      categoryName: t.isSplit
        ? "Split (Multiple Categories)"
        : getCatDisplayName(t.categoryId),
      memo: t.memo,
      amountMilliunits: t.amountMilliunits.toString(),
      cleared: t.cleared,
      approved: t.approved,
      flagColor: t.flagColor,
      isSplit: t.isSplit,
      matchedTransactionId: t.matchedTransactionId,
      runningBalance: filter.accountId
        ? (runningBalanceById.get(t.id) ?? 0n).toString()
        : undefined,
      subTransactions: subs,
      attachments: attachmentsByTx.get(t.id) ?? [],
    };

    if (isTransactionTriage(row, accOnBudgetById)) {
      triageCount++;
    }

    if (filter.showReconciled === false && t.cleared === "reconciled") continue;
    if (filter.startDate && t.date < filter.startDate) continue;
    if (filter.endDate && t.date > filter.endDate) continue;

    if (
      searchTokens.length > 0 &&
      !matchesRegisterSearch(row, searchTokens, {
        flagLabels: resolvedFlagLabels,
        rtaCategoryId,
        accountOnBudgetById: accOnBudgetById,
      })
    ) {
      continue;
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
    triageCount,
    totalCount,
  };
}

export interface SubTransactionInput {
  categoryId?: string | null;
  payeeId?: string | null;
  payeeName?: string | null;
  memo?: string;
  amountMilliunits: bigint;
  peerCleared?: "uncleared" | "cleared" | "reconciled";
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
  peerCleared?: "uncleared" | "cleared" | "reconciled";
  approved?: boolean;
  flagColor?: "red" | "orange" | "yellow" | "green" | "blue" | "purple" | null;
  isSplit?: boolean;
  subTransactions?: SubTransactionInput[];
  confirmReconciledEdit?: boolean;
  clientMutationId?: string | null;
  rejectClosedAccount?: boolean;
  expectedTransferAccountId?: string | null;
}

export interface DeletedPeerClearedInfo {
  peerCleared?: "uncleared" | "cleared" | "reconciled";
  subPeerCleared?: Record<string, "uncleared" | "cleared" | "reconciled">;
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

function isClientMutationUniqueViolation(err: unknown): boolean {
  const check = (obj: unknown): boolean => {
    if (!obj || typeof obj !== "object") return false;
    const rec = obj as { code?: unknown; constraint?: unknown };
    return (
      rec.code === "23505" &&
      (rec.constraint === "transactions_plan_client_mutation_uidx" ||
        rec.constraint === undefined)
    );
  };
  if (check(err)) return true;
  if (err && typeof err === "object" && "cause" in err) {
    return check((err as { cause?: unknown }).cause);
  }
  return false;
}

async function assertCategoryExists(
  tx: DbTx,
  planId: string,
  categoryId: string | null | undefined,
): Promise<void> {
  if (!categoryId) return;
  const [cat] = await tx
    .select({ id: categories.id })
    .from(categories)
    .where(and(eq(categories.id, categoryId), eq(categories.planId, planId)))
    .limit(1);
  if (!cat) {
    throw new HttpError(
      409,
      "Category no longer exists",
      "CATEGORY_NOT_FOUND",
    );
  }
}

export async function createTransaction(
  planId: string,
  input: SaveTransactionInput,
): Promise<{ id: string; deduplicated?: boolean }> {
  const clientMutationId = input.clientMutationId ?? null;

  try {
    return await db.transaction(async (tx) => {
      if (clientMutationId) {
        const [existing] = await tx
          .select({ id: transactions.id })
          .from(transactions)
          .where(
            and(
              eq(transactions.planId, planId),
              eq(transactions.clientMutationId, clientMutationId),
            ),
          )
          .limit(1);
        if (existing) {
          return { id: existing.id, deduplicated: true };
        }
      }

      const [srcAcc] = await tx
        .select()
        .from(accounts)
        .where(and(eq(accounts.id, input.accountId), eq(accounts.planId, planId)))
        .limit(1);
      if (!srcAcc) {
        throw new HttpError(404, "Account not found", "ACCOUNT_NOT_FOUND");
      }
      if (input.rejectClosedAccount && srcAcc.closed) {
        throw new HttpError(
          409,
          "This account was closed while you were offline",
          "ACCOUNT_CLOSED",
        );
      }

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

      let resolvedPayee = await resolvePayee(
        tx,
        planId,
        input.payeeId,
        input.payeeName,
      );

      // Guard offline transfers so a deleted destination account never degrades into a plain payee
      if (!isSplit && input.expectedTransferAccountId) {
        const [dstAcc] = await tx
          .select()
          .from(accounts)
          .where(
            and(
              eq(accounts.id, input.expectedTransferAccountId),
              eq(accounts.planId, planId),
            ),
          )
          .limit(1);
        if (!dstAcc) {
          throw new HttpError(
            404,
            "Destination account not found",
            "DESTINATION_ACCOUNT_NOT_FOUND",
          );
        }
        if (input.rejectClosedAccount && dstAcc.closed) {
          throw new HttpError(
            409,
            "Destination account was closed while you were offline",
            "DESTINATION_ACCOUNT_CLOSED",
          );
        }
        if (
          !resolvedPayee?.isTransferPayee ||
          resolvedPayee.transferAccountId !== dstAcc.id
        ) {
          const [transferPayee] = await tx
            .select()
            .from(payees)
            .where(
              and(
                eq(payees.planId, planId),
                eq(payees.transferAccountId, dstAcc.id),
                eq(payees.isTransferPayee, true),
              ),
            )
            .limit(1);
          if (!transferPayee) {
            throw new HttpError(
              404,
              "Destination account not found",
              "DESTINATION_ACCOUNT_NOT_FOUND",
            );
          }
          resolvedPayee = transferPayee;
        }
      }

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
        if (!dstAcc) {
          throw new HttpError(
            404,
            "Destination account not found",
            "DESTINATION_ACCOUNT_NOT_FOUND",
          );
        }
        if (input.rejectClosedAccount && dstAcc.closed) {
          throw new HttpError(
            409,
            "Destination account was closed while you were offline",
            "DESTINATION_ACCOUNT_CLOSED",
          );
        }

        const dstOnBudget = isOnBudgetAccount(dstAcc.accountGroup);
        const needsCategory = srcOnBudget !== dstOnBudget;
        const srcCategoryId = needsCategory && srcOnBudget ? (input.categoryId ?? null) : null;
        const dstCategoryId = needsCategory && dstOnBudget ? (input.categoryId ?? null) : null;
        if (needsCategory) {
          await assertCategoryExists(tx, planId, input.categoryId);
        }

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
            clientMutationId,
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
            cleared: input.peerCleared ?? "uncleared",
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

      const resolvedCategoryId =
        isSplit || !srcOnBudget ? null : (input.categoryId ?? null);
      await assertCategoryExists(tx, planId, resolvedCategoryId);

      // Standard or Split transaction
      const [created] = await tx
        .insert(transactions)
        .values({
          planId,
          accountId: srcAcc.id,
          date: input.date,
          payeeId: resolvedPayee?.id ?? null,
          categoryId: resolvedCategoryId,
          memo: input.memo ?? "",
          amountMilliunits: input.amountMilliunits,
          cleared: input.cleared ?? "uncleared",
          approved: input.approved ?? true,
          flagColor: input.flagColor ?? null,
          isSplit,
          clientMutationId,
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
                  cleared: sub.peerCleared ?? "uncleared",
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
  } catch (err) {
    if (clientMutationId && isClientMutationUniqueViolation(err)) {
      const [existing] = await db
        .select({ id: transactions.id })
        .from(transactions)
        .where(
          and(
            eq(transactions.planId, planId),
            eq(transactions.clientMutationId, clientMutationId),
          ),
        )
        .limit(1);
      if (existing) {
        return { id: existing.id, deduplicated: true };
      }
    }
    throw err;
  }
}

async function cleanupPairedTransfers(
  tx: DbTx,
  planId: string,
  txRow: typeof transactions.$inferSelect,
): Promise<DeletedPeerClearedInfo> {
  const info: DeletedPeerClearedInfo = {};

  if (txRow.transferTransactionId) {
    // If peer was a split parent's subtransaction, unlink; otherwise delete paired transfer tx
    if (txRow.transferSubTransactionId) {
      await tx
        .update(subTransactions)
        .set({ transferTransactionId: null })
        .where(eq(subTransactions.id, txRow.transferSubTransactionId));
    } else {
      const [peerRow] = await tx
        .select({ cleared: transactions.cleared })
        .from(transactions)
        .where(
          and(
            eq(transactions.id, txRow.transferTransactionId),
            eq(transactions.planId, planId),
          ),
        )
        .limit(1);
      if (peerRow) {
        info.peerCleared = peerRow.cleared;
      }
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
    const peerRows = await tx
      .select({ id: transactions.id, cleared: transactions.cleared })
      .from(transactions)
      .where(and(eq(transactions.planId, planId), inArray(transactions.id, peerIds)));
    const peerClearedById = new Map(peerRows.map((p) => [p.id, p.cleared]));
    const subPeerCleared: Record<string, "uncleared" | "cleared" | "reconciled"> = {};
    for (const s of subs) {
      if (s.transferTransactionId) {
        const c = peerClearedById.get(s.transferTransactionId);
        if (c) subPeerCleared[s.id] = c;
      }
    }
    if (Object.keys(subPeerCleared).length > 0) {
      info.subPeerCleared = subPeerCleared;
    }
    await tx
      .delete(transactions)
      .where(and(eq(transactions.planId, planId), inArray(transactions.id, peerIds)));
  }

  return info;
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

    // Preserve existing peer transfer metadata before cleanup (FR-140, FR-139)
    let existingPeer: {
      accountId: string;
      categoryId: string | null;
      cleared: "uncleared" | "cleared" | "reconciled";
      approved: boolean;
    } | null = null;
    if (existing.transferTransactionId && !existing.transferSubTransactionId) {
      const [peer] = await tx
        .select({
          accountId: transactions.accountId,
          categoryId: transactions.categoryId,
          cleared: transactions.cleared,
          approved: transactions.approved,
        })
        .from(transactions)
        .where(
          and(
            eq(transactions.id, existing.transferTransactionId),
            eq(transactions.planId, planId),
          ),
        )
        .limit(1);
      if (peer) existingPeer = peer;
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
      const samePeerAccount = existingPeer?.accountId === dstAcc.id;
      const srcCategoryId = needsCategory && srcOnBudget ? (input.categoryId ?? null) : null;
      const dstCategoryId =
        needsCategory && dstOnBudget
          ? input.categoryId !== undefined
            ? input.categoryId
            : samePeerAccount
              ? (existingPeer?.categoryId ?? null)
              : null
          : null;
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
          cleared:
            input.peerCleared ??
            (samePeerAccount ? existingPeer!.cleared : "uncleared"),
          approved: samePeerAccount ? existingPeer!.approved : true,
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
                cleared: sub.peerCleared ?? "uncleared",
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
): Promise<{ deletedPeer: DeletedPeerClearedInfo }> {
  return db.transaction(async (tx) => {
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

    const deletedPeer = await cleanupPairedTransfers(tx, planId, existing);
    await tx.delete(transactions).where(eq(transactions.id, existing.id));
    return { deletedPeer };
  });
}

export type BulkTransactionAction =
  | { action: "approve"; transactionIds: string[] }
  | { action: "approve_all"; accountId?: string }
  | { action: "reject"; transactionIds: string[] }
  | { action: "categorize"; transactionIds: string[]; categoryId: string | null }
  | { action: "move_account"; transactionIds: string[]; targetAccountId: string }
  | { action: "toggle_cleared"; transactionIds: string[] }
  | {
      action: "set_flag";
      transactionIds: string[];
      flagColor: "red" | "orange" | "yellow" | "green" | "blue" | "purple" | null;
    }
  | {
      action: "bulk_memo";
      transactionIds: string[];
      mode: "replace" | "append" | "prepend";
      text: string;
    }
  | { action: "duplicate"; transactionIds: string[] }
  | { action: "match"; transactionIds: string[] }
  | { action: "unmatch"; transactionIds: string[] }
  | { action: "delete"; transactionIds: string[]; confirmReconciledEdit?: boolean }
  | { action: "restore"; items: SaveTransactionInput[] }
  | {
      action: "restore_fields";
      items: Array<{
        id: string;
        accountId?: string;
        categoryId?: string | null;
        cleared?: "uncleared" | "cleared" | "reconciled";
        approved?: boolean;
        flagColor?: "red" | "orange" | "yellow" | "green" | "blue" | "purple" | null;
        memo?: string;
        matchedTransactionId?: string | null;
      }>;
    };

/**
 * Bulk transaction operations (FR-067, FR-086, FR-100).
 */
export async function bulkActionTransactions(
  planId: string,
  input: BulkTransactionAction,
): Promise<{
  affectedCount: number;
  affectedIds?: string[];
  createdIds?: string[];
  deletedPeers?: Record<string, DeletedPeerClearedInfo>;
}> {
  if (input.action === "restore") {
    const createdIds: string[] = [];
    for (const item of input.items) {
      const res = await createTransaction(planId, item);
      createdIds.push(res.id);
    }
    return { affectedCount: createdIds.length, createdIds };
  }

  return db.transaction(async (tx) => {
    const now = new Date();

    if (input.action === "restore_fields") {
      let count = 0;
      const affectedIds: string[] = [];
      for (const item of input.items) {
        const patch: Record<string, unknown> = { updatedAt: now };
        if (item.accountId !== undefined) patch.accountId = item.accountId;
        if (item.categoryId !== undefined) patch.categoryId = item.categoryId;
        if (item.cleared !== undefined) patch.cleared = item.cleared;
        if (item.approved !== undefined) patch.approved = item.approved;
        if (item.flagColor !== undefined) patch.flagColor = item.flagColor;
        if (item.memo !== undefined) patch.memo = item.memo;
        if (item.matchedTransactionId !== undefined) {
          patch.matchedTransactionId = item.matchedTransactionId;
        }
        const updated = await tx
          .update(transactions)
          .set(patch)
          .where(and(eq(transactions.id, item.id), eq(transactions.planId, planId)))
          .returning({ id: transactions.id });
        if (updated.length > 0) {
          count++;
          affectedIds.push(item.id);
        }
      }
      return { affectedCount: count, affectedIds };
    }

    if (input.action === "approve_all") {
      const cond = input.accountId
        ? and(
            eq(transactions.planId, planId),
            eq(transactions.accountId, input.accountId),
            eq(transactions.approved, false),
          )
        : and(
            eq(transactions.planId, planId),
            eq(transactions.approved, false),
          );
      const updated = await tx
        .update(transactions)
        .set({ approved: true, updatedAt: now })
        .where(cond)
        .returning({ id: transactions.id });
      return {
        affectedCount: updated.length,
        affectedIds: updated.map((u) => u.id),
      };
    }

    const ids = input.transactionIds;
    if (ids.length === 0) return { affectedCount: 0, affectedIds: [] };

    const selected = await tx
      .select()
      .from(transactions)
      .where(and(eq(transactions.planId, planId), inArray(transactions.id, ids)));
    if (selected.length === 0) return { affectedCount: 0, affectedIds: [] };

    switch (input.action) {
      case "approve": {
        await tx
          .update(transactions)
          .set({ approved: true, updatedAt: now })
          .where(and(eq(transactions.planId, planId), inArray(transactions.id, ids)));
        return {
          affectedCount: selected.length,
          affectedIds: selected.map((r) => r.id),
        };
      }
      case "reject": {
        const rejectedIds: string[] = [];
        const deletedPeers: Record<string, DeletedPeerClearedInfo> = {};
        for (const row of selected) {
          if (row.approved) continue;
          const peerInfo = await cleanupPairedTransfers(tx, planId, row);
          if (peerInfo.peerCleared || peerInfo.subPeerCleared) {
            deletedPeers[row.id] = peerInfo;
          }
          await tx.delete(transactions).where(eq(transactions.id, row.id));
          rejectedIds.push(row.id);
        }
        return {
          affectedCount: rejectedIds.length,
          affectedIds: rejectedIds,
          deletedPeers,
        };
      }
      case "categorize": {
        await tx
          .update(transactions)
          .set({ categoryId: input.categoryId, updatedAt: now })
          .where(
            and(
              eq(transactions.planId, planId),
              inArray(transactions.id, ids),
              eq(transactions.isSplit, false),
            ),
          );
        return {
          affectedCount: selected.length,
          affectedIds: selected.filter((r) => !r.isSplit).map((r) => r.id),
        };
      }
      case "move_account": {
        const [dst] = await tx
          .select({ id: accounts.id })
          .from(accounts)
          .where(
            and(
              eq(accounts.id, input.targetAccountId),
              eq(accounts.planId, planId),
            ),
          )
          .limit(1);
        if (!dst) throw new HttpError(404, "Target account not found");

        await tx
          .update(transactions)
          .set({ accountId: dst.id, updatedAt: now })
          .where(and(eq(transactions.planId, planId), inArray(transactions.id, ids)));
        return {
          affectedCount: selected.length,
          affectedIds: selected.map((r) => r.id),
        };
      }
      case "toggle_cleared": {
        const affectedIds: string[] = [];
        for (const row of selected) {
          if (row.cleared === "reconciled") continue;
          const next = row.cleared === "uncleared" ? "cleared" : "uncleared";
          await tx
            .update(transactions)
            .set({ cleared: next, updatedAt: now })
            .where(eq(transactions.id, row.id));
          affectedIds.push(row.id);
        }
        return { affectedCount: affectedIds.length, affectedIds };
      }
      case "set_flag": {
        await tx
          .update(transactions)
          .set({ flagColor: input.flagColor, updatedAt: now })
          .where(and(eq(transactions.planId, planId), inArray(transactions.id, ids)));
        return {
          affectedCount: selected.length,
          affectedIds: selected.map((r) => r.id),
        };
      }
      case "bulk_memo": {
        const text = input.text;
        for (const row of selected) {
          let nextMemo = row.memo;
          if (input.mode === "replace") {
            nextMemo = text;
          } else if (input.mode === "append") {
            nextMemo = row.memo ? `${row.memo} ${text}` : text;
          } else {
            nextMemo = row.memo ? `${text} ${row.memo}` : text;
          }
          await tx
            .update(transactions)
            .set({ memo: nextMemo.trim().slice(0, 500), updatedAt: now })
            .where(eq(transactions.id, row.id));
        }
        return {
          affectedCount: selected.length,
          affectedIds: selected.map((r) => r.id),
        };
      }
      case "duplicate": {
        const createdIds: string[] = [];
        for (const row of selected) {
          const [dup] = await tx
            .insert(transactions)
            .values({
              planId,
              accountId: row.accountId,
              date: row.date,
              payeeId: row.payeeId,
              categoryId: row.categoryId,
              memo: row.memo,
              amountMilliunits: row.amountMilliunits,
              cleared: "uncleared",
              approved: true,
              flagColor: row.flagColor,
              isSplit: row.isSplit,
            })
            .returning({ id: transactions.id });

          if (dup) createdIds.push(dup.id);

          if (row.isSplit && dup) {
            const subs = await tx
              .select()
              .from(subTransactions)
              .where(eq(subTransactions.transactionId, row.id));
            if (subs.length > 0) {
              await tx.insert(subTransactions).values(
                subs.map((s) => ({
                  planId,
                  transactionId: dup.id,
                  categoryId: s.categoryId,
                  payeeId: s.payeeId,
                  memo: s.memo,
                  amountMilliunits: s.amountMilliunits,
                })),
              );
            }
          }
        }
        return { affectedCount: selected.length, createdIds };
      }
      case "match": {
        if (selected.length !== 2) {
          throw new HttpError(400, "Select exactly 2 transactions of the same amount to match");
        }
        const [a, b] = selected as [typeof selected[number], typeof selected[number]];
        if (
          a.accountId !== b.accountId ||
          a.amountMilliunits !== b.amountMilliunits
        ) {
          throw new HttpError(
            400,
            "Matched transactions must be in the same account and have the exact same amount",
          );
        }
        const keep = a.categoryId || !b.categoryId ? a : b;
        const drop = keep.id === a.id ? b : a;
        await tx
          .update(transactions)
          .set({
            cleared:
              keep.cleared === "reconciled" || drop.cleared === "reconciled"
                ? "reconciled"
                : "cleared",
            importId: keep.importId ?? drop.importId,
            matchedTransactionId: keep.id,
            memo: keep.memo || drop.memo,
            approved: false,
            updatedAt: now,
          })
          .where(eq(transactions.id, keep.id));
        await tx.delete(transactions).where(eq(transactions.id, drop.id));
        return { affectedCount: 1, affectedIds: [keep.id] };
      }
      case "unmatch": {
        const affectedIds: string[] = [];
        for (const row of selected) {
          if (!row.matchedTransactionId) continue;
          await tx
            .update(transactions)
            .set({ matchedTransactionId: null, updatedAt: now })
            .where(eq(transactions.id, row.id));
          affectedIds.push(row.id);
        }
        return { affectedCount: affectedIds.length, affectedIds };
      }
      case "delete": {
        if (
          selected.some((r) => r.cleared === "reconciled") &&
          !input.confirmReconciledEdit
        ) {
          throw new HttpError(
            409,
            "Selection includes reconciled transactions. Confirm before deleting.",
            "RECONCILED_CONFIRM_REQUIRED",
          );
        }
        const deletedPeers: Record<string, DeletedPeerClearedInfo> = {};
        for (const row of selected) {
          const peerInfo = await cleanupPairedTransfers(tx, planId, row);
          if (peerInfo.peerCleared || peerInfo.subPeerCleared) {
            deletedPeers[row.id] = peerInfo;
          }
          await tx.delete(transactions).where(eq(transactions.id, row.id));
        }
        return {
          affectedCount: selected.length,
          affectedIds: selected.map((r) => r.id),
          deletedPeers,
        };
      }
    }
  });
}
