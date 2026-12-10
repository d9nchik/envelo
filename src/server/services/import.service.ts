import { and, eq } from "drizzle-orm";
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
import {
  computePayeeInferredCategories,
  resolveEffectiveAutoCategoryId,
} from "./payee.service";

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

function dateDistanceDays(a: string, b: string): number {
  const ta = new Date(`${a}T00:00:00Z`).getTime();
  const tb = new Date(`${b}T00:00:00Z`).getTime();
  return Math.abs(Math.round((ta - tb) / (1000 * 60 * 60 * 24)));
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

    // Attempt ±10-day exact-amount match against manual (non-imported) uncleared/unapproved tx
    const candidate = existingTxs.find(
      (t) =>
        !t.importId &&
        !claimedManualIds.has(t.id) &&
        t.cleared !== "reconciled" &&
        t.amountMilliunits === row.amountMilliunits &&
        dateDistanceDays(t.date, row.date) <= 10,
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
