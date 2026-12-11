import { getRegistrationStatus } from "@/lib/auth/registration";
import { getTurnstileSiteKey } from "@/lib/auth/turnstile";
import { handleRouteError, jsonOk } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const status = await getRegistrationStatus();
    return jsonOk({
      ...status,
      turnstileSiteKey: getTurnstileSiteKey(),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
