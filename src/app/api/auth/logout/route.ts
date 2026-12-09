import { destroySession } from "@/lib/auth/session";
import { assertSameOrigin, handleRouteError, jsonOk } from "@/lib/http";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await destroySession();
    return jsonOk({ ok: true });
  } catch (err) {
    return handleRouteError(err);
  }
}
