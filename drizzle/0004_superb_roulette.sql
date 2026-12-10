CREATE TYPE "public"."payee_auto_categorize_mode" AS ENUM('history', 'fixed', 'disabled');--> statement-breakpoint
ALTER TYPE "public"."target_behavior" ADD VALUE 'debt_payoff_by_date';--> statement-breakpoint
ALTER TYPE "public"."target_behavior" ADD VALUE 'debt_pay_monthly';--> statement-breakpoint
CREATE TABLE "scheduled_sub_transactions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"plan_id" uuid NOT NULL,
	"scheduled_transaction_id" uuid NOT NULL,
	"category_id" uuid,
	"payee_id" uuid,
	"memo" text DEFAULT '' NOT NULL,
	"amount_milliunits" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "paired_category_id" uuid;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "escrow_milliunits" bigint;--> statement-breakpoint
ALTER TABLE "payees" ADD COLUMN "auto_categorize_mode" "payee_auto_categorize_mode" DEFAULT 'history' NOT NULL;--> statement-breakpoint
ALTER TABLE "scheduled_transactions" ADD COLUMN "is_split" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "scheduled_sub_transactions" ADD CONSTRAINT "scheduled_sub_transactions_plan_id_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."plans"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scheduled_sub_transactions" ADD CONSTRAINT "scheduled_sub_transactions_scheduled_transaction_id_scheduled_transactions_id_fk" FOREIGN KEY ("scheduled_transaction_id") REFERENCES "public"."scheduled_transactions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scheduled_sub_transactions" ADD CONSTRAINT "scheduled_sub_transactions_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scheduled_sub_transactions" ADD CONSTRAINT "scheduled_sub_transactions_payee_id_payees_id_fk" FOREIGN KEY ("payee_id") REFERENCES "public"."payees"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "scheduled_sub_transactions_sched_idx" ON "scheduled_sub_transactions" USING btree ("scheduled_transaction_id");--> statement-breakpoint
CREATE INDEX "scheduled_sub_transactions_plan_cat_idx" ON "scheduled_sub_transactions" USING btree ("plan_id","category_id");--> statement-breakpoint
UPDATE "payees" SET "auto_categorize_mode" = 'fixed' WHERE "auto_category_id" IS NOT NULL;