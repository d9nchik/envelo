import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { users } from "./auth";

export const currencyPlacementEnum = pgEnum("currency_placement", [
  "before",
  "after",
  "hidden",
]);

export const numberFormatEnum = pgEnum("number_format", [
  "comma_dot",        // 123,456.78
  "dot_comma",        // 123.456,78
  "space_dot",        // 123 456.78
  "apostrophe_dot",   // 123'456.78
  "space_dash",       // 123 456-78
  "space_comma",      // 123 456,78
  "comma_slash",      // 123,456/78
  "indian_comma_dot", // 1,23,456.78
]);

export const dateFormatEnum = pgEnum("date_format", [
  "YYYY/MM/DD",
  "YYYY-MM-DD",
  "DD-MM-YYYY",
  "DD/MM/YYYY",
  "DD.MM.YYYY",
  "MM/DD/YYYY",
  "YYYY.MM.DD",
]);

export const planMemberRoleEnum = pgEnum("plan_member_role", [
  "owner",
  "editor",
  "viewer",
]);

export const flagColorEnum = pgEnum("flag_color", [
  "red",
  "orange",
  "yellow",
  "green",
  "blue",
  "purple",
]);

export const plans = pgTable("plans", {
  id: uuid("id").defaultRandom().primaryKey(),
  ownerId: uuid("owner_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  isArchived: boolean("is_archived").default(false).notNull(),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
  currencyCode: text("currency_code").default("USD").notNull(),
  currencyPlacement: currencyPlacementEnum("currency_placement").default("before").notNull(),
  numberFormat: numberFormatEnum("number_format").default("comma_dot").notNull(),
  dateFormat: dateFormatEnum("date_format").default("MM/DD/YYYY").notNull(),
  expectedMonthlyIncomeMilliunits: bigint("expected_monthly_income_milliunits", {
    mode: "bigint",
  })
    .default(sql`0`)
    .notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const planMembers = pgTable(
  "plan_members",
  {
    planId: uuid("plan_id")
      .notNull()
      .references(() => plans.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: planMemberRoleEnum("role").default("owner").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [primaryKey({ columns: [table.planId, table.userId] })],
);

export const flagLabels = pgTable(
  "flag_labels",
  {
    planId: uuid("plan_id")
      .notNull()
      .references(() => plans.id, { onDelete: "cascade" }),
    color: flagColorEnum("color").notNull(),
    label: text("label").notNull(),
  },
  (table) => [primaryKey({ columns: [table.planId, table.color] })],
);

export const focusedViews = pgTable("focused_views", {
  id: uuid("id").defaultRandom().primaryKey(),
  planId: uuid("plan_id")
    .notNull()
    .references(() => plans.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  icon: text("icon"),
  sortOrder: integer("sort_order").default(0).notNull(),
  categoryIds: jsonb("category_ids").$type<string[]>().default([]).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const planInvitations = pgTable(
  "plan_invitations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    planId: uuid("plan_id")
      .notNull()
      .references(() => plans.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    role: planMemberRoleEnum("role").default("editor").notNull(),
    invitedByUserId: uuid("invited_by_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("plan_invitations_plan_email_uidx").on(table.planId, table.email),
  ],
);
