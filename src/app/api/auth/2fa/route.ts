import { eq } from "drizzle-orm";
import QRCode from "qrcode";
import { z } from "zod";
import { db } from "@/db";
import { users } from "@/db/schema";
import {
  buildOtpAuthUri,
  generateBackupCodes,
  generateTotpSecret,
  verifyTotpCode,
} from "@/domain/totp";
import { verifyPassword } from "@/lib/auth/password";
import { requireUser } from "@/lib/auth/session";
import { assertSameOrigin, handleRouteError, HttpError, jsonOk } from "@/lib/http";

const twoFactorActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("setup") }),
  z.object({
    action: z.literal("enable"),
    code: z.string().min(6, "Enter the 6-digit code from your authenticator app"),
  }),
  z.object({
    action: z.literal("disable"),
    password: z.string().min(1, "Password is required to disable 2FA"),
  }),
]);

export async function GET() {
  try {
    const authUser = await requireUser();
    const [row] = await db
      .select({
        totpEnabled: users.totpEnabled,
        totpBackupCodes: users.totpBackupCodes,
      })
      .from(users)
      .where(eq(users.id, authUser.id))
      .limit(1);

    if (!row) throw new HttpError(404, "User not found");
    return jsonOk({
      enabled: row.totpEnabled,
      backupCodesRemaining: row.totpBackupCodes.length,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const authUser = await requireUser();
    const body = twoFactorActionSchema.parse(await request.json());

    const [user] = await db
      .select()
      .from(users)
      .where(eq(users.id, authUser.id))
      .limit(1);
    if (!user) throw new HttpError(404, "User not found");

    if (body.action === "setup") {
      if (user.totpEnabled) {
        throw new HttpError(400, "Two-factor authentication is already enabled");
      }
      const secret = generateTotpSecret();
      const otpAuthUri = buildOtpAuthUri(user.email, secret, "Envelo");
      const qrDataUrl = await QRCode.toDataURL(otpAuthUri, {
        width: 220,
        margin: 1,
        color: { dark: "#0f172a", light: "#ffffff" },
      });

      await db
        .update(users)
        .set({ totpSecret: secret, updatedAt: new Date() })
        .where(eq(users.id, user.id));

      return jsonOk({ secret, otpAuthUri, qrDataUrl });
    }

    if (body.action === "enable") {
      if (!user.totpSecret) {
        throw new HttpError(400, "Start 2FA setup before verifying a code");
      }
      const valid = verifyTotpCode(user.totpSecret, body.code);
      if (!valid) {
        throw new HttpError(
          400,
          "Invalid 6-digit verification code. Check your authenticator clock and try again.",
          "INVALID_TOTP",
        );
      }

      const { rawCodes, hashedCodes } = generateBackupCodes(8);
      await db
        .update(users)
        .set({
          totpEnabled: true,
          totpBackupCodes: hashedCodes,
          updatedAt: new Date(),
        })
        .where(eq(users.id, user.id));

      return jsonOk({
        enabled: true,
        backupCodes: rawCodes,
        backupCodesRemaining: hashedCodes.length,
      });
    }

    // Disable 2FA (requires password confirmation)
    const passwordOk = await verifyPassword(user.passwordHash, body.password);
    if (!passwordOk) {
      throw new HttpError(401, "Incorrect password", "INVALID_PASSWORD");
    }

    await db
      .update(users)
      .set({
        totpEnabled: false,
        totpSecret: null,
        totpBackupCodes: [],
        updatedAt: new Date(),
      })
      .where(eq(users.id, user.id));

    return jsonOk({ enabled: false, backupCodesRemaining: 0 });
  } catch (err) {
    return handleRouteError(err);
  }
}
