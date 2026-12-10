import {
  bigint,
  boolean,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { plans } from "./plans";

export const accountGroupEnum = pgEnum("account_group", [
  "cash",
  "credit",
  "loan",
  "tracking",
]);

export const accountTypeEnum = pgEnum("account_type", [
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

export const accounts = pgTable(
  "accounts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    planId: uuid("plan_id")
      .notNull()
      .references(() => plans.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    note: text("note").default("").notNull(),
    starred: boolean("starred").default(false).notNull(),
    closed: boolean("closed").default(false).notNull(),
    sortOrder: integer("sort_order").default(0).notNull(),
    accountGroup: accountGroupEnum("account_group").notNull(),
    accountType: accountTypeEnum("account_type").notNull(),
    paymentCategoryId: uuid("payment_category_id"),
    pairedCategoryId: uuid("paired_category_id"),
    interestRateBps: integer("interest_rate_bps"),
    minimumPaymentMilliunits: bigint("minimum_payment_milliunits", { mode: "bigint" }),
    escrowMilliunits: bigint("escrow_milliunits", { mode: "bigint" }),
    lastReconciledAt: timestamp("last_reconciled_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("accounts_plan_id_idx").on(table.planId)],
);
