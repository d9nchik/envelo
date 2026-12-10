import { sql } from "drizzle-orm";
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
import { plans } from "./plans";
import { accounts } from "./accounts";

export const categoryGroupSystemTypeEnum = pgEnum("category_group_system_type", [
  "internal",
  "credit_card_payments",
  "hidden",
]);

export const categorySystemTypeEnum = pgEnum("category_system_type", ["rta_inflow"]);

export const targetCadenceEnum = pgEnum("target_cadence", [
  "weekly",
  "monthly",
  "yearly",
  "custom",
]);

export const targetBehaviorEnum = pgEnum("target_behavior", [
  "set_aside",
  "refill",
  "balance",
  "debt_payoff_by_date",
  "debt_pay_monthly",
]);

export const targetRepeatUnitEnum = pgEnum("target_repeat_unit", ["month", "year"]);

export const moneyMoveTypeEnum = pgEnum("money_move_type", [
  "assigned",
  "removed",
  "moved",
  "auto_assigned",
]);

export const categoryGroups = pgTable(
  "category_groups",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    planId: uuid("plan_id")
      .notNull()
      .references(() => plans.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    isSystem: boolean("is_system").default(false).notNull(),
    systemType: categoryGroupSystemTypeEnum("system_type"),
    sortOrder: integer("sort_order").default(0).notNull(),
    collapsed: boolean("collapsed").default(false).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("category_groups_plan_id_idx").on(table.planId)],
);

export const categories = pgTable(
  "categories",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    planId: uuid("plan_id")
      .notNull()
      .references(() => plans.id, { onDelete: "cascade" }),
    groupId: uuid("group_id")
      .notNull()
      .references(() => categoryGroups.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    note: text("note").default("").notNull(),
    hidden: boolean("hidden").default(false).notNull(),
    sortOrder: integer("sort_order").default(0).notNull(),
    isCreditCardPayment: boolean("is_credit_card_payment").default(false).notNull(),
    linkedAccountId: uuid("linked_account_id").references(() => accounts.id, {
      onDelete: "set null",
    }),
    systemType: categorySystemTypeEnum("system_type"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("categories_plan_id_idx").on(table.planId),
    index("categories_group_id_idx").on(table.groupId),
  ],
);

export const budgetMonths = pgTable(
  "budget_months",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    planId: uuid("plan_id")
      .notNull()
      .references(() => plans.id, { onDelete: "cascade" }),
    monthKey: text("month_key").notNull(), // YYYY-MM
    note: text("note").default("").notNull(),
  },
  (table) => [
    uniqueIndex("budget_months_plan_month_uidx").on(table.planId, table.monthKey),
  ],
);

export const categoryMonthBudgets = pgTable(
  "category_month_budgets",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    planId: uuid("plan_id")
      .notNull()
      .references(() => plans.id, { onDelete: "cascade" }),
    categoryId: uuid("category_id")
      .notNull()
      .references(() => categories.id, { onDelete: "cascade" }),
    monthKey: text("month_key").notNull(), // YYYY-MM
    assignedMilliunits: bigint("assigned_milliunits", { mode: "bigint" })
      .default(sql`0`)
      .notNull(),
    targetSnoozed: boolean("target_snoozed").default(false).notNull(),
  },
  (table) => [
    uniqueIndex("cat_month_budgets_plan_cat_month_uidx").on(
      table.planId,
      table.categoryId,
      table.monthKey,
    ),
    index("cat_month_budgets_plan_month_idx").on(table.planId, table.monthKey),
  ],
);

export const targets = pgTable(
  "targets",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    planId: uuid("plan_id")
      .notNull()
      .references(() => plans.id, { onDelete: "cascade" }),
    categoryId: uuid("category_id")
      .notNull()
      .references(() => categories.id, { onDelete: "cascade" }),
    cadence: targetCadenceEnum("cadence").notNull(),
    behavior: targetBehaviorEnum("behavior").notNull(),
    targetAmountMilliunits: bigint("target_amount_milliunits", {
      mode: "bigint",
    }).notNull(),
    dayOfWeek: integer("day_of_week"),
    dayOfMonth: integer("day_of_month"), // 1..31; null or 32 means "last day of month"
    isLastDayOfMonth: boolean("is_last_day_of_month").default(false).notNull(),
    dueDate: text("due_date"), // YYYY-MM-DD
    repeatEveryN: integer("repeat_every_n"),
    repeatUnit: targetRepeatUnitEnum("repeat_unit"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex("targets_category_uidx").on(table.categoryId)],
);

export const moneyMoveLogs = pgTable(
  "money_move_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    planId: uuid("plan_id")
      .notNull()
      .references(() => plans.id, { onDelete: "cascade" }),
    timestamp: timestamp("timestamp", { withTimezone: true }).defaultNow().notNull(),
    monthKey: text("month_key").notNull(),
    moveType: moneyMoveTypeEnum("move_type").notNull(),
    method: text("method"),
    sourceCategoryId: uuid("source_category_id").references(() => categories.id, {
      onDelete: "set null",
    }),
    targetCategoryId: uuid("target_category_id").references(() => categories.id, {
      onDelete: "set null",
    }),
    amountMilliunits: bigint("amount_milliunits", { mode: "bigint" }).notNull(),
    batchId: uuid("batch_id"),
  },
  (table) => [index("money_move_logs_plan_ts_idx").on(table.planId, table.timestamp)],
);
