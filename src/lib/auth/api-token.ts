import crypto from "node:crypto";
import { and, eq, gt, isNull, or } from "drizzle-orm";
import { db } from "@/db";
import { apiTokens, users } from "@/db/schema";
import type { AuthUser } from "@/lib/auth/session";
import { HttpError } from "@/lib/http";

export function hashApiToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

/**
 * Authenticates an incoming `/api/v1/*` request via `Authorization: Bearer env_...`
 * Personal Access Token. Updates `last_used_at` asynchronously.
 */
export async function requireApiTokenUser(
  request: Request,
): Promise<{ user: AuthUser; tokenId: string }> {
  const authHeader = request.headers.get("authorization") ?? "";
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const rawToken = match?.[1]?.trim();

  if (!rawToken || !rawToken.startsWith("env_")) {
    throw new HttpError(
      401,
      "Missing or invalid Bearer token (expected Authorization: Bearer env_...)",
      "UNAUTHORIZED",
    );
  }

  const tokenHash = hashApiToken(rawToken);
  const now = new Date();

  const rows = await db
    .select({
      tokenId: apiTokens.id,
      userId: users.id,
      email: users.email,
      displayName: users.displayName,
      isAdmin: users.isAdmin,
    })
    .from(apiTokens)
    .innerJoin(users, eq(apiTokens.userId, users.id))
    .where(
      and(
        eq(apiTokens.tokenHash, tokenHash),
        isNull(apiTokens.revokedAt),
        or(isNull(apiTokens.expiresAt), gt(apiTokens.expiresAt, now)),
      ),
    )
    .limit(1);

  const row = rows[0];
  if (!row) {
    throw new HttpError(401, "API token is invalid, expired, or revoked", "UNAUTHORIZED");
  }

  // Update lastUsedAt (non-blocking best-effort)
  await db
    .update(apiTokens)
    .set({ lastUsedAt: now })
    .where(eq(apiTokens.id, row.tokenId));

  return {
    tokenId: row.tokenId,
    user: {
      id: row.userId,
      email: row.email,
      displayName: row.displayName,
      isAdmin: row.isAdmin,
    },
  };
}
