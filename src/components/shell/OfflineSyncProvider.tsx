"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import dynamic from "next/dynamic";
import type { AuthUser } from "@/lib/auth/session";
import { apiFetch } from "@/lib/client-api";
import type {
  CategoryOptionDTO,
  FlagColor,
  PayeeOptionDTO,
  PlanDTO,
  SidebarAccountDTO,
} from "@/lib/types";
import {
  enqueueOutboxTransaction,
  ensureOfflineUser,
  getPlanReferenceCache,
  listOutboxItems,
  removeOutboxItem,
  savePlanReferenceCache,
  setActiveOfflineContext,
  subscribeOfflineStateChanged,
  updateOutboxItem,
} from "@/lib/offline/db";
import {
  flushOfflineOutbox,
  requestBackgroundSync,
} from "@/lib/offline/sync";
import type {
  OfflineOutboxDisplay,
  OfflineOutboxItem,
  OfflinePlanCacheRecord,
  OutboxTransactionPayload,
} from "@/lib/offline/types";
import {
  clearAppBadge,
  fetchNotificationConfig,
  getCachedBadgeEnabled,
  setCachedBadgeEnabled,
  updateAppBadge,
} from "@/lib/notifications/client";
import { useToast } from "@/components/ui/UiFeedbackProvider";

const OfflineOutboxModal = dynamic(
  () => import("./OfflineOutboxModal").then((m) => m.OfflineOutboxModal),
  { ssr: false },
);

export interface QueueQuickAddInput {
  clientMutationId: string;
  payload: OutboxTransactionPayload;
  display: OfflineOutboxDisplay;
}

interface OfflineSyncContextValue {
  isOnline: boolean;
  isSyncing: boolean;
  outboxItems: OfflineOutboxItem[];
  pendingCount: number;
  conflictCount: number;
  authRequiredCount: number;
  lastCachedAt: string | null;
  openOutboxModal: () => void;
  closeOutboxModal: () => void;
  queueQuickAddTransaction: (input: QueueQuickAddInput) => Promise<string>;
  syncNow: (opts?: {
    silent?: boolean;
    includeAuthRequired?: boolean;
  }) => Promise<void>;
  resolveAndRetryOutboxItem: (
    clientMutationId: string,
    nextPayload: OutboxTransactionPayload,
    nextDisplay: OfflineOutboxDisplay,
  ) => Promise<void>;
  discardOutboxItem: (clientMutationId: string) => Promise<void>;
  getCachedPlanData: () => Promise<OfflinePlanCacheRecord | null>;
  saveFreshPlanCache: (
    categories: CategoryOptionDTO[],
    payees: PayeeOptionDTO[],
  ) => Promise<void>;
  patchFreshPlanCache: (patch: {
    categories?: CategoryOptionDTO[];
    payees?: PayeeOptionDTO[];
  }) => Promise<void>;
}

const OfflineSyncContext = createContext<OfflineSyncContextValue | null>(null);

export function useOfflineSync() {
  const ctx = useContext(OfflineSyncContext);
  if (!ctx) {
    throw new Error("useOfflineSync must be used within OfflineSyncProvider");
  }
  return ctx;
}

const CACHE_REFRESH_MIN_GAP_MS = 60_000;
const DATA_VERSION_CACHE_DEBOUNCE_MS = 2_500;

