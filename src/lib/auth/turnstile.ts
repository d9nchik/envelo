import { HttpError } from "@/lib/http";
import { getClientIp } from "./rate-limit";

const TURNSTILE_VERIFY_URL =
  "https://challenges.cloudflare.com/turnstile/v0/siteverify";

/**
 * Returns the public Turnstile site key ONLY when both site key and secret key
 * are configured in the environment (preventing accidental lockout).
 */
export function getTurnstileSiteKey(): string | null {
  const siteKey = (
    process.env.TURNSTILE_SITE_KEY ||
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ||
    ""
  ).trim();
  const secretKey = (process.env.TURNSTILE_SECRET_KEY || "").trim();
  if (!siteKey || !secretKey) return null;
  return siteKey;
}

export function isTurnstileEnabled(): boolean {
  return getTurnstileSiteKey() !== null;
}

/**
 * Verifies a Cloudflare Turnstile response token when Turnstile is enabled.
 * No-op when `TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET_KEY` are not configured.
 */
export async function verifyTurnstileToken(
  request: Request,
  token: string | null | undefined,
): Promise<void> {
  if (!isTurnstileEnabled()) return;
  const secretKey = (process.env.TURNSTILE_SECRET_KEY || "").trim();

  const trimmed = token?.trim();
  if (!trimmed) {
    throw new HttpError(
      400,
      "Please complete the bot verification check and try again.",
      "BOT_CHECK_REQUIRED",
    );
  }

  const form = new URLSearchParams();
  form.set("secret", secretKey);
  form.set("response", trimmed);
  const ip = getClientIp(request);
  if (ip && ip !== "unknown") {
    form.set("remoteip", ip);
  }

  let data: { success?: boolean; "error-codes"?: string[] };
  try {
    const res = await fetch(TURNSTILE_VERIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString(),
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    data = (await res.json()) as { success?: boolean; "error-codes"?: string[] };
  } catch (err) {
    console.error("[envelo:turnstile] Verification request failed:", err);
    throw new HttpError(
      503,
      "Bot verification service is temporarily unavailable. Please try again.",
      "BOT_CHECK_UNAVAILABLE",
    );
  }

  if (!data.success) {
    throw new HttpError(
      400,
      "Bot verification failed. Please refresh the check and try again.",
      "BOT_CHECK_FAILED",
    );
  }
}
