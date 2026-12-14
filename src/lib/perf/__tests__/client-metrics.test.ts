import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  flushPerfReportToServer,
  getPerfSnapshot,
  isPerfEnabled,
  isPerfHudVisible,
  normalizeApiEndpoint,
  recordApiCall,
  recordReactRender,
  resetPerfMetrics,
  setPerfEnabled,
  setRemotePerfEnabled,
} from "../client-metrics";

describe("client-metrics", () => {
  beforeEach(() => {
    const storage = new Map<string, string>();
    Object.defineProperty(globalThis, "window", {
      value: {
        location: { search: "", pathname: "/plans/abc/accounts" },
        innerWidth: 1440,
        innerHeight: 900,
        localStorage: {
          getItem: (k: string) => storage.get(k) ?? null,
          setItem: (k: string, v: string) => storage.set(k, v),
          removeItem: (k: string) => storage.delete(k),
        },
        requestAnimationFrame: () => 1,
        cancelAnimationFrame: () => {},
      },
      configurable: true,
      writable: true,
    });
    setRemotePerfEnabled(false);
    setPerfEnabled(true);
    resetPerfMetrics();
  });

  it("normalizes UUIDs and month keys in API endpoints", () => {
    expect(
      normalizeApiEndpoint(
        "/api/plans/123e4567-e89b-12d3-a456-426614174000/budget/2026-12?foo=1",
      ),
    ).toBe("/api/plans/:id/budget/:ym");

    expect(
      normalizeApiEndpoint(
        "/api/plans/123e4567-e89b-12d3-a456-426614174000/transactions/123e4567-e89b-12d3-a456-426614174001/cleared",
      ),
    ).toBe("/api/plans/:id/transactions/:id/cleared");
  });

  it("records React render commits and flags slow commits > 16ms", () => {
    recordReactRender("BudgetScreen", "mount", 24.5);
    recordReactRender("BudgetScreen", "update", 5.5);

    const snap = getPerfSnapshot();
    expect(snap.reactRenders).toHaveLength(1);
    expect(snap.reactRenders[0]).toMatchObject({
      id: "BudgetScreen",
      commits: 2,
      mountCommits: 1,
      updateCommits: 1,
      totalMs: 30,
      avgMs: 15,
      maxMs: 24.5,
      lastMs: 5.5,
      slowCommits: 1,
    });
  });

  it("tracks API latency, payload size, and duplicate bursts within 500ms", () => {
    const url =
      "/api/plans/123e4567-e89b-12d3-a456-426614174000/transactions?sortBy=date";
    recordApiCall({
      url,
      method: "GET",
      durationMs: 120,
      bytes: 50_000,
      parseMs: 6.2,
      ok: true,
      now: 1000,
    });
    recordApiCall({
      url,
      method: "GET",
      durationMs: 80,
      bytes: 50_000,
      parseMs: 4.1,
      ok: true,
      now: 1250,
    });

    const snap = getPerfSnapshot();
    expect(snap.apiCalls).toHaveLength(1);
    expect(snap.apiCalls[0]).toMatchObject({
      endpoint: "/api/plans/:id/transactions",
      method: "GET",
      count: 2,
      avgMs: 100,
      maxMs: 120,
      avgBytes: 50_000,
      maxParseMs: 6.2,
      duplicateCalls: 1,
      errors: 0,
    });
  });

  it("is a no-op when disabled", () => {
    setPerfEnabled(false);
    resetPerfMetrics();
    recordReactRender("RegisterScreen", "update", 50);
    recordApiCall({
      url: "/api/plans/123e4567-e89b-12d3-a456-426614174000/payees",
      method: "GET",
      durationMs: 50,
      bytes: 1024,
      parseMs: 1,
      ok: true,
    });
    const snap = getPerfSnapshot();
    expect(snap.reactRenders).toHaveLength(0);
    expect(snap.apiCalls).toHaveLength(0);
  });

  it("collects silently when remote telemetry is enabled and flushes via sendBeacon", () => {
    setPerfEnabled(false);
    setRemotePerfEnabled(true);
    resetPerfMetrics();

    expect(isPerfHudVisible()).toBe(false);
    expect(isPerfEnabled()).toBe(true);

    const sendBeacon = vi.fn(() => true);
    Object.defineProperty(globalThis, "navigator", {
      value: { sendBeacon },
      configurable: true,
      writable: true,
    });

    recordReactRender("BudgetScreen", "update", 12.3);
    const flushed = flushPerfReportToServer({
      route: "/plans/123e4567-e89b-12d3-a456-426614174000/budget/2026-12",
      force: true,
    });

    expect(flushed).toBe(true);
    expect(sendBeacon).toHaveBeenCalledTimes(1);
    expect(sendBeacon).toHaveBeenCalledWith(
      "/api/perf/ingest",
      expect.any(Blob),
    );
    // Window resets after silent remote flush
    expect(getPerfSnapshot().reactRenders).toHaveLength(0);
  });
});
