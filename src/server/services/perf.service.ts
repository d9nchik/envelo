import { desc, eq, inArray, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  appConfig,
  clientPerfReports,
  users,
  type StoredApiCallStat,
  type StoredPerfDetails,
  type StoredReactRenderStat,
  type StoredSlowInteraction,
} from "@/db/schema";

const PERF_CONFIG_KEY = "client_perf_telemetry_enabled";
const CACHE_TTL_MS = 10_000;
export const PERF_RETENTION_LIMIT = 500;
export const PERF_RETENTION_DAYS = 7;

const UUID_RE =
  /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const MONTH_RE = /\/\d{4}-\d{2}(?=\/|$|\?)/g;

let cachedEnabled: { value: boolean; fetchedAt: number } | null = null;

export function normalizePerfRoute(raw: string): string {
  const pathOnly = (raw.split("?")[0] ?? raw).trim();
  const normalized = pathOnly
    .replace(UUID_RE, ":id")
    .replace(MONTH_RE, "/:ym");
  if (!normalized.startsWith("/")) return `/${normalized.slice(0, 119)}`;
  return normalized.slice(0, 120);
}

export async function isClientPerfTelemetryEnabled(
  bypassCache = false,
): Promise<boolean> {
  const now = Date.now();
  if (
    !bypassCache &&
    cachedEnabled !== null &&
    now - cachedEnabled.fetchedAt < CACHE_TTL_MS
  ) {
    return cachedEnabled.value;
  }

  const rows = await db
    .select({ value: appConfig.value })
    .from(appConfig)
    .where(eq(appConfig.key, PERF_CONFIG_KEY))
    .limit(1);

  const enabled = rows[0]?.value === "true";
  cachedEnabled = { value: enabled, fetchedAt: now };
  return enabled;
}

export async function setClientPerfTelemetryEnabled(
  enabled: boolean,
): Promise<boolean> {
  const now = new Date();
  await db
    .insert(appConfig)
    .values({
      key: PERF_CONFIG_KEY,
      value: enabled ? "true" : "false",
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: appConfig.key,
      set: {
        value: enabled ? "true" : "false",
        updatedAt: now,
      },
    });
  cachedEnabled = { value: enabled, fetchedAt: Date.now() };
  return enabled;
}

export interface IngestPerfReportInput {
  route: string;
  deviceType: "mobile" | "tablet" | "desktop";
  isPwa: boolean;
  viewportWidth: number;
  viewportHeight: number;
  userAgent: string;
  domNodes: number;
  jsHeapUsedMb: number | null;
  fps: number;
  p95FrameMs: number;
  droppedFrames: number;
  lcpMs: number | null;
  cls: number;
  inpMs: number | null;
  longTaskCount: number;
  longTaskMaxMs: number;
  totalBlockingMs: number;
  reactRenders: StoredReactRenderStat[];
  apiCalls: StoredApiCallStat[];
  slowInteractions: StoredSlowInteraction[];
}

export async function pruneClientPerfReports(
  maxReports = PERF_RETENTION_LIMIT,
  retentionDays = PERF_RETENTION_DAYS,
): Promise<void> {
  const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000);
  await db
    .delete(clientPerfReports)
    .where(lt(clientPerfReports.createdAt, cutoff));

  const overflow = await db
    .select({ id: clientPerfReports.id })
    .from(clientPerfReports)
    .orderBy(desc(clientPerfReports.createdAt))
    .offset(maxReports);

  if (overflow.length > 0) {
    await db
      .delete(clientPerfReports)
      .where(
        inArray(
          clientPerfReports.id,
          overflow.map((r) => r.id),
        ),
      );
  }
}

