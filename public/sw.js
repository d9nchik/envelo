// PWA Service Worker for Envelo installability, static asset caching, offline Quick Add fallback, Android Background Sync & Web Push
const CACHE_NAME = "envelo-shell-v5";
const OFFLINE_URL = "/offline.html";
const PRECACHE_ASSETS = [
  OFFLINE_URL,
  "/icon.svg",
  "/icon-192.png",
  "/icon-512.png",
  "/apple-touch-icon.png",
  "/manifest.webmanifest",
];

const OFFLINE_DB_NAME = "envelo-offline";
const OFFLINE_DB_VERSION = 1;
const STORE_OUTBOX = "outbox";
const OFFLINE_SYNC_TAG = "envelo-tx-outbox";
const OFFLINE_SYNC_LOCK = "envelo-offline-sync";
const OFFLINE_BROADCAST_CHANNEL = "envelo-offline";

const KNOWN_CONFLICT_CODES = new Set([
  "ACCOUNT_NOT_FOUND",
  "ACCOUNT_CLOSED",
  "DESTINATION_ACCOUNT_NOT_FOUND",
  "DESTINATION_ACCOUNT_CLOSED",
  "CATEGORY_NOT_FOUND",
  "FORBIDDEN",
  "VALIDATION_ERROR",
]);

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_ASSETS))
      .catch(() => {}),
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)),
      ),
    ),
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);

  // Never cache authenticated API calls
  if (url.pathname.startsWith("/api/")) {
    return;
  }

  // For document navigations, always go to network first (fresh balances),
  // falling back to /offline.html (self-contained Offline Quick Add) if unreachable.
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(async () => {
        const cachedOffline = await caches.match(OFFLINE_URL);
        return (
          cachedOffline ||
          new Response("You are offline.", {
            status: 503,
            headers: { "Content-Type": "text/plain" },
          })
        );
      }),
    );
    return;
  }

  // Never cache dynamic plan HTML/RSC payloads
  if (url.pathname.startsWith("/plans")) {
    return;
  }

  if (
    url.pathname.startsWith("/_next/static/") ||
    PRECACHE_ASSETS.includes(url.pathname)
  ) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(CACHE_NAME).then((c) => c.put(request, copy));
            }
            return res;
          }),
      ),
    );
  }
});

// Progressive enhancement: Background Sync (Android/Chrome) for queued offline expenses.
// iOS Safari & open tabs are driven directly by the typed client sync engine in src/lib/offline/sync.ts.
self.addEventListener("sync", (event) => {
  if (event.tag !== OFFLINE_SYNC_TAG) return;
  event.waitUntil(handleBackgroundSync());
});

function openOfflineDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(OFFLINE_DB_NAME, OFFLINE_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("meta")) {
        db.createObjectStore("meta", { keyPath: "key" });
      }
      if (!db.objectStoreNames.contains("planCache")) {
        db.createObjectStore("planCache", { keyPath: ["userId", "planId"] });
      }
      if (!db.objectStoreNames.contains(STORE_OUTBOX)) {
        const ob = db.createObjectStore(STORE_OUTBOX, {
          keyPath: "clientMutationId",
        });
        ob.createIndex("by_user_plan", ["userId", "planId"], { unique: false });
        ob.createIndex("by_status", "status", { unique: false });
        ob.createIndex("by_created_at", "createdAt", { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function getAllOutboxItems(db) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_OUTBOX, "readonly");
    const req = tx.objectStore(STORE_OUTBOX).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

function putOutboxItem(db, item) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_OUTBOX, "readwrite");
    tx.objectStore(STORE_OUTBOX).put(item);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

function deleteOutboxItem(db, key) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_OUTBOX, "readwrite");
    tx.objectStore(STORE_OUTBOX).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function runWithSyncLock(fn) {
  if (
    typeof navigator !== "undefined" &&
    navigator.locks &&
    typeof navigator.locks.request === "function"
  ) {
    await navigator.locks.request(
      OFFLINE_SYNC_LOCK,
      { ifAvailable: true },
      async (lock) => {
        if (!lock) return;
        await fn();
      },
    );
    return;
  }
  await fn();
}

