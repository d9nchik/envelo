import crypto from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import {
  accounts,
  categories,
  payeeRenamingRules,
  payees,
  plans,
  transactions,
} from "@/db/schema";
import { getCurrencyInfo } from "@/domain/currencies";
import {
  detectCsvMapping,
  findBestImportMatch,
  matchPayeeRenamingRule,
  parseCsvGrid,
  parseCsvWithMapping,
  parseOfxQfx,
  parseQif,
  type CsvMapping,
  type ParsedImportRow,
  type RenamingRuleSpec,
} from "@/domain/import-parsers";
import { isOnBudgetAccount } from "@/domain/budget-engine";
import { HttpError } from "@/lib/http";
import type { FlagColor } from "@/lib/types";
import {
  computePayeeInferredCategories,
  resolveEffectiveAutoCategoryId,
} from "./payee.service";
import { createTransaction } from "./transaction.service";

export interface ImportPreviewItem {
  index: number;
  date: string;
  rawPayee: string;
  resolvedPayeeName: string;
  resolvedPayeeId: string | null;
  categoryId: string | null;
  categoryName: string | null;
  memo: string;
  amountMilliunits: string;
  importId: string | null;
  cleared?: "uncleared" | "cleared";
  status: "new" | "duplicate" | "matched";
  matchedTransactionId: string | null;
}

export interface ImportPreviewResult {
  format: "ofx" | "qfx" | "qif" | "csv";
  csvHeaders?: string[];
  csvMapping?: CsvMapping;
  items: ImportPreviewItem[];
  counts: { total: number; newCount: number; matchedCount: number; duplicateCount: number };
}

function detectFileFormat(
  fileName: string,
  content: string,
): "ofx" | "qfx" | "qif" | "csv" {
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".qfx")) return "qfx";
  if (lower.endsWith(".ofx") || content.includes("<OFX>") || content.includes("<STMTTRN>")) {
    return "ofx";
  }
  if (lower.endsWith(".qif") || content.trimStart().startsWith("!Type:")) {
    return "qif";
  }
  return "csv";
}

/**
 * Parses an uploaded bank file (`OFX`, `QFX`, `CSV`, `QIF`), applies Payee Renaming
 * Rules & Auto-Categorization, skips duplicate `import_id`s, and finds exact-amount
 * ±10-day manual transaction matches (FR-071, Flow 6).
 */
