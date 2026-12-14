import { describe, expect, it } from "vitest";
import {
  getDefaultPlanPath,
  isMobileRequestHeaders,
  isMobileUserAgent,
} from "../plan-landing";

function makeHeaders(map: Record<string, string>) {
  const lower = new Map<string, string>();
  for (const [k, v] of Object.entries(map)) {
    lower.set(k.toLowerCase(), v);
  }
  return {
    get(name: string) {
      return lower.get(name.toLowerCase()) ?? null;
    },
  };
}

describe("plan landing detection", () => {
  it("detects mobile phone user agents", () => {
    expect(
      isMobileUserAgent(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1",
      ),
    ).toBe(true);

    // iOS installed PWA standalone WKWebView
    expect(
      isMobileUserAgent(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148",
      ),
    ).toBe(true);

    // Android Chrome phone
    expect(
      isMobileUserAgent(
        "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36",
      ),
    ).toBe(true);

    // Android Firefox phone
    expect(
      isMobileUserAgent(
        "Mozilla/5.0 (Android 14; Mobile; rv:125.0) Gecko/125.0 Firefox/125.0",
      ),
    ).toBe(true);
  });

  it("treats desktop and tablet desktop-class user agents as non-mobile", () => {
    // macOS Safari
    expect(
      isMobileUserAgent(
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15",
      ),
    ).toBe(false);

    // Windows Chrome
    expect(
      isMobileUserAgent(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
      ),
    ).toBe(false);

    // Android tablet (no Mobile token)
    expect(
      isMobileUserAgent(
        "Mozilla/5.0 (Linux; Android 13; SM-X900) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
      ),
    ).toBe(false);

    expect(isMobileUserAgent("")).toBe(false);
    expect(isMobileUserAgent(null)).toBe(false);
  });

  it("uses Sec-CH-UA-Mobile when ?1 and falls back to User-Agent", () => {
    expect(
      isMobileRequestHeaders(
        makeHeaders({
          "sec-ch-ua-mobile": "?1",
          "user-agent": "Mozilla/5.0 (Linux; Android 14)",
        }),
      ),
    ).toBe(true);

    expect(
      isMobileRequestHeaders(
        makeHeaders({
          "sec-ch-ua-mobile": "?0",
          "user-agent":
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36",
        }),
      ),
    ).toBe(false);

    expect(
      isMobileRequestHeaders(
        makeHeaders({
          "user-agent":
            "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148",
        }),
      ),
    ).toBe(true);
  });

  it("builds Home path on mobile and Plan budget path on browser", () => {
    expect(
      getDefaultPlanPath("plan-123", { isMobile: true, monthKey: "2026-12" }),
    ).toBe("/plans/plan-123/home");

    expect(
      getDefaultPlanPath("plan-123", { isMobile: false, monthKey: "2026-12" }),
    ).toBe("/plans/plan-123/budget/2026-12");
  });
});
