import { eq } from "drizzle-orm";
import {
  verifyRegistrationResponse,
  type RegistrationResponseJSON,
  type VerifiedRegistrationResponse,
} from "@simplewebauthn/server";
import { z } from "zod";
import { db } from "@/db";
import { userPasskeys } from "@/db/schema";
import { requireUser } from "@/lib/auth/session";
import {
  consumeWebAuthnChallenge,
  resolveWebAuthnConfig,
} from "@/lib/auth/webauthn";
import { assertSameOrigin, handleRouteError, HttpError, jsonOk } from "@/lib/http";

const verifyRegSchema = z.object({
  name: z.string().min(1).max(80).optional(),
  response: z.unknown(),
});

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
    const user = await requireUser();
    const body = verifyRegSchema.parse(await request.json());
    const regResponse = body.response as RegistrationResponseJSON;

    if (!regResponse?.response?.clientDataJSON) {
      throw new HttpError(400, "Invalid passkey registration payload");
    }

    const challenge = extractChallengeFromClientData(
      regResponse.response.clientDataJSON,
    );
    const challengeOk = await consumeWebAuthnChallenge({
      challenge,
      kind: "registration",
      userId: user.id,
    });
    if (!challengeOk) {
      throw new HttpError(
        400,
        "Passkey registration challenge expired or invalid. Please try again.",
      );
    }

    const { rpID, expectedOrigins } = resolveWebAuthnConfig(request);
    let verification: VerifiedRegistrationResponse;
    try {
      verification = await verifyRegistrationResponse({
        response: regResponse,
        expectedChallenge: challenge,
        expectedOrigin: expectedOrigins,
        expectedRPID: rpID,
        requireUserVerification: false,
      });
    } catch (verifyErr) {
      console.error("[envelo:webauthn] registration verification failed:", {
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
        400,
        verifyErr instanceof Error
          ? `Passkey verification failed: ${verifyErr.message}`
          : "Passkey verification failed",
        "WEBAUTHN_VERIFY_FAILED",
      );
    }

    if (!verification.verified || !verification.registrationInfo) {
      throw new HttpError(400, "Passkey verification failed");
    }

    const { credential, credentialDeviceType, credentialBackedUp } =
      verification.registrationInfo;

    const existingCred = await db
      .select({ id: userPasskeys.id })
      .from(userPasskeys)
      .where(eq(userPasskeys.id, credential.id))
      .limit(1);
    if (existingCred[0]) {
      throw new HttpError(
        409,
        "This passkey is already registered.",
        "PASSKEY_EXISTS",
      );
    }

    const publicKeyBase64Url = Buffer.from(credential.publicKey).toString(
      "base64url",
    );

    const passkeyName = body.name?.trim() || "Passkey";

    await db.insert(userPasskeys).values({
      id: credential.id,
      userId: user.id,
      name: passkeyName,
      publicKey: publicKeyBase64Url,
      counter: BigInt(credential.counter),
      deviceType: credentialDeviceType,
      backedUp: credentialBackedUp,
      transports: (credential.transports ?? []) as string[],
    });

    return jsonOk(
      {
        verified: true,
        passkey: {
          id: credential.id,
          name: passkeyName,
          deviceType: credentialDeviceType,
          backedUp: credentialBackedUp,
        },
      },
      201,
    );
  } catch (err) {
    return handleRouteError(err);
  }
}
