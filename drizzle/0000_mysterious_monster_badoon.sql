CREATE TYPE "public"."currency_placement" AS ENUM('before', 'after', 'hidden');--> statement-breakpoint
CREATE TYPE "public"."date_format" AS ENUM('YYYY/MM/DD', 'YYYY-MM-DD', 'DD-MM-YYYY', 'DD/MM/YYYY', 'DD.MM.YYYY', 'MM/DD/YYYY', 'YYYY.MM.DD');--> statement-breakpoint
CREATE TYPE "public"."flag_color" AS ENUM('red', 'orange', 'yellow', 'green', 'blue', 'purple');--> statement-breakpoint
CREATE TYPE "public"."number_format" AS ENUM('comma_dot', 'dot_comma', 'space_dot', 'apostrophe_dot', 'space_dash', 'space_comma', 'comma_slash', 'indian_comma_dot');--> statement-breakpoint
CREATE TYPE "public"."plan_member_role" AS ENUM('owner', 'editor', 'viewer');--> statement-breakpoint
CREATE TYPE "public"."account_group" AS ENUM('cash', 'credit', 'loan', 'tracking');--> statement-breakpoint
CREATE TYPE "public"."account_type" AS ENUM('checking', 'savings', 'cash', 'credit_card', 'line_of_credit', 'mortgage', 'auto_loan', 'student_loan', 'personal_loan', 'medical_debt', 'other_debt', 'asset', 'liability');--> statement-breakpoint
CREATE TYPE "public"."category_group_system_type" AS ENUM('internal', 'credit_card_payments', 'hidden');--> statement-breakpoint
CREATE TYPE "public"."category_system_type" AS ENUM('rta_inflow');--> statement-breakpoint
CREATE TYPE "public"."money_move_type" AS ENUM('assigned', 'removed', 'moved', 'auto_assigned');--> statement-breakpoint
CREATE TYPE "public"."target_behavior" AS ENUM('set_aside', 'refill', 'balance');--> statement-breakpoint
CREATE TYPE "public"."target_cadence" AS ENUM('weekly', 'monthly', 'yearly', 'custom');--> statement-breakpoint
CREATE TYPE "public"."target_repeat_unit" AS ENUM('month', 'year');--> statement-breakpoint
CREATE TYPE "public"."cleared_status" AS ENUM('uncleared', 'cleared', 'reconciled');--> statement-breakpoint
CREATE TYPE "public"."payee_match_type" AS ENUM('equals', 'contains', 'starts_with', 'ends_with');--> statement-breakpoint
CREATE TYPE "public"."scheduled_frequency" AS ENUM('never', 'daily', 'weekly', 'every_other_week', 'twice_a_month', 'every_4_weeks', 'monthly', 'every_other_month', 'every_3_months', 'every_4_months', 'twice_a_year', 'yearly', 'every_other_year');--> statement-breakpoint
CREATE TABLE "password_reset_tokens" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"password_hash" text NOT NULL,
	"display_name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "flag_labels" (
	"plan_id" uuid NOT NULL,
	"color" "flag_color" NOT NULL,
	"label" text NOT NULL,
	CONSTRAINT "flag_labels_plan_id_color_pk" PRIMARY KEY("plan_id","color")
);
--> statement-breakpoint
CREATE TABLE "focused_views" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"plan_id" uuid NOT NULL,
	"name" text NOT NULL,
	"icon" text,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"category_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "plan_members" (
	"plan_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"role" "plan_member_role" DEFAULT 'owner' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "plan_members_plan_id_user_id_pk" PRIMARY KEY("plan_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "plans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid NOT NULL,
	"name" text NOT NULL,
	"is_archived" boolean DEFAULT false NOT NULL,
	"archived_at" timestamp with time zone,
	"currency_code" text DEFAULT 'USD' NOT NULL,
	"currency_placement" "currency_placement" DEFAULT 'before' NOT NULL,
	"number_format" "number_format" DEFAULT 'comma_dot' NOT NULL,
	"date_format" date_format DEFAULT 'MM/DD/YYYY' NOT NULL,
	"expected_monthly_income_milliunits" bigint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"plan_id" uuid NOT NULL,
	"name" text NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"starred" boolean DEFAULT false NOT NULL,
	"closed" boolean DEFAULT false NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"account_group" "account_group" NOT NULL,
	"account_type" "account_type" NOT NULL,
	"payment_category_id" uuid,
	"interest_rate_bps" integer,
	"minimum_payment_milliunits" bigint,
	"last_reconciled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "budget_months" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"plan_id" uuid NOT NULL,
	"month_key" text NOT NULL,
	"note" text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"plan_id" uuid NOT NULL,
	"group_id" uuid NOT NULL,
	"name" text NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"hidden" boolean DEFAULT false NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"is_credit_card_payment" boolean DEFAULT false NOT NULL,
	"linked_account_id" uuid,
	"system_type" "category_system_type",
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "category_groups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"plan_id" uuid NOT NULL,
	"name" text NOT NULL,
	"is_system" boolean DEFAULT false NOT NULL,
	"system_type" "category_group_system_type",
	"sort_order" integer DEFAULT 0 NOT NULL,
	"collapsed" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "category_month_budgets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"plan_id" uuid NOT NULL,
	"category_id" uuid NOT NULL,
	"month_key" text NOT NULL,
	"assigned_milliunits" bigint DEFAULT 0 NOT NULL,
	"target_snoozed" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "money_move_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"plan_id" uuid NOT NULL,
	"timestamp" timestamp with time zone DEFAULT now() NOT NULL,
	"month_key" text NOT NULL,
	"move_type" "money_move_type" NOT NULL,
	"method" text,
	"source_category_id" uuid,
	"target_category_id" uuid,
	"amount_milliunits" bigint NOT NULL,
	"batch_id" uuid
);
--> statement-breakpoint
CREATE TABLE "targets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"plan_id" uuid NOT NULL,
	"category_id" uuid NOT NULL,
	"cadence" "target_cadence" NOT NULL,
	"behavior" "target_behavior" NOT NULL,
	"target_amount_milliunits" bigint NOT NULL,
	"day_of_week" integer,
	"day_of_month" integer,
	"is_last_day_of_month" boolean DEFAULT false NOT NULL,
	"due_date" text,
	"repeat_every_n" integer,
	"repeat_unit" "target_repeat_unit",
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payee_renaming_rules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"payee_id" uuid NOT NULL,
	"match_type" "payee_match_type" NOT NULL,
	"match_value" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payees" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"plan_id" uuid NOT NULL,
	"name" text NOT NULL,
	"is_transfer_payee" boolean DEFAULT false NOT NULL,
	"transfer_account_id" uuid,
	"auto_category_id" uuid,
	"include_in_list" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "scheduled_transactions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"plan_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"next_occurrence_date" text NOT NULL,
	"frequency" "scheduled_frequency" DEFAULT 'never' NOT NULL,
	"payee_id" uuid,
	"category_id" uuid,
	"memo" text DEFAULT '' NOT NULL,
	"amount_milliunits" bigint NOT NULL,
	"flag_color" "flag_color",
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sub_transactions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"plan_id" uuid NOT NULL,
	"transaction_id" uuid NOT NULL,
	"category_id" uuid,
	"payee_id" uuid,
	"memo" text DEFAULT '' NOT NULL,
	"amount_milliunits" bigint NOT NULL,
	"transfer_transaction_id" uuid
);
--> statement-breakpoint
CREATE TABLE "transactions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"plan_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"date" text NOT NULL,
	"payee_id" uuid,
	"category_id" uuid,
	"memo" text DEFAULT '' NOT NULL,
	"amount_milliunits" bigint NOT NULL,
	"cleared" "cleared_status" DEFAULT 'uncleared' NOT NULL,
	"approved" boolean DEFAULT true NOT NULL,
	"flag_color" "flag_color",
	"is_split" boolean DEFAULT false NOT NULL,
	"transfer_transaction_id" uuid,
	"transfer_sub_transaction_id" uuid,
	"import_id" text,
	"matched_transaction_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "password_reset_tokens" ADD CONSTRAINT "password_reset_tokens_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flag_labels" ADD CONSTRAINT "flag_labels_plan_id_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."plans"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "focused_views" ADD CONSTRAINT "focused_views_plan_id_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."plans"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plan_members" ADD CONSTRAINT "plan_members_plan_id_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."plans"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plan_members" ADD CONSTRAINT "plan_members_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plans" ADD CONSTRAINT "plans_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_plan_id_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."plans"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "budget_months" ADD CONSTRAINT "budget_months_plan_id_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."plans"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "categories" ADD CONSTRAINT "categories_plan_id_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."plans"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "categories" ADD CONSTRAINT "categories_group_id_category_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."category_groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "categories" ADD CONSTRAINT "categories_linked_account_id_accounts_id_fk" FOREIGN KEY ("linked_account_id") REFERENCES "public"."accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "category_groups" ADD CONSTRAINT "category_groups_plan_id_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."plans"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "category_month_budgets" ADD CONSTRAINT "category_month_budgets_plan_id_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."plans"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "category_month_budgets" ADD CONSTRAINT "category_month_budgets_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "money_move_logs" ADD CONSTRAINT "money_move_logs_plan_id_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."plans"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "money_move_logs" ADD CONSTRAINT "money_move_logs_source_category_id_categories_id_fk" FOREIGN KEY ("source_category_id") REFERENCES "public"."categories"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "money_move_logs" ADD CONSTRAINT "money_move_logs_target_category_id_categories_id_fk" FOREIGN KEY ("target_category_id") REFERENCES "public"."categories"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "targets" ADD CONSTRAINT "targets_plan_id_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."plans"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "targets" ADD CONSTRAINT "targets_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payee_renaming_rules" ADD CONSTRAINT "payee_renaming_rules_payee_id_payees_id_fk" FOREIGN KEY ("payee_id") REFERENCES "public"."payees"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payees" ADD CONSTRAINT "payees_plan_id_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."plans"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payees" ADD CONSTRAINT "payees_transfer_account_id_accounts_id_fk" FOREIGN KEY ("transfer_account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payees" ADD CONSTRAINT "payees_auto_category_id_categories_id_fk" FOREIGN KEY ("auto_category_id") REFERENCES "public"."categories"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scheduled_transactions" ADD CONSTRAINT "scheduled_transactions_plan_id_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."plans"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scheduled_transactions" ADD CONSTRAINT "scheduled_transactions_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scheduled_transactions" ADD CONSTRAINT "scheduled_transactions_payee_id_payees_id_fk" FOREIGN KEY ("payee_id") REFERENCES "public"."payees"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scheduled_transactions" ADD CONSTRAINT "scheduled_transactions_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sub_transactions" ADD CONSTRAINT "sub_transactions_plan_id_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."plans"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sub_transactions" ADD CONSTRAINT "sub_transactions_transaction_id_transactions_id_fk" FOREIGN KEY ("transaction_id") REFERENCES "public"."transactions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sub_transactions" ADD CONSTRAINT "sub_transactions_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sub_transactions" ADD CONSTRAINT "sub_transactions_payee_id_payees_id_fk" FOREIGN KEY ("payee_id") REFERENCES "public"."payees"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_plan_id_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."plans"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_payee_id_payees_id_fk" FOREIGN KEY ("payee_id") REFERENCES "public"."payees"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "accounts_plan_id_idx" ON "accounts" USING btree ("plan_id");--> statement-breakpoint
CREATE UNIQUE INDEX "budget_months_plan_month_uidx" ON "budget_months" USING btree ("plan_id","month_key");--> statement-breakpoint
CREATE INDEX "categories_plan_id_idx" ON "categories" USING btree ("plan_id");--> statement-breakpoint
CREATE INDEX "categories_group_id_idx" ON "categories" USING btree ("group_id");--> statement-breakpoint
CREATE INDEX "category_groups_plan_id_idx" ON "category_groups" USING btree ("plan_id");--> statement-breakpoint
CREATE UNIQUE INDEX "cat_month_budgets_plan_cat_month_uidx" ON "category_month_budgets" USING btree ("plan_id","category_id","month_key");--> statement-breakpoint
CREATE INDEX "cat_month_budgets_plan_month_idx" ON "category_month_budgets" USING btree ("plan_id","month_key");--> statement-breakpoint
CREATE INDEX "money_move_logs_plan_ts_idx" ON "money_move_logs" USING btree ("plan_id","timestamp");--> statement-breakpoint
CREATE UNIQUE INDEX "targets_category_uidx" ON "targets" USING btree ("category_id");--> statement-breakpoint
CREATE INDEX "payee_renaming_rules_payee_id_idx" ON "payee_renaming_rules" USING btree ("payee_id");--> statement-breakpoint
CREATE INDEX "payees_plan_id_idx" ON "payees" USING btree ("plan_id");--> statement-breakpoint
CREATE INDEX "scheduled_transactions_plan_date_idx" ON "scheduled_transactions" USING btree ("plan_id","next_occurrence_date");--> statement-breakpoint
CREATE INDEX "sub_transactions_tx_idx" ON "sub_transactions" USING btree ("transaction_id");--> statement-breakpoint
CREATE INDEX "sub_transactions_plan_cat_idx" ON "sub_transactions" USING btree ("plan_id","category_id");--> statement-breakpoint
CREATE INDEX "transactions_plan_date_idx" ON "transactions" USING btree ("plan_id","date");--> statement-breakpoint
CREATE INDEX "transactions_account_date_idx" ON "transactions" USING btree ("account_id","date");--> statement-breakpoint
CREATE INDEX "transactions_plan_cat_date_idx" ON "transactions" USING btree ("plan_id","category_id","date");--> statement-breakpoint
CREATE INDEX "transactions_account_import_idx" ON "transactions" USING btree ("account_id","import_id");