export async function previewImportFile(
  planId: string,
  accountId: string,
  input: {
    fileName: string;
    content: string;
    csvMapping?: CsvMapping;
  },
): Promise<ImportPreviewResult> {
  const [planRow] = await db
    .select({ currencyCode: plans.currencyCode })
    .from(plans)
    .where(eq(plans.id, planId))
    .limit(1);
  if (!planRow) throw new HttpError(404, "Plan not found");

  const [accRow] = await db
    .select()
    .from(accounts)
    .where(and(eq(accounts.id, accountId), eq(accounts.planId, planId)))
    .limit(1);
  if (!accRow) throw new HttpError(404, "Account not found");

  const decimals = getCurrencyInfo(planRow.currencyCode).decimals;
  const format = detectFileFormat(input.fileName, input.content);

  let parsedRows: ParsedImportRow[] = [];
  let csvHeaders: string[] | undefined;
  let csvMapping: CsvMapping | undefined;

  if (format === "ofx" || format === "qfx") {
    parsedRows = parseOfxQfx(input.content, decimals);
  } else if (format === "qif") {
    parsedRows = parseQif(input.content, decimals);
  } else {
    const grid = parseCsvGrid(input.content);
    csvHeaders = grid[0] ?? [];
    csvMapping = input.csvMapping ?? detectCsvMapping(grid);
    parsedRows = parseCsvWithMapping(grid, csvMapping, decimals);
  }

  const [existingTxs, payeeRows, ruleRows, catRows, inferredMap] = await Promise.all([
    db.select().from(transactions).where(eq(transactions.accountId, accountId)),
    db.select().from(payees).where(eq(payees.planId, planId)),
    db
      .select({
        payeeId: payeeRenamingRules.payeeId,
        matchType: payeeRenamingRules.matchType,
        matchValue: payeeRenamingRules.matchValue,
      })
      .from(payeeRenamingRules)
      .innerJoin(payees, eq(payeeRenamingRules.payeeId, payees.id))
      .where(eq(payees.planId, planId)),
    db.select().from(categories).where(eq(categories.planId, planId)),
    computePayeeInferredCategories(planId),
  ]);

  const existingImportIds = new Set(
    existingTxs.map((t) => t.importId).filter((id): id is string => Boolean(id)),
  );
  const payeeById = new Map(payeeRows.map((p) => [p.id, p]));
  const payeeByLowerName = new Map(
    payeeRows.map((p) => [p.name.trim().toLowerCase(), p]),
  );
  const catById = new Map(catRows.map((c) => [c.id, c]));
  const catByLowerName = new Map<string, typeof catRows[number]>();
  for (const c of catRows) {
    if (!c.isCreditCardPayment) {
      catByLowerName.set(c.name.trim().toLowerCase(), c);
    }
  }

  const getPayeeEffectiveCatId = (p: typeof payeeRows[number] | undefined): string | null => {
    if (!p) return null;
    const inf = inferredMap.get(p.id)?.categoryId ?? null;
    return resolveEffectiveAutoCategoryId(
      p.autoCategorizeMode ?? "history",
      p.autoCategoryId,
      inf,
    );
  };

  const rules: RenamingRuleSpec[] = ruleRows
    .map((r) => {
      const p = payeeById.get(r.payeeId);
      if (!p) return null;
      return {
        payeeId: p.id,
        payeeName: p.name,
        autoCategoryId: getPayeeEffectiveCatId(p),
        matchType: r.matchType,
        matchValue: r.matchValue,
      };
    })
    .filter((r): r is RenamingRuleSpec => Boolean(r));

  // Track already-matched manual transactions so one manual tx matches at most one imported row
  const claimedManualIds = new Set<string>();
  const onBudget = isOnBudgetAccount(accRow.accountGroup);

  let newCount = 0;
  let matchedCount = 0;
  let duplicateCount = 0;

  const items: ImportPreviewItem[] = parsedRows.map((row, index) => {
    const isDup = Boolean(row.importId && existingImportIds.has(row.importId));

    // Apply Payee Renaming Rules -> exact Payee match -> raw name
    const ruleHit = matchPayeeRenamingRule(row.payee, rules);
    const exactPayee = !ruleHit
      ? payeeByLowerName.get(row.payee.trim().toLowerCase())
      : undefined;

    const resolvedPayeeId = ruleHit?.payeeId ?? exactPayee?.id ?? null;
    const resolvedPayeeName =
      ruleHit?.payeeName ?? exactPayee?.name ?? row.payee;

    // Optional CSV Category column match (supports "Group: Category" or "Category")
    let csvMatchedCatId: string | null = null;
    if (onBudget && row.categoryName) {
      const rawCat = row.categoryName.trim().toLowerCase();
      const tailCat = rawCat.includes(":")
        ? rawCat.split(":").pop()!.trim()
        : rawCat;
      csvMatchedCatId =
        catByLowerName.get(rawCat)?.id ??
        catByLowerName.get(tailCat)?.id ??
        null;
    }

    const autoCatId = onBudget
      ? (csvMatchedCatId ??
        ruleHit?.autoCategoryId ??
        getPayeeEffectiveCatId(exactPayee) ??
        null)
      : null;

    if (isDup) {
      duplicateCount++;
      return {
        index,
        date: row.date,
        rawPayee: row.payee,
        resolvedPayeeName,
        resolvedPayeeId,
        categoryId: autoCatId,
        categoryName: autoCatId ? (catById.get(autoCatId)?.name ?? null) : null,
        memo: row.memo,
        amountMilliunits: row.amountMilliunits.toString(),
        importId: row.importId,
        cleared: row.cleared,
        status: "duplicate",
        matchedTransactionId: null,
      };
    }

    // Attempt ±10-day exact-amount match against manual (non-imported) tx
    const candidate = findBestImportMatch(
      existingTxs,
      { date: row.date, amountMilliunits: row.amountMilliunits },
      claimedManualIds,
    );

    if (candidate) {
      claimedManualIds.add(candidate.id);
      matchedCount++;
      const catId = candidate.categoryId ?? autoCatId;
      return {
        index,
        date: row.date,
        rawPayee: row.payee,
        resolvedPayeeName,
        resolvedPayeeId,
        categoryId: catId,
        categoryName: catId ? (catById.get(catId)?.name ?? null) : null,
        memo: candidate.memo || row.memo,
        amountMilliunits: row.amountMilliunits.toString(),
        importId: row.importId,
        cleared: row.cleared,
        status: "matched",
        matchedTransactionId: candidate.id,
      };
    }

    newCount++;
    return {
      index,
      date: row.date,
      rawPayee: row.payee,
      resolvedPayeeName,
      resolvedPayeeId,
      categoryId: autoCatId,
      categoryName: autoCatId ? (catById.get(autoCatId)?.name ?? null) : null,
      memo: row.memo,
      amountMilliunits: row.amountMilliunits.toString(),
      importId: row.importId,
      cleared: row.cleared,
      status: "new",
      matchedTransactionId: null,
    };
  });

  return {
    format,
    csvHeaders,
    csvMapping,
    items,
    counts: {
      total: items.length,
      newCount,
      matchedCount,
      duplicateCount,
    },
  };
}

