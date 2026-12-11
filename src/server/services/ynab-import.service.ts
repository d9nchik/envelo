import crypto from "node:crypto";
import { db } from "@/db";
import {
  accounts,
  categories,
  categoryGroups,
  categoryMonthBudgets,
  flagLabels,
  payees,
  planMembers,
  plans,
  scheduledSubTransactions,
  scheduledTransactions,
  subTransactions,
  transactions,
} from "@/db/schema";
import {
  parseYnabExportZip,
  toYnabImportPreviewDTO,
  type YnabFutureTransactionsMode,
  type YnabImportPreviewDTO,
  type YnabParsedPlan,
} from "@/domain/ynab-import";
import type {
  CurrencyPlacement,
  DateFormatId,
  NumberFormatId,
} from "@/domain/formatting";
import { HttpError } from "@/lib/http";
import {
  DEFAULT_FLAG_LABELS,
  FLAG_COLORS,
  type AccountGroup,
  type AccountType,
  type PlanDTO,
} from "@/lib/types";
import { toPlanDTO } from "./plan.service";

export interface YnabCommitOptions {
  planName?: string;
  currencyCode?: string;
  currencyPlacement?: CurrencyPlacement;
  numberFormat?: NumberFormatId;
  dateFormat?: DateFormatId;
  futureTransactionsMode?: YnabFutureTransactionsMode;
  accountOverrides?: Record<
    string,
    { accountGroup: AccountGroup; accountType: AccountType }
  >;
}

export function previewYnabExportZip(
  zipBytes: Uint8Array,
  overrides?: {
    dateFormat?: DateFormatId;
    currencyCode?: string;
    planName?: string;
    futureTransactionsMode?: YnabFutureTransactionsMode;
  },
): YnabImportPreviewDTO {
  try {
    const parsed = parseYnabExportZip(zipBytes, overrides);
    return toYnabImportPreviewDTO(parsed);
  } catch (err) {
    throw new HttpError(
      400,
      err instanceof Error ? err.message : "Could not parse YNAB ZIP archive",
      "INVALID_YNAB_ZIP",
    );
  }
}

function isRtaMatch(
  groupName: string | null,
  categoryName: string | null,
): boolean {
  const g = (groupName ?? "").trim().toLowerCase();
  const c = (categoryName ?? "").trim().toLowerCase();
  return (
    c === "ready to assign" ||
    c === "to be budgeted" ||
    c === "inflow: ready to assign" ||
    (g === "inflow" && (c === "ready to assign" || c === "to be budgeted"))
  );
}

/**
 * Atomically creates a brand-new Envelo Plan from a YNAB Export Plan ZIP archive
 * (`*-Plan.csv` + `*-Register.csv`), populating Accounts, Credit Card payment
 * categories, Category Groups, Categories, Payees, Transfers, Splits, Flags,
 * Cleared/Reconciled states, and historical monthly Assignments (FR-116).
 */
