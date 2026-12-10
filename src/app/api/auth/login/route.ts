import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { users } from "@/db/schema";
import { verifyPassword } from "@/lib/auth/password";
import { createSession } from "@/lib/auth/session";
import { assertSameOrigin, handleRouteError, HttpError, jsonOk } from "@/lib/http";
import { listUserPlans } from "@/server/services/plan.service";
import { acceptPendingInvitationsForUser } from "@/server/services/member.service";

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const body = loginSchema.parse(await request.json());
    const email = body.email.trim().toLowerCase();

    const [user] = await db
      .select()
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    if (!user) {
      throw new HttpError(401, "Invalid email or password", "INVALID_CREDENTIALS");
    }

    const valid = await verifyPassword(user.passwordHash, body.password);
    if (!valid) {
      throw new HttpError(401, "Invalid email or password", "INVALID_CREDENTIALS");
    }

    await createSession(user.id);
    await acceptPendingInvitationsForUser(user.id, email);
    const userPlans = await listUserPlans(user.id);

    return jsonOk({
      user: { id: user.id, email: user.email, displayName: user.displayName },
      defaultPlanId: userPlans[0]?.id ?? null,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