export function OfflineSyncProvider({
  user,
  plan,
  accounts,
  flagLabels,
  dataVersion,
  refreshAccounts,
  bumpDataVersion,
  children,
}: {
  user: AuthUser;
  plan: PlanDTO;
  accounts: SidebarAccountDTO[];
  flagLabels: Record<FlagColor, string>;
  dataVersion: number;
  refreshAccounts: () => Promise<void>;
  bumpDataVersion: () => void;
  children: React.ReactNode;
}) {
  const { toast } = useToast();
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== "undefined" ? navigator.onLine : true,
  );
  const [isSyncing, setIsSyncing] = useState(false);
  const [outboxItems, setOutboxItems] = useState<OfflineOutboxItem[]>([]);
  const [outboxModalOpen, setOutboxModalOpen] = useState(false);
  const [lastCachedAt, setLastCachedAt] = useState<string | null>(null);
  const [badgeEnabled, setBadgeEnabled] = useState<boolean>(() =>
    getCachedBadgeEnabled(),
  );

  const lastCacheFetchAtRef = useRef(0);
  const accountsRef = useRef(accounts);
  const planRef = useRef(plan);
  const flagLabelsRef = useRef(flagLabels);

  useEffect(() => {
    accountsRef.current = accounts;
    planRef.current = plan;
    flagLabelsRef.current = flagLabels;
  }, [accounts, plan, flagLabels]);

  const reloadOutbox = useCallback(async () => {
    const items = await listOutboxItems(user.id);
    setOutboxItems(items);
    return items;
  }, [user.id]);

  const saveFreshPlanCache = useCallback(
    async (categories: CategoryOptionDTO[], payees: PayeeOptionDTO[]) => {
      const now = new Date().toISOString();
      lastCacheFetchAtRef.current = Date.now();
      const curPlan = planRef.current;
      await savePlanReferenceCache({
        userId: user.id,
        planId: curPlan.id,
        plan: {
          id: curPlan.id,
          name: curPlan.name,
          currencyCode: curPlan.currencyCode,
          currencyPlacement: curPlan.currencyPlacement,
          numberFormat: curPlan.numberFormat,
          dateFormat: curPlan.dateFormat,
        },
        accounts: accountsRef.current,
        categories,
        payees,
        flagLabels: flagLabelsRef.current,
        cachedAt: now,
      });
      await setActiveOfflineContext({
        userId: user.id,
        planId: curPlan.id,
        planName: curPlan.name,
      });
      setLastCachedAt(now);
    },
    [user.id],
  );

  const patchFreshPlanCache = useCallback(
    async (patch: {
      categories?: CategoryOptionDTO[];
      payees?: PayeeOptionDTO[];
    }) => {
      const now = new Date().toISOString();
      lastCacheFetchAtRef.current = Date.now();
      const curPlan = planRef.current;
      const existing = await getPlanReferenceCache(user.id, curPlan.id);
      if (!existing) return;
      await savePlanReferenceCache({
        ...existing,
        accounts: accountsRef.current,
        flagLabels: flagLabelsRef.current,
        ...(patch.categories ? { categories: patch.categories } : {}),
        ...(patch.payees ? { payees: patch.payees } : {}),
        cachedAt: now,
      });
      setLastCachedAt(now);
    },
    [user.id],
  );

  const refreshReferenceCacheFromNetwork = useCallback(
    async (force = false) => {
      if (typeof navigator !== "undefined" && !navigator.onLine) return;
      const now = Date.now();
      if (!force && now - lastCacheFetchAtRef.current < CACHE_REFRESH_MIN_GAP_MS) {
        return;
      }
      lastCacheFetchAtRef.current = now;
      try {
        const curPlanId = planRef.current.id;
        const [cRes, pRes] = await Promise.all([
          apiFetch<{ categories: CategoryOptionDTO[] }>(
            `/api/plans/${curPlanId}/categories?includeBalances=true`,
          ),
          apiFetch<{ payees: PayeeOptionDTO[] }>(
            `/api/plans/${curPlanId}/payees`,
          ),
        ]);
        await saveFreshPlanCache(cRes.categories, pRes.payees);
      } catch {
        // Ignore transient offline / network failures during background caching
      }
    },
    [saveFreshPlanCache],
  );

  const syncNow = useCallback(
    async (opts?: { silent?: boolean; includeAuthRequired?: boolean }) => {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        setIsOnline(false);
        return;
      }

      const currentItems = await listOutboxItems(user.id);
      const hasWork = currentItems.some(
        (item) =>
          item.status === "pending" ||
          item.status === "syncing" ||
          (opts?.includeAuthRequired && item.status === "auth_required"),
      );
      if (!hasWork) {
        setOutboxItems(currentItems);
        return;
      }

      setIsSyncing(true);
      try {
        const res = await flushOfflineOutbox({
          userId: user.id,
          includeAuthRequired: opts?.includeAuthRequired ?? false,
        });
        await reloadOutbox();

        if (res.skippedDueToLock) return;

        if (res.syncedCount > 0) {
          await refreshAccounts().catch(() => {});
          bumpDataVersion();
          void refreshReferenceCacheFromNetwork(true);
          if (!opts?.silent) {
            toast({
              tone: "success",
              title: `Synced ${res.syncedCount} offline transaction${res.syncedCount === 1 ? "" : "s"}`,
              description:
                res.conflictCount > 0
                  ? `${res.conflictCount} item${res.conflictCount === 1 ? "" : "s"} still need attention.`
                  : "Your balances and register are up to date.",
            });
          }
        }

        if (res.conflictCount > 0) {
          toast({
            tone: "warning",
            title: `${res.conflictCount} queued transaction${res.conflictCount === 1 ? "" : "s"} need attention`,
            description:
              "An account or category changed while you were offline.",
            actionLabel: "Review",
            onAction: () => setOutboxModalOpen(true),
          });
        } else if (res.authRequired) {
          toast({
            tone: "warning",
            title: "Sign in required to sync",
            description:
              "Your queued transactions are safely saved on this device.",
            actionLabel: "Review",
            onAction: () => setOutboxModalOpen(true),
          });
        }
      } finally {
        setIsSyncing(false);
      }
    },
    [
      user.id,
      reloadOutbox,
      refreshAccounts,
      bumpDataVersion,
      refreshReferenceCacheFromNetwork,
      toast,
    ],
  );

  // Initial user hygiene check, context save, outbox load & auto-sync on mount
  useEffect(() => {
    let cancelled = false;
    const init = async () => {
      await ensureOfflineUser(user.id);
      await setActiveOfflineContext({
        userId: user.id,
        planId: plan.id,
        planName: plan.name,
      });
      const existingCache = await getPlanReferenceCache(user.id, plan.id);
      if (!cancelled && existingCache) {
        setLastCachedAt(existingCache.cachedAt);
      }
      if (!cancelled) {
        await reloadOutbox();
      }
      if (!cancelled && (typeof navigator === "undefined" || navigator.onLine)) {
        // Re-try auth_required items too since the user just authenticated into PlanProvider!
        await syncNow({ includeAuthRequired: true });
        // Defer background reference cache warm-up so it doesn't compete with initial screen fetches
        window.setTimeout(() => {
          if (!cancelled) {
            void refreshReferenceCacheFromNetwork(false);
          }
        }, 2500);
      }
    };
    void init();
    return () => {
      cancelled = true;
    };
  }, [user.id, plan.id, plan.name]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep plan reference cache fresh after online mutations (debounced so screen
  // refetches calling saveFreshPlanCache/patchFreshPlanCache don't race with this)
  useEffect(() => {
    if (dataVersion === 0) return;
    const timer = window.setTimeout(() => {
      void refreshReferenceCacheFromNetwork(false);
    }, DATA_VERSION_CACHE_DEBOUNCE_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [dataVersion, refreshReferenceCacheFromNetwork]);

  // Sync notification badge preference once per user session when online
  useEffect(() => {
    if (typeof navigator !== "undefined" && !navigator.onLine) return;
    let cancelled = false;
    fetchNotificationConfig()
      .then((res) => {
        if (cancelled) return;
        if (typeof res.preferences?.badgeEnabled === "boolean") {
          setBadgeEnabled(res.preferences.badgeEnabled);
          setCachedBadgeEnabled(res.preferences.badgeEnabled);
        }
      })
      .catch(() => {
        // Ignore transient offline errors; cached localStorage value remains active
      });
    return () => {
      cancelled = true;
    };
  }, [user.id]);

  // Tier 1: Sync PWA Home Screen icon badge to unreviewed transactions + offline outbox count
  useEffect(() => {
    if (!badgeEnabled) {
      void clearAppBadge();
      return;
    }
    const attentionTotal = accounts.reduce(
      (sum, a) => sum + (a.closed ? 0 : (a.attentionCount ?? 0)),
      0,
    );
    const totalBadge = attentionTotal + outboxItems.length;
    void updateAppBadge(totalBadge);
  }, [accounts, outboxItems.length, badgeEnabled]);

  // Keep cached accounts/flags updated immediately whenever PlanProvider updates them
  useEffect(() => {
    let cancelled = false;
    const patchMetadata = async () => {
      const existing = await getPlanReferenceCache(user.id, plan.id);
      if (!existing || cancelled) return;
      await savePlanReferenceCache({
        ...existing,
        plan: {
          id: plan.id,
          name: plan.name,
          currencyCode: plan.currencyCode,
          currencyPlacement: plan.currencyPlacement,
          numberFormat: plan.numberFormat,
          dateFormat: plan.dateFormat,
        },
        accounts,
        flagLabels,
      });
    };
    void patchMetadata();
    return () => {
      cancelled = true;
    };
  }, [user.id, plan, accounts, flagLabels]);

  // Listen for browser online/offline, foreground/focus, cross-tab & SW messages
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      void syncNow();
      void refreshReferenceCacheFromNetwork(false);
    };
    const handleOffline = () => {
      setIsOnline(false);
    };
    const handleVisibility = () => {
      if (document.visibilityState === "visible" && navigator.onLine) {
        setIsOnline(true);
        void syncNow({ silent: false });
      }
    };
    const handleFocus = () => {
      if (navigator.onLine) {
        setIsOnline(true);
        void syncNow({ silent: false });
      }
    };

    const handleSwMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string } | null;
      if (data?.type === "ENVELO_TRIGGER_SYNC") {
        void syncNow();
      } else if (data?.type === "ENVELO_SYNC_COMPLETE") {
        void reloadOutbox();
        void refreshAccounts().catch(() => {});
        bumpDataVersion();
      }
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("focus", handleFocus);
    const unsubBroadcast = subscribeOfflineStateChanged(() => {
      void reloadOutbox();
    });

    const swContainer =
      typeof navigator !== "undefined" ? navigator.serviceWorker : undefined;
    swContainer?.addEventListener("message", handleSwMessage);

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("focus", handleFocus);
      unsubBroadcast();
      swContainer?.removeEventListener("message", handleSwMessage);
    };
  }, [
    syncNow,
    reloadOutbox,
    refreshAccounts,
    bumpDataVersion,
    refreshReferenceCacheFromNetwork,
  ]);

  const queueQuickAddTransaction = useCallback(
    async ({ clientMutationId, payload, display }: QueueQuickAddInput) => {
      const now = new Date().toISOString();
      const item: OfflineOutboxItem = {
        clientMutationId,
        userId: user.id,
        planId: planRef.current.id,
        planName: planRef.current.name,
        payload,
        display,
        status: "pending",
        conflictCode: null,
        errorMessage: null,
        attempts: 0,
        createdAt: now,
        updatedAt: now,
      };
      await enqueueOutboxTransaction(item);
      await reloadOutbox();
      void requestBackgroundSync();
      return clientMutationId;
    },
    [user.id, reloadOutbox],
  );

  const resolveAndRetryOutboxItem = useCallback(
    async (
      clientMutationId: string,
      nextPayload: OutboxTransactionPayload,
      nextDisplay: OfflineOutboxDisplay,
    ) => {
      await updateOutboxItem(clientMutationId, {
        payload: nextPayload,
        display: nextDisplay,
        status: "pending",
        conflictCode: null,
        errorMessage: null,
      });
      await reloadOutbox();
      if (typeof navigator === "undefined" || navigator.onLine) {
        await syncNow({ includeAuthRequired: true });
      }
    },
    [reloadOutbox, syncNow],
  );

  const discardOutboxItem = useCallback(
    async (clientMutationId: string) => {
      await removeOutboxItem(clientMutationId);
      await reloadOutbox();
    },
    [reloadOutbox],
  );

  const getCachedPlanData = useCallback(
    () => getPlanReferenceCache(user.id, planRef.current.id),
    [user.id],
  );

  const openOutboxModal = useCallback(() => setOutboxModalOpen(true), []);
  const closeOutboxModal = useCallback(() => setOutboxModalOpen(false), []);

  const { pendingCount, conflictCount, authRequiredCount } = useMemo(() => {
    let pending = 0;
    let conflict = 0;
    let authRequired = 0;
    for (const i of outboxItems) {
      if (i.status === "pending" || i.status === "syncing") pending++;
      else if (i.status === "conflict") conflict++;
      else if (i.status === "auth_required") authRequired++;
    }
    return {
      pendingCount: pending,
      conflictCount: conflict,
      authRequiredCount: authRequired,
    };
  }, [outboxItems]);

  const contextValue = useMemo<OfflineSyncContextValue>(
    () => ({
      isOnline,
      isSyncing,
      outboxItems,
      pendingCount,
      conflictCount,
      authRequiredCount,
      lastCachedAt,
      openOutboxModal,
      closeOutboxModal,
      queueQuickAddTransaction,
      syncNow,
      resolveAndRetryOutboxItem,
      discardOutboxItem,
      getCachedPlanData,
      saveFreshPlanCache,
      patchFreshPlanCache,
    }),
    [
      isOnline,
      isSyncing,
      outboxItems,
      pendingCount,
      conflictCount,
      authRequiredCount,
      lastCachedAt,
      openOutboxModal,
      closeOutboxModal,
      queueQuickAddTransaction,
      syncNow,
      resolveAndRetryOutboxItem,
      discardOutboxItem,
      getCachedPlanData,
      saveFreshPlanCache,
      patchFreshPlanCache,
    ],
  );

  return (
    <OfflineSyncContext.Provider value={contextValue}>
      {children}
      {outboxModalOpen && (
        <OfflineOutboxModal
          open={outboxModalOpen}
          onOpenChange={setOutboxModalOpen}
          plan={plan}
          accounts={accounts}
        />
      )}
    </OfflineSyncContext.Provider>
  );
}
