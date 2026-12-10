import {
  verifyRegistrationResponse,
  type RegistrationResponseJSON,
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
  const decoded = JSON.parse(
    Buffer.from(clientDataJSON, "base64url").toString("utf8"),
  ) as { challenge?: string };
  if (!decoded.challenge) {
    throw new HttpError(400, "Missing WebAuthn challenge");
  }
  return decoded.challenge;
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
      throw new HttpError(400, "Passkey registration challenge expired or invalid");
    }

    const { rpID, expectedOrigin } = resolveWebAuthnConfig(request);
    const verification = await verifyRegistrationResponse({
      response: regResponse,
      expectedChallenge: challenge,
      expectedOrigin,
      expectedRPID: rpID,
      requireUserVerification: false,
    });

    if (!verification.verified || !verification.registrationInfo) {
      throw new HttpError(400, "Passkey verification failed");
    }

    const { credential, credentialDeviceType, credentialBackedUp } =
      verification.registrationInfo;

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