/**
 * Commits confirmed import rows inside an ACID transaction (Flow 6):
 * - Skips duplicates
 * - Matches & marks cleared (keeping manual category/memo, setting `approved = false`)
 * - Inserts new rows as `cleared = 'cleared'`, `approved = false` (`Needs Approval`)
 */
export async function commitImportRows(
  planId: string,
  accountId: string,
  items: Array<{
    date: string;
    resolvedPayeeId: string | null;
    resolvedPayeeName: string;
    categoryId: string | null;
    memo: string;
    amountMilliunits: bigint;
    importId: string | null;
    cleared?: "uncleared" | "cleared";
    status: "new" | "duplicate" | "matched";
    matchedTransactionId: string | null;
  }>,
): Promise<{ importedCount: number; matchedCount: number; skippedCount: number }> {
  return db.transaction(async (tx) => {
    const [acc] = await tx
      .select()
      .from(accounts)
      .where(and(eq(accounts.id, accountId), eq(accounts.planId, planId)))
      .limit(1);
    if (!acc) throw new HttpError(404, "Account not found");

    const payeeCache = new Map<string, string>();
    const existingPayees = await tx
      .select({ id: payees.id, name: payees.name })
      .from(payees)
      .where(eq(payees.planId, planId));
    for (const p of existingPayees) {
      payeeCache.set(p.name.trim().toLowerCase(), p.id);
    }

    let importedCount = 0;
    let matchedCount = 0;
    let skippedCount = 0;

    for (const item of items) {
      if (item.status === "duplicate") {
        skippedCount++;
        continue;
      }

      if (item.status === "matched" && item.matchedTransactionId) {
        await tx
          .update(transactions)
          .set({
            cleared: "cleared",
            approved: false, // Needs review/approval of match
            importId: item.importId,
            matchedTransactionId: item.matchedTransactionId,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(transactions.id, item.matchedTransactionId),
              eq(transactions.planId, planId),
            ),
          );
        matchedCount++;
        continue;
      }

      let payeeId = item.resolvedPayeeId;
      const cleanName = item.resolvedPayeeName.trim();
      if (!payeeId && cleanName) {
        const lower = cleanName.toLowerCase();
        payeeId = payeeCache.get(lower) ?? null;
        if (!payeeId) {
          const [createdPayee] = await tx
            .insert(payees)
            .values({
              planId,
              name: cleanName,
              isTransferPayee: false,
              includeInList: true,
            })
            .returning({ id: payees.id });
          if (createdPayee) {
            payeeId = createdPayee.id;
            payeeCache.set(lower, payeeId);
          }
        }
      }

      await tx.insert(transactions).values({
        planId,
        accountId,
        date: item.date,
        payeeId,
        categoryId: isOnBudgetAccount(acc.accountGroup) ? item.categoryId : null,
        memo: item.memo,
        amountMilliunits: item.amountMilliunits,
        cleared: item.cleared ?? "cleared",
        approved: false, // Needs Approval per Flow 6
        importId: item.importId,
        isSplit: false,
      });
      importedCount++;
    }

    return { importedCount, matchedCount, skippedCount };
  });
}

