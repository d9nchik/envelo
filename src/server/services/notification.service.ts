import { and, desc, eq, inArray, lte, or } from "drizzle-orm";
import * as webpushModule from "web-push";

const webpush = (
  "default" in webpushModule && webpushModule.default
    ? webpushModule.default
    : webpushModule
) as typeof webpushModule;
import { db } from "@/db";
import {
  appConfig,
  notificationPreferences,
  planMembers,
  plans,
  pushSubscriptions,
  scheduledTransactions,
} from "@/db/schema";
import { todayIsoDate } from "@/domain/formatting";
import { listAccountsWithBalances } from "@/server/services/account.service";
import { postDueScheduledTransactions } from "@/server/services/scheduled.service";

const VAPID_PUBLIC_KEY_CONFIG = "vapid_public_key";
const VAPID_PRIVATE_KEY_CONFIG = "vapid_private_key";
const VAPID_SUBJECT_CONFIG = "vapid_subject";
const DEFAULT_VAPID_SUBJECT = "mailto:notifications@envelo.app";

export interface VapidConfig {
  publicKey: string;
  privateKey: string;
  subject: string;
}

export interface NotificationPreferencesDTO {
  enabled: boolean;
  badgeEnabled: boolean;
  notifyNewTransactions: boolean;
  notifyScheduledDue: boolean;
  notifySharedActivity: boolean;
}

export interface PushSubscriptionDTO {
  id: string;
  endpoint: string;
  deviceLabel: string;
  lastSuccessAt: string | null;
  lastError: string | null;
  createdAt: string;
}

export interface PushPayload {
  title: string;
  body: string;
  url: string;
  tag: string;
  renotify?: boolean;
  badgeCount?: number;
}

export interface PushSendResult {
  sent: number;
  failed: number;
  removed: number;
}

export type PushSender = (
  subscription: { endpoint: string; keys: { p256dh: string; auth: string } },
  payload: PushPayload,
  vapid: VapidConfig,
) => Promise<void>;

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferencesDTO = {
  enabled: true,
  badgeEnabled: true,
  notifyNewTransactions: true,
  notifyScheduledDue: true,
  notifySharedActivity: true,
};

let cachedVapidConfig: VapidConfig | null = null;

export function resetVapidConfigCache(): void {
  cachedVapidConfig = null;
}

export async function getOrCreateVapidConfig(): Promise<VapidConfig> {
  const envPublic = process.env.VAPID_PUBLIC_KEY?.trim();
  const envPrivate = process.env.VAPID_PRIVATE_KEY?.trim();
  const envSubject =
    process.env.VAPID_SUBJECT?.trim() || DEFAULT_VAPID_SUBJECT;

  if (envPublic && envPrivate) {
    return {
      publicKey: envPublic,
      privateKey: envPrivate,
      subject: envSubject,
    };
  }

  if (cachedVapidConfig) return cachedVapidConfig;

  const existing = await db
    .select()
    .from(appConfig)
    .where(
      inArray(appConfig.key, [
        VAPID_PUBLIC_KEY_CONFIG,
        VAPID_PRIVATE_KEY_CONFIG,
        VAPID_SUBJECT_CONFIG,
      ]),
    );
  const byKey = new Map(existing.map((r) => [r.key, r.value]));
  const storedPub = byKey.get(VAPID_PUBLIC_KEY_CONFIG);
  const storedPriv = byKey.get(VAPID_PRIVATE_KEY_CONFIG);
  const storedSub = byKey.get(VAPID_SUBJECT_CONFIG) || envSubject;

  if (storedPub && storedPriv) {
    cachedVapidConfig = {
      publicKey: storedPub,
      privateKey: storedPriv,
      subject: storedSub,
    };
    return cachedVapidConfig;
  }

  const generated = webpush.generateVAPIDKeys();
  await db
    .insert(appConfig)
    .values([
      { key: VAPID_PUBLIC_KEY_CONFIG, value: generated.publicKey },
      { key: VAPID_PRIVATE_KEY_CONFIG, value: generated.privateKey },
      { key: VAPID_SUBJECT_CONFIG, value: envSubject },
    ])
    .onConflictDoNothing();

  // Re-read in case another process won the insert race
  const reloaded = await db
    .select()
    .from(appConfig)
    .where(
      inArray(appConfig.key, [
        VAPID_PUBLIC_KEY_CONFIG,
        VAPID_PRIVATE_KEY_CONFIG,
        VAPID_SUBJECT_CONFIG,
      ]),
    );
  const reloadedMap = new Map(reloaded.map((r) => [r.key, r.value]));

  cachedVapidConfig = {
    publicKey: reloadedMap.get(VAPID_PUBLIC_KEY_CONFIG) || generated.publicKey,
    privateKey:
      reloadedMap.get(VAPID_PRIVATE_KEY_CONFIG) || generated.privateKey,
    subject: reloadedMap.get(VAPID_SUBJECT_CONFIG) || envSubject,
  };
  return cachedVapidConfig;
}

