"use client";

import React from "react";
import { AlertTriangle, CloudOff, CloudUpload, RefreshCw } from "lucide-react";
import { useOfflineSync } from "./OfflineSyncProvider";

export function OfflineStatusPill({
  variant = "mobile",
}: {
  variant?: "mobile" | "sidebar";
}) {
  const {
    isOnline,
    isSyncing,
    outboxItems,
    pendingCount,
    conflictCount,
    authRequiredCount,
    openOutboxModal,
  } = useOfflineSync();

  if (isOnline && outboxItems.length === 0) return null;

  const hasAlert = conflictCount > 0 || authRequiredCount > 0;
  const label = hasAlert
    ? authRequiredCount > 0 && conflictCount === 0
      ? "Sign in to sync"
      : `${conflictCount + authRequiredCount} need attention`
    : isSyncing
      ? "Syncing..."
      : !isOnline
        ? pendingCount > 0
          ? `Offline · ${pendingCount} queued`
          : "Offline"
        : `${pendingCount} pending sync`;

  const Icon = hasAlert
    ? AlertTriangle
    : isSyncing
      ? RefreshCw
      : !isOnline
        ? CloudOff
        : CloudUpload;

  if (variant === "sidebar") {
    return (
      <button
        type="button"
        onClick={openOutboxModal}
        className={`mx-2.5 mb-2 flex w-[calc(100%-1.25rem)] items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs font-semibold transition ${
          hasAlert
            ? "border-amber-300/60 bg-amber-500/15 text-amber-100 hover:bg-amber-500/25"
            : !isOnline
              ? "border-slate-500/50 bg-slate-800/70 text-slate-100 hover:bg-slate-700/80"
              : "border-teal-400/50 bg-teal-500/15 text-teal-100 hover:bg-teal-500/25"
        }`}
      >
        <span className="flex min-w-0 items-center gap-2">
          <Icon
            className={`h-3.5 w-3.5 shrink-0 ${isSyncing ? "animate-spin" : ""}`}
          />
          <span className="truncate">{label}</span>
        </span>
        {outboxItems.length > 0 && (
          <span className="rounded-full bg-white/15 px-1.5 py-0.5 text-[10px] font-bold">
            {outboxItems.length}
          </span>
        )}
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={openOutboxModal}
      aria-label={`Offline sync status: ${label}`}
      className={`pointer-events-auto inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-semibold shadow-[0_6px_22px_rgba(15,23,42,0.14)] backdrop-blur-md transition active:scale-95 ${
        hasAlert
          ? "border-amber-300 bg-amber-50/95 text-amber-900 hover:bg-amber-100 dark:border-amber-700 dark:bg-amber-950/90 dark:text-amber-100"
          : !isOnline
            ? "border-slate-300 bg-slate-900/90 text-white hover:bg-slate-800 dark:border-slate-600 dark:bg-slate-800/95"
            : "border-teal-300 bg-teal-50/95 text-teal-900 hover:bg-teal-100 dark:border-teal-700 dark:bg-teal-950/90 dark:text-teal-100"
      }`}
    >
      <Icon
        className={`h-3.5 w-3.5 shrink-0 ${isSyncing ? "animate-spin" : ""}`}
      />
      <span>{label}</span>
    </button>
  );
}
