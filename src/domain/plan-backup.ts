import { gunzipSync, gzipSync } from "node:zlib";
import { z } from "zod";

const bigintStringSchema = z
  .string()
  .regex(/^-?\d+$/, "Expected integer milliunits string");

const isoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD");

const monthKeySchema = z.string().regex(/^\d{4}-\d{2}$/, "Expected YYYY-MM");

const flagColorSchema = z.enum([
  "red",
  "orange",
  "yellow",
  "green",
  "blue",
  "purple",
]);

const currencyPlacementSchema = z.enum(["before", "after", "hidden"]);
const numberFormatSchema = z.enum([
  "comma_dot",
  "dot_comma",
  "space_dot",
  "apostrophe_dot",
  "space_dash",
  "space_comma",
  "comma_slash",
  "indian_comma_dot",
]);
const dateFormatSchema = z.enum([
  "YYYY/MM/DD",
  "YYYY-MM-DD",
  "DD-MM-YYYY",
  "DD/MM/YYYY",
  "DD.MM.YYYY",
  "MM/DD/YYYY",
  "YYYY.MM.DD",
]);

const accountGroupSchema = z.enum(["cash", "credit", "loan", "tracking"]);
const accountTypeSchema = z.enum([
  "checking",
  "savings",
  "cash",
  "credit_card",
  "line_of_credit",
  "mortgage",
  "auto_loan",
  "student_loan",
  "personal_loan",
  "medical_debt",
  "other_debt",
  "asset",
  "liability",
]);

const clearedStatusSchema = z.enum(["uncleared", "cleared", "reconciled"]);

const scheduledFrequencySchema = z.enum([
  "never",
  "daily",
  "weekly",
  "every_other_week",
  "twice_a_month",
  "every_4_weeks",
  "monthly",
  "every_other_month",
  "every_3_months",
  "every_4_months",
  "twice_a_year",
  "yearly",
  "every_other_year",
]);

export const PLAN_BACKUP_FORMAT = "envelo-plan-backup" as const;
export const PLAN_BACKUP_SCHEMA_VERSION = 1 as const;

