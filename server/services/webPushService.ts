import crypto from "crypto";
import net from "net";
import * as webpush from "web-push";
import type { PushSubscriptionSummary } from "../../src/shared/types.ts";
import { getPostgresPool, isPostgresConfigured } from "../db/postgresPool.ts";
import { createNotification } from "../helpers/domainHelpers.ts";
import { getStore, saveStore } from "../store.ts";
import {
  getNotificationRule,
  getSystemFeatureFlags,
  resolveRecipientsForRule,
} from "./notificationConfigService.ts";

export interface StoredPushSubscription {
  id: string;
  userId: string;
  roleNames: string[];
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
  userAgent: string;
  deviceLabel: string;
  createdAt: string;
  updatedAt: string;
  lastSuccessAt: string | null;
  lastFailureAt: string | null;
  failureCount: number;
}

export interface WebPushPayload {
  title: string;
  body: string;
  url?: string;
  tag?: string;
  renotify?: boolean;
  silent?: boolean;
  requireInteraction?: boolean;
  icon?: string;
  badge?: string;
  actions?: Array<{ action: "open" | "dismiss"; title: string }>;
  data?: {
    eventKey?: string;
    category?: string;
    priority?: string;
  };
}

export interface WebPushDispatchStats {
  configured: boolean;
  enabledGlobally: boolean;
  attempted: number;
  sent: number;
  failed: number;
  cleanedUp: number;
  skippedDuplicate: number;
}

const memorySubscriptions = new Map<string, StoredPushSubscription>();
const recentPushDedup = new Map<string, number>();
let pgPushTableReady = false;
let lastConfiguredVapidFingerprint = "";

export function isVapidConfigured(): boolean {
  const pub = (process.env.VAPID_PUBLIC_KEY || "").trim();
  const priv = (process.env.VAPID_PRIVATE_KEY || "").trim();
  return pub.length >= 20 && priv.length >= 20;
}

export function getVapidPublicKey(): string | null {
  const pub = (process.env.VAPID_PUBLIC_KEY || "").trim();
  return pub.length >= 20 ? pub : null;
}

function getNormalizedVapidSubject(): string {
  const raw = (process.env.VAPID_SUBJECT || "").trim();
  if (raw.startsWith("mailto:") || raw.startsWith("https://")) {
    return raw;
  }
  return "mailto:notifications@wasit.local";
}

function configureWebPushIfNeeded(): boolean {
  if (!isVapidConfigured()) return false;
  const pub = (process.env.VAPID_PUBLIC_KEY || "").trim();
  const priv = (process.env.VAPID_PRIVATE_KEY || "").trim();
  const subject = getNormalizedVapidSubject();
  const fingerprint = `${pub}:${priv.slice(0, 8)}:${subject}`;
  if (fingerprint !== lastConfiguredVapidFingerprint) {
    webpush.setVapidDetails(subject, pub, priv);
    lastConfiguredVapidFingerprint = fingerprint;
  }
  return true;
}

export function hashSubscriptionEndpoint(endpoint: string): string {
  return crypto.createHash("sha256").update(endpoint.trim()).digest("hex");
}

function isPrivateOrBlockedHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!host) return true;
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host === "metadata.google.internal"
  ) {
    return true;
  }

  const ipVersion = net.isIP(host);
  if (ipVersion === 4) {
    const parts = host.split(".").map((n) => Number(n));
    if (parts.length !== 4 || parts.some((p) => Number.isNaN(p))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a >= 224) return true;
    return false;
  }
  if (ipVersion === 6) {
    if (host === "::1" || host === "::" || host.startsWith("fc") || host.startsWith("fd") || host.startsWith("fe80:")) {
      return true;
    }
    return false;
  }
  return false;
}

export function validatePushEndpointUrl(endpoint: string): { valid: boolean; reason?: string; host?: string } {
  const clean = String(endpoint || "").trim();
  if (!clean || clean.length > 2048) {
    return { valid: false, reason: "INVALID_ENDPOINT_LENGTH" };
  }
  let parsed: URL;
  try {
    parsed = new URL(clean);
  } catch {
    return { valid: false, reason: "INVALID_ENDPOINT_URL" };
  }
  if (parsed.protocol !== "https:") {
    return { valid: false, reason: "HTTPS_REQUIRED" };
  }
  if (parsed.username || parsed.password) {
    return { valid: false, reason: "CREDENTIALS_NOT_ALLOWED" };
  }
  if (isPrivateOrBlockedHost(parsed.hostname)) {
    return { valid: false, reason: "BLOCKED_ENDPOINT_HOST" };
  }
  return { valid: true, host: parsed.hostname };
}

