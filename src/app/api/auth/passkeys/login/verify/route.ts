import { eq } from "drizzle-orm";
import {
  verifyAuthenticationResponse,
  type AuthenticationResponseJSON,
  type AuthenticatorTransport,
  type VerifiedAuthenticationResponse,
} from "@simplewebauthn/server";
import { db } from "@/db";
import { userPasskeys, users } from "@/db/schema";
import { assertRateLimit, getClientIp } from "@/lib/auth/rate-limit";
import { createSession } from "@/lib/auth/session";
import {
  consumeWebAuthnChallenge,
  resolveWebAuthnConfig,
} from "@/lib/auth/webauthn";
import { assertSameOrigin, handleRouteError, HttpError, jsonOk } from "@/lib/http";
import { acceptPendingInvitationsForUser } from "@/server/services/member.service";
import { listUserPlans } from "@/server/services/plan.service";

function extractChallengeFromClientData(clientDataJSON: string): string {
  try {
    const decoded = JSON.parse(
      Buffer.from(clientDataJSON, "base64url").toString("utf8"),
    ) as { challenge?: string };
    if (!decoded.challenge) {
      throw new HttpError(400, "Missing WebAuthn challenge");
    }
    return decoded.challenge;
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(400, "Malformed WebAuthn clientDataJSON");
  }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    assertRateLimit(`passkey-verify:ip:${getClientIp(request)}`, {
      maxRequests: 20,
      windowMs: 15 * 60 * 1000,
    });
    const body = (await request.json()) as {
      response?: AuthenticationResponseJSON;
    };
    const authResponse = body.response;
    if (!authResponse?.id || !authResponse.response?.clientDataJSON) {
      throw new HttpError(400, "Invalid passkey authentication payload");
    }

    const challenge = extractChallengeFromClientData(
      authResponse.response.clientDataJSON,
    );
    const challengeOk = await consumeWebAuthnChallenge({
      challenge,
      kind: "authentication",
    });
    if (!challengeOk) {
      throw new HttpError(
        401,
        "Passkey sign-in challenge expired or invalid",
        "INVALID_CHALLENGE",
      );
    }

    const rows = await db
      .select({
        passkey: userPasskeys,
        user: {
          id: users.id,
          email: users.email,
          displayName: users.displayName,
          isAdmin: users.isAdmin,
        },
      })
      .from(userPasskeys)
      .innerJoin(users, eq(userPasskeys.userId, users.id))
      .where(eq(userPasskeys.id, authResponse.id))
      .limit(1);

    const found = rows[0];
    if (!found) {
      throw new HttpError(401, "Unknown passkey credential", "UNKNOWN_PASSKEY");
    }

    const { rpID, expectedOrigins } = resolveWebAuthnConfig(request);
    let verification: VerifiedAuthenticationResponse;
    try {
      verification = await verifyAuthenticationResponse({
        response: authResponse,
        expectedChallenge: challenge,
        expectedOrigin: expectedOrigins,
        expectedRPID: rpID,
        requireUserVerification: false,
        credential: {
          id: found.passkey.id,
          publicKey: new Uint8Array(
            Buffer.from(found.passkey.publicKey, "base64url"),
          ),
          counter: Number(found.passkey.counter),
          transports: found.passkey.transports as AuthenticatorTransport[],
        },
      });
    } catch (verifyErr) {
      console.error("[envelo:webauthn] authentication verification failed:", {
        rpID,
        expectedOrigins,
        originHeader: request.headers.get("origin"),
        forwardedHost: request.headers.get("x-forwarded-host"),
        forwardedProto: request.headers.get("x-forwarded-proto"),
        host: request.headers.get("host"),
        error:
          verifyErr instanceof Error ? verifyErr.message : String(verifyErr),
      });
      throw new HttpError(
        401,
        verifyErr instanceof Error
          ? `Passkey authentication failed: ${verifyErr.message}`
          : "Passkey authentication failed",
        "INVALID_PASSKEY",
      );
    }

    if (!verification.verified) {
      throw new HttpError(401, "Passkey authentication failed", "INVALID_PASSKEY");
    }

    await db
      .update(userPasskeys)
      .set({
        counter: BigInt(verification.authenticationInfo.newCounter),
        lastUsedAt: new Date(),
      })
      .where(eq(userPasskeys.id, found.passkey.id));

    await createSession(found.user.id);
    await acceptPendingInvitationsForUser(found.user.id, found.user.email);
    const userPlans = await listUserPlans(found.user.id);

    return jsonOk({
      verified: true,
      user: found.user,
      defaultPlanId: userPlans[0]?.id ?? null,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