export async function commitYnabExportZip(
  userId: string,
  zipBytes: Uint8Array,
  options?: YnabCommitOptions,
): Promise<{ plan: PlanDTO; preview: YnabImportPreviewDTO }> {
  let parsed: YnabParsedPlan;
  try {
    parsed = parseYnabExportZip(zipBytes, {
      planName: options?.planName,
      currencyCode: options?.currencyCode,
      dateFormat: options?.dateFormat,
      futureTransactionsMode: options?.futureTransactionsMode,
    });
  } catch (err) {
    throw new HttpError(
      400,
      err instanceof Error ? err.message : "Could not parse YNAB ZIP archive",
      "INVALID_YNAB_ZIP",
    );
  }

  const preview = toYnabImportPreviewDTO(parsed);
  const planName = options?.planName?.trim() || parsed.planName;
  const currencyCode = (options?.currencyCode || parsed.currencyCode).toUpperCase();
  const currencyPlacement =
    options?.currencyPlacement ?? parsed.currencyPlacement;
  const numberFormat = options?.numberFormat ?? parsed.numberFormat;
  const dateFormat = options?.dateFormat ?? parsed.dateFormat;

  const createdPlan = await db.transaction(async (tx) => {
    const [plan] = await tx
      .insert(plans)
      .values({
        ownerId: userId,
        name: planName,
        currencyCode,
        currencyPlacement,
        numberFormat,
        dateFormat,
      })
      .returning();

    if (!plan) {
      throw new HttpError(500, "Failed to create plan from YNAB export");
    }

    await tx.insert(planMembers).values({
      planId: plan.id,
      userId,
      role: "owner",
    });

    await tx.insert(flagLabels).values(
      FLAG_COLORS.map((color) => ({
        planId: plan.id,
        color,
        label: DEFAULT_FLAG_LABELS[color],
      })),
    );

    // System category groups
    const internalGroupId = crypto.randomUUID();
    const ccGroupId = crypto.randomUUID();
    const rtaCategoryId = crypto.randomUUID();

    await tx.insert(categoryGroups).values([
      {
        id: internalGroupId,
        planId: plan.id,
        name: "Internal Master Category",
        isSystem: true,
        systemType: "internal",
        sortOrder: -20,
      },
      {
        id: ccGroupId,
        planId: plan.id,
        name: "Credit Card Payments",
        isSystem: true,
        systemType: "credit_card_payments",
        sortOrder: -10,
      },
    ]);

    await tx.insert(categories).values({
      id: rtaCategoryId,
      planId: plan.id,
      groupId: internalGroupId,
      name: "Inflow: Ready to Assign",
      systemType: "rta_inflow",
      sortOrder: 0,
    });

    // User Category Groups & Categories
    // lookup key: `${groupLower}::${catLower}` -> categoryId, plus fallback by catLower
    const catByGroupAndName = new Map<string, string>();
    const catByNameFallback = new Map<string, string>();

    const groupInserts: Array<typeof categoryGroups.$inferInsert> = [];
    const catInserts: Array<typeof categories.$inferInsert> = [];

    parsed.categoryGroups.forEach((grp, gIdx) => {
      const gid = crypto.randomUUID();
      groupInserts.push({
        id: gid,
        planId: plan.id,
        name: grp.name,
        isSystem: false,
        systemType: null,
        sortOrder: (gIdx + 1) * 10,
      });

      grp.categories.forEach((cName, cIdx) => {
        const cid = crypto.randomUUID();
        catInserts.push({
          id: cid,
          planId: plan.id,
          groupId: gid,
          name: cName,
          sortOrder: (cIdx + 1) * 10,
        });
        catByGroupAndName.set(
          `${grp.name.toLowerCase()}::${cName.toLowerCase()}`,
          cid,
        );
        if (!catByNameFallback.has(cName.toLowerCase())) {
          catByNameFallback.set(cName.toLowerCase(), cid);
        }
      });
    });

    if (groupInserts.length > 0) {
      await tx.insert(categoryGroups).values(groupInserts);
    }

    // Hidden Categories from YNAB ("Hidden Categories" group -> hidden: true categories)
    if (parsed.hiddenCategories.length > 0) {
      const hiddenGroupId = crypto.randomUUID();
      await tx.insert(categoryGroups).values({
        id: hiddenGroupId,
        planId: plan.id,
        name: "Hidden Categories",
        isSystem: true,
        systemType: "hidden",
        sortOrder: 9999,
      });

      parsed.hiddenCategories.forEach((hName, hIdx) => {
        const cid = crypto.randomUUID();
        catInserts.push({
          id: cid,
          planId: plan.id,
          groupId: hiddenGroupId,
          name: hName,
          hidden: true,
          sortOrder: (hIdx + 1) * 10,
        });
        catByGroupAndName.set(
          `hidden categories::${hName.toLowerCase()}`,
          cid,
        );
        if (!catByNameFallback.has(hName.toLowerCase())) {
          catByNameFallback.set(hName.toLowerCase(), cid);
        }
      });
    }

    if (catInserts.length > 0) {
      await tx.insert(categories).values(catInserts);
    }

    // Accounts + Credit Card Payment Categories + Transfer Payees
    const accountIdByName = new Map<string, string>();
    const transferPayeeIdByAccName = new Map<string, string>();
    const ccPaymentCatIdByAccName = new Map<string, string>();

    const accountInserts: Array<typeof accounts.$inferInsert> = [];
    const ccCatInserts: Array<typeof categories.$inferInsert> = [];
    const transferPayeeInserts: Array<typeof payees.$inferInsert> = [];

    parsed.accounts.forEach((acc, aIdx) => {
      const ov = options?.accountOverrides?.[acc.name];
      const accountGroup = ov?.accountGroup ?? acc.inferredGroup;
      const accountType = ov?.accountType ?? acc.inferredType;
      const accId = crypto.randomUUID();
      accountIdByName.set(acc.name, accId);

      let paymentCategoryId: string | null = null;
      if (accountGroup === "credit") {
        paymentCategoryId = crypto.randomUUID();
        ccPaymentCatIdByAccName.set(acc.name.toLowerCase(), paymentCategoryId);
        ccCatInserts.push({
          id: paymentCategoryId,
          planId: plan.id,
          groupId: ccGroupId,
          name: acc.name,
          isCreditCardPayment: true,
          linkedAccountId: accId,
          sortOrder: (aIdx + 1) * 10,
        });
      }

      accountInserts.push({
        id: accId,
        planId: plan.id,
        name: acc.name,
        accountGroup,
        accountType,
        paymentCategoryId,
        sortOrder: (aIdx + 1) * 10,
      });

      const transferPayeeId = crypto.randomUUID();
      transferPayeeIdByAccName.set(acc.name, transferPayeeId);
      transferPayeeInserts.push({
        id: transferPayeeId,
        planId: plan.id,
        name: `Transfer : ${acc.name}`,
        isTransferPayee: true,
        transferAccountId: accId,
        includeInList: true,
      });
    });

    if (accountInserts.length > 0) {
      await tx.insert(accounts).values(accountInserts);
    }
    if (ccCatInserts.length > 0) {
      await tx.insert(categories).values(ccCatInserts);
    }
    if (transferPayeeInserts.length > 0) {
      await tx.insert(payees).values(transferPayeeInserts);
    }

    // Collect & insert unique regular Payees
    const regularPayeeIdByLower = new Map<string, string>();
    const regularPayeeInserts: Array<typeof payees.$inferInsert> = [];
    const ensurePayee = (name: string | null): string | null => {
      if (!name) return null;
      const trimmed = name.trim();
      if (!trimmed) return null;
      const lower = trimmed.toLowerCase();
      const existing = regularPayeeIdByLower.get(lower);
      if (existing) return existing;
      const pid = crypto.randomUUID();
      regularPayeeIdByLower.set(lower, pid);
      regularPayeeInserts.push({
        id: pid,
        planId: plan.id,
        name: trimmed,
        isTransferPayee: false,
        includeInList: true,
      });
      return pid;
    };

    for (const t of parsed.transactions) {
      if (t.payeeName) ensurePayee(t.payeeName);
      for (const s of t.subTransactions) {
        if (s.payeeName) ensurePayee(s.payeeName);
      }
    }
    for (const st of parsed.scheduledTransactions) {
      if (st.payeeName) ensurePayee(st.payeeName);
      for (const s of st.subTransactions) {
        if (s.payeeName) ensurePayee(s.payeeName);
      }
    }

    if (regularPayeeInserts.length > 0) {
      const CHUNK = 500;
      for (let i = 0; i < regularPayeeInserts.length; i += CHUNK) {
        await tx.insert(payees).values(regularPayeeInserts.slice(i, i + CHUNK));
      }
    }

    // Category lookup helper
    const resolveCategoryId = (
      groupName: string | null,
      catName: string | null,
    ): string | null => {
      if (isRtaMatch(groupName, catName)) return rtaCategoryId;
      if (
        groupName &&
        catName &&
        groupName.trim().toLowerCase() === "credit card payments"
      ) {
        return ccPaymentCatIdByAccName.get(catName.trim().toLowerCase()) ?? null;
      }
      if (groupName && catName) {
        const exact = catByGroupAndName.get(
          `${groupName.trim().toLowerCase()}::${catName.trim().toLowerCase()}`,
        );
        if (exact) return exact;
      }
      if (catName) {
        return catByNameFallback.get(catName.trim().toLowerCase()) ?? null;
      }
      return null;
    };

    // Historical Monthly Assignments (deduplicate by categoryId + monthKey)
    const assignmentAgg = new Map<
      string,
      { categoryId: string; monthKey: string; assignedMilliunits: bigint }
    >();
    for (const a of parsed.assignments) {
      const cid = resolveCategoryId(a.groupName, a.categoryName);
      if (!cid || cid === rtaCategoryId) continue;
      const key = `${cid}::${a.monthKey}`;
      const existing = assignmentAgg.get(key);
      if (existing) {
        existing.assignedMilliunits += a.assignedMilliunits;
      } else {
        assignmentAgg.set(key, {
          categoryId: cid,
          monthKey: a.monthKey,
          assignedMilliunits: a.assignedMilliunits,
        });
      }
    }

    const assignmentRows = Array.from(assignmentAgg.values());
    if (assignmentRows.length > 0) {
      const CHUNK = 500;
      for (let i = 0; i < assignmentRows.length; i += CHUNK) {
        await tx.insert(categoryMonthBudgets).values(
          assignmentRows.slice(i, i + CHUNK).map((a) => ({
            planId: plan.id,
            categoryId: a.categoryId,
            monthKey: a.monthKey,
            assignedMilliunits: a.assignedMilliunits,
            targetSnoozed: false,
          })),
        );
      }
    }

    // Transactions & Splits (with paired transfer UUIDs pre-mapped)
    const txUuidByTempId = new Map<string, string>();
    for (const t of parsed.transactions) {
      txUuidByTempId.set(t.tempId, crypto.randomUUID());
    }

    const txInserts: Array<typeof transactions.$inferInsert> = [];
    const subInserts: Array<typeof subTransactions.$inferInsert> = [];

    for (const t of parsed.transactions) {
      const accId = accountIdByName.get(t.accountName);
      if (!accId) continue;

      const txId = txUuidByTempId.get(t.tempId)!;
      const pairedId = t.pairedTransferTempId
        ? (txUuidByTempId.get(t.pairedTransferTempId) ?? null)
        : null;

      let payeeId: string | null = null;
      if (t.transferTargetAccountName && pairedId) {
        payeeId =
          transferPayeeIdByAccName.get(t.transferTargetAccountName) ?? null;
      } else if (t.payeeName) {
        payeeId = ensurePayee(t.payeeName);
      }

      const categoryId = t.isSplit
        ? null
        : resolveCategoryId(t.categoryGroupName, t.categoryName);

      txInserts.push({
        id: txId,
        planId: plan.id,
        accountId: accId,
        date: t.date,
        payeeId,
        categoryId,
        memo: t.memo,
        amountMilliunits: t.amountMilliunits,
        cleared: t.cleared,
        approved: true,
        flagColor: t.flagColor,
        isSplit: t.isSplit && t.subTransactions.length > 0,
        transferTransactionId: pairedId,
      });

      if (t.isSplit && t.subTransactions.length > 0) {
        for (const s of t.subTransactions) {
          const subPayeeId = s.transferTargetAccountName
            ? (transferPayeeIdByAccName.get(s.transferTargetAccountName) ?? null)
            : ensurePayee(s.payeeName);
          subInserts.push({
            planId: plan.id,
            transactionId: txId,
            categoryId: resolveCategoryId(s.categoryGroupName, s.categoryName),
            payeeId: subPayeeId,
            memo: s.memo,
            amountMilliunits: s.amountMilliunits,
          });
        }
      }
    }

    if (txInserts.length > 0) {
      const CHUNK = 500;
      for (let i = 0; i < txInserts.length; i += CHUNK) {
        await tx.insert(transactions).values(txInserts.slice(i, i + CHUNK));
      }
    }
    if (subInserts.length > 0) {
      const CHUNK = 500;
      for (let i = 0; i < subInserts.length; i += CHUNK) {
        await tx.insert(subTransactions).values(subInserts.slice(i, i + CHUNK));
      }
    }

    // Future / Scheduled transactions (parsed when futureTransactionsMode === "scheduled")
    if (parsed.scheduledTransactions.length > 0) {
      const schedInserts: Array<typeof scheduledTransactions.$inferInsert> = [];
      const schedSubInserts: Array<typeof scheduledSubTransactions.$inferInsert> = [];

      for (const st of parsed.scheduledTransactions) {
        const accId = accountIdByName.get(st.accountName);
        if (!accId) continue;

        const schedId = crypto.randomUUID();
        let payeeId: string | null = null;
        if (st.transferTargetAccountName) {
          payeeId =
            transferPayeeIdByAccName.get(st.transferTargetAccountName) ?? null;
        } else if (st.payeeName) {
          payeeId = ensurePayee(st.payeeName);
        }

        const isSplit = st.isSplit && st.subTransactions.length > 0;
        const categoryId = isSplit
          ? null
          : resolveCategoryId(st.categoryGroupName, st.categoryName);

        schedInserts.push({
          id: schedId,
          planId: plan.id,
          accountId: accId,
          nextOccurrenceDate: st.date,
          frequency: "never",
          payeeId,
          categoryId,
          memo: st.memo,
          amountMilliunits: st.amountMilliunits,
          flagColor: st.flagColor,
          isSplit,
        });

        if (isSplit) {
          for (const s of st.subTransactions) {
            const subPayeeId = s.transferTargetAccountName
              ? (transferPayeeIdByAccName.get(s.transferTargetAccountName) ?? null)
              : ensurePayee(s.payeeName);
            schedSubInserts.push({
              planId: plan.id,
              scheduledTransactionId: schedId,
              categoryId: resolveCategoryId(s.categoryGroupName, s.categoryName),
              payeeId: subPayeeId,
              memo: s.memo,
              amountMilliunits: s.amountMilliunits,
            });
          }
        }
      }

      if (schedInserts.length > 0) {
        const CHUNK = 500;
        for (let i = 0; i < schedInserts.length; i += CHUNK) {
          await tx
            .insert(scheduledTransactions)
            .values(schedInserts.slice(i, i + CHUNK));
        }
      }
      if (schedSubInserts.length > 0) {
        const CHUNK = 500;
        for (let i = 0; i < schedSubInserts.length; i += CHUNK) {
          await tx
            .insert(scheduledSubTransactions)
            .values(schedSubInserts.slice(i, i + CHUNK));
        }
      }
    }

    return toPlanDTO(plan);
  });

  return { plan: createdPlan, preview };
}
