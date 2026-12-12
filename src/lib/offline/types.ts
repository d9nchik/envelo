import type {
  CategoryOptionDTO,
  FlagColor,
  PayeeOptionDTO,
  PlanDTO,
  SidebarAccountDTO,
} from "@/lib/types";

export const OFFLINE_DB_NAME = "envelo-offline";
export const OFFLINE_DB_VERSION = 1;

export const STORE_META = "meta";
export const STORE_PLAN_CACHE = "planCache";
export const STORE_OUTBOX = "outbox";

export const OFFLINE_SYNC_TAG = "envelo-tx-outbox";
export const OFFLINE_SYNC_LOCK = "envelo-offline-sync";
export const OFFLINE_BROADCAST_CHANNEL = "envelo-offline";

export interface OfflineActiveContext {
  key: "activeContext";
  userId: string;
  planId: string;
  planName: string;
  updatedAt: string;
}

export type OfflineCachedPlanInfo = Pick<
  PlanDTO,
  | "id"
  | "name"
  | "currencyCode"
  | "currencyPlacement"
  | "numberFormat"
  | "dateFormat"
>;

export interface OfflinePlanCacheRecord {
  userId: string;
  planId: string;
  plan: OfflineCachedPlanInfo;
  accounts: SidebarAccountDTO[];
  categories: CategoryOptionDTO[];
  payees: PayeeOptionDTO[];
  flagLabels: Record<FlagColor, string>;
  cachedAt: string;
}

export type OutboxStatus =
  | "pending"
  | "syncing"
  | "conflict"
  | "auth_required";

export type OutboxConflictCode =
  | "ACCOUNT_NOT_FOUND"
  | "ACCOUNT_CLOSED"
  | "DESTINATION_ACCOUNT_NOT_FOUND"
  | "DESTINATION_ACCOUNT_CLOSED"
  | "CATEGORY_NOT_FOUND"
  | "FORBIDDEN"
  | "VALIDATION_ERROR";

export interface OutboxTransactionPayload {
  accountId: string;
  date: string; // YYYY-MM-DD
  payeeId: string | null;
  /**
   * Fallback payee name for non-transfer payees so deleted/merged payees
   * resolve by name instead of becoming blank. Always null for transfers.
   */
  payeeName: string | null;
  expectedTransferAccountId?: string | null;
  categoryId: string | null;
  memo: string;
  amountMilliunits: string; // signed BigInt string
  cleared: "uncleared" | "cleared";
  flagColor: FlagColor | null;
}

export interface OfflineOutboxDisplay {
  accountName: string;
  categoryLabel: string | null;
  payeeLabel: string | null;
}

export interface OfflineOutboxItem {
  clientMutationId: string;
  userId: string;
  planId: string;
  planName: string;
  payload: OutboxTransactionPayload;
  display: OfflineOutboxDisplay;
  status: OutboxStatus;
  conflictCode: OutboxConflictCode | null;
  errorMessage: string | null;
  attempts: number;
  createdAt: string;
  updatedAt: string;
}

export function formatRelativeCacheAge(
  isoTimestamp: string | null | undefined,
  nowMs = Date.now(),
): string {
  if (!isoTimestamp) return "recently";
  const ts = Date.parse(isoTimestamp);
  if (Number.isNaN(ts)) return "recently";
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 45) return "just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay}d ago`;
}
