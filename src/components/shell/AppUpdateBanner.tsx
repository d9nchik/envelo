"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { X } from "lucide-react";

const CLIENT_BUILD_ID = process.env.NEXT_PUBLIC_APP_BUILD_ID ?? "";
const CHECK_INTERVAL_MS = 5 * 60 * 1000; // 5 minutes while tab is visible
const MIN_CHECK_GAP_MS = 30 * 1000; // avoid spamming on rapid tab switches

export function AppUpdateBanner() {
  const [availableBuildId, setAvailableBuildId] = useState<string | null>(null);
  const [dismissedBuildId, setDismissedBuildId] = useState<string | null>(null);
  const lastCheckAtRef = useRef(0);
  const inFlightRef = useRef(false);

  const checkForUpdate = useCallback(async (force = false) => {
    if (process.env.NODE_ENV !== "production") return;
    if (!CLIENT_BUILD_ID || CLIENT_BUILD_ID === "dev") return;
    if (typeof document !== "undefined" && document.visibilityState !== "visible") {
      return;
    }
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      return;
    }

    const now = Date.now();
    if (!force && now - lastCheckAtRef.current < MIN_CHECK_GAP_MS) {
      return;
    }
    if (inFlightRef.current) return;

    inFlightRef.current = true;
    lastCheckAtRef.current = now;

    try {
      const res = await fetch("/api/version", {
        cache: "no-store",
        headers: { "Cache-Control": "no-cache" },
      });
      if (!res.ok) return;
      const data = (await res.json()) as { buildId?: unknown };
      const serverBuildId =
        typeof data.buildId === "string" ? data.buildId.trim() : "";
      if (
        serverBuildId &&
        serverBuildId !== "dev" &&
        serverBuildId !== CLIENT_BUILD_ID
      ) {
        setAvailableBuildId(serverBuildId);
      }
    } catch {
      // Ignore transient network / deploy restart errors
    } finally {
      inFlightRef.current = false;
    }
  }, []);

  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (!CLIENT_BUILD_ID || CLIENT_BUILD_ID === "dev") return;

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void checkForUpdate();
      }
    };

    const handleFocus = () => {
      void checkForUpdate();
    };

    const handleOnline = () => {
      void checkForUpdate();
    };

    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        void checkForUpdate(true);
      }
    };

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void checkForUpdate();
      }
    }, CHECK_INTERVAL_MS);

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("focus", handleFocus);
    window.addEventListener("online", handleOnline);
    window.addEventListener("pageshow", handlePageShow);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("focus", handleFocus);
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("pageshow", handlePageShow);
    };
  }, [checkForUpdate]);

  if (!availableBuildId || availableBuildId === dismissedBuildId) {
    return null;
  }

  const handleRefresh = () => {
    window.location.reload();
  };

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed right-4 bottom-20 left-4 z-[65] rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl sm:right-auto sm:w-72 md:bottom-4"
    >
      <div className="flex items-start justify-between gap-3">
        <h2 className="text-base font-semibold text-slate-900">
          Envelo Just Got Better
        </h2>
        <button
          type="button"
          aria-label="Dismiss update notification"
          onClick={() => setDismissedBuildId(availableBuildId)}
          className="-mt-0.5 -mr-1 rounded-lg p-1 text-teal-600 transition hover:bg-slate-100 hover:text-teal-700"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <hr className="my-3 border-slate-200" />

      <p className="text-sm leading-relaxed text-slate-600">
        A new version of Envelo is available. Refresh to get the update.
      </p>

      <div className="mt-4 flex justify-end">
        <button
          type="button"
          onClick={handleRefresh}
          className="rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-teal-700 focus:ring-2 focus:ring-teal-500 focus:ring-offset-1 focus:outline-none"
        >
          Refresh
        </button>
      </div>
    </div>
  );
}