async function handleBackgroundSync() {
  // Prefer letting an open Envelo plan tab perform the sync so React UI refreshes cleanly
  const openClients = await self.clients.matchAll({
    type: "window",
    includeUncontrolled: true,
  });
  const planClients = openClients.filter((c) => {
    try {
      return new URL(c.url).pathname.startsWith("/plans/");
    } catch {
      return false;
    }
  });
  if (planClients.length > 0) {
    for (const client of planClients) {
      client.postMessage({ type: "ENVELO_TRIGGER_SYNC" });
    }
    return;
  }

  let syncedAny = false;
  let shouldRetryLater = false;

  await runWithSyncLock(async () => {
    const db = await openOfflineDb();
    const all = await getAllOutboxItems(db);
    const pending = all
      .filter((item) => item.status === "pending" || item.status === "syncing")
      .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));

    for (const item of pending) {
      let res;
      try {
        res = await fetch(`/api/plans/${item.planId}/transactions`, {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            accountId: item.payload.accountId,
            date: item.payload.date,
            payeeId: item.payload.payeeId,
            payeeName: item.payload.payeeName,
            expectedTransferAccountId:
              item.payload.expectedTransferAccountId || null,
            categoryId: item.payload.categoryId,
            memo: item.payload.memo,
            amountMilliunits: item.payload.amountMilliunits,
            cleared: item.payload.cleared,
            flagColor: item.payload.flagColor,
            clientMutationId: item.clientMutationId,
            rejectClosedAccount: true,
          }),
        });
      } catch {
        shouldRetryLater = true;
        break;
      }

      if (res.ok) {
        await deleteOutboxItem(db, item.clientMutationId);
        syncedAny = true;
        continue;
      }

      const body = await res.json().catch(() => ({}));
      const nowIso = new Date().toISOString();

      if (res.status === 401) {
        await putOutboxItem(db, {
          ...item,
          status: "auth_required",
          conflictCode: null,
          errorMessage:
            body.error ||
            "Your session expired. Sign in to sync queued transactions.",
          attempts: (item.attempts || 0) + 1,
          updatedAt: nowIso,
        });
        break;
      }

      if (
        res.status === 400 ||
        res.status === 403 ||
        res.status === 404 ||
        res.status === 409 ||
        res.status === 422
      ) {
        const conflictCode =
          res.status === 403
            ? "FORBIDDEN"
            : body.code && KNOWN_CONFLICT_CODES.has(body.code)
              ? body.code
              : res.status === 404
                ? "ACCOUNT_NOT_FOUND"
                : "VALIDATION_ERROR";
        await putOutboxItem(db, {
          ...item,
          status: "conflict",
          conflictCode,
          errorMessage: body.error || `Sync conflict (${res.status})`,
          attempts: (item.attempts || 0) + 1,
          updatedAt: nowIso,
        });
        continue;
      }

      // Retryable 5xx error
      await putOutboxItem(db, {
        ...item,
        status: "pending",
        errorMessage: body.error || `Temporary server error (${res.status})`,
        attempts: (item.attempts || 0) + 1,
        updatedAt: nowIso,
      });
      shouldRetryLater = true;
      break;
    }
  });

  if (syncedAny) {
    if (typeof BroadcastChannel !== "undefined") {
      try {
        const ch = new BroadcastChannel(OFFLINE_BROADCAST_CHANNEL);
        ch.postMessage({ type: "changed", ts: Date.now() });
        ch.close();
      } catch {
        // Ignore BroadcastChannel errors
      }
    }
    const clientsNow = await self.clients.matchAll({
      type: "window",
      includeUncontrolled: true,
    });
    for (const client of clientsNow) {
      client.postMessage({ type: "ENVELO_SYNC_COMPLETE" });
    }
  }

  if (shouldRetryLater) {
    throw new Error("Offline outbox sync retry requested");
  }
}

// Web Push notifications (Tier 2) + background PWA Home Screen badge sync (Tier 1)
self.addEventListener("push", (event) => {
  let payload = {
    title: "New Transaction",
    body: "You have transactions to approve or categorize",
    url: "/plans",
    tag: "envelo-notification",
    renotify: true,
    badgeCount: undefined,
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      if (parsed && typeof parsed === "object") {
        payload = { ...payload, ...parsed };
      }
    } catch {
      const text = event.data.text();
      if (text) payload.body = text;
    }
  }

  const tasks = [
    self.registration.showNotification(payload.title || "Envelo", {
      body: payload.body || "",
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      tag: payload.tag || "envelo-notification",
      renotify: Boolean(payload.renotify),
      data: { url: payload.url || "/plans" },
    }),
  ];

  if (typeof payload.badgeCount === "number" && self.navigator) {
    if (
      payload.badgeCount > 0 &&
      typeof self.navigator.setAppBadge === "function"
    ) {
      tasks.push(
        self.navigator
          .setAppBadge(Math.min(999, Math.floor(payload.badgeCount)))
          .catch(() => {}),
      );
    } else if (
      payload.badgeCount <= 0 &&
      typeof self.navigator.clearAppBadge === "function"
    ) {
      tasks.push(self.navigator.clearAppBadge().catch(() => {}));
    }
  }

  event.waitUntil(Promise.all(tasks));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetPath =
    (event.notification.data && event.notification.data.url) || "/plans";
  const targetUrl = new URL(targetPath, self.location.origin).href;

  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((windowClients) => {
        for (const client of windowClients) {
          try {
            const clientOrigin = new URL(client.url).origin;
            if (clientOrigin === self.location.origin && "focus" in client) {
              if ("navigate" in client && client.url !== targetUrl) {
                return client.navigate(targetUrl).then((c) => (c || client).focus());
              }
              return client.focus();
            }
          } catch {
            // Continue searching clients
          }
        }
        return self.clients.openWindow(targetUrl);
      }),
  );
});