export const PlanBackupV1Schema = z.object({
  format: z.literal(PLAN_BACKUP_FORMAT),
  schemaVersion: z.literal(PLAN_BACKUP_SCHEMA_VERSION),
  exportedAt: z.string(),
  appVersion: z.string().default("0.1.0"),
  plan: z.object({
    name: z.string().min(1).max(160),
    currencyCode: z.string().min(3).max(6),
    currencyPlacement: currencyPlacementSchema,
    numberFormat: numberFormatSchema,
    dateFormat: dateFormatSchema,
    expectedMonthlyIncomeMilliunits: bigintStringSchema.default("0"),
  }),
  flagLabels: z
    .array(
      z.object({
        color: flagColorSchema,
        label: z.string(),
      }),
    )
    .default([]),
  focusedViews: z
    .array(
      z.object({
        id: z.string().min(1),
        name: z.string().min(1),
        icon: z.string().nullable().default(null),
        sortOrder: z.number().int().default(0),
        categoryIds: z.array(z.string()).default([]),
      }),
    )
    .default([]),
  accounts: z
    .array(
      z.object({
        id: z.string().min(1),
        name: z.string().min(1),
        note: z.string().default(""),
        starred: z.boolean().default(false),
        closed: z.boolean().default(false),
        sortOrder: z.number().int().default(0),
        accountGroup: accountGroupSchema,
        accountType: accountTypeSchema,
        paymentCategoryId: z.string().nullable().default(null),
        pairedCategoryId: z.string().nullable().default(null),
        interestRateBps: z.number().int().nullable().default(null),
        minimumPaymentMilliunits: bigintStringSchema.nullable().default(null),
        escrowMilliunits: bigintStringSchema.nullable().default(null),
        lastReconciledAt: z.string().nullable().default(null),
      }),
    )
    .default([]),
  categoryGroups: z
    .array(
      z.object({
        id: z.string().min(1),
        name: z.string().min(1),
        isSystem: z.boolean().default(false),
        systemType: z
          .enum(["internal", "credit_card_payments", "hidden"])
          .nullable()
          .default(null),
        sortOrder: z.number().int().default(0),
        collapsed: z.boolean().default(false),
      }),
    )
    .default([]),
  categories: z
    .array(
      z.object({
        id: z.string().min(1),
        groupId: z.string().min(1),
        name: z.string().min(1),
        note: z.string().default(""),
        hidden: z.boolean().default(false),
        sortOrder: z.number().int().default(0),
        isCreditCardPayment: z.boolean().default(false),
        linkedAccountId: z.string().nullable().default(null),
        systemType: z.enum(["rta_inflow"]).nullable().default(null),
      }),
    )
    .default([]),
  targets: z
    .array(
      z.object({
        id: z.string().min(1),
        categoryId: z.string().min(1),
        cadence: z.enum(["weekly", "monthly", "yearly", "custom"]),
        behavior: z.enum([
          "set_aside",
          "refill",
          "balance",
          "debt_payoff_by_date",
          "debt_pay_monthly",
        ]),
        targetAmountMilliunits: bigintStringSchema,
        dayOfWeek: z.number().int().nullable().default(null),
        dayOfMonth: z.number().int().nullable().default(null),
        isLastDayOfMonth: z.boolean().default(false),
        dueDate: isoDateSchema.nullable().default(null),
        repeatEveryN: z.number().int().nullable().default(null),
        repeatUnit: z.enum(["month", "year"]).nullable().default(null),
      }),
    )
    .default([]),
  budgetMonths: z
    .array(
      z.object({
        monthKey: monthKeySchema,
        note: z.string().default(""),
      }),
    )
    .default([]),
  categoryMonthBudgets: z
    .array(
      z.object({
        categoryId: z.string().min(1),
        monthKey: monthKeySchema,
        assignedMilliunits: bigintStringSchema,
        targetSnoozed: z.boolean().default(false),
      }),
    )
    .default([]),
  payees: z
    .array(
      z.object({
        id: z.string().min(1),
        name: z.string().min(1),
        isTransferPayee: z.boolean().default(false),
        transferAccountId: z.string().nullable().default(null),
        autoCategoryId: z.string().nullable().default(null),
        autoCategorizeMode: z
          .enum(["history", "fixed", "disabled"])
          .default("history"),
        includeInList: z.boolean().default(true),
      }),
    )
    .default([]),
  payeeRenamingRules: z
    .array(
      z.object({
        id: z.string().min(1),
        payeeId: z.string().min(1),
        matchType: z.enum(["equals", "contains", "starts_with", "ends_with"]),
        matchValue: z.string().min(1),
      }),
    )
    .default([]),
  transactions: z
    .array(
      z.object({
        id: z.string().min(1),
        accountId: z.string().min(1),
        date: isoDateSchema,
        payeeId: z.string().nullable().default(null),
        categoryId: z.string().nullable().default(null),
        memo: z.string().default(""),
        amountMilliunits: bigintStringSchema,
        cleared: clearedStatusSchema.default("uncleared"),
        approved: z.boolean().default(true),
        flagColor: flagColorSchema.nullable().default(null),
        isSplit: z.boolean().default(false),
        transferTransactionId: z.string().nullable().default(null),
        transferSubTransactionId: z.string().nullable().default(null),
        importId: z.string().nullable().default(null),
        matchedTransactionId: z.string().nullable().default(null),
      }),
    )
    .default([]),
  subTransactions: z
    .array(
      z.object({
        id: z.string().min(1),
        transactionId: z.string().min(1),
        categoryId: z.string().nullable().default(null),
        payeeId: z.string().nullable().default(null),
        memo: z.string().default(""),
        amountMilliunits: bigintStringSchema,
        transferTransactionId: z.string().nullable().default(null),
      }),
    )
    .default([]),
  scheduledTransactions: z
    .array(
      z.object({
        id: z.string().min(1),
        accountId: z.string().min(1),
        nextOccurrenceDate: isoDateSchema,
        frequency: scheduledFrequencySchema.default("never"),
        payeeId: z.string().nullable().default(null),
        categoryId: z.string().nullable().default(null),
        memo: z.string().default(""),
        amountMilliunits: bigintStringSchema,
        flagColor: flagColorSchema.nullable().default(null),
        isSplit: z.boolean().default(false),
      }),
    )
    .default([]),
  scheduledSubTransactions: z
    .array(
      z.object({
        id: z.string().min(1),
        scheduledTransactionId: z.string().min(1),
        categoryId: z.string().nullable().default(null),
        payeeId: z.string().nullable().default(null),
        memo: z.string().default(""),
        amountMilliunits: bigintStringSchema,
      }),
    )
    .default([]),
});

