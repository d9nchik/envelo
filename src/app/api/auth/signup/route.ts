import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { users } from "@/db/schema";
import { hashPassword } from "@/lib/auth/password";
import { assertRateLimit, getClientIp } from "@/lib/auth/rate-limit";
import { getRegistrationStatus } from "@/lib/auth/registration";
import { createSession } from "@/lib/auth/session";
import { verifyTurnstileToken } from "@/lib/auth/turnstile";
import { assertSameOrigin, handleRouteError, HttpError, jsonOk } from "@/lib/http";
import { createPlan } from "@/server/services/plan.service";
import { createSampleTestPlan } from "@/server/services/sample-plan.service";
import { acceptPendingInvitationsForUser } from "@/server/services/member.service";

const signupSchema = z.object({
  email: z.string().email("Please enter a valid email address"),
  password: z.string().min(8, "Password must be at least 8 characters"),
  displayName: z.string().min(1, "Name is required").max(80),
  turnstileToken: z.string().max(4096).optional(),
});

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    assertRateLimit(`signup:ip:${getClientIp(request)}`, {
      maxRequests: 5,
      windowMs: 15 * 60 * 1000,
    });
    const status = await getRegistrationStatus();
    if (!status.allowed) {
      throw new HttpError(
        403,
        status.reason === "SETUP_WINDOW_EXPIRED"
          ? "The initial admin setup window has expired. Restart the server to reopen initial setup."
          : "Public registration is disabled. Ask an administrator to send you an invitation link.",
        "REGISTRATION_DISABLED",
      );
    }

    const body = signupSchema.parse(await request.json());
    await verifyTurnstileToken(request, body.turnstileToken);
    const email = body.email.trim().toLowerCase();
    const passwordHash = await hashPassword(body.password);

    const user = await db.transaction(async (tx) => {
      // Advisory lock prevents a race where two concurrent requests both claim user #1
      await tx.execute(sql`SELECT pg_advisory_xact_lock(739182741)`);

      const [countRow] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(users);
      const userCount = countRow?.count ?? 0;

      if (userCount > 0 && process.env.ALLOW_PUBLIC_SIGNUP !== "true") {
        throw new HttpError(
          403,
          "Public registration is disabled. Ask an administrator to send you an invitation link.",
          "REGISTRATION_DISABLED",
        );
      }

      const existing = await tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, email))
        .limit(1);

      if (existing.length > 0) {
        throw new HttpError(
          409,
          "An account with this email already exists",
          "EMAIL_TAKEN",
        );
      }

      const [created] = await tx
        .insert(users)
        .values({
          email,
          passwordHash,
          displayName: body.displayName.trim(),
          isAdmin: userCount === 0,
        })
        .returning({
          id: users.id,
          email: users.email,
          displayName: users.displayName,
          isAdmin: users.isAdmin,
        });

      if (!created) throw new HttpError(500, "Could not create account");
      return created;
    });

    await createSession(user.id);
    await acceptPendingInvitationsForUser(user.id, email);

    const starterPlan = await createPlan(user.id, {
      name: "My Budget",
      currencyCode: "USD",
      currencyPlacement: "before",
      numberFormat: "comma_dot",
      dateFormat: "MM/DD/YYYY",
    });

    await createSampleTestPlan(user.id);

    return jsonOk({ user, defaultPlanId: starterPlan.id }, 201);
  } catch (err) {
    return handleRouteError(err);
  }
}
