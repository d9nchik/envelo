import { afterEach, describe, expect, it, vi } from "vitest";
import {
  assertRateLimit,
  checkRateLimit,
  clearRateLimit,
  getClientIp,
  resetRateLimiter,
} from "@/lib/auth/rate-limit";
import {
  getTurnstileSiteKey,
  isTurnstileEnabled,
  verifyTurnstileToken,
} from "@/lib/auth/turnstile";
import { HttpError } from "@/lib/http";
import robots from "@/app/robots";

afterEach(() => {
  resetRateLimiter();
  delete process.env.TURNSTILE_SITE_KEY;
  delete process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  delete process.env.TURNSTILE_SECRET_KEY;
  vi.restoreAllMocks();
});

describe("In-App Bot Protection (Rate Limit, Robots, Turnstile)", () => {
  it("extracts client IP prioritizing CF-Connecting-IP, X-Real-IP, then X-Forwarded-For", () => {
    const reqCf = new Request("https://example.com/api/auth/login", {
      headers: {
        "cf-connecting-ip": "203.0.113.10",
        "x-forwarded-for": "10.0.0.1, 10.0.0.2",
      },
    });
    expect(getClientIp(reqCf)).toBe("203.0.113.10");

    const reqXff = new Request("https://example.com/api/auth/login", {
      headers: { "x-forwarded-for": "198.51.100.7, 10.0.0.2" },
    });
    expect(getClientIp(reqXff)).toBe("198.51.100.7");

    const reqEmpty = new Request("https://example.com/api/auth/login");
    expect(getClientIp(reqEmpty)).toBe("unknown");
  });

  it("enforces sliding-window rate limits with 429 + Retry-After and resets after window or clear", () => {
    const t0 = 1_700_000_000_000;
    const opts = { maxRequests: 3, windowMs: 60_000 };

    expect(checkRateLimit("test:ip1", opts, t0).allowed).toBe(true);
    expect(checkRateLimit("test:ip1", opts, t0 + 1000).allowed).toBe(true);
    expect(checkRateLimit("test:ip1", opts, t0 + 2000).allowed).toBe(true);

    // 4th attempt within window fails with 429 + Retry-After
    let caught: unknown;
    try {
      assertRateLimit("test:ip1", opts, t0 + 3000);
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(HttpError);
    expect((caught as HttpError).status).toBe(429);
    expect((caught as HttpError).code).toBe("RATE_LIMITED");
    expect(Number((caught as HttpError).headers?.["Retry-After"])).toBeGreaterThan(0);

    // After sliding window passes, requests are allowed again
    expect(checkRateLimit("test:ip1", opts, t0 + 61_000).allowed).toBe(true);

    // Explicit clear allows immediate retry (e.g. after successful login)
    clearRateLimit("test:ip1");
    expect(checkRateLimit("test:ip1", opts, t0 + 61_000).remaining).toBe(2);
  });

  it("disallows all crawlers in robots.ts", () => {
    const cfg = robots();
    expect(cfg.rules).toEqual([{ userAgent: "*", disallow: "/" }]);
  });

  it("treats Cloudflare Turnstile as no-op when unconfigured and verifies when configured", async () => {
    const req = new Request("https://example.com/api/auth/login", {
      method: "POST",
      headers: { "cf-connecting-ip": "203.0.113.42" },
    });

    // Disabled by default (safe when env vars absent)
    expect(isTurnstileEnabled()).toBe(false);
    expect(getTurnstileSiteKey()).toBeNull();
    await expect(verifyTurnstileToken(req, undefined)).resolves.toBeUndefined();

    // Enabled when both keys present
    process.env.TURNSTILE_SITE_KEY = "0x4AAAAAAA_site";
    process.env.TURNSTILE_SECRET_KEY = "0x4AAAAAAA_secret";
    expect(isTurnstileEnabled()).toBe(true);
    expect(getTurnstileSiteKey()).toBe("0x4AAAAAAA_site");

    // Rejects missing token
    await expect(verifyTurnstileToken(req, "")).rejects.toMatchObject({
      status: 400,
      code: "BOT_CHECK_REQUIRED",
    });

    // Verifies valid token via Cloudflare siteverify
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true }), { status: 200 }),
    );
    await expect(verifyTurnstileToken(req, "valid-token")).resolves.toBeUndefined();

    // Rejects failed verification
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({ success: false, "error-codes": ["invalid-input-response"] }),
        { status: 200 },
      ),
    );
    await expect(verifyTurnstileToken(req, "bad-token")).rejects.toMatchObject({
      status: 400,
      code: "BOT_CHECK_FAILED",
    });
  });
});
