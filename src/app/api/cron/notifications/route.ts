import crypto from "node:crypto";
import { requireAdmin } from "@/lib/auth/session";
import { handleRouteError, HttpError, jsonOk } from "@/lib/http";
import { runScheduledNotificationSweep } from "@/server/services/notification.service";

function hasValidCronSecret(request: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return false;
  const auth = request.headers.get("authorization") ?? "";
  if (!auth.startsWith("Bearer ")) return false;
  const supplied = auth.slice("Bearer ".length).trim();
  const a = Buffer.from(supplied);
  const b = Buffer.from(secret);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function POST(request: Request) {
  try {
    if (!hasValidCronSecret(request)) {
      try {
        await requireAdmin();
      } catch {
        throw new HttpError(401, "Unauthorized cron invocation", "UNAUTHORIZED");
      }
    }
    const result = await runScheduledNotificationSweep();
    return jsonOk(result);
  } catch (err) {
    return handleRouteError(err);
  }
}
