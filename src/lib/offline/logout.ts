import { apiFetch } from "@/lib/client-api";
import {
  clearAppBadge,
  invalidateNotificationConfigCache,
  unsubscribeBrowserFromPush,
} from "@/lib/notifications/client";
import { clearAllOfflineData } from "./db";

/**
 * Signs out the current user, clears any home screen icon badge, unsubscribes
 * this device from push alerts, and wipes all IndexedDB offline caches & outbox
 * records so financial metadata never persists on shared devices.
 */
export async function performClientLogout(): Promise<void> {
  invalidateNotificationConfigCache();
  try {
    const endpoint = await unsubscribeBrowserFromPush();
    if (endpoint) {
      await apiFetch("/api/notifications/subscriptions", {
        method: "DELETE",
        body: JSON.stringify({ endpoint }),
      }).catch(() => {});
    }
  } catch {
    // Never block logout on push cleanup
  }
  try {
    await clearAppBadge();
  } catch {
    // Ignore badge cleanup errors
  }
  try {
    await clearAllOfflineData();
  } catch {
    // Never block logout on IndexedDB cleanup
  }
  await apiFetch("/api/auth/logout", { method: "POST" });
}
