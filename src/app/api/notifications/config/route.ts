import { requireUser } from "@/lib/auth/session";
import { handleRouteError, jsonOk } from "@/lib/http";
import {
  getNotificationPreferences,
  getOrCreateVapidConfig,
  listPushSubscriptions,
} from "@/server/services/notification.service";

export async function GET() {
  try {
    const user = await requireUser();
    const [vapid, preferences, subscriptions] = await Promise.all([
      getOrCreateVapidConfig(),
      getNotificationPreferences(user.id),
      listPushSubscriptions(user.id),
    ]);
    return jsonOk({
      publicKey: vapid.publicKey,
      preferences,
      subscriptions,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
