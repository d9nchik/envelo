import crypto from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { sessions, users } from "@/db/schema";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import {
  changeAccountPassword,
  updateAccountProfile,
} from "@/server/services/user-account.service";

describe("Account self-service profile & password (PostgreSQL integration)", () => {
  const runId = crypto.randomBytes(4).toString("hex");
  const initialEmail = `owner-${runId}@envelo.test`;
  const newEmail = `owner-renamed-${runId}@envelo.test`;
  const otherEmail = `other-${runId}@envelo.test`;
  const initialPassword = "InitialPassword123!";
  const nextPassword = "UpdatedPassword456!";

  let ownerId = "";
  let otherId = "";

  beforeAll(async () => {
    const pwHash = await hashPassword(initialPassword);
    const [owner] = await db
      .insert(users)
      .values({
        email: initialEmail,
        passwordHash: pwHash,
        displayName: "Original Name",
        isAdmin: true,
      })
      .returning();
    ownerId = owner!.id;

    const [other] = await db
      .insert(users)
      .values({
        email: otherEmail,
        passwordHash: pwHash,
        displayName: "Other User",
        isAdmin: false,
      })
      .returning();
    otherId = other!.id;
  });

  afterAll(async () => {
    if (ownerId) {
      await db.delete(users).where(eq(users.id, ownerId));
    }
    if (otherId) {
      await db.delete(users).where(eq(users.id, otherId));
    }
  });

  it("updates display name without requiring current password", async () => {
    const updated = await updateAccountProfile(ownerId, {
      displayName: "Updated Display Name",
    });
    expect(updated.displayName).toBe("Updated Display Name");
    expect(updated.email).toBe(initialEmail);
  });

  it("requires valid current password and unique email when changing email", async () => {
    await expect(
      updateAccountProfile(ownerId, { email: newEmail }),
    ).rejects.toMatchObject({ status: 400, code: "CURRENT_PASSWORD_REQUIRED" });

    await expect(
      updateAccountProfile(ownerId, {
        email: newEmail,
        currentPassword: "WrongPassword!",
      }),
    ).rejects.toMatchObject({ status: 401, code: "INVALID_PASSWORD" });

    await expect(
      updateAccountProfile(ownerId, {
        email: otherEmail.toUpperCase(),
        currentPassword: initialPassword,
      }),
    ).rejects.toMatchObject({ status: 409, code: "EMAIL_TAKEN" });

    const updated = await updateAccountProfile(ownerId, {
      displayName: "Owner Final Name",
      email: `  ${newEmail.toUpperCase()}  `,
      currentPassword: initialPassword,
    });
    expect(updated.email).toBe(newEmail);
    expect(updated.displayName).toBe("Owner Final Name");
  });

  it("changes password and revokes other sessions while keeping the current session", async () => {
    const keepHash = crypto.randomBytes(32).toString("hex");
    const otherHash = crypto.randomBytes(32).toString("hex");
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000);

    await db.insert(sessions).values([
      { id: keepHash, userId: ownerId, expiresAt },
      { id: otherHash, userId: ownerId, expiresAt },
    ]);

    await expect(
      changeAccountPassword(ownerId, {
        currentPassword: "WrongPassword!",
        newPassword: nextPassword,
        currentSessionHash: keepHash,
      }),
    ).rejects.toMatchObject({ status: 401, code: "INVALID_PASSWORD" });

    const result = await changeAccountPassword(ownerId, {
      currentPassword: initialPassword,
      newPassword: nextPassword,
      currentSessionHash: keepHash,
      revokeOtherSessions: true,
    });

    expect(result.revokedSessionsCount).toBe(1);

    const remainingSessions = await db
      .select({ id: sessions.id })
      .from(sessions)
      .where(eq(sessions.userId, ownerId));
    expect(remainingSessions.map((s) => s.id)).toEqual([keepHash]);

    const [row] = await db
      .select({ passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.id, ownerId))
      .limit(1);
    expect(await verifyPassword(row!.passwordHash, nextPassword)).toBe(true);
    expect(await verifyPassword(row!.passwordHash, initialPassword)).toBe(
      false,
    );
  });
});
