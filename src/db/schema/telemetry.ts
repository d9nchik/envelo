import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  real,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { users } from "./auth";

export interface StoredReactRenderStat {
  id: string;
  commits: number;
  avgMs: number;
  maxMs: number;
  totalMs: number;
  slowCommits: number;
}

export interface StoredApiCallStat {
  endpoint: string;
  method: string;
  count: number;
  avgMs: number;
  maxMs: number;
  avgBytes: number;
  maxBytes: number;
  maxParseMs: number;
  duplicateCalls: number;
  errors: number;
}

export interface StoredSlowInteraction {
  name: string;
  durationMs: number;
}

export interface StoredPerfDetails {
  reactRenders: StoredReactRenderStat[];
  apiCalls: StoredApiCallStat[];
  slowInteractions: StoredSlowInteraction[];
}

export const clientPerfReports = pgTable(
  "client_perf_reports",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    route: text("route").notNull(),
    deviceType: text("device_type").notNull(), // mobile | tablet | desktop
    isPwa: boolean("is_pwa").default(false).notNull(),
    viewportWidth: integer("viewport_width").default(0).notNull(),
    viewportHeight: integer("viewport_height").default(0).notNull(),
    userAgent: text("user_agent").default("").notNull(),
    domNodes: integer("dom_nodes").default(0).notNull(),
    jsHeapUsedMb: real("js_heap_used_mb"),
    fps: integer("fps").default(0).notNull(),
    p95FrameMs: real("p95_frame_ms").default(0).notNull(),
    droppedFrames: integer("dropped_frames").default(0).notNull(),
    lcpMs: real("lcp_ms"),
    cls: real("cls").default(0).notNull(),
    inpMs: real("inp_ms"),
    longTaskCount: integer("long_task_count").default(0).notNull(),
    longTaskMaxMs: real("long_task_max_ms").default(0).notNull(),
    totalBlockingMs: real("total_blocking_ms").default(0).notNull(),
    reactMaxMs: real("react_max_ms").default(0).notNull(),
    apiMaxMs: real("api_max_ms").default(0).notNull(),
    apiDuplicateCount: integer("api_duplicate_count").default(0).notNull(),
    detailsJson: jsonb("details_json").$type<StoredPerfDetails>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("client_perf_reports_created_idx").on(table.createdAt),
    index("client_perf_reports_route_idx").on(table.route),
  ],
);