export async function ingestClientPerfReport(
  userId: string,
  input: IngestPerfReportInput,
  opts?: { maxReports?: number; retentionDays?: number },
): Promise<{ stored: boolean; id?: string }> {
  const enabled = await isClientPerfTelemetryEnabled();
  if (!enabled) {
    return { stored: false };
  }

  const route = normalizePerfRoute(input.route);
  const reactRenders = input.reactRenders.slice(0, 12);
  const apiCalls = input.apiCalls.slice(0, 12);
  const slowInteractions = input.slowInteractions.slice(0, 10);

  const reactMaxMs = reactRenders.reduce(
    (max, r) => Math.max(max, r.maxMs),
    0,
  );
  const apiMaxMs = apiCalls.reduce((max, a) => Math.max(max, a.maxMs), 0);
  const apiDuplicateCount = apiCalls.reduce(
    (sum, a) => sum + a.duplicateCalls,
    0,
  );

  const detailsJson: StoredPerfDetails = {
    reactRenders,
    apiCalls,
    slowInteractions,
  };

  const [inserted] = await db
    .insert(clientPerfReports)
    .values({
      userId,
      route,
      deviceType: input.deviceType,
      isPwa: input.isPwa,
      viewportWidth: input.viewportWidth,
      viewportHeight: input.viewportHeight,
      userAgent: input.userAgent.slice(0, 160),
      domNodes: input.domNodes,
      jsHeapUsedMb: input.jsHeapUsedMb,
      fps: input.fps,
      p95FrameMs: input.p95FrameMs,
      droppedFrames: input.droppedFrames,
      lcpMs: input.lcpMs,
      cls: input.cls,
      inpMs: input.inpMs,
      longTaskCount: input.longTaskCount,
      longTaskMaxMs: input.longTaskMaxMs,
      totalBlockingMs: input.totalBlockingMs,
      reactMaxMs,
      apiMaxMs,
      apiDuplicateCount,
      detailsJson,
    })
    .returning({ id: clientPerfReports.id });

  await pruneClientPerfReports(
    opts?.maxReports ?? PERF_RETENTION_LIMIT,
    opts?.retentionDays ?? PERF_RETENTION_DAYS,
  );

  return { stored: true, id: inserted?.id };
}

export async function clearClientPerfReports(): Promise<{
  deletedCount: number;
}> {
  const deleted = await db
    .delete(clientPerfReports)
    .returning({ id: clientPerfReports.id });
  return { deletedCount: deleted.length };
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function percentile(values: number[], pct: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((pct / 100) * sorted.length) - 1),
  );
  return round1(sorted[idx] ?? 0);
}

export interface AdminPerfRouteSummaryDTO {
  route: string;
  deviceType: string;
  isPwa: boolean;
  samples: number;
  avgFps: number;
  p95FrameMs: number;
  p50InpMs: number | null;
  p95InpMs: number | null;
  p95LcpMs: number | null;
  maxLongTaskMs: number;
  avgDomNodes: number;
  maxReactMs: number;
  slowestComponent: string | null;
  maxApiMs: number;
  slowestEndpoint: string | null;
  totalDuplicates: number;
  lastSeenAt: string;
}

export interface AdminPerfReportDTO {
  id: string;
  userId: string;
  userDisplayName: string;
  userEmail: string;
  route: string;
  deviceType: string;
  isPwa: boolean;
  viewportWidth: number;
  viewportHeight: number;
  userAgent: string;
  domNodes: number;
  jsHeapUsedMb: number | null;
  fps: number;
  p95FrameMs: number;
  droppedFrames: number;
  lcpMs: number | null;
  cls: number;
  inpMs: number | null;
  longTaskCount: number;
  longTaskMaxMs: number;
  totalBlockingMs: number;
  reactMaxMs: number;
  apiMaxMs: number;
  apiDuplicateCount: number;
  details: StoredPerfDetails;
  createdAt: string;
}

export interface AdminPerfDashboardDTO {
  enabled: boolean;
  totalReports: number;
  retentionLimit: number;
  retentionDays: number;
  byRoute: AdminPerfRouteSummaryDTO[];
  recentReports: AdminPerfReportDTO[];
}

