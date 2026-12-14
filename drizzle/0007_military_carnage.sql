CREATE TABLE "client_perf_reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"route" text NOT NULL,
	"device_type" text NOT NULL,
	"is_pwa" boolean DEFAULT false NOT NULL,
	"viewport_width" integer DEFAULT 0 NOT NULL,
	"viewport_height" integer DEFAULT 0 NOT NULL,
	"user_agent" text DEFAULT '' NOT NULL,
	"dom_nodes" integer DEFAULT 0 NOT NULL,
	"js_heap_used_mb" real,
	"fps" integer DEFAULT 0 NOT NULL,
	"p95_frame_ms" real DEFAULT 0 NOT NULL,
	"dropped_frames" integer DEFAULT 0 NOT NULL,
	"lcp_ms" real,
	"cls" real DEFAULT 0 NOT NULL,
	"inp_ms" real,
	"long_task_count" integer DEFAULT 0 NOT NULL,
	"long_task_max_ms" real DEFAULT 0 NOT NULL,
	"total_blocking_ms" real DEFAULT 0 NOT NULL,
	"react_max_ms" real DEFAULT 0 NOT NULL,
	"api_max_ms" real DEFAULT 0 NOT NULL,
	"api_duplicate_count" integer DEFAULT 0 NOT NULL,
	"details_json" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "client_perf_reports" ADD CONSTRAINT "client_perf_reports_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "client_perf_reports_created_idx" ON "client_perf_reports" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "client_perf_reports_route_idx" ON "client_perf_reports" USING btree ("route");