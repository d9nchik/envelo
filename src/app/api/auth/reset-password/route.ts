import { z } from "zod";
import { hashPassword } from "@/lib/auth/password";
import { assertRateLimit, getClientIp } from "@/lib/auth/rate-limit";
import {
  consumePasswordResetToken,
  createPasswordResetToken,
} from "@/lib/auth/session";
import { verifyTurnstileToken } from "@/lib/auth/turnstile";
import { assertSameOrigin, handleRouteError, HttpError, jsonOk } from "@/lib/http";

const requestSchema = z.object({
  email: z.string().email(),
  turnstileToken: z.string().max(4096).optional(),
});

const confirmSchema = z.object({
  token: z.string().min(10),
  password: z.string().min(8, "Password must be at least 8 characters"),
});

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const ip = getClientIp(request);
    assertRateLimit(`reset-req:ip:${ip}`, {
      maxRequests: 6,
      windowMs: 15 * 60 * 1000,
    });
    const body = requestSchema.parse(await request.json());
    const email = body.email.trim().toLowerCase();
    assertRateLimit(`reset-req:email:${email}`, {
      maxRequests: 3,
      windowMs: 15 * 60 * 1000,
    });
    await verifyTurnstileToken(request, body.turnstileToken);
    const result = await createPasswordResetToken(email);

    // In local dev without SMTP, return devResetToken so password reset flow can be tested cleanly
    const isDev = process.env.NODE_ENV !== "production";
    if (result && isDev) {
      console.info(
        `[envelo:auth] Password reset link: ${process.env.APP_URL ?? "http://localhost:3000"}/reset-password?token=${result.rawToken}`,
      );
    }

    return jsonOk({
      ok: true,
      message: "If an account exists for that email, a reset link has been issued.",
      ...(isDev && result ? { devToken: result.rawToken } : {}),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function PUT(request: Request) {
  try {
    assertSameOrigin(request);
    assertRateLimit(`reset-confirm:ip:${getClientIp(request)}`, {
      maxRequests: 10,
      windowMs: 15 * 60 * 1000,
    });
    const body = confirmSchema.parse(await request.json());
    const newHash = await hashPassword(body.password);
    const consumed = await consumePasswordResetToken(body.token, newHash);
    if (!consumed) {
      throw new HttpError(400, "Reset token is invalid or has expired");
    }
    return jsonOk({ ok: true });
  } catch (err) {
    return handleRouteError(err);
  }
}
