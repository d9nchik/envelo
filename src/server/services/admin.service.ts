import crypto from "node:crypto";
import { and, asc, desc, eq, gt, isNull } from "drizzle-orm";
import { db } from "@/db";
import { sessions, userInvitations, userPasskeys, users } from "@/db/schema";
import { hashPassword } from "@/lib/auth/password";
import { HttpError } from "@/lib/http";
import { createPlan, listUserPlans } from "@/server/services/plan.service";
import { createSampleTestPlan } from "@/server/services/sample-plan.service";
import { acceptPendingInvitationsForUser } from "@/server/services/member.service";

function sha256(val: string): string {
  return crypto.createHash("sha256").update(val).digest("hex");
}

export interface AdminUserRowDTO {
  id: string;
  email: string;
  displayName: string;
  isAdmin: boolean;
  totpEnabled: boolean;
  passkeyCount: number;
  createdAt: string;
}

export interface AdminUserInviteDTO {
  id: string;
  email: string;
  displayName: string;
  isAdmin: boolean;
  expiresAt: string;
  createdAt: string;
}

export async function listAllUsersAndInvites(): Promise<{
  users: AdminUserRowDTO[];
  invitations: AdminUserInviteDTO[];
}> {
  const now = new Date();
  const [userRows, passkeyRows, inviteRows] = await Promise.all([
    db.select().from(users).orderBy(asc(users.createdAt)),
    db.select({ userId: userPasskeys.userId }).from(userPasskeys),
    db
      .select()
      .from(userInvitations)
      .where(
        and(isNull(userInvitations.usedAt), gt(userInvitations.expiresAt, now)),
      )
      .orderBy(desc(userInvitations.createdAt)),
  ]);

  const pkCounts = new Map<string, number>();
  for (const pk of passkeyRows) {
    pkCounts.set(pk.userId, (pkCounts.get(pk.userId) ?? 0) + 1);
  }

  return {
    users: userRows.map((u) => ({
      id: u.id,
      email: u.email,
      displayName: u.displayName,
      isAdmin: u.isAdmin,
      totpEnabled: u.totpEnabled,
      passkeyCount: pkCounts.get(u.id) ?? 0,
      createdAt: u.createdAt.toISOString(),
    })),
    invitations: inviteRows.map((inv) => ({
      id: inv.id,
      email: inv.email,
      displayName: inv.displayName,
      isAdmin: inv.isAdmin,
      expiresAt: inv.expiresAt.toISOString(),
      createdAt: inv.createdAt.toISOString(),
    })),
  };
}

/**
 * Creates a single-use onboarding invite link valid for `expiresInDays` (default 7 days).
 */
export async function createUserInvitation(
  invitedByUserId: string,
  input: {
    email: string;
    displayName?: string;
    isAdmin?: boolean;
    expiresInDays?: number;
  },
): Promise<{ rawToken: string; invite: AdminUserInviteDTO }> {
  const email = input.email.trim().toLowerCase();
  const [existing] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, email))
    .limit(1);
  if (existing) {
    throw new HttpError(409, "A user with this email already exists");
  }

  const rawToken = crypto.randomBytes(32).toString("base64url");
  const tokenHash = sha256(rawToken);
  const days = Math.min(30, Math.max(1, input.expiresInDays ?? 7));
  const expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000);

  const [created] = await db
    .insert(userInvitations)
    .values({
      id: tokenHash,
      email,
      displayName: input.displayName?.trim() ?? "",
      isAdmin: Boolean(input.isAdmin),
      invitedByUserId,
      expiresAt,
    })
    .returning();

  if (!created) throw new HttpError(500, "Failed to create invitation");

  return {
    rawToken,
    invite: {
      id: created.id,
      email: created.email,
      displayName: created.displayName,
      isAdmin: created.isAdmin,
      expiresAt: created.expiresAt.toISOString(),
      createdAt: created.createdAt.toISOString(),
    },
  };
}

/**
 * Admin directly creates a user with an initial password.
 */
export async function createUserDirectly(input: {
  email: string;
  displayName: string;
  password: string;
  isAdmin?: boolean;
}): Promise<AdminUserRowDTO> {
  const email = input.email.trim().toLowerCase();
  const [existing] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, email))
    .limit(1);
  if (existing) {
    throw new HttpError(409, "A user with this email already exists");
  }

  const passwordHash = await hashPassword(input.password);
  const [created] = await db
    .insert(users)
    .values({
      email,
      displayName: input.displayName.trim(),
      passwordHash,
      isAdmin: Boolean(input.isAdmin),
    })
    .returning();

  if (!created) throw new HttpError(500, "Failed to create user");

  const accepted = await acceptPendingInvitationsForUser(created.id, email);
  if (accepted === 0) {
    await createPlan(created.id, {
      name: "My Budget",
      currencyCode: "USD",
      currencyPlacement: "before",
      numberFormat: "comma_dot",
      dateFormat: "MM/DD/YYYY",
    });
  }
  await createSampleTestPlan(created.id);

  return {
    id: created.id,
    email: created.email,
    displayName: created.displayName,
    isAdmin: created.isAdmin,
    totpEnabled: false,
    passkeyCount: 0,
    createdAt: created.createdAt.toISOString(),
  };
}

