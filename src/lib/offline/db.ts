import {
  OFFLINE_BROADCAST_CHANNEL,
  OFFLINE_DB_NAME,
  OFFLINE_DB_VERSION,
  STORE_META,
  STORE_OUTBOX,
  STORE_PLAN_CACHE,
  type OfflineActiveContext,
  type OfflineOutboxItem,
  type OfflinePlanCacheRecord,
} from "./types";

const CUSTOM_EVENT_NAME = "envelo:offline-changed";

let dbPromise: Promise<IDBDatabase> | null = null;

export function isIndexedDbAvailable(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.indexedDB !== "undefined" &&
    window.indexedDB !== null
  );
}

export function notifyOfflineStateChanged(): void {
  if (typeof window === "undefined") return;
  try {
    window.dispatchEvent(new CustomEvent(CUSTOM_EVENT_NAME));
  } catch {
    // Ignore event dispatch errors
  }
  if (typeof BroadcastChannel !== "undefined") {
    try {
      const ch = new BroadcastChannel(OFFLINE_BROADCAST_CHANNEL);
      ch.postMessage({ type: "changed", ts: Date.now() });
      ch.close();
    } catch {
      // Ignore BroadcastChannel errors
    }
  }
}

export function subscribeOfflineStateChanged(listener: () => void): () => void {
  if (typeof window === "undefined") return () => {};

  const onWindowEvent = () => listener();
  window.addEventListener(CUSTOM_EVENT_NAME, onWindowEvent);

  let ch: BroadcastChannel | null = null;
  if (typeof BroadcastChannel !== "undefined") {
    try {
      ch = new BroadcastChannel(OFFLINE_BROADCAST_CHANNEL);
      ch.onmessage = () => listener();
    } catch {
      ch = null;
    }
  }

  return () => {
    window.removeEventListener(CUSTOM_EVENT_NAME, onWindowEvent);
    if (ch) {
      try {
        ch.close();
      } catch {
        // Ignore close errors
      }
    }
  };
}

function requestToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB request failed"));
  });
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("IndexedDB transaction failed"));
    tx.onabort = () => reject(tx.error ?? new Error("IndexedDB transaction aborted"));
  });
}

export function openOfflineDb(): Promise<IDBDatabase> {
  if (!isIndexedDbAvailable()) {
    return Promise.reject(new Error("IndexedDB is unavailable"));
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const req = window.indexedDB.open(OFFLINE_DB_NAME, OFFLINE_DB_VERSION);

    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: "key" });
      }
      if (!db.objectStoreNames.contains(STORE_PLAN_CACHE)) {
        db.createObjectStore(STORE_PLAN_CACHE, {
          keyPath: ["userId", "planId"],
        });
      }
      if (!db.objectStoreNames.contains(STORE_OUTBOX)) {
        const outbox = db.createObjectStore(STORE_OUTBOX, {
          keyPath: "clientMutationId",
        });
        outbox.createIndex("by_user_plan", ["userId", "planId"], {
          unique: false,
        });
        outbox.createIndex("by_status", "status", { unique: false });
        outbox.createIndex("by_created_at", "createdAt", { unique: false });
      }
    };

    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };

    req.onerror = () => {
      dbPromise = null;
      reject(req.error ?? new Error("Failed to open IndexedDB"));
    };
  });

  return dbPromise;
}

export async function getActiveOfflineContext(): Promise<OfflineActiveContext | null> {
  if (!isIndexedDbAvailable()) return null;
  try {
    const db = await openOfflineDb();
    const tx = db.transaction(STORE_META, "readonly");
    const store = tx.objectStore(STORE_META);
    const result = await requestToPromise(
      store.get("activeContext") as IDBRequest<OfflineActiveContext | undefined>,
    );
    return result ?? null;
  } catch {
    return null;
  }
}

export async function setActiveOfflineContext(
  ctx: Omit<OfflineActiveContext, "key" | "updatedAt">,
): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  try {
    const db = await openOfflineDb();
    const tx = db.transaction(STORE_META, "readwrite");
    const record: OfflineActiveContext = {
      key: "activeContext",
      userId: ctx.userId,
      planId: ctx.planId,
      planName: ctx.planName,
      updatedAt: new Date().toISOString(),
    };
    tx.objectStore(STORE_META).put(record);
    await transactionDone(tx);
  } catch {
    // Best-effort offline cache
  }
}

export async function savePlanReferenceCache(
  record: OfflinePlanCacheRecord,
): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  try {
    const db = await openOfflineDb();
    const tx = db.transaction(STORE_PLAN_CACHE, "readwrite");
    tx.objectStore(STORE_PLAN_CACHE).put(record);
    await transactionDone(tx);
  } catch {
    // Best-effort offline cache
  }
}

