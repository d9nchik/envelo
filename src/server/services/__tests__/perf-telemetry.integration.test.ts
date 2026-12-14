import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { clientPerfReports, users } from "@/db/schema";
import { hashPassword } from "@/lib/auth/password";
import {
  clearClientPerfReports,
  getAdminPerfDashboard,
  ingestClientPerfReport,
  isClientPerfTelemetryEnabled,
  normalizePerfRoute,
  setClientPerfTelemetryEnabled,
} from "@/server/services/perf.service";

let testUserId = "";
let previousEnabled = false;

beforeAll(async () => {
  previousEnabled = await isClientPerfTelemetryEnabled(true);
  const passwordHash = await hashPassword("PerfTest123!");
  const [user] = await db
    .insert(users)
    .values({
      email: `perf-telemetry-${Date.now()}@example.com`,
      passwordHash,
      displayName: "Perf Tester",
      isAdmin: true,
    })
    .returning({ id: users.id });
  testUserId = user!.id;
});

afterAll(async () => {
  if (testUserId) {
    await db.delete(clientPerfReports).where(eq(clientPerfReports.userId, testUserId));
    await db.delete(users).where(eq(users.id, testUserId));
  }
  await setClientPerfTelemetryEnabled(previousEnabled);
});

describe("Centralized client performance telemetry", () => {
  it("normalizes UUIDs and month keys in routes", () => {
    expect(
      normalizePerfRoute(
        "/plans/123e4567-e89b-12d3-a456-426614174000/budget/2026-12?perf=1",
      ),
    ).toBe("/plans/:id/budget/:ym");
    expect(
      normalizePerfRoute(
        "/plans/123e4567-e89b-12d3-a456-426614174000/accounts/123e4567-e89b-12d3-a456-426614174001",
      ),
    ).toBe("/plans/:id/accounts/:id");
  });

  it("drops reports when disabled, stores & aggregates when enabled, enforces retention cap, and clears", async () => {
    await clearClientPerfReports();
    await setClientPerfTelemetryEnabled(false);
    expect(await isClientPerfTelemetryEnabled(true)).toBe(false);

    const samplePayload = {
      route:
        "/plans/123e4567-e89b-12d3-a456-426614174000/accounts/123e4567-e89b-12d3-a456-426614174001",
      deviceType: "mobile" as const,
      isPwa: true,
      viewportWidth: 390,
      viewportHeight: 844,
      userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)",
      domNodes: 1450,
      jsHeapUsedMb: null,
      fps: 52,
      p95FrameMs: 24.5,
      droppedFrames: 3,
      lcpMs: 820,
      cls: 0.01,
      inpMs: 140,
      longTaskCount: 2,
      longTaskMaxMs: 95,
      totalBlockingMs: 110,
      reactRenders: [
        {
          id: "MobileTransactionList",
          commits: 4,
          avgMs: 9.2,
          maxMs: 18.4,
          totalMs: 36.8,
          slowCommits: 1,
        },
      ],
      apiCalls: [
        {
          endpoint: "/api/plans/:id/transactions",
          method: "GET",
          count: 1,
          avgMs: 210,
          maxMs: 210,
          avgBytes: 94_000,
          maxBytes: 94_000,
          maxParseMs: 8.5,
          duplicateCalls: 0,
          errors: 0,
        },
      ],
      slowInteractions: [{ name: "click", durationMs: 140 }],
    };

    const dropped = await ingestClientPerfReport(testUserId, samplePayload);
    expect(dropped.stored).toBe(false);

    await setClientPerfTelemetryEnabled(true);
    expect(await isClientPerfTelemetryEnabled(true)).toBe(true);

    const r1 = await ingestClientPerfReport(testUserId, samplePayload, {
      maxReports: 2,
    });
    const r2 = await ingestClientPerfReport(
      testUserId,
      {
        ...samplePayload,
        inpMs: 220,
        fps: 44,
      },
      { maxReports: 2 },
    );
    const r3 = await ingestClientPerfReport(
      testUserId,
      {
        ...samplePayload,
        route: "/plans/123e4567-e89b-12d3-a456-426614174000/budget/2026-12",
        inpMs: 65,
        fps: 59,
      },
      { maxReports: 2 },
    );

    expect(r1.stored).toBe(true);
    expect(r2.stored).toBe(true);
    expect(r3.stored).toBe(true);

    const dashboard = await getAdminPerfDashboard();
    expect(dashboard.enabled).toBe(true);
    // Pruned to maxReports = 2
    expect(dashboard.totalReports).toBe(2);
    expect(dashboard.byRoute.length).toBe(2);

    const accountsRow = dashboard.byRoute.find(
      (r) => r.route === "/plans/:id/accounts/:id",
    );
    expect(accountsRow).toBeDefined();
    expect(accountsRow?.isPwa).toBe(true);
    expect(accountsRow?.p95InpMs).toBe(220);
    expect(accountsRow?.slowestComponent).toBe("MobileTransactionList");

    const cleared = await clearClientPerfReports();
    expect(cleared.deletedCount).toBe(2);
    const afterClear = await getAdminPerfDashboard();
    expect(afterClear.totalReports).toBe(0);
  });
});
