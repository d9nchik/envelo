import { apiFetch } from "@/lib/client-api";
import { clearAllOfflineData } from "./db";

/**
 * Signs out the current user and wipes all IndexedDB offline caches & outbox
 * records so financial metadata never persists on shared devices.
 */
export async function performClientLogout(): Promise<void> {
  try {
    await clearAllOfflineData();
  } catch {
    // Never block logout on IndexedDB cleanup
  }
  await apiFetch("/api/auth/logout", { method: "POST" });
}