export async function getAdminPerfDashboard(): Promise<AdminPerfDashboardDTO> {
  const [enabled, countRows, rows] = await Promise.all([
    isClientPerfTelemetryEnabled(true),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(clientPerfReports),
    db
      .select({
        report: clientPerfReports,
        userDisplayName: users.displayName,
        userEmail: users.email,
      })
      .from(clientPerfReports)
      .leftJoin(users, eq(users.id, clientPerfReports.userId))
      .orderBy(desc(clientPerfReports.createdAt))
      .limit(PERF_RETENTION_LIMIT),
  ]);

  const groups = new Map<
    string,
    {
      route: string;
      deviceType: string;
      isPwa: boolean;
      fpsVals: number[];
      frameVals: number[];
      inpVals: number[];
      lcpVals: number[];
      domVals: number[];
      maxLongTaskMs: number;
      maxReactMs: number;
      slowestComponent: string | null;
      maxApiMs: number;
      slowestEndpoint: string | null;
      totalDuplicates: number;
      lastSeenAt: string;
    }
  >();

  for (const { report } of rows) {
    const key = `${report.route}|${report.deviceType}|${report.isPwa ? "pwa" : "web"}`;
    let grp = groups.get(key);
    if (!grp) {
      grp = {
        route: report.route,
        deviceType: report.deviceType,
        isPwa: report.isPwa,
        fpsVals: [],
        frameVals: [],
        inpVals: [],
        lcpVals: [],
        domVals: [],
        maxLongTaskMs: 0,
        maxReactMs: 0,
        slowestComponent: null,
        maxApiMs: 0,
        slowestEndpoint: null,
        totalDuplicates: 0,
        lastSeenAt: report.createdAt.toISOString(),
      };
      groups.set(key, grp);
    }

    if (report.fps > 0) grp.fpsVals.push(report.fps);
    if (report.p95FrameMs > 0) grp.frameVals.push(report.p95FrameMs);
    if (report.inpMs !== null) grp.inpVals.push(report.inpMs);
    if (report.lcpMs !== null) grp.lcpVals.push(report.lcpMs);
    if (report.domNodes > 0) grp.domVals.push(report.domNodes);
    if (report.longTaskMaxMs > grp.maxLongTaskMs) {
      grp.maxLongTaskMs = report.longTaskMaxMs;
    }
    grp.totalDuplicates += report.apiDuplicateCount;

    const details = report.detailsJson;
    if (details?.reactRenders) {
      for (const rr of details.reactRenders) {
        if (rr.maxMs > grp.maxReactMs) {
          grp.maxReactMs = rr.maxMs;
          grp.slowestComponent = rr.id;
        }
      }
    }
    if (details?.apiCalls) {
      for (const api of details.apiCalls) {
        if (api.maxMs > grp.maxApiMs) {
          grp.maxApiMs = api.maxMs;
          grp.slowestEndpoint = `${api.method} ${api.endpoint}`;
        }
      }
    }
  }

  const byRoute: AdminPerfRouteSummaryDTO[] = Array.from(groups.values())
    .map((g) => ({
      route: g.route,
      deviceType: g.deviceType,
      isPwa: g.isPwa,
      samples: Math.max(g.domVals.length, g.fpsVals.length, 1),
      avgFps:
        g.fpsVals.length > 0
          ? Math.round(
              g.fpsVals.reduce((s, v) => s + v, 0) / g.fpsVals.length,
            )
          : 0,
      p95FrameMs: percentile(g.frameVals, 95) ?? 0,
      p50InpMs: percentile(g.inpVals, 50),
      p95InpMs: percentile(g.inpVals, 95),
      p95LcpMs: percentile(g.lcpVals, 95),
      maxLongTaskMs: round1(g.maxLongTaskMs),
      avgDomNodes:
        g.domVals.length > 0
          ? Math.round(
              g.domVals.reduce((s, v) => s + v, 0) / g.domVals.length,
            )
          : 0,
      maxReactMs: round1(g.maxReactMs),
      slowestComponent: g.slowestComponent,
      maxApiMs: round1(g.maxApiMs),
      slowestEndpoint: g.slowestEndpoint,
      totalDuplicates: g.totalDuplicates,
      lastSeenAt: g.lastSeenAt,
    }))
    .sort((a, b) => (b.p95InpMs ?? 0) - (a.p95InpMs ?? 0) || b.maxLongTaskMs - a.maxLongTaskMs);

  const recentReports: AdminPerfReportDTO[] = rows
    .slice(0, 40)
    .map(({ report, userDisplayName, userEmail }) => ({
      id: report.id,
      userId: report.userId,
      userDisplayName: userDisplayName ?? "Unknown",
      userEmail: userEmail ?? "",
      route: report.route,
      deviceType: report.deviceType,
      isPwa: report.isPwa,
      viewportWidth: report.viewportWidth,
      viewportHeight: report.viewportHeight,
      userAgent: report.userAgent,
      domNodes: report.domNodes,
      jsHeapUsedMb: report.jsHeapUsedMb,
      fps: report.fps,
      p95FrameMs: round1(report.p95FrameMs),
      droppedFrames: report.droppedFrames,
      lcpMs: report.lcpMs !== null ? round1(report.lcpMs) : null,
      cls: report.cls,
      inpMs: report.inpMs !== null ? round1(report.inpMs) : null,
      longTaskCount: report.longTaskCount,
      longTaskMaxMs: round1(report.longTaskMaxMs),
      totalBlockingMs: round1(report.totalBlockingMs),
      reactMaxMs: round1(report.reactMaxMs),
      apiMaxMs: round1(report.apiMaxMs),
      apiDuplicateCount: report.apiDuplicateCount,
      details: report.detailsJson,
      createdAt: report.createdAt.toISOString(),
    }));

  return {
    enabled,
    totalReports: countRows[0]?.count ?? 0,
    retentionLimit: PERF_RETENTION_LIMIT,
    retentionDays: PERF_RETENTION_DAYS,
    byRoute,
    recentReports,
  };
}
