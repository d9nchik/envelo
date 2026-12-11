import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { users } from "@/db/schema";
import { hashBackupCode, verifyTotpCode } from "@/domain/totp";
import { verifyDummyPassword, verifyPassword } from "@/lib/auth/password";
import {
  assertRateLimit,
  clearRateLimit,
  getClientIp,
} from "@/lib/auth/rate-limit";
import { createSession } from "@/lib/auth/session";
import { verifyTurnstileToken } from "@/lib/auth/turnstile";
import { assertSameOrigin, handleRouteError, HttpError, jsonOk } from "@/lib/http";
import { listUserPlans } from "@/server/services/plan.service";
import { acceptPendingInvitationsForUser } from "@/server/services/member.service";

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  totpCode: z.string().max(32).optional(),
  turnstileToken: z.string().max(4096).optional(),
});

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const ip = getClientIp(request);
    assertRateLimit(`login:ip:${ip}`, {
      maxRequests: 15,
      windowMs: 5 * 60 * 1000,
    });

    const body = loginSchema.parse(await request.json());
    const email = body.email.trim().toLowerCase();

    const accountLimitKey = `login:acct:${ip}:${email}`;
    assertRateLimit(accountLimitKey, {
      maxRequests: 8,
      windowMs: 15 * 60 * 1000,
    });

    await verifyTurnstileToken(request, body.turnstileToken);

    const [user] = await db
      .select()
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    if (!user) {
      await verifyDummyPassword(body.password);
      throw new HttpError(401, "Invalid email or password", "INVALID_CREDENTIALS");
    }

    const valid = await verifyPassword(user.passwordHash, body.password);
    if (!valid) {
      throw new HttpError(401, "Invalid email or password", "INVALID_CREDENTIALS");
    }

    // Optional 2FA / TOTP verification (NFR-011)
    if (user.totpEnabled && user.totpSecret) {
      const submitted = body.totpCode?.trim();
      if (!submitted) {
        return jsonOk({ requiresTotp: true });
      }

      const totpLimitKey = `login:totp:${email}`;
      assertRateLimit(totpLimitKey, {
        maxRequests: 5,
        windowMs: 15 * 60 * 1000,
      });

      const totpValid = verifyTotpCode(user.totpSecret, submitted);
      if (!totpValid) {
        // Fallback: check one-time backup recovery codes
        const candHash = hashBackupCode(submitted);
        const matchIdx = user.totpBackupCodes.indexOf(candHash);
        if (matchIdx === -1) {
          throw new HttpError(
            401,
            "Invalid authenticator or backup code",
            "INVALID_TOTP",
          );
        }
        const remaining = user.totpBackupCodes.filter((_, i) => i !== matchIdx);
        await db
          .update(users)
          .set({ totpBackupCodes: remaining, updatedAt: new Date() })
          .where(eq(users.id, user.id));
      }
      clearRateLimit(totpLimitKey);
    }

    clearRateLimit(accountLimitKey);
    await createSession(user.id);
    await acceptPendingInvitationsForUser(user.id, email);
    const userPlans = await listUserPlans(user.id);

    return jsonOk({
      requiresTotp: false,
      user: { id: user.id, email: user.email, displayName: user.displayName },
      defaultPlanId: userPlans[0]?.id ?? null,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
