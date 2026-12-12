import { ApiError } from "@/lib/client-api";
import {
  listOutboxItems,
  removeOutboxItem,
  updateOutboxItem,
} from "./db";
import {
  OFFLINE_SYNC_LOCK,
  OFFLINE_SYNC_TAG,
  type OfflineOutboxItem,
  type OutboxConflictCode,
} from "./types";

export interface SyncStorageAdapter {
  listItems: (userId: string, planId?: string) => Promise<OfflineOutboxItem[]>;
  updateItem: (
    clientMutationId: string,
    patch: Partial<OfflineOutboxItem>,
  ) => Promise<OfflineOutboxItem | null>;
  removeItem: (clientMutationId: string) => Promise<void>;
}

export interface SyncFetchResult {
  status: number;
  ok: boolean;
  body: {
    id?: string;
    deduplicated?: boolean;
    error?: string;
    code?: string;
  };
}

export type SyncFetcher = (
  url: string,
  init: RequestInit,
) => Promise<SyncFetchResult>;

export type SyncFailureClassification =
  | { kind: "auth_required"; message: string }
  | {
      kind: "conflict";
      conflictCode: OutboxConflictCode;
      message: string;
    }
  | { kind: "retryable"; message: string };

export interface FlushOutboxResult {
  skippedDueToLock: boolean;
  syncedCount: number;
  conflictCount: number;
  authRequired: boolean;
  remainingPendingCount: number;
  syncedPlanIds: string[];
}

const KNOWN_CONFLICT_CODES = new Set<OutboxConflictCode>([
  "ACCOUNT_NOT_FOUND",
  "ACCOUNT_CLOSED",
  "DESTINATION_ACCOUNT_NOT_FOUND",
  "DESTINATION_ACCOUNT_CLOSED",
  "CATEGORY_NOT_FOUND",
  "FORBIDDEN",
  "VALIDATION_ERROR",
]);

export function classifySyncFailure(
  status: number,
  code?: string,
  message?: string,
): SyncFailureClassification {
  if (status === 401) {
    return {
      kind: "auth_required",
      message: message || "Your session expired. Sign in to sync queued transactions.",
    };
  }

  if (status === 403) {
    return {
      kind: "conflict",
      conflictCode: "FORBIDDEN",
      message:
        message || "You no longer have permission to add transactions to this plan.",
    };
  }

  if (status === 400 || status === 404 || status === 409 || status === 422) {
    const normalizedCode: OutboxConflictCode =
      code && KNOWN_CONFLICT_CODES.has(code as OutboxConflictCode)
        ? (code as OutboxConflictCode)
        : status === 404
          ? "ACCOUNT_NOT_FOUND"
          : "VALIDATION_ERROR";
    return {
      kind: "conflict",
      conflictCode: normalizedCode,
      message: message || `Sync conflict (${status})`,
    };
  }

  return {
    kind: "retryable",
    message: message || `Temporary server error (${status})`,
  };
}

export function isNetworkError(err: unknown): boolean {
  if (err instanceof ApiError) return false;
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return true;
  }
  if (err instanceof TypeError) return true;
  if (
    err instanceof Error &&
    /network|failed to fetch|load failed|offline|networkerror/i.test(err.message)
  ) {
    return true;
  }
  return false;
}

const defaultStorage: SyncStorageAdapter = {
  listItems: listOutboxItems,
  updateItem: updateOutboxItem,
  removeItem: removeOutboxItem,
};

const defaultFetcher: SyncFetcher = async (url, init) => {
  const res = await fetch(url, init);
  const body = (await res.json().catch(() => ({}))) as SyncFetchResult["body"];
  return {
    status: res.status,
    ok: res.ok,
    body,
  };
};

let inMemorySyncLocked = false;

async function withSyncLock<T>(
  fn: () => Promise<T>,
): Promise<{ acquired: true; value: T } | { acquired: false }> {
  if (
    typeof navigator !== "undefined" &&
    navigator.locks &&
    typeof navigator.locks.request === "function"
  ) {
    let acquired = false;
    let value!: T;
    await navigator.locks.request(
      OFFLINE_SYNC_LOCK,
      { ifAvailable: true },
      async (lock) => {
        if (!lock) return;
        acquired = true;
        value = await fn();
      },
    );
    return acquired ? { acquired: true, value } : { acquired: false };
  }

  if (inMemorySyncLocked) {
    return { acquired: false };
  }
  inMemorySyncLocked = true;
  try {
    const value = await fn();
    return { acquired: true, value };
  } finally {
    inMemorySyncLocked = false;
  }
}

