import { eq } from "drizzle-orm";
import {
  generateRegistrationOptions,
  type AuthenticatorTransport,
} from "@simplewebauthn/server";
import { db } from "@/db";
import { userPasskeys } from "@/db/schema";
import { requireUser } from "@/lib/auth/session";
import {
  resolveWebAuthnConfig,
  storeWebAuthnChallenge,
} from "@/lib/auth/webauthn";
import { assertSameOrigin, handleRouteError, jsonOk } from "@/lib/http";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const { rpName, rpID } = resolveWebAuthnConfig(request);

    const existing = await db
      .select({ id: userPasskeys.id, transports: userPasskeys.transports })
      .from(userPasskeys)
      .where(eq(userPasskeys.userId, user.id));

    const options = await generateRegistrationOptions({
      rpName,
      rpID,
      userName: user.email,
      userDisplayName: user.displayName,
      userID: new TextEncoder().encode(user.id),
      attestationType: "none",
      excludeCredentials: existing.map((cred) => ({
        id: cred.id,
        transports: cred.transports as AuthenticatorTransport[],
      })),
      authenticatorSelection: {
        residentKey: "preferred",
        userVerification: "preferred",
      },
    });

    await storeWebAuthnChallenge({
      challenge: options.challenge,
      kind: "registration",
      userId: user.id,
    });

    return jsonOk({ options });
  } catch (err) {
    return handleRouteError(err);
  }
}
