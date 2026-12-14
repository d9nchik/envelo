"use client";

export interface ReactRenderStats {
  id: string;
  commits: number;
  mountCommits: number;
  updateCommits: number;
  totalMs: number;
  avgMs: number;
  maxMs: number;
  lastMs: number;
  slowCommits: number; // > 16ms
}

export interface ApiEndpointStats {
  endpoint: string;
  method: string;
  count: number;
  totalMs: number;
  avgMs: number;
  maxMs: number;
  lastMs: number;
  totalBytes: number;
  avgBytes: number;
  maxBytes: number;
  maxParseMs: number;
  duplicateCalls: number;
  errors: number;
}

export interface SlowInteractionEntry {
  name: string;
  durationMs: number;
  at: number;
}

export interface PerfSnapshot {
  capturedAt: string;
  pathname: string;
  viewport: { width: number; height: number };
  domNodes: number;
  jsHeapUsedMB: number | null;
  fps: number;
  p95FrameMs: number;
  droppedFrames: number;
  lcpMs: number | null;
  cls: number;
  inpMs: number | null;
  longTaskCount: number;
  longTaskMaxMs: number;
  totalBlockingMs: number;
  loafCount: number;
  loafMaxMs: number;
  reactRenders: ReactRenderStats[];
  apiCalls: ApiEndpointStats[];
  slowInteractions: SlowInteractionEntry[];
}

const PERF_STORAGE_KEY = "envelo_perf";
const DUPLICATE_WINDOW_MS = 500;
const FRAME_WINDOW_SIZE = 120;
const MAX_INTERACTIONS = 100;
const MAX_SLOW_LOG = 15;
const MIN_FLUSH_GAP_MS = 15_000;

let hudEnabledCache: boolean | null = null;
let remoteEnabled = false;
let lastFlushAt = 0;
let started = false;
let rafId: number | null = null;
let observers: PerformanceObserver[] = [];

const listeners = new Set<() => void>();

// Mutable store (only populated when enabled)
let frameTimes: number[] = [];
let droppedFrames = 0;
let lastFrameTs = 0;

let lcpMs: number | null = null;
let cls = 0;
let interactionDurations: number[] = [];
let slowInteractions: SlowInteractionEntry[] = [];
let longTaskCount = 0;
let longTaskMaxMs = 0;
let totalBlockingMs = 0;
let loafCount = 0;
let loafMaxMs = 0;

const reactStats = new Map<string, ReactRenderStats>();
const apiStats = new Map<string, ApiEndpointStats>();
const lastApiCallAt = new Map<string, number>();

const UUID_RE =
  /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const MONTH_RE = /\/\d{4}-\d{2}(?=\/|$|\?)/g;

export function normalizeApiEndpoint(url: string): string {
  const pathOnly = url.split("?")[0] ?? url;
  return pathOnly.replace(UUID_RE, ":id").replace(MONTH_RE, "/:ym");
}

