import { and, eq, gt, lt } from "drizzle-orm";
import { db } from "@/db";
import { webauthnChallenges } from "@/db/schema";

const CHALLENGE_TTL_MS = 5 * 60 * 1000; // 5 minutes

/**
 * Resolves WebAuthn Relying Party config dynamically from incoming proxy/host headers,
 * with optional `WEBAUTHN_RP_ID` / `WEBAUTHN_ORIGIN` env overrides.
 * Works seamlessly on both localhost:3000 and any Coolify HTTPS domain.
 */
export function resolveWebAuthnConfig(request: Request): {
  rpName: string;
  rpID: string;
  expectedOrigin: string;
} {
  const rpName = "Envelo";
  const forwardedHost = request.headers
    .get("x-forwarded-host")
    ?.split(",")[0]
    ?.trim();
  const hostHeader = forwardedHost || request.headers.get("host") || "localhost:3000";
  const hostname = hostHeader.split(":")[0] || "localhost";

  const forwardedProto = request.headers
    .get("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim();
  const originHeader = request.headers.get("origin");
  const proto =
    forwardedProto ||
    (originHeader ? new URL(originHeader).protocol.replace(":", "") : "") ||
    (hostname === "localhost" || hostname === "127.0.0.1" ? "http" : "https");

  const rpID = process.env.WEBAUTHN_RP_ID?.trim() || hostname;
  const expectedOrigin =
    process.env.WEBAUTHN_ORIGIN?.trim() || `${proto}://${hostHeader}`;

  return { rpName, rpID, expectedOrigin };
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