export type PlanBackupV1 = z.infer<typeof PlanBackupV1Schema>;

export interface PlanBackupSummary {
  schemaVersion: number;
  exportedAt: string;
  planName: string;
  currencyCode: string;
  accountCount: number;
  categoryGroupCount: number;
  categoryCount: number;
  targetCount: number;
  assignmentCount: number;
  transactionCount: number;
  subTransactionCount: number;
  scheduledCount: number;
  payeeCount: number;
  renamingRuleCount: number;
  focusedViewCount: number;
  dateRange: { minDate: string | null; maxDate: string | null };
  warnings: string[];
}

export function encodePlanBackupGzip(backup: PlanBackupV1): Uint8Array {
  const json = JSON.stringify(backup);
  const gz = gzipSync(Buffer.from(json, "utf-8"));
  return new Uint8Array(gz.buffer, gz.byteOffset, gz.byteLength);
}

export function parsePlanBackupBuffer(
  bytes: Uint8Array,
  maxBytes = 50 * 1024 * 1024,
): PlanBackupV1 {
  if (bytes.length === 0) {
    throw new Error("Backup file is empty");
  }

  const isGzip = bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
  let text: string;
  try {
    if (isGzip) {
      const unzipped = gunzipSync(bytes, { maxOutputLength: maxBytes });
      text = unzipped.toString("utf-8");
    } else {
      if (bytes.length > maxBytes) {
        throw new Error("Backup file exceeds maximum supported size");
      }
      text = new TextDecoder("utf-8").decode(bytes);
    }
  } catch (err) {
    throw new Error(
      err instanceof Error
        ? `Could not decompress backup file: ${err.message}`
        : "Could not decompress backup file",
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("Backup file is not valid JSON");
  }

  if (
    parsed &&
    typeof parsed === "object" &&
    "schemaVersion" in parsed &&
    (parsed as { schemaVersion?: unknown }).schemaVersion !==
      PLAN_BACKUP_SCHEMA_VERSION
  ) {
    throw new Error(
      `Unsupported backup schema version: ${String((parsed as { schemaVersion?: unknown }).schemaVersion)} (expected ${PLAN_BACKUP_SCHEMA_VERSION})`,
    );
  }

  const result = PlanBackupV1Schema.safeParse(parsed);
  if (!result.success) {
    const firstIssue = result.error.issues[0];
    const loc = firstIssue?.path.join(".") || "root";
    throw new Error(
      `Invalid Envelo backup format at ${loc}: ${firstIssue?.message ?? "schema validation failed"}`,
    );
  }

  return result.data;
}

export function summarizePlanBackup(backup: PlanBackupV1): PlanBackupSummary {
  let minDate: string | null = null;
  let maxDate: string | null = null;
  for (const tx of backup.transactions) {
    if (!minDate || tx.date < minDate) minDate = tx.date;
    if (!maxDate || tx.date > maxDate) maxDate = tx.date;
  }

  const warnings: string[] = [];
  const hasRta = backup.categories.some((c) => c.systemType === "rta_inflow");
  if (!hasRta) {
    warnings.push(
      "Backup does not contain an explicit Ready to Assign system category; one will be created automatically on restore.",
    );
  }

  const userGroups = backup.categoryGroups.filter((g) => !g.isSystem);
  const userCategories = backup.categories.filter(
    (c) => c.systemType !== "rta_inflow" && !c.isCreditCardPayment,
  );

  return {
    schemaVersion: backup.schemaVersion,
    exportedAt: backup.exportedAt,
    planName: backup.plan.name,
    currencyCode: backup.plan.currencyCode,
    accountCount: backup.accounts.length,
    categoryGroupCount: userGroups.length,
    categoryCount: userCategories.length,
    targetCount: backup.targets.length,
    assignmentCount: backup.categoryMonthBudgets.length,
    transactionCount: backup.transactions.length,
    subTransactionCount: backup.subTransactions.length,
    scheduledCount: backup.scheduledTransactions.length,
    payeeCount: backup.payees.length,
    renamingRuleCount: backup.payeeRenamingRules.length,
    focusedViewCount: backup.focusedViews.length,
    dateRange: { minDate, maxDate },
    warnings,
  };
}
