import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { users } from "@/db/schema";
import { hashPassword } from "@/lib/auth/password";
import { createSession } from "@/lib/auth/session";
import { assertSameOrigin, handleRouteError, HttpError, jsonOk } from "@/lib/http";
import { createPlan } from "@/server/services/plan.service";
import { acceptPendingInvitationsForUser } from "@/server/services/member.service";

const signupSchema = z.object({
  email: z.string().email("Please enter a valid email address"),
  password: z.string().min(8, "Password must be at least 8 characters"),
  displayName: z.string().min(1, "Name is required").max(80),
});

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const body = signupSchema.parse(await request.json());
    const email = body.email.trim().toLowerCase();

    const existing = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    if (existing.length > 0) {
      throw new HttpError(409, "An account with this email already exists", "EMAIL_TAKEN");
    }

    const passwordHash = await hashPassword(body.password);
    const [user] = await db
      .insert(users)
      .values({
        email,
        passwordHash,
        displayName: body.displayName.trim(),
      })
      .returning({
        id: users.id,
        email: users.email,
        displayName: users.displayName,
      });

    if (!user) throw new HttpError(500, "Could not create account");

    await createSession(user.id);
    await acceptPendingInvitationsForUser(user.id, email);

    // Create default starter plan so new users land immediately in a usable workspace
    const starterPlan = await createPlan(user.id, {
      name: "My Budget",
      currencyCode: "USD",
      currencyPlacement: "before",
      numberFormat: "comma_dot",
      dateFormat: "MM/DD/YYYY",
    });

    return jsonOk({ user, defaultPlanId: starterPlan.id }, 201);
  } catch (err) {
    return handleRouteError(err);
  }
}