export function formatDeviceLabelFromUserAgent(ua: string): string {
  const s = ua || "";
  if (/iPhone/i.test(s)) return "iPhone PWA";
  if (/iPad/i.test(s)) return "iPad PWA";
  if (/Android/i.test(s)) {
    return /Firefox/i.test(s) ? "Firefox on Android" : "Chrome on Android";
  }
  if (/Macintosh|Mac OS X/i.test(s)) {
    if (/Edg\//i.test(s)) return "Edge on macOS";
    if (/Chrome\//i.test(s)) return "Chrome on macOS";
    if (/Firefox\//i.test(s)) return "Firefox on macOS";
    return "Safari on macOS";
  }
  if (/Windows/i.test(s)) {
    if (/Edg\//i.test(s)) return "Edge on Windows";
    if (/Firefox/i.test(s)) return "Firefox on Windows";
    return "Chrome on Windows";
  }
  if (/Linux/i.test(s)) return "Browser on Linux";
  return "Web Browser";
}

export function buildTriageNotificationPayload({
  planId,
  pendingCount,
  badgeCount,
}: {
  planId: string;
  pendingCount: number;
  badgeCount: number;
}): PushPayload {
  const count = Math.max(1, pendingCount);
  return {
    title: "New Transaction",
    body:
      count === 1
        ? "1 transaction to approve or categorize"
        : `${count} transactions to approve or categorize`,
    url: `/plans/${planId}/accounts`,
    tag: `envelo-triage-${planId}`,
    renotify: true,
    badgeCount,
  };
}

export function buildSharedActivityNotificationPayload({
  planId,
  planName,
  actorDisplayName,
  badgeCount,
}: {
  planId: string;
  planName: string;
  actorDisplayName: string;
  badgeCount: number;
}): PushPayload {
  const who = actorDisplayName.trim() || "A plan member";
  return {
    title: "Shared Plan Activity",
    body: `${who} added a transaction to ${planName}`,
    url: `/plans/${planId}/accounts`,
    tag: `envelo-shared-${planId}`,
    renotify: true,
    badgeCount,
  };
}

export async function getNotificationPreferences(
  userId: string,
): Promise<NotificationPreferencesDTO> {
  const [row] = await db
    .select()
    .from(notificationPreferences)
    .where(eq(notificationPreferences.userId, userId))
    .limit(1);

  if (!row) {
    return { ...DEFAULT_NOTIFICATION_PREFERENCES };
  }

  return {
    enabled: row.enabled,
    badgeEnabled: row.badgeEnabled,
    notifyNewTransactions: row.notifyNewTransactions,
    notifyScheduledDue: row.notifyScheduledDue,
    notifySharedActivity: row.notifySharedActivity,
  };
}

export async function updateNotificationPreferences(
  userId: string,
  patch: Partial<NotificationPreferencesDTO>,
): Promise<NotificationPreferencesDTO> {
  const current = await getNotificationPreferences(userId);
  const next: NotificationPreferencesDTO = {
    enabled: patch.enabled ?? current.enabled,
    badgeEnabled: patch.badgeEnabled ?? current.badgeEnabled,
    notifyNewTransactions:
      patch.notifyNewTransactions ?? current.notifyNewTransactions,
    notifyScheduledDue: patch.notifyScheduledDue ?? current.notifyScheduledDue,
    notifySharedActivity:
      patch.notifySharedActivity ?? current.notifySharedActivity,
  };

  await db
    .insert(notificationPreferences)
    .values({
      userId,
      ...next,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: notificationPreferences.userId,
      set: {
        ...next,
        updatedAt: new Date(),
      },
    });

  return next;
}

export async function listPushSubscriptions(
  userId: string,
): Promise<PushSubscriptionDTO[]> {
  const rows = await db
    .select()
    .from(pushSubscriptions)
    .where(eq(pushSubscriptions.userId, userId))
    .orderBy(desc(pushSubscriptions.updatedAt));

  return rows.map((r) => ({
    id: r.id,
    endpoint: r.endpoint,
    deviceLabel: r.deviceLabel || formatDeviceLabelFromUserAgent(r.userAgent),
    lastSuccessAt: r.lastSuccessAt ? r.lastSuccessAt.toISOString() : null,
    lastError: r.lastError ?? null,
    createdAt: r.createdAt.toISOString(),
  }));
}

export async function upsertPushSubscription(
  userId: string,
  input: {
    endpoint: string;
    p256dh: string;
    auth: string;
    userAgent?: string;
    deviceLabel?: string;
  },
): Promise<PushSubscriptionDTO> {
  const ua = (input.userAgent ?? "").slice(0, 500);
  const label =
    (input.deviceLabel ?? "").trim().slice(0, 80) ||
    formatDeviceLabelFromUserAgent(ua);
  const now = new Date();

  const [row] = await db
    .insert(pushSubscriptions)
    .values({
      userId,
      endpoint: input.endpoint,
      p256dh: input.p256dh,
      auth: input.auth,
      userAgent: ua,
      deviceLabel: label,
      lastError: null,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: pushSubscriptions.endpoint,
      set: {
        userId,
        p256dh: input.p256dh,
        auth: input.auth,
        userAgent: ua,
        deviceLabel: label,
        lastError: null,
        updatedAt: now,
      },
    })
    .returning();

  return {
    id: row!.id,
    endpoint: row!.endpoint,
    deviceLabel: row!.deviceLabel,
    lastSuccessAt: row!.lastSuccessAt ? row!.lastSuccessAt.toISOString() : null,
    lastError: row!.lastError ?? null,
    createdAt: row!.createdAt.toISOString(),
  };
}

export async function deletePushSubscription(
  userId: string,
  filter: { id?: string; endpoint?: string },
): Promise<boolean> {
  if (filter.id) {
    const deleted = await db
      .delete(pushSubscriptions)
      .where(
        and(
          eq(pushSubscriptions.id, filter.id),
          eq(pushSubscriptions.userId, userId),
        ),
      )
      .returning({ id: pushSubscriptions.id });
    return deleted.length > 0;
  }
  if (filter.endpoint) {
    const deleted = await db
      .delete(pushSubscriptions)
      .where(
        and(
          eq(pushSubscriptions.endpoint, filter.endpoint),
          eq(pushSubscriptions.userId, userId),
        ),
      )
      .returning({ id: pushSubscriptions.id });
    return deleted.length > 0;
  }
  return false;
}

export async function computePlanAttentionCount(planId: string): Promise<number> {
  const accs = await listAccountsWithBalances(planId);
  return accs.reduce(
    (sum, a) => sum + (a.closed ? 0 : (a.attentionCount ?? 0)),
    0,
  );
}

export async function computeUserTotalAttentionCount(
  userId: string,
): Promise<number> {
  const memberPlanIds = await db
    .select({ planId: planMembers.planId })
    .from(planMembers)
    .where(eq(planMembers.userId, userId));
  const ids = memberPlanIds.map((m) => m.planId);

  const userPlans = await db
    .select({ id: plans.id })
    .from(plans)
    .where(
      and(
        eq(plans.isArchived, false),
        ids.length > 0
          ? or(eq(plans.ownerId, userId), inArray(plans.id, ids))
          : eq(plans.ownerId, userId),
      ),
    );

  const uniquePlanIds = Array.from(new Set(userPlans.map((p) => p.id)));
  if (uniquePlanIds.length === 0) return 0;

  const counts = await Promise.all(
    uniquePlanIds.map((pid) => computePlanAttentionCount(pid)),
  );
  return counts.reduce((sum, n) => sum + n, 0);
}

const defaultWebPushSender: PushSender = async (subscription, payload, vapid) => {
  await webpush.sendNotification(subscription, JSON.stringify(payload), {
    vapidDetails: {
      subject: vapid.subject,
      publicKey: vapid.publicKey,
      privateKey: vapid.privateKey,
    },
    TTL: 24 * 60 * 60,
  });
};

function extractStatusCode(err: unknown): number | null {
  if (!err || typeof err !== "object") return null;
  const rec = err as { statusCode?: unknown; status?: unknown };
  if (typeof rec.statusCode === "number") return rec.statusCode;
  if (typeof rec.status === "number") return rec.status;
  return null;
}

export async function sendPushToUser(
  userId: string,
  payload: PushPayload,
  options?: { sender?: PushSender },
): Promise<PushSendResult> {
  const subs = await db
    .select()
    .from(pushSubscriptions)
    .where(eq(pushSubscriptions.userId, userId));

  if (subs.length === 0) {
    return { sent: 0, failed: 0, removed: 0 };
  }

  const vapid = await getOrCreateVapidConfig();
  const sender = options?.sender ?? defaultWebPushSender;

  let sent = 0;
  let failed = 0;
  let removed = 0;

  await Promise.all(
    subs.map(async (sub) => {
      try {
        await sender(
          {
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth },
          },
          payload,
          vapid,
        );
        sent += 1;
        await db
          .update(pushSubscriptions)
          .set({ lastSuccessAt: new Date(), lastError: null, updatedAt: new Date() })
          .where(eq(pushSubscriptions.id, sub.id));
      } catch (err) {
        const statusCode = extractStatusCode(err);
        if (statusCode === 404 || statusCode === 410) {
          removed += 1;
          await db
            .delete(pushSubscriptions)
            .where(eq(pushSubscriptions.id, sub.id));
        } else {
          failed += 1;
          const message =
            err instanceof Error ? err.message.slice(0, 240) : "Push send failed";
          await db
            .update(pushSubscriptions)
            .set({ lastError: message, updatedAt: new Date() })
            .where(eq(pushSubscriptions.id, sub.id));
        }
      }
    }),
  );

  return { sent, failed, removed };
}

export async function sendTestNotification(
  userId: string,
  options?: { sender?: PushSender },
): Promise<PushSendResult> {
  const [prefs, totalAttention] = await Promise.all([
    getNotificationPreferences(userId),
    computeUserTotalAttentionCount(userId),
  ]);
  const badgeCount = prefs.badgeEnabled ? Math.max(1, totalAttention) : 0;
  return sendPushToUser(
    userId,
    {
      title: "New Transaction",
      body:
        totalAttention > 0
          ? totalAttention === 1
            ? "1 transaction to approve or categorize"
            : `${totalAttention} transactions to approve or categorize`
          : "Notifications and home screen badges are active on this device.",
      url: "/plans",
      tag: "envelo-test",
      renotify: true,
      badgeCount,
    },
    options,
  );
}

export type TransactionNotificationSource = "api_v1" | "shared_ui" | "scheduled";

export async function notifyPlanNewTransaction({
  planId,
  actorUserId,
  actorDisplayName,
  source,
  needsReview,
  sender,
}: {
  planId: string;
  actorUserId?: string;
  actorDisplayName?: string;
  source: TransactionNotificationSource;
  needsReview: boolean;
  sender?: PushSender;
}): Promise<{ notifiedUsers: number; sent: number }> {
  const [plan] = await db
    .select({
      id: plans.id,
      name: plans.name,
      ownerId: plans.ownerId,
      isArchived: plans.isArchived,
    })
    .from(plans)
    .where(eq(plans.id, planId))
    .limit(1);

  if (!plan || plan.isArchived) {
    return { notifiedUsers: 0, sent: 0 };
  }

  const members = await db
    .select({ userId: planMembers.userId })
    .from(planMembers)
    .where(eq(planMembers.planId, planId));

  const candidateUserIds = Array.from(
    new Set([plan.ownerId, ...members.map((m) => m.userId)]),
  ).filter((uid) => (source === "shared_ui" ? uid !== actorUserId : true));

  if (candidateUserIds.length === 0) {
    return { notifiedUsers: 0, sent: 0 };
  }

  // Filter early to users who actually have at least one push subscription
  const subscribedRows = await db
    .select({ userId: pushSubscriptions.userId })
    .from(pushSubscriptions)
    .where(inArray(pushSubscriptions.userId, candidateUserIds));
  const subscribedUserIds = Array.from(
    new Set(subscribedRows.map((r) => r.userId)),
  );
  if (subscribedUserIds.length === 0) {
    return { notifiedUsers: 0, sent: 0 };
  }

  const planAttention = await computePlanAttentionCount(planId);
  let notifiedUsers = 0;
  let totalSent = 0;

  for (const uid of subscribedUserIds) {
    const prefs = await getNotificationPreferences(uid);
    if (!prefs.enabled) continue;

    if (source === "api_v1") {
      if (!prefs.notifyNewTransactions) continue;
      if (!needsReview && uid === actorUserId) continue;
    } else if (source === "scheduled") {
      if (!prefs.notifyScheduledDue) continue;
    } else if (source === "shared_ui") {
      if (!prefs.notifySharedActivity) continue;
    }

    const badgeCount = prefs.badgeEnabled
      ? await computeUserTotalAttentionCount(uid)
      : 0;

    const payload =
      needsReview || source === "scheduled"
        ? buildTriageNotificationPayload({
            planId,
            pendingCount: Math.max(1, planAttention),
            badgeCount,
          })
        : buildSharedActivityNotificationPayload({
            planId,
            planName: plan.name,
            actorDisplayName: actorDisplayName ?? "A plan member",
            badgeCount,
          });

    const result = await sendPushToUser(uid, payload, { sender });
    if (result.sent > 0) {
      notifiedUsers += 1;
      totalSent += result.sent;
    }
  }

  return { notifiedUsers, sent: totalSent };
}

export async function runScheduledNotificationSweep(options?: {
  sender?: PushSender;
}): Promise<{
  plansChecked: number;
  postedCount: number;
  notificationsSent: number;
}> {
  const today = todayIsoDate();
  const duePlans = await db
    .select({ planId: scheduledTransactions.planId })
    .from(scheduledTransactions)
    .where(lte(scheduledTransactions.nextOccurrenceDate, today));

  const uniquePlanIds = Array.from(new Set(duePlans.map((r) => r.planId)));
  if (uniquePlanIds.length === 0) {
    return { plansChecked: 0, postedCount: 0, notificationsSent: 0 };
  }

  let plansChecked = 0;
  let postedCount = 0;
  let notificationsSent = 0;

  for (const planId of uniquePlanIds) {
    // Only auto-post proactively for plans with at least one push-subscribed member
    const [plan] = await db
      .select({ ownerId: plans.ownerId, isArchived: plans.isArchived })
      .from(plans)
      .where(eq(plans.id, planId))
      .limit(1);
    if (!plan || plan.isArchived) continue;

    const members = await db
      .select({ userId: planMembers.userId })
      .from(planMembers)
      .where(eq(planMembers.planId, planId));
    const userIds = Array.from(
      new Set([plan.ownerId, ...members.map((m) => m.userId)]),
    );

    const subs = await db
      .select({ userId: pushSubscriptions.userId })
      .from(pushSubscriptions)
      .where(inArray(pushSubscriptions.userId, userIds))
      .limit(1);
    if (subs.length === 0) continue;

    plansChecked += 1;
    const posted = await postDueScheduledTransactions(planId);
    if (posted > 0) {
      postedCount += posted;
      const notified = await notifyPlanNewTransaction({
        planId,
        source: "scheduled",
        needsReview: true,
        sender: options?.sender,
      });
      notificationsSent += notified.sent;
    }
  }

  return { plansChecked, postedCount, notificationsSent };
}
