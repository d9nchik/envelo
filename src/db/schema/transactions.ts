import {
  bigint,
  boolean,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { flagColorEnum, plans } from "./plans";
import { accounts } from "./accounts";
import { categories } from "./budget";

export const clearedStatusEnum = pgEnum("cleared_status", [
  "uncleared",
  "cleared",
  "reconciled",
]);

export const payeeMatchTypeEnum = pgEnum("payee_match_type", [
  "equals",
  "contains",
  "starts_with",
  "ends_with",
]);

export const payeeAutoCategorizeModeEnum = pgEnum("payee_auto_categorize_mode", [
  "history",
  "fixed",
  "disabled",
]);

export const scheduledFrequencyEnum = pgEnum("scheduled_frequency", [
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

export const payees = pgTable(
  "payees",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    planId: uuid("plan_id")
      .notNull()
      .references(() => plans.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    isTransferPayee: boolean("is_transfer_payee").default(false).notNull(),
    transferAccountId: uuid("transfer_account_id").references(() => accounts.id, {
      onDelete: "cascade",
    }),
    autoCategoryId: uuid("auto_category_id").references(() => categories.id, {
      onDelete: "set null",
    }),
    autoCategorizeMode: payeeAutoCategorizeModeEnum("auto_categorize_mode")
      .default("history")
      .notNull(),
    includeInList: boolean("include_in_list").default(true).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("payees_plan_id_idx").on(table.planId)],
);

export const payeeRenamingRules = pgTable(
  "payee_renaming_rules",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    payeeId: uuid("payee_id")
      .notNull()
      .references(() => payees.id, { onDelete: "cascade" }),
    matchType: payeeMatchTypeEnum("match_type").notNull(),
    matchValue: text("match_value").notNull(),
  },
  (table) => [index("payee_renaming_rules_payee_id_idx").on(table.payeeId)],
);

export const transactions = pgTable(
  "transactions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    planId: uuid("plan_id")
      .notNull()
      .references(() => plans.id, { onDelete: "cascade" }),
    accountId: uuid("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    date: text("date").notNull(), // YYYY-MM-DD
    payeeId: uuid("payee_id").references(() => payees.id, { onDelete: "set null" }),
    categoryId: uuid("category_id").references(() => categories.id, {
      onDelete: "set null",
    }),
    memo: text("memo").default("").notNull(),
    amountMilliunits: bigint("amount_milliunits", { mode: "bigint" }).notNull(),
    cleared: clearedStatusEnum("cleared").default("uncleared").notNull(),
    approved: boolean("approved").default(true).notNull(),
    flagColor: flagColorEnum("flag_color"),
    isSplit: boolean("is_split").default(false).notNull(),
    transferTransactionId: uuid("transfer_transaction_id"),
    transferSubTransactionId: uuid("transfer_sub_transaction_id"),
    importId: text("import_id"),
    clientMutationId: uuid("client_mutation_id"),
    matchedTransactionId: uuid("matched_transaction_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("transactions_plan_date_idx").on(table.planId, table.date),
    index("transactions_account_date_idx").on(table.accountId, table.date),
    index("transactions_plan_cat_date_idx").on(table.planId, table.categoryId, table.date),
    index("transactions_account_import_idx").on(table.accountId, table.importId),
    uniqueIndex("transactions_plan_client_mutation_uidx").on(
      table.planId,
      table.clientMutationId,
    ),
  ],
);

export const subTransactions = pgTable(
  "sub_transactions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    planId: uuid("plan_id")
      .notNull()
      .references(() => plans.id, { onDelete: "cascade" }),
    transactionId: uuid("transaction_id")
      .notNull()
      .references(() => transactions.id, { onDelete: "cascade" }),
    categoryId: uuid("category_id").references(() => categories.id, {
      onDelete: "set null",
    }),
    payeeId: uuid("payee_id").references(() => payees.id, { onDelete: "set null" }),
    memo: text("memo").default("").notNull(),
    amountMilliunits: bigint("amount_milliunits", { mode: "bigint" }).notNull(),
    transferTransactionId: uuid("transfer_transaction_id"),
  },
  (table) => [
    index("sub_transactions_tx_idx").on(table.transactionId),
    index("sub_transactions_plan_cat_idx").on(table.planId, table.categoryId),
  ],
);

export const scheduledTransactions = pgTable(
  "scheduled_transactions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    planId: uuid("plan_id")
      .notNull()
      .references(() => plans.id, { onDelete: "cascade" }),
    accountId: uuid("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    nextOccurrenceDate: text("next_occurrence_date").notNull(), // YYYY-MM-DD
    frequency: scheduledFrequencyEnum("frequency").default("never").notNull(),
    payeeId: uuid("payee_id").references(() => payees.id, { onDelete: "set null" }),
    categoryId: uuid("category_id").references(() => categories.id, {
      onDelete: "set null",
    }),
    memo: text("memo").default("").notNull(),
    amountMilliunits: bigint("amount_milliunits", { mode: "bigint" }).notNull(),
    flagColor: flagColorEnum("flag_color"),
    isSplit: boolean("is_split").default(false).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("scheduled_transactions_plan_date_idx").on(
      table.planId,
      table.nextOccurrenceDate,
    ),
  ],
);

export const scheduledSubTransactions = pgTable(
  "scheduled_sub_transactions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    planId: uuid("plan_id")
      .notNull()
      .references(() => plans.id, { onDelete: "cascade" }),
    scheduledTransactionId: uuid("scheduled_transaction_id")
      .notNull()
      .references(() => scheduledTransactions.id, { onDelete: "cascade" }),
    categoryId: uuid("category_id").references(() => categories.id, {
      onDelete: "set null",
    }),
    payeeId: uuid("payee_id").references(() => payees.id, { onDelete: "set null" }),
    memo: text("memo").default("").notNull(),
    amountMilliunits: bigint("amount_milliunits", { mode: "bigint" }).notNull(),
  },
  (table) => [
    index("scheduled_sub_transactions_sched_idx").on(table.scheduledTransactionId),
    index("scheduled_sub_transactions_plan_cat_idx").on(
      table.planId,
      table.categoryId,
    ),
  ],
);

export const transactionAttachments = pgTable(
  "transaction_attachments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    planId: uuid("plan_id")
      .notNull()
      .references(() => plans.id, { onDelete: "cascade" }),
    transactionId: uuid("transaction_id")
      .notNull()
      .references(() => transactions.id, { onDelete: "cascade" }),
    fileName: text("file_name").notNull(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    storagePath: text("storage_path").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("transaction_attachments_tx_idx").on(table.transactionId),
    index("transaction_attachments_plan_idx").on(table.planId),
  ],
);