export async function updateUserAsAdmin(
  adminUserId: string,
  targetUserId: string,
  input: {
    isAdmin?: boolean;
    resetTwoFactor?: boolean;
    newPassword?: string;
  },
): Promise<void> {
  if (adminUserId === targetUserId && input.isAdmin === false) {
    throw new HttpError(400, "You cannot remove your own administrator role");
  }

  const [existing] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.id, targetUserId))
    .limit(1);
  if (!existing) throw new HttpError(404, "User not found");

  const updates: Partial<typeof users.$inferInsert> = {
    updatedAt: new Date(),
  };
  if (input.isAdmin !== undefined) updates.isAdmin = input.isAdmin;
  if (input.resetTwoFactor) {
    updates.totpEnabled = false;
    updates.totpSecret = null;
    updates.totpBackupCodes = [];
  }
  if (input.newPassword) {
    updates.passwordHash = await hashPassword(input.newPassword);
  }

  await db.transaction(async (tx) => {
    await tx.update(users).set(updates).where(eq(users.id, targetUserId));
    if (input.newPassword) {
      await tx.delete(sessions).where(eq(sessions.userId, targetUserId));
    }
  });
}

export async function deleteUserAsAdmin(
  adminUserId: string,
  targetUserId: string,
): Promise<void> {
  if (adminUserId === targetUserId) {
    throw new HttpError(400, "You cannot delete your own account");
  }
  const [deleted] = await db
    .delete(users)
    .where(eq(users.id, targetUserId))
    .returning({ id: users.id });
  if (!deleted) throw new HttpError(404, "User not found");
}

export async function revokeUserInvitation(inviteId: string): Promise<void> {
  const [deleted] = await db
    .delete(userInvitations)
    .where(eq(userInvitations.id, inviteId))
    .returning({ id: userInvitations.id });
  if (!deleted) throw new HttpError(404, "Invitation not found");
}

export async function validateUserInviteToken(rawToken: string): Promise<{
  email: string;
  displayName: string;
  isAdmin: boolean;
  expiresAt: string;
} | null> {
  const tokenHash = sha256(rawToken);
  const now = new Date();
  const [row] = await db
    .select()
    .from(userInvitations)
    .where(
      and(
        eq(userInvitations.id, tokenHash),
        isNull(userInvitations.usedAt),
        gt(userInvitations.expiresAt, now),
      ),
    )
    .limit(1);

  if (!row) return null;
  return {
    email: row.email,
    displayName: row.displayName,
    isAdmin: row.isAdmin,
    expiresAt: row.expiresAt.toISOString(),
  };
}

export async function redeemUserInviteToken(
  rawToken: string,
  input: { displayName: string; password: string },
): Promise<{
  user: { id: string; email: string; displayName: string; isAdmin: boolean };
  defaultPlanId: string | null;
}> {
  const tokenHash = sha256(rawToken);
  const now = new Date();
  const passwordHash = await hashPassword(input.password);

  const createdUser = await db.transaction(async (tx) => {
    const [inv] = await tx
      .select()
      .from(userInvitations)
      .where(
        and(
          eq(userInvitations.id, tokenHash),
          isNull(userInvitations.usedAt),
          gt(userInvitations.expiresAt, now),
        ),
      )
      .limit(1);

    if (!inv) {
      throw new HttpError(
        400,
        "This invitation link is invalid or has expired",
        "INVALID_INVITE",
      );
    }

    const [existing] = await tx
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, inv.email))
      .limit(1);
    if (existing) {
      throw new HttpError(409, "An account with this email already exists");
    }

    await tx
      .update(userInvitations)
      .set({ usedAt: now })
      .where(eq(userInvitations.id, inv.id));

    const [u] = await tx
      .insert(users)
      .values({
        email: inv.email,
        displayName: input.displayName.trim() || inv.displayName || inv.email,
        passwordHash,
        isAdmin: inv.isAdmin,
      })
      .returning({
        id: users.id,
        email: users.email,
        displayName: users.displayName,
        isAdmin: users.isAdmin,
      });

    if (!u) throw new HttpError(500, "Failed to create account");
    return u;
  });

  await acceptPendingInvitationsForUser(createdUser.id, createdUser.email);
  let plansList = await listUserPlans(createdUser.id);
  if (plansList.length === 0) {
    const starter = await createPlan(createdUser.id, {
      name: "My Budget",
      currencyCode: "USD",
      currencyPlacement: "before",
      numberFormat: "comma_dot",
      dateFormat: "MM/DD/YYYY",
    });
    plansList = [starter];
  }
  await createSampleTestPlan(createdUser.id);

  return {
    user: createdUser,
    defaultPlanId: plansList[0]?.id ?? null,
  };
}
