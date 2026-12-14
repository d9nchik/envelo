"use client";

import React, { useEffect, useState } from "react";
import { Bell, X } from "lucide-react";
import { apiFetch, ApiError } from "@/lib/client-api";
import {
  detectPushEnvironment,
  getCurrentBrowserSubscription,
  setCachedBadgeEnabled,
  subscribeBrowserToPush,
  updateAppBadge,
} from "@/lib/notifications/client";
import { useToast } from "@/components/ui/UiFeedbackProvider";
import { usePlan } from "./PlanProvider";
import { useOfflineSync } from "./OfflineSyncProvider";
import { usePwaInstall } from "./PwaInstallPrompt";

const DISMISS_KEY = "envelo_notif_prompt_dismissed_v1";
const DISMISS_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

function isDismissedRecently(): boolean {
  try {
    const raw = window.localStorage.getItem(DISMISS_KEY);
    if (!raw) return false;
    const ts = Number(raw);
    if (!Number.isFinite(ts)) return false;
    return Date.now() - ts < DISMISS_TTL_MS;
  } catch {
    return false;
  }
}

/**
 * One-tap dismissible Home card that requests Notification permission via an
 * explicit user gesture (required by iOS Safari/WebKit) and subscribes the
 * device for Web Push + Home Screen icon badges.
 *
 * Automatically hides when:
 * - Already subscribed on this device
 * - Permission is denied or Push API is unsupported (e.g. non-standalone iOS Safari)
 * - The PwaInstallCard is currently visible (avoids stacking two banners)
 * - Dismissed within the last 30 days
 */
export function NotificationPromptCard() {
  const { accounts } = usePlan();
  const { isOnline, outboxItems } = useOfflineSync();
  const { showHomeBanner: installBannerVisible } = usePwaInstall();
  const { toast } = useToast();

  const [visible, setVisible] = useState(false);
  const [publicKey, setPublicKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!isOnline) {
      setVisible(false);
      return;
    }
    if (isDismissedRecently()) {
      setVisible(false);
      return;
    }

    const env = detectPushEnvironment();
    if (
      !env.pushSupported ||
      env.requiresHomeScreenInstall ||
      env.permission === "denied"
    ) {
      setVisible(false);
      return;
    }

    let cancelled = false;
    const check = async () => {
      try {
        const [browserSub, cfg] = await Promise.all([
          getCurrentBrowserSubscription(),
          apiFetch<{
            publicKey: string;
            subscriptions: Array<{ endpoint: string }>;
          }>("/api/notifications/config"),
        ]);
        if (cancelled) return;

        const alreadyRegistered = Boolean(
          browserSub &&
            cfg.subscriptions.some((s) => s.endpoint === browserSub.endpoint),
        );
        if (alreadyRegistered) {
          setVisible(false);
          return;
        }

        setPublicKey(cfg.publicKey);
        setVisible(true);
      } catch {
        if (!cancelled) setVisible(false);
      }
    };

    void check();
    return () => {
      cancelled = true;
    };
  }, [isOnline]);

  if (!visible || installBannerVisible || !publicKey) {
    return null;
  }

  const handleDismiss = () => {
    setVisible(false);
    try {
      window.localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {
      // Ignore storage errors
    }
  };

  const handleEnable = async () => {
    setBusy(true);
    try {
      // Called directly inside click handler so iOS Safari preserves transient user activation
      const sub = await subscribeBrowserToPush(publicKey);
      await apiFetch("/api/notifications/subscriptions", {
        method: "POST",
        body: JSON.stringify(sub),
      });
      setCachedBadgeEnabled(true);
      const attentionTotal = accounts.reduce(
        (sum, a) => sum + (a.closed ? 0 : (a.attentionCount ?? 0)),
        0,
      );
      void updateAppBadge(attentionTotal + outboxItems.length);
      setVisible(false);
      toast({
        tone: "success",
        title: "Notifications & badges enabled",
        description:
          "You'll be alerted when new transactions need approval or categorization.",
      });
    } catch (err) {
      const env = detectPushEnvironment();
      if (env.permission === "denied") {
        setVisible(false);
      }
      toast({
        tone: "warning",
        title: "Notifications not enabled",
        description:
          err instanceof ApiError
            ? err.message
            : err instanceof Error
              ? err.message
              : "You can enable notifications anytime in Settings.",
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex items-center justify-between gap-3 rounded-3xl border border-teal-200/80 bg-white p-3.5 shadow-2xs md:col-span-2 dark:border-teal-900/60 dark:bg-slate-900">
      <div className="flex min-w-0 items-center gap-3">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-teal-50 text-teal-600 shadow-2xs dark:bg-teal-950 dark:text-teal-300">
          <Bell className="h-5 w-5" />
        </div>
        <div className="min-w-0">
          <div className="truncate text-sm font-bold text-slate-900 dark:text-slate-100">
            Enable Notifications &amp; Badges
          </div>
          <p className="truncate text-xs text-slate-500 dark:text-slate-400">
            Get alerts &amp; icon badge counts for transactions to review
          </p>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleEnable()}
          className="inline-flex items-center gap-1.5 rounded-full bg-teal-600 px-3.5 py-2 text-xs font-bold text-white shadow-2xs transition hover:bg-teal-700 active:scale-95 disabled:opacity-50"
        >
          <Bell className="h-3.5 w-3.5" />
          {busy ? "Enabling..." : "Enable"}
        </button>
        <button
          type="button"
          aria-label="Dismiss notification prompt"
          disabled={busy}
          onClick={handleDismiss}
          className="flex h-8 w-8 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
