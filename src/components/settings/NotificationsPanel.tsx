"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Bell,
  BellOff,
  CheckCircle2,
  Send,
  ShieldCheck,
  Smartphone,
  Trash2,
} from "lucide-react";
import { apiFetch, ApiError } from "@/lib/client-api";
import {
  clearAppBadge,
  detectPushEnvironment,
  getCurrentBrowserSubscription,
  setCachedBadgeEnabled,
  subscribeBrowserToPush,
  unsubscribeBrowserFromPush,
  type PushEnvironmentInfo,
} from "@/lib/notifications/client";
import type {
  NotificationPreferencesDTO,
  PushSubscriptionDTO,
} from "@/server/services/notification.service";

interface ConfigResponse {
  publicKey: string;
  preferences: NotificationPreferencesDTO;
  subscriptions: PushSubscriptionDTO[];
}

function ToggleRow({
  label,
  description,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  description: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="flex items-start justify-between gap-4 py-3.5">
      <div className="min-w-0">
        <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          {label}
        </div>
        <p className="mt-0.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
          {description}
        </p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative mt-0.5 inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-45 ${
          checked ? "bg-teal-600" : "bg-slate-300 dark:bg-slate-700"
        }`}
      >
        <span
          className={`inline-block h-4.5 w-4.5 transform rounded-full bg-white shadow-xs transition-transform ${
            checked ? "translate-x-5.5" : "translate-x-0.5"
          }`}
        />
      </button>
    </div>
  );
}

export function NotificationsPanel() {
  const [loading, setLoading] = useState(true);
  const [publicKey, setPublicKey] = useState("");
  const [preferences, setPreferences] = useState<NotificationPreferencesDTO>({
    enabled: true,
    badgeEnabled: true,
    notifyNewTransactions: true,
    notifyScheduledDue: true,
    notifySharedActivity: true,
  });
  const [subscriptions, setSubscriptions] = useState<PushSubscriptionDTO[]>([]);
  const [currentEndpoint, setCurrentEndpoint] = useState<string | null>(null);
  const [env, setEnv] = useState<PushEnvironmentInfo>({
    pushSupported: true,
    badgeSupported: false,
    isIos: false,
    isStandalone: false,
    requiresHomeScreenInstall: false,
    permission: "default",
  });

  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [cfg, browserSub] = await Promise.all([
        apiFetch<ConfigResponse>("/api/notifications/config"),
        getCurrentBrowserSubscription(),
      ]);
      setPublicKey(cfg.publicKey);
      setPreferences(cfg.preferences);
      setCachedBadgeEnabled(cfg.preferences.badgeEnabled);
      setSubscriptions(cfg.subscriptions);
      setCurrentEndpoint(browserSub?.endpoint ?? null);
      setEnv(detectPushEnvironment());
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Could not load notification settings.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const isThisDeviceSubscribed = Boolean(
    currentEndpoint &&
      subscriptions.some((s) => s.endpoint === currentEndpoint),
  );

  const handleEnableDevice = async () => {
    if (!publicKey) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const sub = await subscribeBrowserToPush(publicKey);
      await apiFetch("/api/notifications/subscriptions", {
        method: "POST",
        body: JSON.stringify(sub),
      });
      setMessage(
        "Notifications and Home Screen icon badges are now enabled on this device.",
      );
      await load();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : "Could not enable notifications on this device.",
      );
      setEnv(detectPushEnvironment());
    } finally {
      setBusy(false);
    }
  };

  const handleDisableDevice = async () => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const endpoint = await unsubscribeBrowserFromPush();
      if (endpoint) {
        await apiFetch("/api/notifications/subscriptions", {
          method: "DELETE",
          body: JSON.stringify({ endpoint }),
        });
      }
      await clearAppBadge();
      setMessage("Push notifications disabled on this device.");
      await load();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Could not disable notifications on this device.",
      );
    } finally {
      setBusy(false);
    }
  };

  const handleSendTest = async () => {
    setTesting(true);
    setError(null);
    setMessage(null);
    try {
      const res = await apiFetch<{
        sent: number;
        failed: number;
        removed: number;
      }>("/api/notifications/test", {
        method: "POST",
        body: JSON.stringify({}),
      });
      if (res.sent > 0) {
        setMessage(
          `Test notification sent to ${res.sent} device${res.sent === 1 ? "" : "s"}.`,
        );
      } else {
        setError(
          "No active devices received the test notification. Try re-enabling this device.",
        );
      }
      await load();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Failed to send test notification.",
      );
    } finally {
      setTesting(false);
    }
  };

  const handleTogglePreference = async (
    key: keyof NotificationPreferencesDTO,
    value: boolean,
  ) => {
    const prev = preferences;
    const optimistic = { ...prev, [key]: value };
    setPreferences(optimistic);
    if (key === "badgeEnabled") {
      setCachedBadgeEnabled(value);
      if (!value) {
        void clearAppBadge();
      }
    }
    setSavingPrefs(true);
    setError(null);
    try {
      const res = await apiFetch<{ preferences: NotificationPreferencesDTO }>(
        "/api/notifications/preferences",
        {
          method: "PATCH",
          body: JSON.stringify({ [key]: value }),
        },
      );
      setPreferences(res.preferences);
      setCachedBadgeEnabled(res.preferences.badgeEnabled);
    } catch (err) {
      setPreferences(prev);
      if (key === "badgeEnabled") {
        setCachedBadgeEnabled(prev.badgeEnabled);
      }
      setError(
        err instanceof ApiError
          ? err.message
          : "Could not save notification preferences.",
      );
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleRemoveSubscription = async (sub: PushSubscriptionDTO) => {
    setError(null);
    setMessage(null);
    try {
      if (sub.endpoint === currentEndpoint) {
        await unsubscribeBrowserFromPush();
      }
      await apiFetch("/api/notifications/subscriptions", {
        method: "DELETE",
        body: JSON.stringify({ id: sub.id }),
      });
      setMessage(`Removed ${sub.deviceLabel}.`);
      await load();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Could not remove device subscription.",
      );
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Device Activation Card */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs sm:p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-slate-100">
              <Bell className="h-4.5 w-4.5 text-teal-600" />
              Notifications &amp; Home Screen Badges
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              Receive privacy-first alerts when transactions need approval or
              categorization, and keep a live badge count on your installed PWA
              icon.
            </p>
          </div>
        </div>

        {/* Privacy-first preview */}
        <div className="mt-4 flex items-center gap-3 rounded-2xl border border-slate-200/80 bg-slate-50 px-3.5 py-3 dark:border-slate-800 dark:bg-slate-950/60">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-600 text-white shadow-xs">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                New Transaction
              </span>
              <span className="text-[10px] font-medium text-slate-400">
                Lock-screen safe
              </span>
            </div>
            <div className="text-xs text-slate-600 dark:text-slate-300">
              1 transaction to approve or categorize
            </div>
            <div className="mt-0.5 text-[11px] text-slate-400">
              Amounts, balances, and merchant names are never included in push
              payloads.
            </div>
          </div>
        </div>

        {env.requiresHomeScreenInstall && (
          <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200">
            <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <div>
              <div className="font-semibold">
                Add Envelo to your Home Screen first
              </div>
              <p className="mt-0.5 leading-relaxed">
                On iPhone and iPad, Safari only supports Web Push notifications
                and Home Screen icon badges when Envelo is opened from your Home
                Screen. Tap the <strong>Share</strong> icon in Safari, choose{" "}
                <strong>Add to Home Screen</strong>, then reopen Envelo from the
                new icon to enable notifications.
              </p>
            </div>
          </div>
        )}

        {!env.requiresHomeScreenInstall && !env.pushSupported && (
          <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
            <span>
              Web Push requires HTTPS (a secure context) and a browser that
              supports Service Workers and Push Notifications.
            </span>
          </div>
        )}

        {env.permission === "denied" && (
          <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
            <BellOff className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
            <span>
              Notifications are currently blocked for this site. Re-enable them
              in your browser or iOS Settings &rarr; Notifications &rarr; Envelo,
              then refresh this page.
            </span>
          </div>
        )}

        {error && (
          <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
            {error}
          </div>
        )}

        {message && (
          <div className="mt-4 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            <span>{message}</span>
          </div>
        )}

        <div className="mt-5 flex flex-wrap items-center gap-2.5">
          {isThisDeviceSubscribed ? (
            <>
              <button
                type="button"
                disabled={testing || busy}
                onClick={() => void handleSendTest()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-teal-700 disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" />
                {testing ? "Sending..." : "Send Test Notification"}
              </button>
              <button
                type="button"
                disabled={busy || testing}
                onClick={() => void handleDisableDevice()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <BellOff className="h-3.5 w-3.5" />
                {busy ? "Disabling..." : "Disable on This Device"}
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={
                loading ||
                busy ||
                !env.pushSupported ||
                env.requiresHomeScreenInstall ||
                env.permission === "denied"
              }
              onClick={() => void handleEnableDevice()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2.5 text-xs font-semibold text-white shadow-xs transition hover:bg-teal-700 disabled:opacity-45"
            >
              <Bell className="h-3.5 w-3.5" />
              {busy ? "Enabling..." : "Enable Notifications & Badges"}
            </button>
          )}
        </div>
      </section>

      {/* Preferences Card */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs sm:p-6 dark:border-slate-800 dark:bg-slate-900">
        <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
          Alert &amp; Badge Preferences
        </h3>
        <div className="mt-2 divide-y divide-slate-100 dark:divide-slate-800">
          <ToggleRow
            label="Home screen icon badge"
            description="Show the count of unapproved, uncategorized, and offline-queued transactions on the Envelo app icon."
            checked={preferences.badgeEnabled}
            disabled={loading || savingPrefs}
            onChange={(v) => void handleTogglePreference("badgeEnabled", v)}
          />
          <ToggleRow
            label="Push notifications"
            description="Master toggle for delivering push notifications to your subscribed devices."
            checked={preferences.enabled}
            disabled={loading || savingPrefs}
            onChange={(v) => void handleTogglePreference("enabled", v)}
          />
          <ToggleRow
            label="New transactions to approve or categorize"
            description="Notify when an Apple Shortcut, webhook, or REST API integration logs a new transaction needing review."
            checked={preferences.notifyNewTransactions}
            disabled={loading || savingPrefs || !preferences.enabled}
            onChange={(v) =>
              void handleTogglePreference("notifyNewTransactions", v)
            }
          />
          <ToggleRow
            label="Scheduled transactions due"
            description="Automatically post due recurring bills and notify when they are ready to approve."
            checked={preferences.notifyScheduledDue}
            disabled={loading || savingPrefs || !preferences.enabled}
            onChange={(v) =>
              void handleTogglePreference("notifyScheduledDue", v)
            }
          />
          <ToggleRow
            label="Shared plan activity"
            description="Notify when another member logs a new transaction in a shared budget plan."
            checked={preferences.notifySharedActivity}
            disabled={loading || savingPrefs || !preferences.enabled}
            onChange={(v) =>
              void handleTogglePreference("notifySharedActivity", v)
            }
          />
        </div>
      </section>

      {/* Subscribed Devices Card */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs sm:p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            Subscribed Devices ({subscriptions.length})
          </h3>
        </div>

        {loading ? (
          <p className="mt-3 text-xs text-slate-500">Loading devices...</p>
        ) : subscriptions.length === 0 ? (
          <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
            No devices subscribed yet. Enable notifications above on your phone
            or desktop to start receiving alerts.
          </p>
        ) : (
          <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
            {subscriptions.map((sub) => {
              const isCurrent = sub.endpoint === currentEndpoint;
              return (
                <div
                  key={sub.id}
                  className="flex items-center justify-between gap-3 py-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {sub.deviceLabel}
                      </span>
                      {isCurrent && (
                        <span className="rounded-full bg-teal-50 px-2 py-0.5 text-[10px] font-bold text-teal-700 dark:bg-teal-950 dark:text-teal-300">
                          This device
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      {sub.lastSuccessAt
                        ? `Last delivered ${new Date(sub.lastSuccessAt).toLocaleString()}`
                        : `Added ${new Date(sub.createdAt).toLocaleDateString()}`}
                      {sub.lastError ? ` · Error: ${sub.lastError}` : ""}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleRemoveSubscription(sub)}
                    aria-label={`Remove ${sub.deviceLabel}`}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-600 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 dark:border-slate-700 dark:text-slate-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Remove
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
