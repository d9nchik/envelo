"use client";

import React, { useEffect, useState } from "react";
import { Activity, Copy, RotateCcw, X, ChevronUp, ChevronDown } from "lucide-react";
import {
  ensurePerfInitialized,
  getPerfSnapshot,
  installPerfGlobalApi,
  isPerfHudVisible,
  resetPerfMetrics,
  setPerfEnabled,
  subscribePerfEnabled,
  type PerfSnapshot,
} from "@/lib/perf/client-metrics";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function PerfMetricsHud() {
  const [enabled, setEnabled] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [copied, setCopied] = useState(false);
  const [snap, setSnap] = useState<PerfSnapshot | null>(null);

  useEffect(() => {
    installPerfGlobalApi();
    ensurePerfInitialized();
    setEnabled(isPerfHudVisible());
    return subscribePerfEnabled(() => {
      ensurePerfInitialized();
      const next = isPerfHudVisible();
      setEnabled(next);
      if (!next) {
        setExpanded(false);
        setSnap(null);
      }
    });
  }, []);

  useEffect(() => {
    if (!enabled) return;
    setSnap(getPerfSnapshot());
    const id = window.setInterval(() => {
      setSnap(getPerfSnapshot());
    }, 1000);
    return () => window.clearInterval(id);
  }, [enabled]);

  if (!enabled || !snap) return null;

  const totalApiCalls = snap.apiCalls.reduce((s, a) => s + a.count, 0);
  const dupApiCalls = snap.apiCalls.reduce((s, a) => s + a.duplicateCalls, 0);
  const maxRenderMs = snap.reactRenders.reduce(
    (m, r) => Math.max(m, r.maxMs),
    0,
  );

  const fpsColor =
    snap.fps === 0
      ? "text-slate-300"
      : snap.fps >= 55
        ? "text-emerald-400"
        : snap.fps >= 35
          ? "text-amber-300"
          : "text-rose-400";

  const inpColor =
    snap.inpMs === null
      ? "text-slate-300"
      : snap.inpMs <= 100
        ? "text-emerald-400"
        : snap.inpMs <= 200
          ? "text-amber-300"
          : "text-rose-400";

  const handleCopy = async () => {
    const latest = getPerfSnapshot();
    setSnap(latest);
    try {
      await navigator.clipboard.writeText(JSON.stringify(latest, null, 2));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      console.log("[envelo:perf]", latest);
    }
  };

  return (
    <div
      className="fixed bottom-3 left-3 z-[90] max-w-[calc(100vw-1.5rem)] font-mono text-[11px] text-slate-100 select-none"
      data-perf-hud="true"
    >
      {expanded && (
        <div className="mb-1.5 max-h-[70vh] w-[420px] max-w-full overflow-y-auto rounded-xl border border-slate-700 bg-slate-950/95 p-3 shadow-2xl">
          <div className="mb-2 flex items-center justify-between border-b border-slate-800 pb-2">
            <div>
              <div className="font-bold text-teal-300">Envelo Client Perf</div>
              <div className="text-[10px] text-slate-400">
                {snap.pathname} · {snap.viewport.width}×{snap.viewport.height}
                {snap.jsHeapUsedMB !== null ? ` · ${snap.jsHeapUsedMB} MB heap` : ""}
              </div>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handleCopy}
                title="Copy JSON snapshot"
                className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[10px] text-slate-200 hover:bg-slate-800"
              >
                <Copy className="h-3 w-3" />
                {copied ? "Copied" : "Copy"}
              </button>
              <button
                type="button"
                onClick={() => {
                  resetPerfMetrics();
                  setSnap(getPerfSnapshot());
                }}
                title="Reset metrics"
                className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[10px] text-slate-200 hover:bg-slate-800"
              >
                <RotateCcw className="h-3 w-3" />
                Reset
              </button>
              <button
                type="button"
                onClick={() => setPerfEnabled(false)}
                title="Disable perf HUD"
                className="rounded border border-slate-700 bg-slate-900 p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          </div>

          {/* Core Vitals & Frame Budget */}
          <div className="mb-3 grid grid-cols-3 gap-1.5 text-[10px]">
            <div className="rounded bg-slate-900 px-2 py-1.5">
              <div className="text-slate-400">FPS / p95</div>
              <div className={`font-bold ${fpsColor}`}>
                {snap.fps || "—"} / {snap.p95FrameMs}ms
              </div>
              <div className="text-slate-500">drops: {snap.droppedFrames}</div>
            </div>
            <div className="rounded bg-slate-900 px-2 py-1.5">
              <div className="text-slate-400">INP / LCP</div>
              <div className={`font-bold ${inpColor}`}>
                {snap.inpMs !== null ? `${snap.inpMs}ms` : "—"} /{" "}
                {snap.lcpMs !== null ? `${snap.lcpMs}ms` : "—"}
              </div>
              <div className="text-slate-500">CLS: {snap.cls}</div>
            </div>
            <div className="rounded bg-slate-900 px-2 py-1.5">
              <div className="text-slate-400">Long Tasks</div>
              <div
                className={`font-bold ${
                  snap.longTaskMaxMs > 150
                    ? "text-rose-400"
                    : snap.longTaskMaxMs > 50
                      ? "text-amber-300"
                      : "text-emerald-400"
                }`}
              >
                {snap.longTaskCount} (max {snap.longTaskMaxMs}ms)
              </div>
              <div className="text-slate-500">
                DOM: {snap.domNodes.toLocaleString()}
              </div>
            </div>
          </div>

          {/* React Profiler */}
          <div className="mb-3">
            <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
              React Commits
            </div>
            {snap.reactRenders.length === 0 ? (
              <div className="text-[10px] text-slate-500">No profiled renders yet.</div>
            ) : (
              <div className="space-y-1">
                {snap.reactRenders.map((r) => (
                  <div
                    key={r.id}
                    className="flex items-center justify-between rounded bg-slate-900/80 px-2 py-1 text-[10px]"
                  >
                    <span className="truncate font-semibold text-slate-200">
                      {r.id}
                    </span>
                    <span className="shrink-0 text-slate-300">
                      {r.commits}× · avg{" "}
                      <span
                        className={
                          r.avgMs > 16
                            ? "text-rose-400"
                            : r.avgMs > 8
                              ? "text-amber-300"
                              : "text-emerald-400"
                        }
                      >
                        {r.avgMs}ms
                      </span>{" "}
                      · max {r.maxMs}ms
                      {r.slowCommits > 0 ? (
                        <span className="ml-1 text-rose-400">
                          ({r.slowCommits} slow)
                        </span>
                      ) : null}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* API Calls */}
          <div className="mb-2">
            <div className="mb-1 flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-400">
              <span>API Calls ({totalApiCalls})</span>
              {dupApiCalls > 0 && (
                <span className="text-rose-400">{dupApiCalls} duplicates</span>
              )}
            </div>
            {snap.apiCalls.length === 0 ? (
              <div className="text-[10px] text-slate-500">No API calls yet.</div>
            ) : (
              <div className="space-y-1">
                {snap.apiCalls.slice(0, 8).map((a) => (
                  <div
                    key={`${a.method}-${a.endpoint}`}
                    className="rounded bg-slate-900/80 px-2 py-1 text-[10px]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-slate-200">
                        <span className="text-teal-400">{a.method}</span>{" "}
                        {a.endpoint}
                      </span>
                      <span className="shrink-0 text-slate-300">
                        {a.count}× · {a.avgMs}ms
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[9px] text-slate-400">
                      <span>
                        max {a.maxMs}ms · {formatBytes(a.avgBytes)} · parse{" "}
                        {a.maxParseMs}ms
                      </span>
                      {a.duplicateCalls > 0 && (
                        <span className="text-rose-400">
                          {a.duplicateCalls} dup
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Slow Interactions */}
          {snap.slowInteractions.length > 0 && (
            <div>
              <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Recent Slow Interactions (&ge;40ms)
              </div>
              <div className="flex flex-wrap gap-1">
                {snap.slowInteractions.slice(0, 6).map((s, idx) => (
                  <span
                    key={`${s.at}-${idx}`}
                    className={`rounded px-1.5 py-0.5 text-[10px] ${
                      s.durationMs > 200
                        ? "bg-rose-950 text-rose-300"
                        : "bg-amber-950 text-amber-300"
                    }`}
                  >
                    {s.name}: {s.durationMs}ms
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Compact Pill */}
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex items-center gap-2 rounded-full border border-slate-700 bg-slate-950/90 px-3 py-1.5 shadow-xl transition hover:border-teal-500"
      >
        <Activity className="h-3.5 w-3.5 text-teal-400" />
        <span className={`font-bold ${fpsColor}`}>{snap.fps || "—"} fps</span>
        <span className="text-slate-600">|</span>
        <span className="text-slate-300">
          DOM {snap.domNodes.toLocaleString()}
        </span>
        <span className="text-slate-600">|</span>
        <span className={inpColor}>
          INP {snap.inpMs !== null ? `${snap.inpMs}ms` : "—"}
        </span>
        <span className="text-slate-600">|</span>
        <span className="text-slate-300">
          R {maxRenderMs}ms
        </span>
        <span className="text-slate-600">|</span>
        <span className={dupApiCalls > 0 ? "text-rose-400" : "text-slate-300"}>
          API {totalApiCalls}
        </span>
        {expanded ? (
          <ChevronDown className="h-3 w-3 text-slate-400" />
        ) : (
          <ChevronUp className="h-3 w-3 text-slate-400" />
        )}
      </button>
    </div>
  );
}
