import { HttpError } from "@/lib/http";

export interface RateLimitOptions {
  maxRequests: number;
  windowMs: number;
  message?: string;
}

export interface RateLimitCheckResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

interface Bucket {
  timestamps: number[];
  windowMs: number;
  lastSeen: number;
}

const MAX_BUCKETS = 10_000;
const CLEANUP_INTERVAL_MS = 60_000;

const globalForRateLimit = globalThis as unknown as {
  __enveloRateLimitBuckets?: Map<string, Bucket>;
  __enveloRateLimitLastSweep?: number;
};

function getBuckets(): Map<string, Bucket> {
  if (!globalForRateLimit.__enveloRateLimitBuckets) {
    globalForRateLimit.__enveloRateLimitBuckets = new Map();
    globalForRateLimit.__enveloRateLimitLastSweep = Date.now();
  }
  return globalForRateLimit.__enveloRateLimitBuckets;
}

function sweepExpired(now: number) {
  const buckets = getBuckets();
  const lastSweep = globalForRateLimit.__enveloRateLimitLastSweep ?? 0;
  if (now - lastSweep < CLEANUP_INTERVAL_MS && buckets.size < MAX_BUCKETS) {
    return;
  }
  globalForRateLimit.__enveloRateLimitLastSweep = now;

  for (const [k, b] of buckets.entries()) {
    const cutoff = now - b.windowMs;
    const active = b.timestamps.filter((t) => t > cutoff);
    if (active.length === 0) {
      buckets.delete(k);
    } else {
      b.timestamps = active;
    }
  }

  // Hard cap to prevent memory exhaustion under distributed bot floods
  if (buckets.size > MAX_BUCKETS) {
    const ordered = Array.from(buckets.entries()).sort(
      (a, b) => a[1].lastSeen - b[1].lastSeen,
    );
    const toDrop = buckets.size - Math.floor(MAX_BUCKETS * 0.8);
    for (let i = 0; i < toDrop; i++) {
      const entry = ordered[i];
      if (entry) buckets.delete(entry[0]);
    }
  }
}

/**
 * Extracts the client IP behind Cloudflare / Traefik / Coolify proxies.
 */
export function getClientIp(request: Request): string {
  const cfIp = request.headers.get("cf-connecting-ip")?.trim();
  if (cfIp) return cfIp;

  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;

  const xff = request.headers.get("x-forwarded-for");
  if (xff) {
    const first = xff.split(",")[0]?.trim();
    if (first) return first;
  }

  return "unknown";
}

/**
 * Sliding-window in-memory rate limit check.
 */
export function checkRateLimit(
  key: string,
  options: RateLimitOptions,
  now = Date.now(),
): RateLimitCheckResult {
  sweepExpired(now);
  const buckets = getBuckets();
  const cutoff = now - options.windowMs;

  let bucket = buckets.get(key);
  if (!bucket) {
    bucket = { timestamps: [], windowMs: options.windowMs, lastSeen: now };
    buckets.set(key, bucket);
  }

  bucket.timestamps = bucket.timestamps.filter((t) => t > cutoff);
  bucket.windowMs = options.windowMs;
  bucket.lastSeen = now;

  if (bucket.timestamps.length >= options.maxRequests) {
    const oldestInWindow = bucket.timestamps[0] ?? now;
    const retryAfterMs = Math.max(1000, oldestInWindow + options.windowMs - now);
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
    };
  }

  bucket.timestamps.push(now);
  return {
    allowed: true,
    remaining: Math.max(0, options.maxRequests - bucket.timestamps.length),
    retryAfterSeconds: 0,
  };
}

/**
 * Enforces a sliding-window rate limit, throwing HttpError(429) with Retry-After.
 */
export function assertRateLimit(
  key: string,
  options: RateLimitOptions,
  now = Date.now(),
): void {
  const res = checkRateLimit(key, options, now);
  if (!res.allowed) {
    const waitLabel =
      res.retryAfterSeconds >= 60
        ? `${Math.ceil(res.retryAfterSeconds / 60)} minute(s)`
        : `${res.retryAfterSeconds} second(s)`;
    throw new HttpError(
      429,
      options.message ??
        `Too many attempts. Please wait ${waitLabel} and try again.`,
      "RATE_LIMITED",
      { "Retry-After": String(res.retryAfterSeconds) },
    );
  }
}

export function clearRateLimit(key: string): void {
  getBuckets().delete(key);
}

export function resetRateLimiter(): void {
  getBuckets().clear();
}
