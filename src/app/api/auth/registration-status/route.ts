import { getRegistrationStatus } from "@/lib/auth/registration";
import { handleRouteError, jsonOk } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const status = await getRegistrationStatus();
    return jsonOk(status);
  } catch (err) {
    return handleRouteError(err);
  }
}