export async function flushOfflineOutbox({
  userId,
  planId,
  includeAuthRequired = false,
  storage = defaultStorage,
  fetcher = defaultFetcher,
}: {
  userId: string;
  planId?: string;
  includeAuthRequired?: boolean;
  storage?: SyncStorageAdapter;
  fetcher?: SyncFetcher;
}): Promise<FlushOutboxResult> {
  const locked = await withSyncLock(async () => {
    const items = await storage.listItems(userId, planId);
    const eligible = items.filter(
      (item) =>
        item.status === "pending" ||
        item.status === "syncing" ||
        (includeAuthRequired && item.status === "auth_required"),
    );

    let syncedCount = 0;
    let conflictCount = 0;
    let authRequired = false;
    const syncedPlanIdSet = new Set<string>();

    for (const item of eligible) {
      await storage.updateItem(item.clientMutationId, {
        status: "syncing",
        errorMessage: null,
      });

      let result: SyncFetchResult;
      try {
        result = await fetcher(`/api/plans/${item.planId}/transactions`, {
          method: "POST",
          credentials: "same-origin",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            accountId: item.payload.accountId,
            date: item.payload.date,
            payeeId: item.payload.payeeId,
            payeeName: item.payload.payeeName,
            expectedTransferAccountId:
              item.payload.expectedTransferAccountId ?? null,
            categoryId: item.payload.categoryId,
            memo: item.payload.memo,
            amountMilliunits: item.payload.amountMilliunits,
            cleared: item.payload.cleared,
            flagColor: item.payload.flagColor,
            clientMutationId: item.clientMutationId,
            rejectClosedAccount: true,
          }),
        });
      } catch (err) {
        // Network error / offline again — leave as pending and stop this pass
        await storage.updateItem(item.clientMutationId, {
          status: "pending",
          attempts: item.attempts + 1,
          errorMessage:
            err instanceof Error ? err.message : "Network unavailable",
        });
        break;
      }

      if (result.ok) {
        await storage.removeItem(item.clientMutationId);
        syncedCount += 1;
        syncedPlanIdSet.add(item.planId);
        continue;
      }

      const classification = classifySyncFailure(
        result.status,
        result.body.code,
        result.body.error,
      );

      if (classification.kind === "auth_required") {
        authRequired = true;
        await storage.updateItem(item.clientMutationId, {
          status: "auth_required",
          conflictCode: null,
          errorMessage: classification.message,
          attempts: item.attempts + 1,
        });
        // Pause remaining pending items until the user signs in again
        break;
      }

      if (classification.kind === "conflict") {
        conflictCount += 1;
        await storage.updateItem(item.clientMutationId, {
          status: "conflict",
          conflictCode: classification.conflictCode,
          errorMessage: classification.message,
          attempts: item.attempts + 1,
        });
        // Continue syncing other valid items in the queue
        continue;
      }

      // Retryable 5xx error — reset to pending and stop this pass
      await storage.updateItem(item.clientMutationId, {
        status: "pending",
        attempts: item.attempts + 1,
        errorMessage: classification.message,
      });
      break;
    }

    const afterItems = await storage.listItems(userId, planId);
    const remainingPendingCount = afterItems.filter(
      (i) => i.status === "pending" || i.status === "syncing",
    ).length;

    return {
      skippedDueToLock: false,
      syncedCount,
      conflictCount,
      authRequired,
      remainingPendingCount,
      syncedPlanIds: Array.from(syncedPlanIdSet),
    };
  });

  if (!locked.acquired) {
    return {
      skippedDueToLock: true,
      syncedCount: 0,
      conflictCount: 0,
      authRequired: false,
      remainingPendingCount: 0,
      syncedPlanIds: [],
    };
  }

  return locked.value;
}

export async function requestBackgroundSync(): Promise<void> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
    return;
  }
  try {
    const reg = await navigator.serviceWorker.ready;
    const syncManager = (
      reg as ServiceWorkerRegistration & {
        sync?: { register: (tag: string) => Promise<void> };
      }
    ).sync;
    if (syncManager && typeof syncManager.register === "function") {
      await syncManager.register(OFFLINE_SYNC_TAG);
    }
  } catch {
    // Expected on iOS Safari or restricted contexts; client sync handles reconnect
  }
}
