import crypto from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { apiTokens } from "@/db/schema";
import { hashApiToken } from "@/lib/auth/api-token";
import { HttpError } from "@/lib/http";
import type { ApiTokenDTO } from "@/lib/types";

export async function listUserApiTokens(userId: string): Promise<ApiTokenDTO[]> {
  const rows = await db
    .select()
    .from(apiTokens)
    .where(eq(apiTokens.userId, userId))
    .orderBy(desc(apiTokens.createdAt));

  return rows.map((t) => ({
    id: t.id,
    name: t.name,
    tokenPrefix: t.tokenPrefix,
    lastUsedAt: t.lastUsedAt ? t.lastUsedAt.toISOString() : null,
    expiresAt: t.expiresAt ? t.expiresAt.toISOString() : null,
    revokedAt: t.revokedAt ? t.revokedAt.toISOString() : null,
    createdAt: t.createdAt.toISOString(),
  }));
}

export async function createUserApiToken(
  userId: string,
  input: { name: string; expiresInDays?: number | null },
): Promise<{ token: ApiTokenDTO; rawToken: string }> {
  const cleanName = input.name.trim();
  if (!cleanName) throw new HttpError(400, "Token name is required");

  const randomPart = crypto.randomBytes(32).toString("base64url");
  const rawToken = `env_${randomPart}`;
  const tokenPrefix = rawToken.slice(0, 12);
  const tokenHash = hashApiToken(rawToken);

  const expiresAt =
    input.expiresInDays && input.expiresInDays > 0
      ? new Date(Date.now() + input.expiresInDays * 24 * 60 * 60 * 1000)
      : null;

  const [created] = await db
    .insert(apiTokens)
    .values({
      userId,
      name: cleanName,
      tokenPrefix,
      tokenHash,
      expiresAt,
    })
    .returning();

  if (!created) throw new HttpError(500, "Failed to create API token");

  return {
    rawToken,
    token: {
      id: created.id,
      name: created.name,
      tokenPrefix: created.tokenPrefix,
      lastUsedAt: null,
      expiresAt: created.expiresAt ? created.expiresAt.toISOString() : null,
      revokedAt: null,
      createdAt: created.createdAt.toISOString(),
    },
  };
}

export async function revokeUserApiToken(
  userId: string,
  tokenId: string,
): Promise<void> {
  const [updated] = await db
    .update(apiTokens)
    .set({ revokedAt: new Date() })
    .where(and(eq(apiTokens.id, tokenId), eq(apiTokens.userId, userId)))
    .returning({ id: apiTokens.id });

  if (!updated) throw new HttpError(404, "API token not found");
}
