import { eq } from "drizzle-orm";
import {
  generateAuthenticationOptions,
  type AuthenticatorTransport,
} from "@simplewebauthn/server";
import { z } from "zod";
import { db } from "@/db";
import { userPasskeys, users } from "@/db/schema";
import { assertRateLimit, getClientIp } from "@/lib/auth/rate-limit";
import {
  resolveWebAuthnConfig,
  storeWebAuthnChallenge,
} from "@/lib/auth/webauthn";
import { assertSameOrigin, handleRouteError, jsonOk } from "@/lib/http";

const loginOptsSchema = z
  .object({
    email: z.string().email().optional(),
  })
  .optional();

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    assertRateLimit(`passkey-opts:ip:${getClientIp(request)}`, {
      maxRequests: 20,
      windowMs: 15 * 60 * 1000,
    });
    const raw = await request.json().catch(() => ({}));
    const body = loginOptsSchema.parse(raw);
    const { rpID } = resolveWebAuthnConfig(request);

    let allowCredentials:
      | Array<{ id: string; transports?: AuthenticatorTransport[] }>
      | undefined;

    if (body?.email) {
      const normalized = body.email.trim().toLowerCase();
      const [user] = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, normalized))
        .limit(1);
      if (user) {
        const creds = await db
          .select({ id: userPasskeys.id, transports: userPasskeys.transports })
          .from(userPasskeys)
          .where(eq(userPasskeys.userId, user.id));
        if (creds.length > 0) {
          allowCredentials = creds.map((c) => ({
            id: c.id,
            transports: c.transports as AuthenticatorTransport[],
          }));
        }
      }
    }

    const options = await generateAuthenticationOptions({
      rpID,
      userVerification: "preferred",
      allowCredentials,
    });

    await storeWebAuthnChallenge({
      challenge: options.challenge,
      kind: "authentication",
    });

    return jsonOk({ options });
  } catch (err) {
    return handleRouteError(err);
  }
}
