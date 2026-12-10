import { and, eq, gt, lt } from "drizzle-orm";
import { db } from "@/db";
import { webauthnChallenges } from "@/db/schema";

const CHALLENGE_TTL_MS = 5 * 60 * 1000; // 5 minutes

function normalizeOrigin(raw: string): string | null {
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    // `URL.origin` automatically strips default :80/:443 ports and trailing slashes
    return parsed.origin;
  } catch {
    return null;
  }
}

function parseHostname(hostHeader: string): string {
  try {
    return new URL(`https://${hostHeader}`).hostname;
  } catch {
    return hostHeader.split(":")[0] || "localhost";
  }
}

function isLocalHostname(hostname: string): boolean {
  return (
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname === "::1" ||
    hostname === "[::1]"
  );
}

/**
 * Resolves WebAuthn Relying Party config dynamically from incoming proxy/host headers,
 * with optional `WEBAUTHN_RP_ID` / `WEBAUTHN_ORIGIN` env overrides.
 *
 * Handles reverse-proxy setups cleanly (Coolify/Traefik, Cloudflare Tunnel / Zero Trust,
 * proxies that append `:443`, or proxies that terminate TLS upstream and forward `http`).
 */
export function resolveWebAuthnConfig(request: Request): {
  rpName: string;
  rpID: string;
  expectedOrigin: string;
  expectedOrigins: string[];
} {
  const rpName = "Envelo";
  const forwardedHost = request.headers
    .get("x-forwarded-host")
    ?.split(",")[0]
    ?.trim();
  const hostHeader =
    forwardedHost || request.headers.get("host") || "localhost:3000";
  const hostname = parseHostname(hostHeader);

  const rpID = process.env.WEBAUTHN_RP_ID?.trim() || hostname;

  // Explicit env override (supports comma-separated origins)
  const envOriginRaw = process.env.WEBAUTHN_ORIGIN?.trim();
  if (envOriginRaw) {
    const envOrigins = envOriginRaw
      .split(",")
      .map((item) => normalizeOrigin(item))
      .filter((item): item is string => Boolean(item));
    if (envOrigins.length > 0) {
      return {
        rpName,
        rpID,
        expectedOrigin: envOrigins[0]!,
        expectedOrigins: envOrigins,
      };
    }
  }

  const origins = new Set<string>();
  const forwardedProto = request.headers
    .get("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim()
    .toLowerCase();

  // 1. If the browser sent an Origin header whose hostname matches our rpID
  //    (already validated by assertSameOrigin), normalize & accept it.
  const originHeader = request.headers.get("origin");
  if (originHeader) {
    const normalized = normalizeOrigin(originHeader);
    if (normalized) {
      const originHostname = new URL(normalized).hostname;
      if (originHostname === rpID || originHostname === hostname) {
        origins.add(normalized);
      }
    }
  }

  // 2. For any non-localhost domain, browsers strictly require HTTPS for WebAuthn,
  //    even when Cloudflare Tunnel / Coolify forwards `x-forwarded-proto: http` internally.
  const hostNoDefaultPort = hostHeader.replace(/:(80|443)$/, "");
  if (!isLocalHostname(hostname)) {
    const httpsOrigin = normalizeOrigin(`https://${hostNoDefaultPort}`);
    if (httpsOrigin) origins.add(httpsOrigin);
  }

  // 3. Also derive from forwardedProto (or http on localhost / https otherwise)
  const proto =
    forwardedProto === "http" || forwardedProto === "https"
      ? forwardedProto
      : isLocalHostname(hostname)
        ? "http"
        : "https";
  const derivedOrigin = normalizeOrigin(`${proto}://${hostNoDefaultPort}`);
  if (derivedOrigin) origins.add(derivedOrigin);

  const expectedOrigins = Array.from(origins);
  return {
    rpName,
    rpID,
    expectedOrigin: expectedOrigins[0] ?? `https://${hostname}`,
    expectedOrigins:
      expectedOrigins.length > 0 ? expectedOrigins : [`https://${hostname}`],
  };
}

export async function storeWebAuthnChallenge(params: {
  challenge: string;
  kind: "registration" | "authentication";
  userId?: string | null;
}): Promise<void> {
  const now = new Date();
  const expiresAt = new Date(now.getTime() + CHALLENGE_TTL_MS);
  // Prune expired challenges opportunistically
  await db
    .delete(webauthnChallenges)
    .where(lt(webauthnChallenges.expiresAt, now));

  await db.insert(webauthnChallenges).values({
    challenge: params.challenge,
    kind: params.kind,
    userId: params.userId ?? null,
    expiresAt,
  });
}

/**
 * Atomically consumes a matching, unexpired WebAuthn challenge (single-use).
 */
export async function consumeWebAuthnChallenge(params: {
  challenge: string;
  kind: "registration" | "authentication";
  userId?: string | null;
}): Promise<boolean> {
  const now = new Date();
  const conditions = [
    eq(webauthnChallenges.challenge, params.challenge),
    eq(webauthnChallenges.kind, params.kind),
    gt(webauthnChallenges.expiresAt, now),
  ];
  if (params.userId) {
    conditions.push(eq(webauthnChallenges.userId, params.userId));
  }

  const deleted = await db
    .delete(webauthnChallenges)
    .where(and(...conditions))
    .returning({ id: webauthnChallenges.id });

  return deleted.length > 0;
}
