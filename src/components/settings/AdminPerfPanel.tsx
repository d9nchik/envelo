"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Activity,
  ChevronDown,
  ChevronRight,
  Download,
  Monitor,
  RefreshCw,
  Smartphone,
  Tablet,
  Trash2,
} from "lucide-react";
import { apiFetch, ApiError } from "@/lib/client-api";
import { useConfirm, useToast } from "@/components/ui/UiFeedbackProvider";
import type {
  AdminPerfDashboardDTO,
  AdminPerfReportDTO,
} from "@/server/services/perf.service";

function friendlyRouteLabel(route: string): string {
  if (route === "/plans/:id/budget/:ym") return "Plan (Budget)";
  if (route === "/plans/:id/accounts") return "All Accounts";
  if (route === "/plans/:id/accounts/overview") return "Accounts Hub";
  if (route === "/plans/:id/accounts/:id") return "Account Register";
  if (route === "/plans/:id/home") return "Home";
  if (route.startsWith("/plans/:id/reflect")) return "Reflect";
  return route;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function DeviceIcon({ type }: { type: string }) {
  if (type === "mobile") return <Smartphone className="h-3.5 w-3.5" />;
  if (type === "tablet") return <Tablet className="h-3.5 w-3.5" />;
  return <Monitor className="h-3.5 w-3.5" />;
}

function isWebKitOnlyBrowser(ua: string | null): boolean {
  if (!ua) return false;
  return (
    /AppleWebKit/i.test(ua) &&
    /Safari/i.test(ua) &&
    !/Chrome|Chromium|CriOS|Edg|OPR|Firefox|FxiOS/i.test(ua)
  );
}

function metricTone(
  value: number | null,
  goodMax: number,
  warnMax: number,
  higherIsBetter = false,
): string {
  if (value === null || value === 0) return "text-slate-500";
  if (higherIsBetter) {
    if (value >= goodMax) return "text-emerald-700 font-semibold";
    if (value >= warnMax) return "text-amber-700 font-semibold";
    return "text-rose-700 font-semibold";
  }
  if (value <= goodMax) return "text-emerald-700 font-semibold";
  if (value <= warnMax) return "text-amber-700 font-semibold";
  return "text-rose-700 font-semibold";
}

export function AdminPerfPanel() {
  const { confirm } = useConfirm();
  const { toast } = useToast();

  const [data, setData] = useState<AdminPerfDashboardDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [toggling, setToggling] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<AdminPerfDashboardDTO>("/api/admin/perf");
      setData(res);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Failed to load performance metrics.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const handleToggle = async () => {
    if (!data || toggling) return;
    setToggling(true);
    setError(null);
    try {
      const next = !data.enabled;
      const res = await apiFetch<AdminPerfDashboardDTO>("/api/admin/perf", {
        method: "PATCH",
        body: JSON.stringify({ enabled: next }),
      });
      setData(res);
      toast({
        tone: next ? "success" : "info",
        title: next
          ? "Client performance telemetry enabled"
          : "Client performance telemetry paused",
        description: next
          ? "Clients will silently send aggregated perf snapshots on route change and background."
          : "New client telemetry reports will be ignored.",
      });
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to update setting.",
      );
    } finally {
      setToggling(false);
    }
  };

  const handleClear = async () => {
    if (!data || clearing || data.totalReports === 0) return;
    const ok = await confirm({
      title: "Clear all performance reports?",
      description: `This permanently deletes all ${data.totalReports} stored telemetry snapshots.`,
      confirmLabel: "Clear Reports",
      tone: "danger",
    });
    if (!ok) return;

    setClearing(true);
    try {
      const res = await apiFetch<AdminPerfDashboardDTO>("/api/admin/perf", {
        method: "DELETE",
      });
      setData(res);
      setExpandedId(null);
      toast({ tone: "info", title: "Performance reports cleared" });
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to clear reports.",
      );
    } finally {
      setClearing(false);
    }
  };

  const handleExport = () => {
    if (!data) return;
    const blob = new Blob([JSON.stringify(data, null, 2)], {
      type: "application/json;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `envelo-perf-reports-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const renderExpandedDetails = (r: AdminPerfReportDTO) => {
    const webkitUnsupported = isWebKitOnlyBrowser(r.userAgent);
    return (
    <div className="space-y-3 border-t border-slate-100 bg-slate-50/70 px-4 py-3 text-xs">
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-500">
        <span>
          Route: <strong className="font-mono text-slate-700">{r.route}</strong>
        </span>
        <span>
          Viewport: {r.viewportWidth}×{r.viewportHeight}
        </span>
        {r.jsHeapUsedMb !== null && <span>Heap: {r.jsHeapUsedMb} MB</span>}
        <span>CLS: {r.cls}</span>
        <span>LCP: {r.lcpMs !== null ? `${r.lcpMs}ms` : "—"}</span>
        <span>
          TBT:{" "}
          {webkitUnsupported && r.longTaskCount === 0
            ? "n/a (WebKit)"
            : `${r.totalBlockingMs}ms`}
        </span>
        <span>Drops: {r.droppedFrames}</span>
      </div>

      {r.details.reactRenders.length > 0 && (
        <div>
          <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
            React Commits
          </div>
          <div className="grid gap-1 sm:grid-cols-2">
            {r.details.reactRenders.map((rr) => (
              <div
                key={rr.id}
                className="flex items-center justify-between rounded-lg border border-slate-200/80 bg-white px-2.5 py-1.5 font-mono text-[11px]"
              >
                <span className="truncate font-semibold text-slate-800">
                  {rr.id}
                </span>
                <span className="shrink-0 text-slate-600">
                  {rr.commits}× · avg{" "}
                  <span className={metricTone(rr.avgMs, 8, 16)}>
                    {rr.avgMs}ms
                  </span>{" "}
                  · max {rr.maxMs}ms
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {r.details.apiCalls.length > 0 && (
        <div>
          <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
            API Calls
          </div>
          <div className="space-y-1">
            {r.details.apiCalls.map((a) => (
              <div
                key={`${a.method}-${a.endpoint}`}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-white px-2.5 py-1.5 font-mono text-[11px]"
              >
                <span className="truncate text-slate-800">
                  <span className="font-bold text-teal-700">{a.method}</span>{" "}
                  {a.endpoint}
                </span>
                <span className="text-slate-600">
                  {a.count}× · avg {a.avgMs}ms · max{" "}
                  <span className={metricTone(a.maxMs, 250, 750)}>
                    {a.maxMs}ms
                  </span>{" "}
                  · {formatBytes(a.avgBytes)} · parse {a.maxParseMs}ms
                  {a.duplicateCalls > 0 && (
                    <span className="ml-1.5 rounded bg-rose-100 px-1 py-0.5 text-[10px] font-bold text-rose-700">
                      {a.duplicateCalls} dup
                    </span>
                  )}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {r.details.slowInteractions.length > 0 && (
        <div>
          <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Slow Interactions (&ge;40ms)
          </div>
          <div className="flex flex-wrap gap-1.5">
            {r.details.slowInteractions.map((si, idx) => (
              <span
                key={`${si.name}-${idx}`}
                className={`rounded-md px-2 py-0.5 font-mono text-[11px] font-semibold ${
                  si.durationMs > 200
                    ? "bg-rose-100 text-rose-800"
                    : "bg-amber-100 text-amber-800"
                }`}
              >
                {si.name}: {si.durationMs}ms
              </span>
            ))}
          </div>
        </div>
      )}

      {r.userAgent && (
        <div className="truncate font-mono text-[10px] text-slate-400">
          UA: {r.userAgent}
        </div>
      )}
    </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Control Card */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <Activity className="h-5 w-5 text-teal-600" />
              <h2 className="text-base font-bold text-slate-900">
                Client Performance Telemetry
              </h2>
              {data && (
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                    data.enabled
                      ? "bg-emerald-100 text-emerald-800"
                      : "bg-slate-100 text-slate-600"
                  }`}
                >
                  {data.enabled ? "Collecting" : "Off"}
                </span>
              )}
            </div>
            <p className="mt-1 text-xs leading-relaxed text-slate-600">
              When enabled, logged-in browsers and Home Screen PWAs silently
              send compact performance snapshots (FPS, INP, Long Tasks, DOM
              size, React commits, normalized API latencies) on route switch or
              app background. No financial amounts, payees, or memos are ever
              captured.
            </p>
            {data && (
              <p className="mt-1.5 text-[11px] text-slate-500">
                Stored: <strong>{data.totalReports}</strong> /{" "}
                {data.retentionLimit} reports (rolling {data.retentionDays}-day
                cap). Existing tabs pick up toggle changes on next reload.
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={loading || toggling || !data}
              onClick={handleToggle}
              role="switch"
              aria-checked={Boolean(data?.enabled)}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition disabled:opacity-50 ${
                data?.enabled
                  ? "bg-teal-600 text-white hover:bg-teal-700"
                  : "border border-slate-300 bg-white text-slate-800 hover:bg-slate-50"
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  data?.enabled ? "bg-emerald-300" : "bg-slate-400"
                }`}
              />
              {toggling
                ? "Saving..."
                : data?.enabled
                  ? "Turn Off Collection"
                  : "Enable Collection"}
            </button>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadDashboard()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
          <button
            type="button"
            disabled={!data || data.totalReports === 0}
            onClick={handleExport}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5" />
            Export JSON
          </button>
          <button
            type="button"
            disabled={!data || data.totalReports === 0 || clearing}
            onClick={handleClear}
            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-40"
          >
            <Trash2 className="h-3.5 w-3.5" />
            {clearing ? "Clearing..." : "Clear Reports"}
          </button>
        </div>

        {error && (
          <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {error}
          </div>
        )}
      </section>

      {/* Route & Device Summary */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs">
        <div className="border-b border-slate-100 px-5 py-3.5">
          <h3 className="text-sm font-bold text-slate-900">
            Summary by Screen &amp; Device
          </h3>
          <p className="text-xs text-slate-500">
            Sorted by worst p95 interaction latency (INP) and longest blocking
            task.
          </p>
        </div>

        {loading && !data ? (
          <div className="px-5 py-10 text-center text-xs text-slate-400">
            Loading telemetry...
          </div>
        ) : !data || data.byRoute.length === 0 ? (
          <div className="px-5 py-10 text-center text-xs text-slate-500">
            No performance reports collected yet. Enable collection above and
            browse Plan / Accounts on desktop or mobile PWA.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-100 bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Screen</th>
                  <th className="px-3 py-2.5">Device</th>
                  <th className="px-3 py-2.5 text-right">Samples</th>
                  <th className="px-3 py-2.5 text-right">Avg FPS</th>
                  <th className="px-3 py-2.5 text-right">p95 INP</th>
                  <th className="px-3 py-2.5 text-right">Max LongTask</th>
                  <th className="px-3 py-2.5 text-right">Avg DOM</th>
                  <th className="px-3 py-2.5 text-right">Max React</th>
                  <th className="px-4 py-2.5 text-right">Max API</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.byRoute.map((row) => (
                  <tr
                    key={`${row.route}-${row.deviceType}-${row.isPwa}`}
                    className="hover:bg-slate-50/70"
                  >
                    <td className="px-4 py-2.5">
                      <div className="font-semibold text-slate-900">
                        {friendlyRouteLabel(row.route)}
                      </div>
                      <div className="font-mono text-[10px] text-slate-400">
                        {row.route}
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="inline-flex items-center gap-1.5 text-slate-700">
                        <DeviceIcon type={row.deviceType} />
                        <span className="capitalize">{row.deviceType}</span>
                        {row.isPwa && (
                          <span className="rounded bg-teal-50 px-1.5 py-0.5 text-[10px] font-bold text-teal-700">
                            PWA
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-slate-600">
                      {row.samples}
                    </td>
                    <td
                      className={`px-3 py-2.5 text-right tabular-nums ${metricTone(row.avgFps, 55, 35, true)}`}
                    >
                      {row.avgFps || "—"}
                    </td>
                    <td
                      className={`px-3 py-2.5 text-right tabular-nums ${metricTone(row.p95InpMs, 100, 200)}`}
                    >
                      {row.p95InpMs !== null ? `${row.p95InpMs}ms` : "—"}
                    </td>
                    <td
                      className={`px-3 py-2.5 text-right tabular-nums ${metricTone(row.maxLongTaskMs, 50, 150)}`}
                    >
                      {row.maxLongTaskMs}ms
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-slate-700">
                      {row.avgDomNodes.toLocaleString()}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">
                      <div
                        className={metricTone(row.maxReactMs, 16, 40)}
                        title={
                          row.maxReactMs === 0 && !row.slowestComponent
                            ? "No React commits captured in these snapshots"
                            : undefined
                        }
                      >
                        {row.maxReactMs === 0 && !row.slowestComponent
                          ? "—"
                          : `${row.maxReactMs}ms`}
                      </div>
                      {row.slowestComponent && (
                        <div className="font-mono text-[10px] text-slate-400">
                          {row.slowestComponent}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums">
                      <div className={metricTone(row.maxApiMs, 250, 750)}>
                        {row.maxApiMs}ms
                      </div>
                      {row.totalDuplicates > 0 && (
                        <div className="text-[10px] font-semibold text-rose-600">
                          {row.totalDuplicates} dup
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Recent Reports */}
      {data && data.recentReports.length > 0 && (
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs">
          <div className="border-b border-slate-100 px-5 py-3.5">
            <h3 className="text-sm font-bold text-slate-900">
              Recent Snapshots ({data.recentReports.length})
            </h3>
            <p className="text-xs text-slate-500">
              Click any snapshot to inspect React commits, API payloads, and
              slow interactions.
            </p>
          </div>

          <div className="divide-y divide-slate-100">
            {data.recentReports.map((r) => {
              const isOpen = expandedId === r.id;
              return (
                <div key={r.id}>
                  <button
                    type="button"
                    onClick={() => setExpandedId(isOpen ? null : r.id)}
                    className="flex w-full flex-wrap items-center justify-between gap-2 px-4 py-3 text-left text-xs transition hover:bg-slate-50"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      {isOpen ? (
                        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                      ) : (
                        <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                      )}
                      <span className="font-semibold text-slate-900">
                        {friendlyRouteLabel(r.route)}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-700">
                        <DeviceIcon type={r.deviceType} />
                        {r.deviceType}
                        {r.isPwa ? " PWA" : ""}
                      </span>
                      <span className="hidden text-[11px] text-slate-400 sm:inline">
                        {r.userDisplayName}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 font-mono text-[11px]">
                      <span className={metricTone(r.fps, 55, 35, true)}>
                        {r.fps || "—"} fps
                      </span>
                      <span className={metricTone(r.inpMs, 100, 200)}>
                        INP {r.inpMs !== null ? `${r.inpMs}ms` : "—"}
                      </span>
                      <span
                        className={metricTone(r.longTaskMaxMs, 50, 150)}
                        title={
                          isWebKitOnlyBrowser(r.userAgent) &&
                          r.longTaskCount === 0
                            ? "Long Tasks API is not supported in Safari/WebKit"
                            : undefined
                        }
                      >
                        LT{" "}
                        {isWebKitOnlyBrowser(r.userAgent) &&
                        r.longTaskCount === 0
                          ? "n/a"
                          : `${r.longTaskMaxMs}ms`}
                      </span>
                      <span className="text-slate-500">
                        DOM {r.domNodes.toLocaleString()}
                      </span>
                      <span className="text-[10px] text-slate-400">
                        {new Date(r.createdAt).toLocaleString()}
                      </span>
                    </div>
                  </button>

                  {isOpen && renderExpandedDetails(r)}
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
