import { and, eq, ne } from "drizzle-orm";
import { db } from "@/db";
import { sessions, users } from "@/db/schema";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import type { AuthUser } from "@/lib/auth/session";
import { HttpError } from "@/lib/http";

export async function updateAccountProfile(
  userId: string,
  input: {
    displayName?: string;
    email?: string;
    currentPassword?: string;
  },
): Promise<AuthUser> {
  const existingRows = await db
    .select()
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  const existing = existingRows[0];
  if (!existing) {
    throw new HttpError(404, "Account not found", "NOT_FOUND");
  }

  const nextDisplayName =
    input.displayName !== undefined
      ? input.displayName.trim()
      : existing.displayName;
  if (!nextDisplayName || nextDisplayName.length > 100) {
    throw new HttpError(
      400,
      "Display name must be between 1 and 100 characters",
      "INVALID_DISPLAY_NAME",
    );
  }

  const nextEmail =
    input.email !== undefined
      ? input.email.trim().toLowerCase()
      : existing.email;

  const emailChanged = nextEmail !== existing.email;

  if (emailChanged) {
    if (!input.currentPassword) {
      throw new HttpError(
        400,
        "Current password is required to change your email address",
        "CURRENT_PASSWORD_REQUIRED",
      );
    }

    const validPassword = await verifyPassword(
      existing.passwordHash,
      input.currentPassword,
    );
    if (!validPassword) {
      throw new HttpError(
        401,
        "Current password is incorrect",
        "INVALID_PASSWORD",
      );
    }

    const conflict = await db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.email, nextEmail), ne(users.id, userId)))
      .limit(1);

    if (conflict[0]) {
      throw new HttpError(
        409,
        "An account with this email address already exists",
        "EMAIL_TAKEN",
      );
    }
  }

  const [updated] = await db
    .update(users)
    .set({
      displayName: nextDisplayName,
      email: nextEmail,
      updatedAt: new Date(),
    })
    .where(eq(users.id, userId))
    .returning({
      id: users.id,
      email: users.email,
      displayName: users.displayName,
      isAdmin: users.isAdmin,
    });

  if (!updated) {
    throw new HttpError(404, "Account not found", "NOT_FOUND");
  }

  return updated;
}

export async function changeAccountPassword(
  userId: string,
  input: {
    currentPassword: string;
    newPassword: string;
    currentSessionHash?: string | null;
    revokeOtherSessions?: boolean;
  },
): Promise<{ revokedSessionsCount: number }> {
  if (input.newPassword.length < 8 || input.newPassword.length > 128) {
    throw new HttpError(
      400,
      "New password must be between 8 and 128 characters",
      "INVALID_PASSWORD_LENGTH",
    );
  }

  const existingRows = await db
    .select({
      id: users.id,
      passwordHash: users.passwordHash,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  const existing = existingRows[0];
  if (!existing) {
    throw new HttpError(404, "Account not found", "NOT_FOUND");
  }

  const validPassword = await verifyPassword(
    existing.passwordHash,
    input.currentPassword,
  );
  if (!validPassword) {
    throw new HttpError(
      401,
      "Current password is incorrect",
      "INVALID_PASSWORD",
    );
  }

  const nextHash = await hashPassword(input.newPassword);
  const revokeOthers = input.revokeOtherSessions ?? true;

  return db.transaction(async (tx) => {
    await tx
      .update(users)
      .set({
        passwordHash: nextHash,
        updatedAt: new Date(),
      })
      .where(eq(users.id, userId));

    let revokedSessionsCount = 0;
    if (revokeOthers) {
      const deleted = input.currentSessionHash
        ? await tx
            .delete(sessions)
            .where(
              and(
                eq(sessions.userId, userId),
                ne(sessions.id, input.currentSessionHash),
              ),
            )
            .returning({ id: sessions.id })
        : await tx
            .delete(sessions)
            .where(eq(sessions.userId, userId))
            .returning({ id: sessions.id });
      revokedSessionsCount = deleted.length;
    }

    return { revokedSessionsCount };
  });
}
