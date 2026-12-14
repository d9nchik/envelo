import { requireUser } from "@/lib/auth/session";
import { assertSameOrigin, handleRouteError, jsonOk } from "@/lib/http";
import { sendTestNotification } from "@/server/services/notification.service";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await requireUser();
    const result = await sendTestNotification(user.id);
    return jsonOk(result);
  } catch (err) {
    return handleRouteError(err);
  }
}
