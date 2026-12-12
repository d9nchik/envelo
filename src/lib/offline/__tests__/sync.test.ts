import { describe, expect, it } from "vitest";
import {
  classifySyncFailure,
  flushOfflineOutbox,
  type SyncFetchResult,
  type SyncStorageAdapter,
} from "@/lib/offline/sync";
import {
  formatRelativeCacheAge,
  type OfflineOutboxItem,
} from "@/lib/offline/types";

function makeItem(
  overrides: Partial<OfflineOutboxItem> & { clientMutationId: string },
): OfflineOutboxItem {
  const now = overrides.createdAt ?? "2026-12-12T10:00:00.000Z";
  return {
    userId: "user-1",
    planId: "plan-1",
    planName: "Household",
    payload: {
      accountId: "acc-1",
      date: "2026-12-12",
      payeeId: "payee-1",
      payeeName: "Coffee Shop",
      expectedTransferAccountId: null,
      categoryId: "cat-1",
      memo: "Latte",
      amountMilliunits: "-5500",
      cleared: "cleared",
      flagColor: null,
    },
    display: {
      accountName: "Checking",
      categoryLabel: "Dining Out",
      payeeLabel: "Coffee Shop",
    },
    status: "pending",
    conflictCode: null,
    errorMessage: null,
    attempts: 0,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function createMemoryStorage(initial: OfflineOutboxItem[]): {
  adapter: SyncStorageAdapter;
  items: Map<string, OfflineOutboxItem>;
} {
  const items = new Map(initial.map((i) => [i.clientMutationId, { ...i }]));
  const adapter: SyncStorageAdapter = {
    async listItems(userId, planId) {
      return Array.from(items.values())
        .filter(
          (i) => i.userId === userId && (planId ? i.planId === planId : true),
        )
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    },
    async updateItem(id, patch) {
      const existing = items.get(id);
      if (!existing) return null;
      const updated = { ...existing, ...patch, clientMutationId: id };
      items.set(id, updated);
      return updated;
    },
    async removeItem(id) {
      items.delete(id);
    },
  };
  return { adapter, items };
}

describe("Offline sync engine", () => {
  it("classifies HTTP status codes and server error codes accurately", () => {
    expect(classifySyncFailure(401, "UNAUTHORIZED", "Auth required")).toEqual({
      kind: "auth_required",
      message: "Auth required",
    });

    expect(classifySyncFailure(403, "FORBIDDEN", "Viewer only")).toEqual({
      kind: "conflict",
      conflictCode: "FORBIDDEN",
      message: "Viewer only",
    });

    expect(
      classifySyncFailure(409, "CATEGORY_NOT_FOUND", "Category deleted"),
    ).toEqual({
      kind: "conflict",
      conflictCode: "CATEGORY_NOT_FOUND",
      message: "Category deleted",
    });

    expect(
      classifySyncFailure(409, "ACCOUNT_CLOSED", "Account was closed"),
    ).toEqual({
      kind: "conflict",
      conflictCode: "ACCOUNT_CLOSED",
      message: "Account was closed",
    });

    expect(classifySyncFailure(404, undefined, "Account not found")).toEqual({
      kind: "conflict",
      conflictCode: "ACCOUNT_NOT_FOUND",
      message: "Account not found",
    });

    expect(classifySyncFailure(503, undefined, "Service Unavailable")).toEqual({
      kind: "retryable",
      message: "Service Unavailable",
    });
  });

  it("formats relative cache age cleanly", () => {
    const base = Date.parse("2026-12-12T12:00:00.000Z");
    expect(formatRelativeCacheAge("2026-12-12T11:59:40.000Z", base)).toBe(
      "just now",
    );
    expect(formatRelativeCacheAge("2026-12-12T11:55:00.000Z", base)).toBe(
      "5m ago",
    );
    expect(formatRelativeCacheAge("2026-12-12T09:00:00.000Z", base)).toBe(
      "3h ago",
    );
    expect(formatRelativeCacheAge("2026-12-10T12:00:00.000Z", base)).toBe(
      "2d ago",
    );
  });

  it("drains multiple pending items in FIFO order with idempotency keys", async () => {
    const first = makeItem({
      clientMutationId: "11111111-1111-4111-8111-111111111111",
      createdAt: "2026-12-12T10:00:00.000Z",
    });
    const second = makeItem({
      clientMutationId: "22222222-2222-4222-8222-222222222222",
      createdAt: "2026-12-12T10:05:00.000Z",
    });
    const { adapter, items } = createMemoryStorage([second, first]);
    const sentIds: string[] = [];

    const res = await flushOfflineOutbox({
      userId: "user-1",
      storage: adapter,
      fetcher: async (url, init) => {
        expect(url).toBe("/api/plans/plan-1/transactions");
        const parsed = JSON.parse(String(init.body)) as {
          clientMutationId: string;
          rejectClosedAccount: boolean;
        };
        expect(parsed.rejectClosedAccount).toBe(true);
        sentIds.push(parsed.clientMutationId);
        return { status: 201, ok: true, body: { id: `tx-${sentIds.length}` } };
      },
    });

    expect(sentIds).toEqual([
      "11111111-1111-4111-8111-111111111111",
      "22222222-2222-4222-8222-222222222222",
    ]);
    expect(res.syncedCount).toBe(2);
    expect(res.conflictCount).toBe(0);
    expect(res.remainingPendingCount).toBe(0);
    expect(items.size).toBe(0);
  });

  it("pauses on network error without losing remaining pending items", async () => {
    const first = makeItem({
      clientMutationId: "11111111-1111-4111-8111-111111111111",
      createdAt: "2026-12-12T10:00:00.000Z",
    });
    const second = makeItem({
      clientMutationId: "22222222-2222-4222-8222-222222222222",
      createdAt: "2026-12-12T10:05:00.000Z",
    });
    const third = makeItem({
      clientMutationId: "33333333-3333-4333-8333-333333333333",
      createdAt: "2026-12-12T10:10:00.000Z",
    });
    const { adapter, items } = createMemoryStorage([first, second, third]);
    let call = 0;

    const res = await flushOfflineOutbox({
      userId: "user-1",
      storage: adapter,
      fetcher: async () => {
        call += 1;
        if (call === 1) {
          return { status: 201, ok: true, body: { id: "tx-1" } };
        }
        throw new TypeError("Failed to fetch");
      },
    });

    expect(res.syncedCount).toBe(1);
    expect(res.remainingPendingCount).toBe(2);
    expect(items.has(first.clientMutationId)).toBe(false);
    expect(items.get(second.clientMutationId)?.status).toBe("pending");
    expect(items.get(second.clientMutationId)?.attempts).toBe(1);
    expect(items.get(third.clientMutationId)?.attempts).toBe(0);
  });

  it("marks conflicted items and continues syncing subsequent valid items", async () => {
    const broken = makeItem({
      clientMutationId: "11111111-1111-4111-8111-111111111111",
      createdAt: "2026-12-12T10:00:00.000Z",
    });
    const valid = makeItem({
      clientMutationId: "22222222-2222-4222-8222-222222222222",
      createdAt: "2026-12-12T10:05:00.000Z",
    });
    const { adapter, items } = createMemoryStorage([broken, valid]);

    const res = await flushOfflineOutbox({
      userId: "user-1",
      storage: adapter,
      fetcher: async (_url, init): Promise<SyncFetchResult> => {
        const parsed = JSON.parse(String(init.body)) as {
          clientMutationId: string;
        };
        if (parsed.clientMutationId === broken.clientMutationId) {
          return {
            status: 409,
            ok: false,
            body: {
              code: "CATEGORY_NOT_FOUND",
              error: "Category no longer exists",
            },
          };
        }
        return { status: 201, ok: true, body: { id: "tx-valid" } };
      },
    });

    expect(res.syncedCount).toBe(1);
    expect(res.conflictCount).toBe(1);
    expect(res.remainingPendingCount).toBe(0);
    expect(items.has(valid.clientMutationId)).toBe(false);
    expect(items.get(broken.clientMutationId)?.status).toBe("conflict");
    expect(items.get(broken.clientMutationId)?.conflictCode).toBe(
      "CATEGORY_NOT_FOUND",
    );
  });

  it("pauses on 401 without dropping queued transactions and resumes once re-authenticated", async () => {
    const first = makeItem({
      clientMutationId: "11111111-1111-4111-8111-111111111111",
      createdAt: "2026-12-12T10:00:00.000Z",
    });
    const second = makeItem({
      clientMutationId: "22222222-2222-4222-8222-222222222222",
      createdAt: "2026-12-12T10:05:00.000Z",
    });
    const { adapter, items } = createMemoryStorage([first, second]);

    const authFailRes = await flushOfflineOutbox({
      userId: "user-1",
      storage: adapter,
      fetcher: async () => ({
        status: 401,
        ok: false,
        body: { code: "UNAUTHORIZED", error: "Authentication required" },
      }),
    });

    expect(authFailRes.authRequired).toBe(true);
    expect(authFailRes.syncedCount).toBe(0);
    expect(items.size).toBe(2);
    expect(items.get(first.clientMutationId)?.status).toBe("auth_required");
    expect(items.get(second.clientMutationId)?.status).toBe("pending");

    const resumedRes = await flushOfflineOutbox({
      userId: "user-1",
      includeAuthRequired: true,
      storage: adapter,
      fetcher: async () => ({
        status: 201,
        ok: true,
        body: { id: "tx-ok" },
      }),
    });

    expect(resumedRes.authRequired).toBe(false);
    expect(resumedRes.syncedCount).toBe(2);
    expect(items.size).toBe(0);
  });
});
