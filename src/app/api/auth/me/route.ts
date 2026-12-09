import { getCurrentUser } from "@/lib/auth/session";
import { handleRouteError, jsonOk } from "@/lib/http";

export async function GET() {
  try {
    const user = await getCurrentUser();
    return jsonOk({ user });
  } catch (err) {
    return handleRouteError(err);
  }
}
