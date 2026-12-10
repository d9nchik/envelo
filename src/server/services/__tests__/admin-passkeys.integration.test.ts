import { afterAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { hashPassword } from "@/lib/auth/password";
import {
  consumeWebAuthnChallenge,
  storeWebAuthnChallenge,
} from "@/lib/auth/webauthn";
import {
  createUserDirectly,
  createUserInvitation,
  deleteUserAsAdmin,
  listAllUsersAndInvites,
  redeemUserInviteToken,
  updateUserAsAdmin,
  validateUserInviteToken,
} from "@/server/services/admin.service";

const createdUserIds: string[] = [];

afterAll(async () => {
  for (const uid of createdUserIds) {
    await db.delete(users).where(eq(users.id, uid));
  }
});

describe("Self-hosted Admin User Management & WebAuthn Challenges", () => {
  it("supports admin one-time invite links, direct user creation, role/2FA reset & single-use WebAuthn challenges", async () => {
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const hash = await hashPassword("SuperAdmin!123");

    const [admin] = await db
      .insert(users)
      .values({
        email: `admin-${suffix}@envelo.test`,
        passwordHash: hash,
        displayName: "Super Admin",
        isAdmin: true,
      })
      .returning();
    createdUserIds.push(admin!.id);

    // 1. Admin creates a one-time invite link
    const invEmail = `invited-${suffix}@envelo.test`;
    const createdInv = await createUserInvitation(admin!.id, {
      email: invEmail,
      displayName: "Invited Partner",
      isAdmin: false,
      expiresInDays: 7,
    });
    expect(createdInv.rawToken.length).toBeGreaterThan(20);

    const validated = await validateUserInviteToken(createdInv.rawToken);
    expect(validated?.email).toBe(invEmail);

    // 2. Invited user redeems invite link -> creates account & marks invite single-use
    const redeemed = await redeemUserInviteToken(createdInv.rawToken, {
      displayName: "Partner Name",
      password: "PartnerPassword!123",
    });
    createdUserIds.push(redeemed.user.id);
    expect(redeemed.user.email).toBe(invEmail);
    expect(redeemed.user.isAdmin).toBe(false);
    expect(redeemed.defaultPlanId).toBeTruthy();

    // Second redemption attempt must fail
    await expect(
      redeemUserInviteToken(createdInv.rawToken, {
        displayName: "Replay",
        password: "ReplayPassword!123",
      }),
    ).rejects.toMatchObject({ status: 400, code: "INVALID_INVITE" });

    // 3. Direct user creation & role toggling + self-demotion guard
    const direct = await createUserDirectly({
      email: `direct-${suffix}@envelo.test`,
      displayName: "Direct User",
      password: "DirectPassword!123",
      isAdmin: false,
    });
    createdUserIds.push(direct.id);

    await expect(
      updateUserAsAdmin(admin!.id, admin!.id, { isAdmin: false }),
    ).rejects.toMatchObject({ status: 400 });

    await updateUserAsAdmin(admin!.id, direct.id, { isAdmin: true });
    const listAfter = await listAllUsersAndInvites();
    expect(listAfter.users.find((u) => u.id === direct.id)?.isAdmin).toBe(true);

    await deleteUserAsAdmin(admin!.id, direct.id);

    // 4. WebAuthn challenge single-use storage & consumption
    const challenge = `chal-${suffix}`;
    await storeWebAuthnChallenge({
      challenge,
      kind: "authentication",
      userId: admin!.id,
    });
    expect(
      await consumeWebAuthnChallenge({
        challenge,
        kind: "authentication",
        userId: admin!.id,
      }),
    ).toBe(true);
    // Replay of same challenge must fail
    expect(
      await consumeWebAuthnChallenge({
        challenge,
        kind: "authentication",
        userId: admin!.id,
      }),
    ).toBe(false);
  });
});
