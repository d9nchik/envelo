import { sql } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";

declare global {
  var __enveloServerStartedAtMs: number | undefined;
}

const SERVER_STARTED_AT_MS =
  globalThis.__enveloServerStartedAtMs ??
  (globalThis.__enveloServerStartedAtMs = Date.now());

export interface RegistrationStatus {
  allowed: boolean;
  mode: "initial_setup" | "open" | "closed";
  hasUsers: boolean;
  reason?: "CLOSED" | "SETUP_WINDOW_EXPIRED";
  setupWindowSecondsRemaining?: number | null;
}

/**
 * Self-hosted registration policy:
 * - By default (`ALLOW_PUBLIC_SIGNUP !== "true"`), ONLY the very first user (Super Admin)
 *   can register via `/signup` when the database has 0 users.
 * - Optional `SETUP_WINDOW_MINUTES` env var restricts first-user setup to the first N
 *   minutes after server startup (default: 0 = no timeout while 0 users exist).
 * - Once at least one user exists, public signup is closed and only Admins can create
 *   or invite new users.
 */
export async function getRegistrationStatus(): Promise<RegistrationStatus> {
  const [countRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(users);
  const userCount = countRow?.count ?? 0;

  if (process.env.ALLOW_PUBLIC_SIGNUP === "true") {
    return {
      allowed: true,
      mode: userCount === 0 ? "initial_setup" : "open",
      hasUsers: userCount > 0,
    };
  }

  if (userCount === 0) {
    const windowMins = Number(process.env.SETUP_WINDOW_MINUTES ?? "0");
    if (Number.isFinite(windowMins) && windowMins > 0) {
      const elapsedMs = Date.now() - SERVER_STARTED_AT_MS;
      const limitMs = windowMins * 60_000;
      if (elapsedMs > limitMs) {
        return {
          allowed: false,
          mode: "closed",
          hasUsers: false,
          reason: "SETUP_WINDOW_EXPIRED",
          setupWindowSecondsRemaining: 0,
        };
      }
      return {
        allowed: true,
        mode: "initial_setup",
        hasUsers: false,
        setupWindowSecondsRemaining: Math.max(
          0,
          Math.ceil((limitMs - elapsedMs) / 1000),
        ),
      };
    }

    return {
      allowed: true,
      mode: "initial_setup",
      hasUsers: false,
      setupWindowSecondsRemaining: null,
    };
  }

  return {
    allowed: false,
    mode: "closed",
    hasUsers: true,
    reason: "CLOSED",
  };
}