function readInitialEnabled(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const params = new URLSearchParams(window.location.search);
    const param = params.get("perf");
    if (param === "1" || param === "true") {
      window.localStorage.setItem(PERF_STORAGE_KEY, "1");
      return true;
    }
    if (param === "0" || param === "false") {
      window.localStorage.removeItem(PERF_STORAGE_KEY);
      return false;
    }
    return window.localStorage.getItem(PERF_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function isPerfHudVisible(): boolean {
  if (typeof window === "undefined") return false;
  if (hudEnabledCache === null) {
    hudEnabledCache = readInitialEnabled();
  }
  return hudEnabledCache;
}

export function isRemotePerfEnabled(): boolean {
  return remoteEnabled;
}

export function isPerfEnabled(): boolean {
  if (typeof window === "undefined") return false;
  return isPerfHudVisible() || remoteEnabled;
}

function notifyListeners(): void {
  for (const fn of listeners) {
    try {
      fn();
    } catch {
      // ignore subscriber errors
    }
  }
}

export function subscribePerfEnabled(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export function recordReactRender(
  id: string,
  phase: "mount" | "update" | "nested-update",
  actualDuration: number,
): void {
  if (!isPerfEnabled()) return;
  const dur = Math.max(0, actualDuration);
  const existing = reactStats.get(id);
  if (!existing) {
    reactStats.set(id, {
      id,
      commits: 1,
      mountCommits: phase === "mount" ? 1 : 0,
      updateCommits: phase === "mount" ? 0 : 1,
      totalMs: dur,
      avgMs: dur,
      maxMs: dur,
      lastMs: dur,
      slowCommits: dur > 16 ? 1 : 0,
    });
    return;
  }
  existing.commits += 1;
  if (phase === "mount") existing.mountCommits += 1;
  else existing.updateCommits += 1;
  existing.totalMs += dur;
  existing.avgMs = existing.totalMs / existing.commits;
  if (dur > existing.maxMs) existing.maxMs = dur;
  existing.lastMs = dur;
  if (dur > 16) existing.slowCommits += 1;
}

export function recordApiCall(entry: {
  url: string;
  method: string;
  durationMs: number;
  bytes: number;
  parseMs: number;
  ok: boolean;
  now?: number;
}): void {
  if (!isPerfEnabled()) return;
  const endpoint = normalizeApiEndpoint(entry.url);
  const method = entry.method.toUpperCase();
  const key = `${method} ${endpoint}`;
  const dedupKey = `${method} ${entry.url}`;
  const ts = entry.now ?? Date.now();
  const prevTs = lastApiCallAt.get(dedupKey);
  const isDuplicate =
    prevTs !== undefined && ts - prevTs < DUPLICATE_WINDOW_MS;
  lastApiCallAt.set(dedupKey, ts);

  const existing = apiStats.get(key);
  if (!existing) {
    apiStats.set(key, {
      endpoint,
      method,
      count: 1,
      totalMs: entry.durationMs,
      avgMs: entry.durationMs,
      maxMs: entry.durationMs,
      lastMs: entry.durationMs,
      totalBytes: entry.bytes,
      avgBytes: entry.bytes,
      maxBytes: entry.bytes,
      maxParseMs: entry.parseMs,
      duplicateCalls: isDuplicate ? 1 : 0,
      errors: entry.ok ? 0 : 1,
    });
    return;
  }

  existing.count += 1;
  existing.totalMs += entry.durationMs;
  existing.avgMs = existing.totalMs / existing.count;
  if (entry.durationMs > existing.maxMs) existing.maxMs = entry.durationMs;
  existing.lastMs = entry.durationMs;
  existing.totalBytes += entry.bytes;
  existing.avgBytes = existing.totalBytes / existing.count;
  if (entry.bytes > existing.maxBytes) existing.maxBytes = entry.bytes;
  if (entry.parseMs > existing.maxParseMs) existing.maxParseMs = entry.parseMs;
  if (isDuplicate) existing.duplicateCalls += 1;
  if (!entry.ok) existing.errors += 1;
}

export function resetPerfMetrics(): void {
  frameTimes = [];
  droppedFrames = 0;
  lastFrameTs = 0;
  lcpMs = null;
  cls = 0;
  interactionDurations = [];
  slowInteractions = [];
  longTaskCount = 0;
  longTaskMaxMs = 0;
  totalBlockingMs = 0;
  loafCount = 0;
  loafMaxMs = 0;
  reactStats.clear();
  apiStats.clear();
  lastApiCallAt.clear();
}

function startObservers(): void {
  if (started || typeof window === "undefined") return;
  started = true;

  // Frame timing loop
  const tick = (ts: number) => {
    if (!isPerfEnabled()) {
      rafId = null;
      return;
    }
    if (lastFrameTs > 0) {
      const dt = ts - lastFrameTs;
      // Ignore tab background pauses (> 1000ms)
      if (dt > 0 && dt < 1000) {
        frameTimes.push(dt);
        if (frameTimes.length > FRAME_WINDOW_SIZE) {
          frameTimes.shift();
        }
        if (dt > 50) {
          droppedFrames += 1;
        }
      }
    }
    lastFrameTs = ts;
    rafId = window.requestAnimationFrame(tick);
  };
  rafId = window.requestAnimationFrame(tick);

  if (typeof PerformanceObserver === "undefined") return;
  const supported = PerformanceObserver.supportedEntryTypes ?? [];

  const register = (
    type: string,
    opts: PerformanceObserverInit,
    cb: (entries: PerformanceEntryList) => void,
  ) => {
    if (!supported.includes(type)) return;
    try {
      const obs = new PerformanceObserver((list) => cb(list.getEntries()));
      obs.observe(opts);
      observers.push(obs);
    } catch {
      // Unsupported option combination on this browser
    }
  };

  register(
    "largest-contentful-paint",
    { type: "largest-contentful-paint", buffered: true },
    (entries) => {
      const last = entries[entries.length - 1];
      if (last) lcpMs = last.startTime;
    },
  );

  register(
    "layout-shift",
    { type: "layout-shift", buffered: true },
    (entries) => {
      for (const e of entries) {
        const ls = e as PerformanceEntry & {
          value?: number;
          hadRecentInput?: boolean;
        };
        if (!ls.hadRecentInput && typeof ls.value === "number") {
          cls += ls.value;
        }
      }
    },
  );

  register(
    "event",
    {
      type: "event",
      buffered: true,
      durationThreshold: 16,
    } as PerformanceObserverInit,
    (entries) => {
      for (const e of entries) {
        const ev = e as PerformanceEntry & { interactionId?: number };
        if (!ev.interactionId || ev.duration <= 0) continue;
        interactionDurations.push(ev.duration);
        if (interactionDurations.length > MAX_INTERACTIONS) {
          interactionDurations.shift();
        }
        if (ev.duration >= 40) {
          slowInteractions.push({
            name: ev.name,
            durationMs: round1(ev.duration),
            at: Date.now(),
          });
          if (slowInteractions.length > MAX_SLOW_LOG) {
            slowInteractions.shift();
          }
        }
      }
    },
  );

  register(
    "longtask",
    { type: "longtask", buffered: true },
    (entries) => {
      for (const e of entries) {
        longTaskCount += 1;
        if (e.duration > longTaskMaxMs) longTaskMaxMs = e.duration;
        if (e.duration > 50) totalBlockingMs += e.duration - 50;
      }
    },
  );

  register(
    "long-animation-frame",
    { type: "long-animation-frame", buffered: true },
    (entries) => {
      for (const e of entries) {
        loafCount += 1;
        if (e.duration > loafMaxMs) loafMaxMs = e.duration;
      }
    },
  );
}

function stopObservers(): void {
  started = false;
  if (rafId !== null && typeof window !== "undefined") {
    window.cancelAnimationFrame(rafId);
    rafId = null;
  }
  for (const obs of observers) {
    try {
      obs.disconnect();
    } catch {
      // ignore
    }
  }
  observers = [];
  lastFrameTs = 0;
}

export function setPerfEnabled(next: boolean): void {
  if (typeof window === "undefined") return;
  hudEnabledCache = next;
  try {
    if (next) {
      window.localStorage.setItem(PERF_STORAGE_KEY, "1");
    } else {
      window.localStorage.removeItem(PERF_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
  if (isPerfEnabled()) {
    startObservers();
  } else {
    stopObservers();
  }
  notifyListeners();
}

export function setRemotePerfEnabled(next: boolean): void {
  if (typeof window === "undefined") return;
  if (remoteEnabled === next) {
    if (next) startObservers();
    return;
  }
  remoteEnabled = next;
  if (isPerfEnabled()) {
    startObservers();
  } else {
    stopObservers();
  }
  notifyListeners();
}

export function ensurePerfInitialized(): boolean {
  const active = isPerfEnabled();
  if (active) startObservers();
  return active;
}

function detectDeviceType(width: number): "mobile" | "tablet" | "desktop" {
  if (width < 768) return "mobile";
  if (width < 1024) return "tablet";
  return "desktop";
}

function detectIsPwa(): boolean {
  if (typeof window === "undefined") return false;
  try {
    if (
      typeof window.matchMedia === "function" &&
      window.matchMedia("(display-mode: standalone)").matches
    ) {
      return true;
    }
    const nav = navigator as Navigator & { standalone?: boolean };
    return Boolean(nav.standalone);
  } catch {
    return false;
  }
}

export function flushPerfReportToServer(opts?: {
  route?: string;
  force?: boolean;
}): boolean {
  if (typeof window === "undefined" || !remoteEnabled) return false;
  const now = Date.now();
  if (!opts?.force && now - lastFlushAt < MIN_FLUSH_GAP_MS) {
    return false;
  }

  const hasSignal =
    reactStats.size > 0 ||
    apiStats.size > 0 ||
    interactionDurations.length > 0 ||
    frameTimes.length >= 10;
  if (!hasSignal) return false;

  const snap = getPerfSnapshot();
  const route = normalizeApiEndpoint(opts?.route ?? snap.pathname);
  const payload = {
    route,
    deviceType: detectDeviceType(snap.viewport.width),
    isPwa: detectIsPwa(),
    viewportWidth: snap.viewport.width,
    viewportHeight: snap.viewport.height,
    domNodes: snap.domNodes,
    jsHeapUsedMb: snap.jsHeapUsedMB,
    fps: snap.fps,
    p95FrameMs: snap.p95FrameMs,
    droppedFrames: snap.droppedFrames,
    lcpMs: snap.lcpMs,
    cls: snap.cls,
    inpMs: snap.inpMs,
    longTaskCount: snap.longTaskCount,
    longTaskMaxMs: snap.longTaskMaxMs,
    totalBlockingMs: snap.totalBlockingMs,
    reactRenders: snap.reactRenders.slice(0, 12).map((r) => ({
      id: r.id,
      commits: r.commits,
      avgMs: r.avgMs,
      maxMs: r.maxMs,
      totalMs: r.totalMs,
      slowCommits: r.slowCommits,
    })),
    apiCalls: snap.apiCalls.slice(0, 12).map((a) => ({
      endpoint: a.endpoint,
      method: a.method,
      count: a.count,
      avgMs: a.avgMs,
      maxMs: a.maxMs,
      avgBytes: a.avgBytes,
      maxBytes: a.maxBytes,
      maxParseMs: a.maxParseMs,
      duplicateCalls: a.duplicateCalls,
      errors: a.errors,
    })),
    slowInteractions: snap.slowInteractions.slice(0, 10).map((s) => ({
      name: s.name,
      durationMs: s.durationMs,
    })),
  };

  lastFlushAt = now;
  const body = JSON.stringify(payload);

  try {
    if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
      const sent = navigator.sendBeacon(
        "/api/perf/ingest",
        new Blob([body], { type: "application/json" }),
      );
      if (sent) {
        // Keep local HUD data intact if user explicitly enabled HUD; otherwise reset window
        if (!isPerfHudVisible()) {
          resetPerfMetrics();
        }
        return true;
      }
    }
    void fetch("/api/perf/ingest", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      keepalive: true,
    }).catch(() => {});
    if (!isPerfHudVisible()) {
      resetPerfMetrics();
    }
    return true;
  } catch {
    return false;
  }
}

function computePercentile(values: number[], pct: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((pct / 100) * sorted.length) - 1),
  );
  return sorted[idx] ?? 0;
}

export function getPerfSnapshot(): PerfSnapshot {
  const avgFrame =
    frameTimes.length > 0
      ? frameTimes.reduce((s, v) => s + v, 0) / frameTimes.length
      : 0;
  const fps = avgFrame > 0 ? Math.min(120, Math.round(1000 / avgFrame)) : 0;
  const p95FrameMs = round1(computePercentile(frameTimes, 95));

  const inpMs =
    interactionDurations.length > 0
      ? round1(computePercentile(interactionDurations, 98))
      : null;

  const domNodes =
    typeof document !== "undefined"
      ? document.getElementsByTagName("*").length
      : 0;

  let jsHeapUsedMB: number | null = null;
  if (typeof performance !== "undefined") {
    const mem = (
      performance as Performance & {
        memory?: { usedJSHeapSize?: number };
      }
    ).memory;
    if (mem && typeof mem.usedJSHeapSize === "number") {
      jsHeapUsedMB = round1(mem.usedJSHeapSize / (1024 * 1024));
    }
  }

  return {
    capturedAt: new Date().toISOString(),
    pathname: typeof window !== "undefined" ? window.location.pathname : "",
    viewport:
      typeof window !== "undefined"
        ? { width: window.innerWidth, height: window.innerHeight }
        : { width: 0, height: 0 },
    domNodes,
    jsHeapUsedMB,
    fps,
    p95FrameMs,
    droppedFrames,
    lcpMs: lcpMs !== null ? round1(lcpMs) : null,
    cls: Math.round(cls * 1000) / 1000,
    inpMs,
    longTaskCount,
    longTaskMaxMs: round1(longTaskMaxMs),
    totalBlockingMs: round1(totalBlockingMs),
    loafCount,
    loafMaxMs: round1(loafMaxMs),
    reactRenders: Array.from(reactStats.values())
      .map((r) => ({
        ...r,
        totalMs: round1(r.totalMs),
        avgMs: round1(r.avgMs),
        maxMs: round1(r.maxMs),
        lastMs: round1(r.lastMs),
      }))
      .sort((a, b) => b.totalMs - a.totalMs),
    apiCalls: Array.from(apiStats.values())
      .map((a) => ({
        ...a,
        totalMs: round1(a.totalMs),
        avgMs: round1(a.avgMs),
        maxMs: round1(a.maxMs),
        lastMs: round1(a.lastMs),
        avgBytes: Math.round(a.avgBytes),
        maxParseMs: round1(a.maxParseMs),
      }))
      .sort((a, b) => b.totalMs - a.totalMs),
    slowInteractions: [...slowInteractions].reverse(),
  };
}

export function installPerfGlobalApi(): void {
  if (typeof window === "undefined") return;
  const win = window as Window & {
    __ENVELO_PERF__?: {
      isEnabled: () => boolean;
      enable: () => void;
      disable: () => void;
      reset: () => void;
      snapshot: () => PerfSnapshot;
      copyReport: () => Promise<boolean>;
    };
  };
  if (win.__ENVELO_PERF__) return;
  win.__ENVELO_PERF__ = {
    isEnabled: isPerfEnabled,
    enable: () => setPerfEnabled(true),
    disable: () => setPerfEnabled(false),
    reset: resetPerfMetrics,
    snapshot: getPerfSnapshot,
    copyReport: async () => {
      const json = JSON.stringify(getPerfSnapshot(), null, 2);
      try {
        await navigator.clipboard.writeText(json);
        return true;
      } catch {
        console.log("[envelo:perf]", json);
        return false;
      }
    },
  };
}
