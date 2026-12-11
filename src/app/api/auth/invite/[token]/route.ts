import { z } from "zod";
import { assertRateLimit, getClientIp } from "@/lib/auth/rate-limit";
import { createSession } from "@/lib/auth/session";
import { assertSameOrigin, handleRouteError, HttpError, jsonOk } from "@/lib/http";
import {
  redeemUserInviteToken,
  validateUserInviteToken,
} from "@/server/services/admin.service";

const redeemSchema = z.object({
  displayName: z.string().min(1, "Name is required").max(80),
  password: z.string().min(8, "Password must be at least 8 characters"),
});

export async function GET(
  request: Request,
  context: { params: Promise<{ token: string }> },
) {
  try {
    assertRateLimit(`invite-get:ip:${getClientIp(request)}`, {
      maxRequests: 15,
      windowMs: 15 * 60 * 1000,
    });
    const { token } = await context.params;
    const invite = await validateUserInviteToken(token);
    if (!invite) {
      throw new HttpError(404, "Invitation link is invalid or expired");
    }
    return jsonOk({ invite });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ token: string }> },
) {
  try {
    assertSameOrigin(request);
    assertRateLimit(`invite-redeem:ip:${getClientIp(request)}`, {
      maxRequests: 10,
      windowMs: 15 * 60 * 1000,
    });
    const { token } = await context.params;
    const body = redeemSchema.parse(await request.json());
    const result = await redeemUserInviteToken(token, body);
    await createSession(result.user.id);
    return jsonOk(result, 201);
  } catch (err) {
    return handleRouteError(err);
  }
}