function isValidBase64UrlKey(val: unknown, minLen: number, maxLen: number): val is string {
  if (typeof val !== "string") return false;
  const trimmed = val.trim();
  if (trimmed.length < minLen || trimmed.length > maxLen) return false;
  return /^[A-Za-z0-9\-_+=]+$/.test(trimmed);
}

export function parseDeviceLabel(userAgent: string): string {
  const ua = String(userAgent || "");
  const os = /Windows/i.test(ua)
    ? "Windows"
    : /Android/i.test(ua)
      ? "Android"
      : /iPhone|iPad|iOS/i.test(ua)
        ? "iOS"
        : /Mac OS X|Macintosh/i.test(ua)
          ? "macOS"
          : /Linux/i.test(ua)
            ? "Linux"
            : "جهاز";
  const browser = /Edg\//i.test(ua)
    ? "Edge"
    : /OPR\//i.test(ua)
      ? "Opera"
      : /Chrome\//i.test(ua)
        ? "Chrome"
        : /Firefox\//i.test(ua)
          ? "Firefox"
          : /Safari\//i.test(ua)
            ? "Safari"
            : "متصفح";
  return `${browser} • ${os}`;
}

export function sanitizePrivacySafeText(raw: string, maxLen: number): string {
  let text = String(raw || "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  // Redact emails, long numeric secrets/OTPs/passports, and bearer tokens
  text = text.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[بريد محمي]");
  text = text.replace(/\b(?:otp|code|رمز|token|bearer)\s*[:#-]?\s*[A-Za-z0-9\-_]{4,}\b/gi, "[بيان محمي]");
  text = text.replace(/\b\d{6,}\b/g, "••••");
  return text.slice(0, maxLen);
}

function toSafeRelativeUrl(rawUrl?: string): string {
  const value = String(rawUrl || "/?section=notifications").trim();
  if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\")) {
    return "/?section=notifications";
  }
  return value.slice(0, 300);
}

function toSummary(sub: StoredPushSubscription): PushSubscriptionSummary {
  let host = "push-service";
  try {
    host = new URL(sub.endpoint).hostname;
  } catch {
    host = "push-service";
  }
  return {
    id: sub.id,
    endpointHost: host,
    userAgent: sub.userAgent.slice(0, 200),
    deviceLabel: sub.deviceLabel || parseDeviceLabel(sub.userAgent),
    createdAt: sub.createdAt,
    updatedAt: sub.updatedAt,
    lastSuccessAt: sub.lastSuccessAt,
    lastFailureAt: sub.lastFailureAt,
    failureCount: sub.failureCount || 0,
  };
}

async function ensurePushTable(): Promise<void> {
  if (!isPostgresConfigured() || pgPushTableReady) return;
  const pool = getPostgresPool();
  await pool.query(`
    CREATE TABLE IF NOT EXISTS push_subscriptions (
      id TEXT PRIMARY KEY,
      data JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await pool.query(
    `CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user_id ON push_subscriptions ((data->>'userId'))`
  );
  await pool.query(
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_push_subscriptions_endpoint ON push_subscriptions ((data->>'endpoint'))`
  );
  pgPushTableReady = true;
}

export async function upsertPushSubscription(params: {
  userId: string;
  roleNames: string[];
  endpoint: string;
  keys: { p256dh: string; auth: string };
  userAgent: string;
}): Promise<PushSubscriptionSummary> {
  const check = validatePushEndpointUrl(params.endpoint);
  if (!check.valid) {
    throw new Error(`Invalid push endpoint: ${check.reason}`);
  }
  if (!isValidBase64UrlKey(params.keys?.p256dh, 20, 200) || !isValidBase64UrlKey(params.keys?.auth, 10, 100)) {
    throw new Error("Invalid push subscription encryption keys.");
  }

  const endpoint = params.endpoint.trim();
  const id = hashSubscriptionEndpoint(endpoint);
  const now = new Date().toISOString();
  const ua = String(params.userAgent || "").slice(0, 300);

  const record: StoredPushSubscription = {
    id,
    userId: params.userId,
    roleNames: Array.from(new Set(params.roleNames.filter(Boolean))),
    endpoint,
    keys: {
      p256dh: params.keys.p256dh.trim(),
      auth: params.keys.auth.trim(),
    },
    userAgent: ua,
    deviceLabel: parseDeviceLabel(ua),
    createdAt: now,
    updatedAt: now,
    lastSuccessAt: null,
    lastFailureAt: null,
    failureCount: 0,
  };

  if (!isPostgresConfigured()) {
    const prev = memorySubscriptions.get(id);
    if (prev && prev.userId === params.userId) {
      record.createdAt = prev.createdAt;
      record.lastSuccessAt = prev.lastSuccessAt;
    }
    memorySubscriptions.set(id, record);
    return toSummary(record);
  }

  await ensurePushTable();
  const pool = getPostgresPool();
  await pool.query(
    `INSERT INTO push_subscriptions (id, data, updated_at)
     VALUES ($1, $2::jsonb, NOW())
     ON CONFLICT (id) DO UPDATE
     SET data = jsonb_set(
       EXCLUDED.data,
       '{createdAt}',
       CASE
         WHEN (push_subscriptions.data->>'userId') = (EXCLUDED.data->>'userId')
         THEN COALESCE(push_subscriptions.data->'createdAt', EXCLUDED.data->'createdAt')
         ELSE EXCLUDED.data->'createdAt'
       END
     ),
     updated_at = NOW()`,
    [id, JSON.stringify(record)]
  );
  return toSummary(record);
}

export async function removePushSubscription(params: {
  userId: string;
  endpoint?: string;
  id?: string;
}): Promise<boolean> {
  const targetId = params.id?.trim() || (params.endpoint ? hashSubscriptionEndpoint(params.endpoint) : "");
  if (!targetId) return false;

  if (!isPostgresConfigured()) {
    const existing = memorySubscriptions.get(targetId);
    if (!existing || existing.userId !== params.userId) return false;
    memorySubscriptions.delete(targetId);
    return true;
  }

  await ensurePushTable();
  const pool = getPostgresPool();
  const res = await pool.query(
    `DELETE FROM push_subscriptions WHERE id = $1 AND (data->>'userId') = $2`,
    [targetId, params.userId]
  );
  return (res.rowCount || 0) > 0;
}

export async function deleteSubscriptionRecord(id: string): Promise<void> {
  if (!isPostgresConfigured()) {
    memorySubscriptions.delete(id);
    return;
  }
  await ensurePushTable();
  const pool = getPostgresPool();
  await pool.query(`DELETE FROM push_subscriptions WHERE id = $1`, [id]);
}

async function markSubscriptionDelivery(id: string, ok: boolean): Promise<void> {
  const now = new Date().toISOString();
  if (!isPostgresConfigured()) {
    const existing = memorySubscriptions.get(id);
    if (!existing) return;
    if (ok) {
      existing.lastSuccessAt = now;
      existing.failureCount = 0;
    } else {
      existing.lastFailureAt = now;
      existing.failureCount = (existing.failureCount || 0) + 1;
    }
    existing.updatedAt = now;
    return;
  }
  await ensurePushTable();
  const pool = getPostgresPool();
  if (ok) {
    await pool.query(
      `UPDATE push_subscriptions
       SET data = data || jsonb_build_object('lastSuccessAt', $2::text, 'failureCount', 0, 'updatedAt', $2::text),
           updated_at = NOW()
       WHERE id = $1`,
      [id, now]
    );
  } else {
    await pool.query(
      `UPDATE push_subscriptions
       SET data = data || jsonb_build_object(
         'lastFailureAt', $2::text,
         'failureCount', COALESCE((data->>'failureCount')::int, 0) + 1,
         'updatedAt', $2::text
       ),
       updated_at = NOW()
       WHERE id = $1`,
      [id, now]
    );
  }
}

export async function listUserPushSubscriptions(userId: string): Promise<PushSubscriptionSummary[]> {
  if (!isPostgresConfigured()) {
    return Array.from(memorySubscriptions.values())
      .filter((s) => s.userId === userId)
      .map(toSummary)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  await ensurePushTable();
  const pool = getPostgresPool();
  const res = await pool.query<{ data: StoredPushSubscription }>(
    `SELECT data FROM push_subscriptions WHERE (data->>'userId') = $1 ORDER BY updated_at DESC`,
    [userId]
  );
  return res.rows.map((r) => toSummary(r.data));
}

export async function listSubscriptionsForUsers(userIds: string[]): Promise<StoredPushSubscription[]> {
  const uniqueIds = Array.from(new Set(userIds.filter(Boolean)));
  if (uniqueIds.length === 0) return [];

  if (!isPostgresConfigured()) {
    const idSet = new Set(uniqueIds);
    return Array.from(memorySubscriptions.values()).filter((s) => idSet.has(s.userId));
  }

  await ensurePushTable();
  const pool = getPostgresPool();
  const res = await pool.query<{ data: StoredPushSubscription }>(
    `SELECT data FROM push_subscriptions WHERE (data->>'userId') = ANY($1::text[])`,
    [uniqueIds]
  );
  return res.rows.map((r) => r.data).filter((s) => Boolean(s && s.endpoint && s.keys?.p256dh && s.keys?.auth));
}

export async function countOfficePushSubscriptions(): Promise<number> {
  if (!isPostgresConfigured()) {
    return memorySubscriptions.size;
  }
  await ensurePushTable();
  const pool = getPostgresPool();
  const res = await pool.query<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM push_subscriptions`);
  return Number(res.rows[0]?.cnt || 0);
}

function shouldSkipPushDuplicate(userId: string, tag: string, title: string, windowMs = 15_000): boolean {
  const now = Date.now();
  // Prune old entries occasionally
  if (recentPushDedup.size > 500) {
    for (const [k, ts] of recentPushDedup.entries()) {
      if (now - ts > 60_000) recentPushDedup.delete(k);
    }
  }
  const key = `${userId}::${tag}::${title}`;
  const prev = recentPushDedup.get(key);
  if (prev && now - prev < windowMs) return true;
  recentPushDedup.set(key, now);
  return false;
}

export type PushSenderFn = (
  subscription: webpush.PushSubscription,
  payload: string,
  options?: webpush.RequestOptions
) => Promise<unknown>;

let customSenderForTest: PushSenderFn | null = null;
export function setPushSenderForTest(fn: PushSenderFn | null): void {
  customSenderForTest = fn;
}

export async function sendWebPushToUsers(params: {
  userIds: string[];
  payload: WebPushPayload;
  skipDedup?: boolean;
  bypassGlobalFlag?: boolean;
}): Promise<WebPushDispatchStats> {
  const flags = await getSystemFeatureFlags();
  const enabledGlobally = Boolean(params.bypassGlobalFlag || flags.desktopPushGlobalEnabled);
  const configured = Boolean(customSenderForTest) || configureWebPushIfNeeded();

  const stats: WebPushDispatchStats = {
    configured,
    enabledGlobally,
    attempted: 0,
    sent: 0,
    failed: 0,
    cleanedUp: 0,
    skippedDuplicate: 0,
  };

  if (!enabledGlobally || !configured || params.userIds.length === 0) {
    return stats;
  }

  const subscriptions = await listSubscriptionsForUsers(params.userIds);
  if (subscriptions.length === 0) {
    return stats;
  }

  const cleanTitle = sanitizePrivacySafeText(params.payload.title, 80) || "إشعار نظام وسيط";
  const cleanBody = sanitizePrivacySafeText(params.payload.body, 220);
  const safeTag = String(params.payload.tag || "wasit-general")
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, "-")
    .slice(0, 64);

  const wirePayload = JSON.stringify({
    title: cleanTitle,
    body: cleanBody,
    url: toSafeRelativeUrl(params.payload.url),
    tag: safeTag,
    renotify: Boolean(params.payload.renotify),
    silent: Boolean(params.payload.silent),
    requireInteraction: Boolean(params.payload.requireInteraction),
    icon: params.payload.icon || "/icons/icon-192.png",
    badge: params.payload.badge || "/icons/icon-192.png",
    actions: Array.isArray(params.payload.actions) ? params.payload.actions.slice(0, 2) : undefined,
    data: params.payload.data || {},
  });

  const sender: PushSenderFn =
    customSenderForTest ||
    ((sub, payload, opts) => webpush.sendNotification(sub, payload, opts));

  const seenUsers = new Set<string>();
  const targetSubs = subscriptions.filter((sub) => {
    if (params.skipDedup) return true;
    if (seenUsers.has(sub.userId)) return true;
    const isDup = shouldSkipPushDuplicate(sub.userId, safeTag, cleanTitle);
    if (isDup) {
      stats.skippedDuplicate++;
      return false;
    }
    seenUsers.add(sub.userId);
    return true;
  });

  stats.attempted = targetSubs.length;

  await Promise.allSettled(
    targetSubs.map(async (sub) => {
      const endpointCheck = validatePushEndpointUrl(sub.endpoint);
      if (!endpointCheck.valid) {
        await deleteSubscriptionRecord(sub.id);
        stats.cleanedUp++;
        return;
      }

      try {
        await sender(
          {
            endpoint: sub.endpoint,
            keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth },
          },
          wirePayload,
          { TTL: 60 * 60 * 12, urgency: params.payload.data?.priority === "URGENT" ? "high" : "normal" }
        );
        stats.sent++;
        await markSubscriptionDelivery(sub.id, true);
      } catch (err) {
        const statusCode = Number(
          (err as { statusCode?: number; status?: number })?.statusCode ||
            (err as { statusCode?: number; status?: number })?.status ||
            0
        );
        if (statusCode === 404 || statusCode === 410) {
          // Immediately remove expired / unsubscribed endpoints
          await deleteSubscriptionRecord(sub.id);
          stats.cleanedUp++;
        } else {
          stats.failed++;
          await markSubscriptionDelivery(sub.id, false);
        }
      }
    })
  );

  return stats;
}

export async function dispatchEventNotification(params: {
  eventKey: string;
  titleAr: string;
  titleEn: string;
  bodyAr: string;
  bodyEn: string;
  explicitUserIds?: string[];
  excludeUserId?: string | null;
  countryScope?: string | null;
  deepLinkUrl?: string;
  sourceKey?: string;
  highlight?: string;
  isSystemSmartAlert?: boolean;
  priorityOverride?: "LOW" | "MEDIUM" | "HIGH" | "URGENT";
}): Promise<{
  ruleEnabled: boolean;
  recipientCount: number;
  inAppCreated: number;
  push: WebPushDispatchStats;
  outboxQueued: number;
}> {
  const emptyPush: WebPushDispatchStats = {
    configured: isVapidConfigured(),
    enabledGlobally: false,
    attempted: 0,
    sent: 0,
    failed: 0,
    cleanedUp: 0,
    skippedDuplicate: 0,
  };

  try {
    const rule = await getNotificationRule(params.eventKey);
    if (!rule || !rule.enabled) {
      return { ruleEnabled: false, recipientCount: 0, inAppCreated: 0, push: emptyPush, outboxQueued: 0 };
    }

    const store = getStore();
    const recipientIds = resolveRecipientsForRule(rule, store, {
      explicitUserIds: params.explicitUserIds,
      excludeUserId: params.excludeUserId,
      countryScope: params.countryScope,
    });

    if (recipientIds.length === 0) {
      return { ruleEnabled: true, recipientCount: 0, inAppCreated: 0, push: emptyPush, outboxQueued: 0 };
    }

    const priority = params.priorityOverride || rule.priority;
    const section = rule.deepLinkSection || "notifications";
    const safeDeepLink = toSafeRelativeUrl(
      params.deepLinkUrl ||
        (params.highlight
          ? `/?section=${encodeURIComponent(section)}&highlight=${encodeURIComponent(params.highlight)}`
          : `/?section=${encodeURIComponent(section)}`)
    );

    // Privacy-safe scrubbed strings for external channels
    const safeTitleAr = sanitizePrivacySafeText(params.titleAr, 90);
    const safeBodyAr = sanitizePrivacySafeText(params.bodyAr, 220);

    let inAppCreated = 0;
    if (rule.channels.inApp) {
      inAppCreated = createNotification({
        userIds: recipientIds,
        titleAr: params.titleAr,
        titleEn: params.titleEn,
        bodyAr: params.bodyAr,
        bodyEn: params.bodyEn,
        priority,
        category: rule.eventKey,
        linkedSection: section,
        isSystemSmartAlert: params.isSystemSmartAlert ?? priority === "URGENT",
        soundType: priority === "URGENT" ? "urgent" : "standard",
        countryScope: params.countryScope || null,
        sourceKey: params.sourceKey,
        actionTarget: {
          section,
          ...(params.highlight ? { highlight: params.highlight } : {}),
        },
      });
    }

    let pushStats = emptyPush;
    if (rule.channels.desktopPush) {
      pushStats = await sendWebPushToUsers({
        userIds: recipientIds,
        payload: {
          title: safeTitleAr,
          body: safeBodyAr,
          url: safeDeepLink,
          tag: rule.tag,
          renotify: rule.renotify,
          silent: rule.silent || !rule.sound,
          requireInteraction: Boolean(rule.requireInteraction),
          actions: rule.actions.map((a) => ({ action: a.id, title: a.titleAr })),
          data: {
            eventKey: rule.eventKey,
            category: rule.category,
            priority,
          },
        },
      });
    }

    // Queue privacy-safe email/whatsapp outbox notifications when enabled in the DB rule matrix
    let outboxQueued = 0;
    if (rule.channels.email || rule.channels.whatsapp) {
      const now = new Date().toISOString();
      const dedupeBase = params.sourceKey || `${rule.eventKey}-${params.highlight || now.slice(0, 16)}`;
      for (const uid of recipientIds.slice(0, 10)) {
        const user = store.users.find((u) => u.id === uid);
        if (!user) continue;
        if (rule.channels.email && user.email) {
          const dedupeKey = `rule-email:${dedupeBase}:${user.id}`;
          if (!store.outbox.some((o) => o.dedupeKey === dedupeKey)) {
            store.outbox.unshift({
              id: crypto.randomUUID(),
              channel: "EMAIL",
              recipientPhoneE164: null,
              recipientUserId: user.id,
              templateCode: rule.eventKey,
              safePreview: `${safeTitleAr} — ${safeBodyAr}`.slice(0, 220),
              status: "PENDING",
              attempts: 0,
              maxAttempts: 3,
              nextAttemptAt: now,
              leaseExpiresAt: null,
              lastError: null,
              dedupeKey,
              countryScope: params.countryScope || null,
              createdAt: now,
            });
            outboxQueued++;
          }
        }
        if (rule.channels.whatsapp && user.phone) {
          const dedupeKey = `rule-wa:${dedupeBase}:${user.id}`;
          if (!store.outbox.some((o) => o.dedupeKey === dedupeKey)) {
            store.outbox.unshift({
              id: crypto.randomUUID(),
              channel: "WHATSAPP",
              recipientPhoneE164: user.phone,
              recipientUserId: user.id,
              templateCode: rule.eventKey,
              safePreview: `${safeTitleAr} — ${safeBodyAr}`.slice(0, 220),
              status: "PENDING",
              attempts: 0,
              maxAttempts: 3,
              nextAttemptAt: now,
              leaseExpiresAt: null,
              lastError: null,
              dedupeKey,
              countryScope: params.countryScope || null,
              createdAt: now,
            });
            outboxQueued++;
          }
        }
      }
      if (store.outbox.length > 500) store.outbox.length = 500;
    }

    if (inAppCreated > 0 || outboxQueued > 0) {
      saveStore();
    }

    return {
      ruleEnabled: true,
      recipientCount: recipientIds.length,
      inAppCreated,
      push: pushStats,
      outboxQueued,
    };
  } catch (err) {
    console.warn("[WASIT PUSH DISPATCH] Safe fallback triggered:", err instanceof Error ? err.message : "unknown");
    return { ruleEnabled: false, recipientCount: 0, inAppCreated: 0, push: emptyPush, outboxQueued: 0 };
  }
}

export function resetPushMemoryForTest(): void {
  memorySubscriptions.clear();
  recentPushDedup.clear();
  pgPushTableReady = false;
}