export async function getPlanReferenceCache(
  userId: string,
  planId: string,
): Promise<OfflinePlanCacheRecord | null> {
  if (!isIndexedDbAvailable()) return null;
  try {
    const db = await openOfflineDb();
    const tx = db.transaction(STORE_PLAN_CACHE, "readonly");
    const result = await requestToPromise(
      tx.objectStore(STORE_PLAN_CACHE).get([userId, planId]) as IDBRequest<
        OfflinePlanCacheRecord | undefined
      >,
    );
    return result ?? null;
  } catch {
    return null;
  }
}

export async function enqueueOutboxTransaction(
  item: OfflineOutboxItem,
): Promise<void> {
  if (!isIndexedDbAvailable()) {
    throw new Error("Offline storage is unavailable in this browser context");
  }
  const db = await openOfflineDb();
  const tx = db.transaction(STORE_OUTBOX, "readwrite");
  tx.objectStore(STORE_OUTBOX).put(item);
  await transactionDone(tx);
  notifyOfflineStateChanged();
}

export async function listOutboxItems(
  userId: string,
  planId?: string,
): Promise<OfflineOutboxItem[]> {
  if (!isIndexedDbAvailable()) return [];
  try {
    const db = await openOfflineDb();
    const tx = db.transaction(STORE_OUTBOX, "readonly");
    const store = tx.objectStore(STORE_OUTBOX);
    const all = await requestToPromise(
      store.getAll() as IDBRequest<OfflineOutboxItem[]>,
    );
    return all
      .filter(
        (item) =>
          item.userId === userId && (planId ? item.planId === planId : true),
      )
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  } catch {
    return [];
  }
}

export async function getOutboxItem(
  clientMutationId: string,
): Promise<OfflineOutboxItem | null> {
  if (!isIndexedDbAvailable()) return null;
  try {
    const db = await openOfflineDb();
    const tx = db.transaction(STORE_OUTBOX, "readonly");
    const result = await requestToPromise(
      tx.objectStore(STORE_OUTBOX).get(clientMutationId) as IDBRequest<
        OfflineOutboxItem | undefined
      >,
    );
    return result ?? null;
  } catch {
    return null;
  }
}

export async function updateOutboxItem(
  clientMutationId: string,
  patch: Partial<OfflineOutboxItem>,
): Promise<OfflineOutboxItem | null> {
  if (!isIndexedDbAvailable()) return null;
  const db = await openOfflineDb();
  const tx = db.transaction(STORE_OUTBOX, "readwrite");
  const store = tx.objectStore(STORE_OUTBOX);
  const existing = await requestToPromise(
    store.get(clientMutationId) as IDBRequest<OfflineOutboxItem | undefined>,
  );
  if (!existing) return null;
  const updated: OfflineOutboxItem = {
    ...existing,
    ...patch,
    clientMutationId: existing.clientMutationId,
    updatedAt: new Date().toISOString(),
  };
  store.put(updated);
  await transactionDone(tx);
  notifyOfflineStateChanged();
  return updated;
}

export async function removeOutboxItem(
  clientMutationId: string,
): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  const db = await openOfflineDb();
  const tx = db.transaction(STORE_OUTBOX, "readwrite");
  tx.objectStore(STORE_OUTBOX).delete(clientMutationId);
  await transactionDone(tx);
  notifyOfflineStateChanged();
}

export async function clearAllOfflineData(): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  try {
    const db = await openOfflineDb();
    const tx = db.transaction(
      [STORE_META, STORE_PLAN_CACHE, STORE_OUTBOX],
      "readwrite",
    );
    tx.objectStore(STORE_META).clear();
    tx.objectStore(STORE_PLAN_CACHE).clear();
    tx.objectStore(STORE_OUTBOX).clear();
    await transactionDone(tx);
    notifyOfflineStateChanged();
  } catch {
    // Ignore cleanup errors
  }
}

/**
 * Ensures cached offline data belongs strictly to `userId`.
 * If another user previously logged in on this browser without logging out,
 * purge their offline cache and outbox immediately.
 */
export async function ensureOfflineUser(userId: string): Promise<boolean> {
  if (!isIndexedDbAvailable()) return false;
  try {
    const active = await getActiveOfflineContext();
    if (active && active.userId !== userId) {
      await clearAllOfflineData();
      return true;
    }

    // Also inspect outbox in case activeContext was cleared independently
    const db = await openOfflineDb();
    const tx = db.transaction(STORE_OUTBOX, "readonly");
    const all = await requestToPromise(
      tx.objectStore(STORE_OUTBOX).getAll() as IDBRequest<OfflineOutboxItem[]>,
    );
    if (all.some((item) => item.userId !== userId)) {
      await clearAllOfflineData();
      return true;
    }
    return false;
  } catch {
    return false;
  }
}