export interface IngestApiTransactionInput {
  accountId: string;
  date: string;
  payeeId?: string | null;
  payeeName?: string | null;
  categoryId?: string | null;
  memo?: string;
  amountMilliunits: bigint;
  cleared?: "uncleared" | "cleared" | "reconciled";
  approved?: boolean;
  flagColor?: FlagColor | null;
  importId?: string;
}

export interface IngestApiTransactionResult {
  id: string;
  duplicate: boolean;
  matched: boolean;
  needsReview: boolean;
}

/**
 * Ingests a transaction pushed via `/api/v1/plans/[planId]/transactions`:
 * 1. Idempotent deduplication via `importId`
 * 2. Applies Payee Renaming Rules & Payee Auto-Categorization (fixed / history)
 * 3. Auto-matches against an existing manual/scheduled transaction in the same
 *    account with the exact same amount within ±10 days (preserving manual payee,
 *    category, and memo; marking cleared and `approved = false` for review)
 * 4. Otherwise creates a new transaction marked with an `importId` so subsequent
 *    API pushes of the same amount do not falsely match each other
 */
export async function ingestApiTransaction(
  planId: string,
  input: IngestApiTransactionInput,
): Promise<IngestApiTransactionResult> {
  if (input.importId) {
    const [existing] = await db
      .select({ id: transactions.id })
      .from(transactions)
      .where(
        and(
          eq(transactions.planId, planId),
          eq(transactions.accountId, input.accountId),
          eq(transactions.importId, input.importId),
        ),
      )
      .limit(1);
    if (existing) {
      return {
        id: existing.id,
        duplicate: true,
        matched: false,
        needsReview: false,
      };
    }
  }

  const [accRows, existingTxs, payeeRows, ruleRows, inferredMap] =
    await Promise.all([
      db
        .select()
        .from(accounts)
        .where(
          and(eq(accounts.id, input.accountId), eq(accounts.planId, planId)),
        )
        .limit(1),
      db
        .select()
        .from(transactions)
        .where(
          and(
            eq(transactions.planId, planId),
            eq(transactions.accountId, input.accountId),
          ),
        ),
      db.select().from(payees).where(eq(payees.planId, planId)),
      db
        .select({
          payeeId: payeeRenamingRules.payeeId,
          matchType: payeeRenamingRules.matchType,
          matchValue: payeeRenamingRules.matchValue,
        })
        .from(payeeRenamingRules)
        .innerJoin(payees, eq(payeeRenamingRules.payeeId, payees.id))
        .where(eq(payees.planId, planId)),
      computePayeeInferredCategories(planId),
    ]);

  const acc = accRows[0];
  if (!acc) throw new HttpError(404, "Account not found");

  const onBudget = isOnBudgetAccount(acc.accountGroup);
  const payeeById = new Map(payeeRows.map((p) => [p.id, p]));
  const payeeByLowerName = new Map(
    payeeRows.map((p) => [p.name.trim().toLowerCase(), p]),
  );

  const getPayeeEffectiveCatId = (
    p: (typeof payeeRows)[number] | undefined,
  ): string | null => {
    if (!p) return null;
    const inf = inferredMap.get(p.id)?.categoryId ?? null;
    return resolveEffectiveAutoCategoryId(
      p.autoCategorizeMode ?? "history",
      p.autoCategoryId,
      inf,
    );
  };

  let resolvedPayeeId: string | null = input.payeeId ?? null;
  let resolvedPayeeName: string | null = input.payeeName ?? null;
  let autoCategoryId: string | null = null;

  if (resolvedPayeeId) {
    const explicitPayee = payeeById.get(resolvedPayeeId);
    if (explicitPayee) {
      resolvedPayeeName = explicitPayee.name;
      autoCategoryId = onBudget ? getPayeeEffectiveCatId(explicitPayee) : null;
    }
  } else if (input.payeeName?.trim()) {
    const rules: RenamingRuleSpec[] = ruleRows
      .map((r) => {
        const p = payeeById.get(r.payeeId);
        if (!p) return null;
        return {
          payeeId: p.id,
          payeeName: p.name,
          autoCategoryId: getPayeeEffectiveCatId(p),
          matchType: r.matchType,
          matchValue: r.matchValue,
        };
      })
      .filter((r): r is RenamingRuleSpec => Boolean(r));

    const ruleHit = matchPayeeRenamingRule(input.payeeName, rules);
    const exactPayee = !ruleHit
      ? payeeByLowerName.get(input.payeeName.trim().toLowerCase())
      : undefined;

    resolvedPayeeId = ruleHit?.payeeId ?? exactPayee?.id ?? null;
    resolvedPayeeName =
      ruleHit?.payeeName ?? exactPayee?.name ?? input.payeeName.trim();
    autoCategoryId = onBudget
      ? (ruleHit?.autoCategoryId ?? getPayeeEffectiveCatId(exactPayee) ?? null)
      : null;
  }

  const effectiveCategoryId = onBudget
    ? (input.categoryId ?? autoCategoryId ?? null)
    : null;
  const effectiveImportId = input.importId ?? `API:${crypto.randomUUID()}`;
  const approved = input.approved ?? false;

  // Attempt ±10-day exact-amount match against an existing manual/scheduled transaction
  const candidate = findBestImportMatch(existingTxs, {
    date: input.date,
    amountMilliunits: input.amountMilliunits,
  });

  if (candidate) {
    const nextCleared =
      candidate.cleared === "reconciled" || input.cleared === "reconciled"
        ? "reconciled"
        : input.cleared === "uncleared"
          ? candidate.cleared
          : "cleared";
    const resolvedPayeeObj = resolvedPayeeId
      ? payeeById.get(resolvedPayeeId)
      : undefined;
    const nextPayeeId =
      candidate.payeeId ??
      (!candidate.transferTransactionId && !resolvedPayeeObj?.isTransferPayee
        ? resolvedPayeeId
        : null);
    const nextCategoryId =
      candidate.categoryId ??
      (!candidate.isSplit && !candidate.transferTransactionId
        ? effectiveCategoryId
        : null);
    const nextMemo = candidate.memo || (input.memo ?? "");

    const [updated] = await db
      .update(transactions)
      .set({
        cleared: nextCleared,
        approved,
        importId: effectiveImportId,
        matchedTransactionId: candidate.id,
        payeeId: nextPayeeId,
        categoryId: nextCategoryId,
        memo: nextMemo,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(transactions.id, candidate.id),
          eq(transactions.planId, planId),
          isNull(transactions.importId),
          isNull(transactions.matchedTransactionId),
        ),
      )
      .returning({ id: transactions.id });

    if (updated) {
      return {
        id: updated.id,
        duplicate: false,
        matched: true,
        needsReview:
          !approved ||
          (onBudget &&
            !candidate.isSplit &&
            !candidate.transferTransactionId &&
            !nextCategoryId),
      };
    }
  }

  const created = await createTransaction(planId, {
    accountId: input.accountId,
    date: input.date,
    payeeId: resolvedPayeeId,
    payeeName: resolvedPayeeName,
    categoryId: effectiveCategoryId,
    memo: input.memo ?? "",
    amountMilliunits: input.amountMilliunits,
    cleared: input.cleared ?? "uncleared",
    approved,
    flagColor: input.flagColor ?? null,
  });

  await db
    .update(transactions)
    .set({ importId: effectiveImportId })
    .where(eq(transactions.id, created.id));

  const resolvedPayeeObj = resolvedPayeeId
    ? payeeById.get(resolvedPayeeId)
    : undefined;
  const isTransfer = Boolean(resolvedPayeeObj?.isTransferPayee);

  return {
    id: created.id,
    duplicate: false,
    matched: false,
    needsReview:
      !approved || (onBudget && !isTransfer && !effectiveCategoryId),
  };
}
