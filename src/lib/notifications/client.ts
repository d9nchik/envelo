import { apiFetch } from "@/lib/client-api";
import type {
  NotificationPreferencesDTO,
  PushSubscriptionDTO,
} from "@/server/services/notification.service";

export const BADGE_PREF_LS_KEY = "envelo_badge_enabled_v1";

export interface NotificationConfigDTO {
  publicKey: string;
  preferences: NotificationPreferencesDTO;
  subscriptions: PushSubscriptionDTO[];
}

const CONFIG_CACHE_TTL_MS = 60_000;
let cachedConfig: { data: NotificationConfigDTO; fetchedAt: number } | null =
  null;
let inFlightConfigPromise: Promise<NotificationConfigDTO> | null = null;

/**
 * Fetches `/api/notifications/config` with in-flight deduplication and a short
 * client TTL cache so concurrent callers (OfflineSyncProvider, NotificationPromptCard)
 * share a single network request.
 */
export function fetchNotificationConfig(opts?: {
  force?: boolean;
}): Promise<NotificationConfigDTO> {
  const now = Date.now();
  if (
    !opts?.force &&
    cachedConfig &&
    now - cachedConfig.fetchedAt < CONFIG_CACHE_TTL_MS
  ) {
    return Promise.resolve(cachedConfig.data);
  }
  if (!opts?.force && inFlightConfigPromise) {
    return inFlightConfigPromise;
  }

  const promise = apiFetch<NotificationConfigDTO>("/api/notifications/config")
    .then((data) => {
      cachedConfig = { data, fetchedAt: Date.now() };
      return data;
    })
    .finally(() => {
      if (inFlightConfigPromise === promise) {
        inFlightConfigPromise = null;
      }
    });

  inFlightConfigPromise = promise;
  return promise;
}

export function invalidateNotificationConfigCache(): void {
  cachedConfig = null;
  inFlightConfigPromise = null;
}

type BadgeNavigator = Navigator & {
  setAppBadge?: (contents?: number) => Promise<void>;
  clearAppBadge?: () => Promise<void>;
};

export interface PushEnvironmentInfo {
  pushSupported: boolean;
  badgeSupported: boolean;
  isIos: boolean;
  isStandalone: boolean;
  requiresHomeScreenInstall: boolean;
  permission: NotificationPermission | "unsupported";
}

export function getCachedBadgeEnabled(): boolean {
  if (typeof window === "undefined") return true;
  try {
    const raw = window.localStorage.getItem(BADGE_PREF_LS_KEY);
    if (raw === "false") return false;
  } catch {
    // Ignore storage errors
  }
  return true;
}

export function setCachedBadgeEnabled(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(BADGE_PREF_LS_KEY, enabled ? "true" : "false");
  } catch {
    // Ignore storage errors
  }
}

export async function updateAppBadge(count: number): Promise<void> {
  if (typeof navigator === "undefined") return;
  const nav = navigator as BadgeNavigator;
  try {
    if (count > 0 && typeof nav.setAppBadge === "function") {
      await nav.setAppBadge(Math.min(999, Math.floor(count)));
    } else if (count <= 0 && typeof nav.clearAppBadge === "function") {
      await nav.clearAppBadge();
    }
  } catch {
    // Ignore unsupported / permission-gated badge errors (e.g., iOS before Notification permission)
  }
}

export async function clearAppBadge(): Promise<void> {
  if (typeof navigator === "undefined") return;
  const nav = navigator as BadgeNavigator;
  try {
    if (typeof nav.clearAppBadge === "function") {
      await nav.clearAppBadge();
    } else if (typeof nav.setAppBadge === "function") {
      await nav.setAppBadge(0);
    }
  } catch {
    // Ignore badge cleanup errors
  }
}

export function detectPushEnvironment(): PushEnvironmentInfo {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return {
      pushSupported: false,
      badgeSupported: false,
      isIos: false,
      isStandalone: false,
      requiresHomeScreenInstall: false,
      permission: "unsupported",
    };
  }

  const ua = navigator.userAgent || "";
  const isIos =
    /iPad|iPhone|iPod/i.test(ua) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const isStandalone =
    window.matchMedia?.("(display-mode: standalone)").matches === true ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;

  const hasNotification = typeof Notification !== "undefined";
  const pushSupported =
    window.isSecureContext &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    hasNotification;

  const nav = navigator as BadgeNavigator;
  const badgeSupported =
    typeof nav.setAppBadge === "function" ||
    typeof nav.clearAppBadge === "function";

  return {
    pushSupported,
    badgeSupported,
    isIos,
    isStandalone,
    requiresHomeScreenInstall: isIos && !isStandalone,
    permission: hasNotification ? Notification.permission : "unsupported",
  };
}

export function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i++) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export async function getCurrentBrowserSubscription(): Promise<PushSubscription | null> {
  if (
    typeof window === "undefined" ||
    !("serviceWorker" in navigator) ||
    !("PushManager" in window)
  ) {
    return null;
  }
  try {
    const reg = await navigator.serviceWorker.ready;
    return await reg.pushManager.getSubscription();
  } catch {
    return null;
  }
}

export async function subscribeBrowserToPush(
  vapidPublicKey: string,
): Promise<{
  endpoint: string;
  keys: { p256dh: string; auth: string };
}> {
  if (typeof Notification === "undefined") {
    throw new Error("Notifications are not supported in this browser.");
  }

  const permission =
    Notification.permission === "granted"
      ? "granted"
      : await Notification.requestPermission();

  if (permission !== "granted") {
    throw new Error(
      permission === "denied"
        ? "Notification permission is blocked in browser settings."
        : "Notification permission was dismissed.",
    );
  }

  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();

  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
    });
  }

  const json = sub.toJSON();
  const p256dh = json.keys?.p256dh;
  const auth = json.keys?.auth;
  if (!sub.endpoint || !p256dh || !auth) {
    throw new Error("Browser returned an incomplete push subscription.");
  }

  return {
    endpoint: sub.endpoint,
    keys: { p256dh, auth },
  };
}

export async function unsubscribeBrowserFromPush(): Promise<string | null> {
  const sub = await getCurrentBrowserSubscription();
  if (!sub) return null;
  const endpoint = sub.endpoint;
  try {
    await sub.unsubscribe();
  } catch {
    // Ignore browser unsubscribe errors
  }
  return endpoint;
}
