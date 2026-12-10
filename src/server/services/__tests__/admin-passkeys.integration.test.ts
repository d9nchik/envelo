import crypto from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import {
  verifyRegistrationResponse,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import { isoCBOR } from "@simplewebauthn/server/helpers";
import { db } from "@/db";
import { userPasskeys, users } from "@/db/schema";
import { hashPassword } from "@/lib/auth/password";
import {
  consumeWebAuthnChallenge,
  resolveWebAuthnConfig,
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

  it("resolves WebAuthn origins behind Cloudflare/Coolify proxies and verifies 1Password ES256 registration", async () => {
    // Cloudflare Tunnel / Traefik sending x-forwarded-proto: http while browser uses https
    const cfReq = new Request("http://internal:3000/api/auth/passkeys/register/verify", {
      headers: {
        "x-forwarded-host": "envelo.example.com:443",
        "x-forwarded-proto": "http",
        origin: "https://envelo.example.com",
      },
    });
    const cfConfig = resolveWebAuthnConfig(cfReq);
    expect(cfConfig.rpID).toBe("envelo.example.com");
    expect(cfConfig.expectedOrigins).toContain("https://envelo.example.com");
    expect(
      cfConfig.expectedOrigins.every((o) => !o.endsWith(":443") && !o.endsWith("/")),
    ).toBe(true);

    // Full synthetic 1Password ES256 passkey attestation + DB insert
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const hash = await hashPassword("PasskeyUser!123");
    const [pkUser] = await db
      .insert(users)
      .values({
        email: `pk-${suffix}@envelo.test`,
        passwordHash: hash,
        displayName: "Passkey User",
        isAdmin: false,
      })
      .returning();
    createdUserIds.push(pkUser!.id);

    const challenge = crypto.randomBytes(32).toString("base64url");
    const { publicKey } = crypto.generateKeyPairSync("ec", {
      namedCurve: "P-256",
    });
    const jwk = publicKey.export({ format: "jwk" });
    const coseKey = new Map<number, number | Uint8Array>([
      [1, 2],
      [3, -7],
      [-1, 1],
      [-2, new Uint8Array(Buffer.from(jwk.x!, "base64url"))],
      [-3, new Uint8Array(Buffer.from(jwk.y!, "base64url"))],
    ]);
    const coseBuf = Buffer.from(isoCBOR.encode(coseKey));
    const rpIdHash = crypto
      .createHash("sha256")
      .update(cfConfig.rpID)
      .digest();
    const flags = Buffer.from([0x5d]); // UP | UV | BE | BS | AT
    const counter = Buffer.alloc(4);
    const aaguid = Buffer.from("bada5566a7aa401fb964857352f2f2b7", "hex");
    const credId = crypto.randomBytes(16);
    const credIdLen = Buffer.alloc(2);
    credIdLen.writeUInt16BE(credId.length, 0);
    const authData = Buffer.concat([
      rpIdHash,
      flags,
      counter,
      aaguid,
      credIdLen,
      credId,
      coseBuf,
    ]);
    const attObj = Buffer.from(
      isoCBOR.encode(
        new Map<string, string | Uint8Array | Map<string, string>>([
          ["fmt", "none"],
          ["attStmt", new Map<string, string>()],
          ["authData", new Uint8Array(authData)],
        ]),
      ),
    );
    const clientDataJSON = Buffer.from(
      JSON.stringify({
        type: "webauthn.create",
        challenge,
        origin: "https://envelo.example.com",
        crossOrigin: false,
      }),
    ).toString("base64url");

    const regResponse: RegistrationResponseJSON = {
      id: credId.toString("base64url"),
      rawId: credId.toString("base64url"),
      type: "public-key",
      response: {
        clientDataJSON,
        attestationObject: attObj.toString("base64url"),
        transports: ["internal", "hybrid"],
      },
      clientExtensionResults: {},
    };

    const verification = await verifyRegistrationResponse({
      response: regResponse,
      expectedChallenge: challenge,
      expectedOrigin: cfConfig.expectedOrigins,
      expectedRPID: cfConfig.rpID,
      requireUserVerification: false,
    });
    expect(verification.verified).toBe(true);
    expect(verification.registrationInfo?.credentialBackedUp).toBe(true);

    const { credential, credentialDeviceType, credentialBackedUp } =
      verification.registrationInfo!;
    await db.insert(userPasskeys).values({
      id: credential.id,
      userId: pkUser!.id,
      name: "1Password",
      publicKey: Buffer.from(credential.publicKey).toString("base64url"),
      counter: BigInt(credential.counter),
      deviceType: credentialDeviceType,
      backedUp: credentialBackedUp,
      transports: (credential.transports ?? []) as string[],
    });

    const saved = await db
      .select()
      .from(userPasskeys)
      .where(eq(userPasskeys.id, credential.id));
    expect(saved).toHaveLength(1);
    expect(saved[0]!.backedUp).toBe(true);
    expect(saved[0]!.transports).toEqual(["internal", "hybrid"]);
  });
});
