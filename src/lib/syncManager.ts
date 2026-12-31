/**
 * Offline-Resilient Ordered Sync Engine (ESNAD 2 / WASIT ERP)
 *
 * Responsibilities:
 *  - Detects online/offline/reconnecting state reliably across browser events & server pings.
 *  - Persists ordered mutations into IndexedDB with unique `idempotencyKey` & `clientTimestamp`.
 *  - Automatically replays pending mutations in strict FIFO order on reconnect (plus manual "Sync Now").
 *  - Authenticates every replayed mutation against the active session + fresh CSRF token so
 *    server-side RBAC, ownership, idempotency, and optimistic concurrency conflict checks execute fully.
 *  - Never silently drops conflicts (409) or RBAC/validation rejections (400/403/404): marks them
 *    explicitly with actionable retry/force-retry/discard controls.
 */

import { useSyncExternalStore } from "react";
import {
  clearAllUserOfflineData,
  deleteDraft,
  deleteQueueItem,
  invalidateReadCachePrefix,
  listDraftsByUser,
  listQueueByUser,
  putQueueItem,
  type OfflineDraftEntry,
  type OfflineQueueItem,
} from "./offlineDb.ts";

export type NetworkStatus = "online" | "offline" | "reconnecting";

export type UnifiedConnectivityState =
  | "INTERNET_ONLINE"
  | "INTERNET_OFFLINE"
  | "SERVER_REACHABLE"
  | "SERVER_UNREACHABLE"
  | "AUTHENTICATION_EXPIRED"
  | "SYNC_CONNECTED"
  | "SYNC_PENDING"
  | "SYNC_FAILED"
  | "RECOVERING";

export interface SyncSnapshot {
  networkStatus: NetworkStatus;
  connectivityState: UnifiedConnectivityState;
  isOffline: boolean;
  isSyncing: boolean;
  activeUserId: string | null;
  queue: OfflineQueueItem[];
  drafts: OfflineDraftEntry[];
  pendingCount: number;
  conflictCount: number;
  rejectedCount: number;
  deadLetterCount: number;
  attentionCount: number;
  lastSyncedAt: string | null;
  servingCachedData: boolean;
  consecutiveFailures: number;
  consecutiveSuccesses: number;
  lastProbeAt: string | null;
  lastProbeError: string | null;
  backoffMs: number;
}

export function computeBackoffMs(
  attempt: number,
  baseMs = 4000,
  maxMs = 60_000,
  jitterRatio = 0.25,
  randomFn: () => number = Math.random
): number {
  const exp = Math.max(0, attempt - 1);
  const raw = Math.min(maxMs, baseMs * Math.pow(2, exp));
  const clampedJitter = Math.max(0, Math.min(0.5, jitterRatio));
  const offset = (randomFn() * 2 - 1) * clampedJitter * raw;
  return Math.max(Math.round(baseMs * 0.5), Math.min(maxMs, Math.round(raw + offset)));
}

export interface SyncToastEvent {
  id?: string;
  durationMs?: number;
  tone: "success" | "error" | "info";
  messageAr: string;
  messageEn: string;
}

interface SyncCallbacks {
  getSessionToken: () => string | null;
  getCsrfToken: () => string | null;
  setCsrfToken: (token: string | null) => void;
  getUiLanguage: () => "ar" | "en";
  onToast?: (ev: SyncToastEvent) => void;
  onSessionExpired?: () => void;
}

export interface ConnectivityConfig {
  failureThreshold?: number;
  recoveryThreshold?: number;
  probeTimeoutMs?: number;
  baseBackoffMs?: number;
  maxBackoffMs?: number;
  onlineHeartbeatMs?: number;
}

export const SYNC_COMPLETED_EVENT = "esnad:sync-completed";

export function describeMutationAction(
  method: string,
  path: string
): { labelAr: string; labelEn: string; section: string } {
  const clean = path.split("?")[0];
  if (clean === "/candidates" && method === "POST") {
    return { labelAr: "تسجيل مرشح جديد", labelEn: "Register new candidate", section: "candidates" };
  }
  if (/^\/candidates\/[^/]+$/.test(clean) && method === "PATCH") {
    return { labelAr: "تحديث بيانات مرشح", labelEn: "Update candidate profile", section: "candidates" };
  }
  if (clean === "/documents/upload" && method === "POST") {
    return { labelAr: "رفع مستند مرشح", labelEn: "Upload candidate document", section: "candidates" };
  }
  if (/^\/candidates\/[^/]+\/internal-interview$/.test(clean)) {
    return { labelAr: "تقييم مقابلة داخلية لمرشح", labelEn: "Log internal candidate evaluation", section: "candidates" };
  }
  if (clean === "/customers" && method === "POST") {
    return { labelAr: "تسجيل عميل جديد", labelEn: "Register new customer", section: "customers" };
  }
  if (/^\/customers\/[^/]+\/interactions$/.test(clean)) {
    return { labelAr: "توثيق تفاعل مع عميل", labelEn: "Log customer interaction", section: "customers" };
  }
  if (clean === "/requests" && method === "POST") {
    return { labelAr: "إنشاء طلب استقدام جديد", labelEn: "Create recruitment request", section: "requests" };
  }
  if (/^\/requests\/[^/]+\/line-items\/[^/]+\/adjust-quantity$/.test(clean)) {
    return { labelAr: "تعديل كمية طلب استقدام", labelEn: "Adjust request quantity", section: "requests" };
  }
  if (clean === "/offers" && method === "POST") {
    return { labelAr: "إرسال عرض مرشح لعميل", labelEn: "Create candidate offer", section: "matching" };
  }
  if (/^\/offers\/[^/]+\/accept$/.test(clean)) {
    return { labelAr: "اعتماد عرض وحجز مرشح", labelEn: "Accept offer & reserve candidate", section: "matching" };
  }
  if (/^\/offers\/[^/]+\/feedback$/.test(clean)) {
    return { labelAr: "تسجيل رد العميل على العرض", labelEn: "Record offer feedback", section: "matching" };
  }
  if (/^\/interviews\/schedule$/.test(clean)) {
    return { labelAr: "جدولة مقابلة جديدة", labelEn: "Schedule interview", section: "interviews" };
  }
  if (/^\/interviews\/[^/]+\/reschedule$/.test(clean)) {
    return { labelAr: "إعادة جدولة مقابلة", labelEn: "Reschedule interview", section: "interviews" };
  }
  if (/^\/interviews\/[^/]+\/outcome$/.test(clean)) {
    return { labelAr: "اعتماد نتيجة مقابلة", labelEn: "Record interview outcome", section: "interviews" };
  }
  if (/^\/interviews\/[^/]+\/cancel$/.test(clean)) {
    return { labelAr: "إلغاء مقابلة", labelEn: "Cancel interview", section: "interviews" };
  }
  if (/^\/procedures\/[^/]+\/stage$/.test(clean)) {
    return { labelAr: "تحديث مرحلة إجراء خارجي", labelEn: "Update external procedure stage", section: "procedures" };
  }
  if (/^\/procedures\/[^/]+\/complete-handover$/.test(clean)) {
    return { labelAr: "اعتماد محضر تسليم رسمي", labelEn: "Complete official handover", section: "procedures" };
  }
  if (clean === "/finance/quotes" && method === "POST") {
    return { labelAr: "إصدار عرض سعر", labelEn: "Create quotation", section: "finance" };
  }
  if (/^\/finance\/quotes\/[^/]+\/convert$/.test(clean)) {
    return { labelAr: "تحويل عرض سعر إلى فاتورة", labelEn: "Convert quote to invoice", section: "finance" };
  }
  if (clean === "/finance/invoices" && method === "POST") {
    return { labelAr: "إصدار فاتورة", labelEn: "Create invoice", section: "finance" };
  }
  if (clean === "/finance/payments" && method === "POST") {
    return { labelAr: "تسجيل دفعة مالية", labelEn: "Record payment", section: "finance" };
  }
  if (/^\/finance\/payments\/[^/]+\/reverse$/.test(clean)) {
    return { labelAr: "عكس قيد دفعة مالية", labelEn: "Reverse payment entry", section: "finance" };
  }
  if (clean === "/finance/expenses" && method === "POST") {
    return { labelAr: "تسجيل مصروف تشغيلي", labelEn: "Record operational expense", section: "finance" };
  }
  if (/^\/finance\/candidate-accounts\/[^/]+\/repayments$/.test(clean)) {
    return { labelAr: "تسجيل سداد ذمة مرشح", labelEn: "Record candidate repayment", section: "finance" };
  }
  if (clean.startsWith("/finance/payroll")) {
    return { labelAr: "تحديث أو صرف رواتب الموظفين", labelEn: "Update or pay payroll", section: "finance" };
  }
  if (clean.startsWith("/candidates")) {
    return {
      labelAr: method === "POST" ? "إضافة أو تحديث ملف مرشح" : method === "DELETE" ? "حذف ملف مرشح" : "تحديث بيانات مرشح",
      labelEn: "Candidate operation",
      section: "candidates",
    };
  }
  if (clean.startsWith("/customers")) {
    return {
      labelAr: method === "POST" ? "إضافة عميل جديد" : "تحديث بيانات عميل",
      labelEn: "Customer operation",
      section: "customers",
    };
  }
  if (clean.startsWith("/requests")) {
    return {
      labelAr: method === "POST" ? "إنشاء طلب استقدام جديد" : "تحديث طلب استقدام",
      labelEn: "Request operation",
      section: "requests",
    };
  }
  if (clean.startsWith("/interviews")) {
    return { labelAr: "تحديث بيانات مقابلة", labelEn: "Update interview", section: "interviews" };
  }
  if (clean.startsWith("/reminders")) {
    return {
      labelAr: method === "DELETE" ? "حذف تذكير شخصي" : method === "PATCH" ? "تحديث تذكير شخصي" : "إنشاء تذكير شخصي",
      labelEn: method === "DELETE" ? "Delete reminder" : method === "PATCH" ? "Update reminder" : "Create reminder",
      section: "notifications",
    };
  }
  if (clean.startsWith("/notifications")) {
    return { labelAr: "تحديث حالة الإشعارات", labelEn: "Update notification status", section: "notifications" };
  }
  if (clean.startsWith("/support/tickets")) {
    return { labelAr: "تحديث تذكرة دعم فني", labelEn: "Support ticket action", section: "support" };
  }
  if (clean.startsWith("/reports/custom")) {
    return { labelAr: "حفظ تقرير مخصص", labelEn: "Save custom report", section: "reports" };
  }
  if (clean === "/office" && method === "PATCH") {
    return { labelAr: "تحديث بيانات المكتب", labelEn: "Update office profile", section: "office" };
  }
  return {
    labelAr:
      method === "POST"
        ? "إضافة سجل في النظام"
        : method === "DELETE"
          ? "حذف سجل من النظام"
          : "تحديث بيانات النظام",
    labelEn: method === "POST" ? "Create system record" : method === "DELETE" ? "Delete system record" : "Update system data",
    section: "dashboard",
  };
}

function getCachePrefixForMutationPath(path: string): string[] {
  const clean = path.split("?")[0];
  const segments = clean.split("/").filter(Boolean);
  const root = segments[0] ? `/${segments[0]}` : "/";
  const prefixes = [root, "/dashboard"];
  if (root === "/procedures" || root === "/offers" || root === "/interviews") {
    prefixes.push("/requests", "/candidates", "/finance", "/notifications");
  }
  if (root === "/finance") {
    prefixes.push("/reports");
  }
  return Array.from(new Set(prefixes));
}

export class OfflineSyncManager {
  private readonly tabId = `tab-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  private broadcastChannel: BroadcastChannel | null = null;
  private listeners = new Set<() => void>();
  private callbacks: SyncCallbacks = {
    getSessionToken: () => null,
    getCsrfToken: () => null,
    setCsrfToken: () => {},
    getUiLanguage: () => "ar",
  };

  private snapshot: SyncSnapshot = {
    networkStatus:
      typeof navigator !== "undefined" && navigator.onLine === false ? "offline" : "online",
    connectivityState:
      typeof navigator !== "undefined" && navigator.onLine === false
        ? "INTERNET_OFFLINE"
        : "INTERNET_ONLINE",
    isOffline: typeof navigator !== "undefined" && navigator.onLine === false,
    isSyncing: false,
    activeUserId: null,
    queue: [],
    drafts: [],
    pendingCount: 0,
    conflictCount: 0,
    rejectedCount: 0,
    deadLetterCount: 0,
    attentionCount: 0,
    lastSyncedAt: null,
    servingCachedData: false,
    consecutiveFailures: 0,
    consecutiveSuccesses: 0,
    lastProbeAt: null,
    lastProbeError: null,
    backoffMs: 0,
  };

  private seqCounter = Date.now();
  private activeSyncPromise: Promise<{ synced: number; conflicts: number; rejected: number }> | null =
    null;
  private activeProbePromise: Promise<boolean> | null = null;
  private probeSeq = 0;
  private latestCompletedProbeSeq = 0;
  private serverReachable =
    typeof navigator !== "undefined" && navigator.onLine === false ? false : true;
  private authExpired = false;
  private lastSyncFailed = false;
  private connectivityConfig: Required<ConnectivityConfig> = {
    failureThreshold: 2,
    recoveryThreshold: 1,
    probeTimeoutMs: 10_000,
    baseBackoffMs: 4_000,
    maxBackoffMs: 60_000,
    onlineHeartbeatMs: 30_000,
  };

  constructor(config?: ConnectivityConfig) {
    if (config) {
      this.connectivityConfig = { ...this.connectivityConfig, ...config };
    }
    if (typeof BroadcastChannel !== "undefined") {
      try {
        this.broadcastChannel = new BroadcastChannel("wasit_offline_sync_v1");
        (this.broadcastChannel as unknown as { unref?: () => void }).unref?.();
        this.broadcastChannel.onmessage = (ev: MessageEvent<{ type?: string; userId?: string; tabId?: string }>) => {
          const d = ev?.data;
          if (d?.type === "QUEUE_UPDATED" && d.tabId !== this.tabId && d.userId && d.userId === this.snapshot.activeUserId) {
            void this.reloadUserState(d.userId);
          }
        };
      } catch {
        this.broadcastChannel = null;
      }
    }
    if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
      window.addEventListener("storage", (ev: StorageEvent) => {
        if (ev.key === "wasit_sync_bc_v1" && ev.newValue) {
          try {
            const d = JSON.parse(ev.newValue) as { type?: string; userId?: string; tabId?: string };
            if (d?.type === "QUEUE_UPDATED" && d.tabId !== this.tabId && d.userId && d.userId === this.snapshot.activeUserId) {
              void this.reloadUserState(d.userId);
            }
          } catch {
            // ignore
          }
        }
      });
    }
  }

  private notifyCrossTabQueueUpdated(userId: string): void {
    const payload = { type: "QUEUE_UPDATED", userId, tabId: this.tabId, at: Date.now() };
    try {
      this.broadcastChannel?.postMessage(payload);
    } catch {
      // ignore
    }
    try {
      if (typeof globalThis.localStorage !== "undefined") {
        globalThis.localStorage.setItem("wasit_sync_bc_v1", JSON.stringify(payload));
      }
    } catch {
      // ignore
    }
  }

  private async runWithCrossTabLock<T>(fn: () => Promise<T>, fallbackValue: T): Promise<T> {
    const navWithLocks =
      typeof navigator !== "undefined"
        ? (navigator as unknown as {
            locks?: {
              request: <R>(
                name: string,
                opts: { ifAvailable?: boolean },
                cb: (lock: unknown) => Promise<R>
              ) => Promise<R>;
            };
          })
        : null;

    if (navWithLocks?.locks && typeof navWithLocks.locks.request === "function") {
      return navWithLocks.locks.request("wasit_offline_sync_lock", { ifAvailable: true }, async (lock) => {
        if (!lock) return fallbackValue;
        return fn();
      });
    }

    // Fallback: localStorage lease lock with 15s TTL (auto-recovers if another tab closes mid-sync)
    const lockKey = "wasit_sync_lock_v1";
    const storage = typeof globalThis.localStorage !== "undefined" ? globalThis.localStorage : null;
    if (storage) {
      const nowMs = Date.now();
      try {
        const raw = storage.getItem(lockKey);
        if (raw) {
          const parsed = JSON.parse(raw) as { tabId?: string; expiresAt?: number };
          if (parsed.tabId && parsed.tabId !== this.tabId && (parsed.expiresAt || 0) > nowMs) {
            return fallbackValue;
          }
        }
        storage.setItem(lockKey, JSON.stringify({ tabId: this.tabId, expiresAt: nowMs + 15_000 }));
      } catch {
        // proceed if storage blocked
      }
    }

    try {
      return await fn();
    } finally {
      if (storage) {
        try {
          const raw = storage.getItem(lockKey);
          if (raw) {
            const parsed = JSON.parse(raw) as { tabId?: string };
            if (parsed.tabId === this.tabId) {
              storage.removeItem(lockKey);
            }
          }
        } catch {
          // ignore
        }
      }
    }
  }

  configure(partial: Partial<SyncCallbacks> & { connectivity?: ConnectivityConfig }): void {
    const { connectivity, ...cb } = partial;
    this.callbacks = { ...this.callbacks, ...cb };
    if (connectivity) {
      this.connectivityConfig = { ...this.connectivityConfig, ...connectivity };
    }
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): SyncSnapshot => this.snapshot;

  private deriveConnectivityState(params: {
    browserOffline: boolean;
    networkStatus: NetworkStatus;
    isSyncing: boolean;
    activeUserId: string | null;
    pendingCount: number;
    conflictCount: number;
    rejectedCount: number;
    deadLetterCount: number;
  }): UnifiedConnectivityState {
    if (params.browserOffline) return "INTERNET_OFFLINE";
    if (this.authExpired) return "AUTHENTICATION_EXPIRED";
    if (params.networkStatus === "reconnecting") return "RECOVERING";
    if (!this.serverReachable || params.networkStatus === "offline") return "SERVER_UNREACHABLE";
    if (
      params.conflictCount > 0 ||
      params.rejectedCount > 0 ||
      params.deadLetterCount > 0 ||
      this.lastSyncFailed
    ) {
      return "SYNC_FAILED";
    }
    if (params.pendingCount > 0 || params.isSyncing) return "SYNC_PENDING";
    if (params.activeUserId) return "SYNC_CONNECTED";
    return this.snapshot.lastProbeAt ? "SERVER_REACHABLE" : "INTERNET_ONLINE";
  }

  private updateSnapshot(patch: Partial<SyncSnapshot>): void {
    const nextQueue = patch.queue ?? this.snapshot.queue;
    const pendingCount = nextQueue.filter(
      (q) => q.status === "PENDING" || q.status === "SYNCING"
    ).length;
    const conflictCount = nextQueue.filter((q) => q.status === "CONFLICT").length;
    const rejectedCount = nextQueue.filter((q) => q.status === "REJECTED").length;
    const deadLetterCount = nextQueue.filter((q) => q.status === "DEAD_LETTER").length;
    const browserOffline = typeof navigator !== "undefined" && navigator.onLine === false;
    const networkStatus: NetworkStatus = browserOffline
      ? "offline"
      : (patch.networkStatus ?? this.snapshot.networkStatus);
    const isSyncing =
      patch.isSyncing !== undefined
        ? patch.isSyncing
        : this.activeSyncPromise
          ? this.snapshot.isSyncing
          : false;
    const activeUserId =
      patch.activeUserId !== undefined ? patch.activeUserId : this.snapshot.activeUserId;

    const connectivityState =
      patch.connectivityState ??
      this.deriveConnectivityState({
        browserOffline,
        networkStatus,
        isSyncing,
        activeUserId,
        pendingCount,
        conflictCount,
        rejectedCount,
        deadLetterCount,
      });

    this.snapshot = {
      ...this.snapshot,
      ...patch,
      queue: nextQueue,
      networkStatus,
      connectivityState,
      isOffline: networkStatus === "offline",
      pendingCount,
      conflictCount,
      rejectedCount,
      deadLetterCount,
      attentionCount: pendingCount + conflictCount + rejectedCount + deadLetterCount,
    };

    for (const l of this.listeners) {
      l();
    }
  }

  private recordProbeFailure(reason: string, forceOffline = false): boolean {
    const browserOffline = typeof navigator !== "undefined" && navigator.onLine === false;
    const nextFailures = this.snapshot.consecutiveFailures + 1;
    const nextBackoff = computeBackoffMs(
      nextFailures,
      this.connectivityConfig.baseBackoffMs,
      this.connectivityConfig.maxBackoffMs
    );
    const shouldMarkOffline =
      browserOffline || forceOffline || nextFailures >= this.connectivityConfig.failureThreshold;

    if (shouldMarkOffline) {
      this.serverReachable = false;
    }

    this.updateSnapshot({
      networkStatus: shouldMarkOffline ? "offline" : this.snapshot.networkStatus,
      consecutiveFailures: nextFailures,
      consecutiveSuccesses: 0,
      lastProbeAt: new Date().toISOString(),
      lastProbeError: reason,
      backoffMs: nextBackoff,
    });
    return shouldMarkOffline;
  }

  private recordProbeSuccess(options: { manual?: boolean; authExpired?: boolean } = {}): boolean {
    const wasUnreachable = !this.serverReachable || this.snapshot.isOffline;
    const nextSuccesses = this.snapshot.consecutiveSuccesses + 1;
    const needed = options.manual ? 1 : this.connectivityConfig.recoveryThreshold;
    const confirmed = !wasUnreachable || nextSuccesses >= needed;

    this.authExpired = Boolean(options.authExpired);

    if (confirmed) {
      this.serverReachable = true;
      this.updateSnapshot({
        networkStatus: "online",
        servingCachedData: false,
        consecutiveFailures: 0,
        consecutiveSuccesses: nextSuccesses,
        lastProbeAt: new Date().toISOString(),
        lastProbeError: null,
        backoffMs: 0,
      });
      return true;
    }

    // Recovery confirmation in progress (first success after being SERVER_UNREACHABLE)
    this.updateSnapshot({
      networkStatus: "reconnecting",
      consecutiveFailures: 0,
      consecutiveSuccesses: nextSuccesses,
      lastProbeAt: new Date().toISOString(),
      lastProbeError: null,
      backoffMs: Math.min(2000, this.connectivityConfig.baseBackoffMs),
    });
    return false;
  }

  setNetworkStatus(status: NetworkStatus, options?: { force?: boolean }): void {
    const browserOffline = typeof navigator !== "undefined" && navigator.onLine === false;
    if (browserOffline || (status === "offline" && options?.force)) {
      const prevOffline = this.snapshot.isOffline;
      this.serverReachable = false;
      this.updateSnapshot({
        networkStatus: "offline",
        consecutiveFailures: Math.max(
          this.connectivityConfig.failureThreshold,
          this.snapshot.consecutiveFailures + 1
        ),
        consecutiveSuccesses: 0,
        lastProbeError: browserOffline ? "navigator.onLine=false" : "forced offline",
      });
      void prevOffline;
      return;
    }

    if (status === "offline") {
      // Single transient failure from apiRequest does not immediately flip to offline
      this.recordProbeFailure("transient network failure", false);
      return;
    }

    const prevOffline = this.snapshot.isOffline;
    if (status === "online") {
      this.serverReachable = true;
      this.authExpired = false;
      this.updateSnapshot({
        networkStatus: "online",
        servingCachedData: false,
        consecutiveFailures: 0,
        consecutiveSuccesses: Math.max(1, this.snapshot.consecutiveSuccesses),
        lastProbeError: null,
        backoffMs: 0,
      });
      if (prevOffline && this.snapshot.activeUserId) {
        void this.syncNow({ silentIfEmpty: true });
      }
      return;
    }

    if (this.snapshot.networkStatus !== status) {
      this.updateSnapshot({ networkStatus: status });
    }
  }

  markServingCachedData(): void {
    if (!this.snapshot.servingCachedData) {
      this.updateSnapshot({ servingCachedData: true });
    }
  }

  clearServingCachedData(): void {
    if (this.snapshot.servingCachedData) {
      this.updateSnapshot({ servingCachedData: false });
    }
  }

  async setActiveUser(userId: string | null): Promise<void> {
    if (this.snapshot.activeUserId === userId && userId !== null) {
      this.authExpired = false;
      await this.reloadUserState(userId);
      return;
    }

    if (!userId) {
      this.authExpired = false;
      this.lastSyncFailed = false;
      this.updateSnapshot({
        activeUserId: null,
        queue: [],
        drafts: [],
        servingCachedData: false,
      });
      return;
    }

    this.authExpired = false;
    this.lastSyncFailed = false;
    this.updateSnapshot({ activeUserId: userId });
    await this.reloadUserState(userId);

    // If pending mutations survived an offline page reload and we are now online, flush automatically
    if (!this.snapshot.isOffline && this.snapshot.pendingCount > 0) {
      void this.syncNow({ silentIfEmpty: true });
    }
  }

  async reloadUserState(userId?: string): Promise<void> {
    const uid = userId ?? this.snapshot.activeUserId;
    if (!uid) return;
    const [queue, drafts] = await Promise.all([
      listQueueByUser(uid),
      listDraftsByUser(uid),
    ]);
    // Recover any item stuck in SYNCING across an abrupt page reload back to PENDING
    const normalizedQueue: OfflineQueueItem[] = [];
    for (const item of queue) {
      if (item.status === "SYNCING") {
        const reset: OfflineQueueItem = { ...item, status: "PENDING" };
        await putQueueItem(reset);
        normalizedQueue.push(reset);
      } else {
        normalizedQueue.push(item);
      }
    }
    if (normalizedQueue.length > 0) {
      const maxSeq = normalizedQueue.reduce((m, it) => Math.max(m, it.seq), this.seqCounter);
      this.seqCounter = Math.max(this.seqCounter, maxSeq);
    }
    this.updateSnapshot({
      queue: normalizedQueue,
      drafts,
      ...(this.activeSyncPromise ? {} : { isSyncing: false }),
    });
  }

  async refreshDrafts(): Promise<void> {
    const uid = this.snapshot.activeUserId;
    if (!uid) return;
    const drafts = await listDraftsByUser(uid);
    this.updateSnapshot({ drafts });
  }

  async discardDraft(formId: string): Promise<void> {
    const uid = this.snapshot.activeUserId;
    if (!uid) return;
    await deleteDraft(uid, formId);
    await this.refreshDrafts();
  }

  async handleLogoutCleanup(userId: string | null): Promise<void> {
    if (userId) {
      await clearAllUserOfflineData(userId);
    }
    this.updateSnapshot({
      activeUserId: null,
      queue: [],
      drafts: [],
      servingCachedData: false,
      lastSyncedAt: null,
    });
  }

  async enqueueMutation(params: {
    method: "POST" | "PATCH" | "PUT" | "DELETE";
    path: string;
    body?: unknown;
    idempotencyKey: string;
    expectedUpdatedAt?: string;
    offlineLabel?: { ar: string; en: string };
    actorName?: string;
    deferredVerify?: OfflineQueueItem["deferredVerify"];
  }): Promise<OfflineQueueItem> {
    const uid = this.snapshot.activeUserId;
    if (!uid) {
      throw new Error("No authenticated user bound for offline queue");
    }

    const now = new Date().toISOString();
    this.seqCounter += 1;
    const inferred = describeMutationAction(params.method, params.path);
    const bodyObj =
      params.body && typeof params.body === "object" && !Array.isArray(params.body)
        ? (params.body as Record<string, unknown>)
        : null;
    let richAr = params.offlineLabel?.ar || inferred.labelAr;
    if (bodyObj) {
      const parts: string[] = [];
      if (typeof bodyObj.category === "string" && bodyObj.category.trim()) parts.push(bodyObj.category.trim());
      if (typeof bodyObj.profession === "string" && bodyObj.profession.trim()) parts.push(bodyObj.profession.trim());
      if (typeof bodyObj.nationality === "string" && bodyObj.nationality.trim()) parts.push(bodyObj.nationality.trim());
      if (typeof bodyObj.amountSar === "number") parts.push(`المبلغ: ${bodyObj.amountSar.toLocaleString("en-US")} ر.س`);
      if (typeof bodyObj.reason === "string" && bodyObj.reason.trim()) parts.push(`السبب: ${bodyObj.reason.trim()}`);
      if (parts.length > 0 && !richAr.includes("—")) {
        richAr = `${richAr} — ${parts.join(" · ")}`;
      }
    }
    const id =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `q-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

    const resolvedActorName =
      params.actorName ||
      (typeof window !== "undefined"
        ? window.sessionStorage.getItem("wasit_active_user_name") || undefined
        : undefined);

    const item: OfflineQueueItem = {
      id,
      seq: this.seqCounter,
      userId: uid,
      method: params.method,
      path: params.path,
      body: params.body,
      idempotencyKey: params.idempotencyKey,
      correlationId: `corr-${id}`,
      payloadVersion: 1,
      clientTimestamp: now,
      expectedUpdatedAt: params.expectedUpdatedAt,
      labelAr: richAr,
      labelEn: params.offlineLabel?.en || inferred.labelEn,
      actorName: resolvedActorName,
      section: inferred.section,
      status: "PENDING",
      attempts: 0,
      deferredVerify: params.deferredVerify,
      createdAt: now,
      updatedAt: now,
    };

    await putQueueItem(item);
    await this.reloadUserState(uid);
    this.notifyCrossTabQueueUpdated(uid);
    return item;
  }

  async checkConnectivityAndSync(manual = false): Promise<boolean> {
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      this.setNetworkStatus("offline", { force: true });
      return false;
    }

    if (this.activeProbePromise && !manual) {
      return this.activeProbePromise;
    }

    const mySeq = ++this.probeSeq;

    const runProbe = async (): Promise<boolean> => {
      const startedOffline = this.snapshot.isOffline;
      if (manual && startedOffline) {
        this.updateSnapshot({ networkStatus: "reconnecting" });
      }

      const controller = new AbortController();
      const timer = globalThis.setTimeout(
        () => controller.abort(),
        this.connectivityConfig.probeTimeoutMs
      );
      try {
        const headers: Record<string, string> = { Accept: "application/json" };
        const bearer = this.callbacks.getSessionToken();
        if (bearer) headers["Authorization"] = `Bearer ${bearer}`;

        const endpoint =
          this.snapshot.activeUserId || bearer
            ? `/api/sync/ping?_t=${Date.now()}`
            : `/api/health?_t=${Date.now()}`;

        const res = await fetch(endpoint, {
          method: "GET",
          cache: "no-store",
          credentials: "include",
          headers,
          signal: controller.signal,
        });

        // Stale-response sequence guard: ignore if a newer probe has already started or completed
        if (mySeq < this.probeSeq || mySeq < this.latestCompletedProbeSeq) {
          return this.serverReachable;
        }
        this.latestCompletedProbeSeq = mySeq;

        if (res.ok) {
          try {
            const data = (await res.json()) as { csrfToken?: string; userId?: string };
            if (data.csrfToken) {
              this.callbacks.setCsrfToken(data.csrfToken);
            }
          } catch {
            // ignore JSON parse issues
          }
          const confirmed = this.recordProbeSuccess({ manual, authExpired: false });
          if (confirmed && this.snapshot.pendingCount > 0) {
            await this.syncNow({ silentIfEmpty: !manual });
          } else if (confirmed && startedOffline && manual) {
            this.callbacks.onToast?.({
              id: "network-status",
              durationMs: 4000,
              tone: "success",
              messageAr: "تمت استعادة الاتصال بالخادم بنجاح",
              messageEn: "Server connection restored",
            });
          }
          return confirmed;
        }

        if (res.status === 401) {
          // Server IS reachable, session simply needs re-authentication
          this.recordProbeSuccess({ manual: true, authExpired: true });
          if (this.snapshot.activeUserId) {
            this.callbacks.onSessionExpired?.();
          }
          return true;
        }

        // 5xx -> threshold-gated server failure (single 5xx does not flicker UI offline)
        if (res.status >= 500) {
          this.recordProbeFailure(`HTTP ${res.status}`, false);
          return false;
        }

        const confirmed = this.recordProbeSuccess({ manual, authExpired: false });
        return confirmed;
      } catch (err) {
        if (mySeq < this.probeSeq || mySeq < this.latestCompletedProbeSeq) {
          return this.serverReachable;
        }
        this.latestCompletedProbeSeq = mySeq;
        const reason =
          err instanceof Error ? `${err.name}: ${err.message}` : "network probe error";
        this.recordProbeFailure(reason, false);
        return false;
      } finally {
        globalThis.clearTimeout(timer);
      }
    };

    const promise = runProbe().finally(() => {
      if (this.activeProbePromise === promise) {
        this.activeProbePromise = null;
      }
    });
    this.activeProbePromise = promise;
    return promise;
  }

  /**
   * Multi-trigger connectivity monitor with:
   *  - Consecutive-failure threshold & recovery confirmation (zero single-probe flickering)
   *  - Jittered bounded exponential backoff while unreachable/recovering
   *  - Pausing nonessential background polling when `document.hidden` is true
   *  - Automatic reconciliation on tab visibility restore & network restore
   */
  startNetworkMonitor(options: { onOfflineTransition?: () => void } = {}): () => void {
    if (typeof window === "undefined") return () => {};

    let disposed = false;
    const retryTimers = new Set<ReturnType<typeof globalThis.setTimeout>>();
    let pollTimer: ReturnType<typeof globalThis.setTimeout> | null = null;
    let offlineToastTimer: ReturnType<typeof globalThis.setTimeout> | null = null;
    let onlineToastTimer: ReturnType<typeof globalThis.setTimeout> | null = null;
    let lastReconcileAt = 0;

    const clearRetryTimers = () => {
      for (const id of retryTimers) {
        globalThis.clearTimeout(id);
      }
      retryTimers.clear();
    };

    const clearPollTimer = () => {
      if (pollTimer !== null) {
        globalThis.clearTimeout(pollTimer);
        pollTimer = null;
      }
    };

    const cancelTransitionToasts = () => {
      if (offlineToastTimer !== null) {
        globalThis.clearTimeout(offlineToastTimer);
        offlineToastTimer = null;
      }
      if (onlineToastTimer !== null) {
        globalThis.clearTimeout(onlineToastTimer);
        onlineToastTimer = null;
      }
    };

    const scheduleOfflineToast = () => {
      if (onlineToastTimer !== null) {
        globalThis.clearTimeout(onlineToastTimer);
        onlineToastTimer = null;
      }
      if (offlineToastTimer !== null) return;
      offlineToastTimer = globalThis.setTimeout(() => {
        offlineToastTimer = null;
        if (!disposed && this.snapshot.isOffline) {
          options.onOfflineTransition?.();
        }
      }, 3500);
    };

    const scheduleOnlineToast = () => {
      if (offlineToastTimer !== null) {
        globalThis.clearTimeout(offlineToastTimer);
        offlineToastTimer = null;
      }
      if (onlineToastTimer !== null) return;
      onlineToastTimer = globalThis.setTimeout(() => {
        onlineToastTimer = null;
        if (!disposed && !this.snapshot.isOffline && this.snapshot.pendingCount === 0) {
          this.callbacks.onToast?.({
            id: "network-status",
            durationMs: 4000,
            tone: "success",
            messageAr: "تمت استعادة الاتصال بالخادم بنجاح",
            messageEn: "Server connection restored",
          });
        }
      }, 3500);
    };

    const isTabHidden = () =>
      typeof document !== "undefined" &&
      (document.hidden === true || document.visibilityState === "hidden");

    const scheduleNextPoll = () => {
      clearPollTimer();
      if (disposed || isTabHidden()) return;

      let delayMs = this.connectivityConfig.onlineHeartbeatMs;
      if (
        this.snapshot.isOffline ||
        this.snapshot.connectivityState === "RECOVERING" ||
        this.snapshot.consecutiveFailures > 0
      ) {
        delayMs =
          this.snapshot.backoffMs > 0
            ? this.snapshot.backoffMs
            : computeBackoffMs(
                Math.max(1, this.snapshot.consecutiveFailures),
                this.connectivityConfig.baseBackoffMs,
                this.connectivityConfig.maxBackoffMs
              );
      }

      pollTimer = globalThis.setTimeout(() => {
        pollTimer = null;
        if (disposed || isTabHidden()) return;

        if (typeof navigator !== "undefined" && navigator.onLine === false) {
          if (!this.snapshot.isOffline) {
            this.setNetworkStatus("offline", { force: true });
          }
          scheduleNextPoll();
          return;
        }

        const wasOffline = this.snapshot.isOffline;
        void this.checkConnectivityAndSync(false).then((reachable) => {
          if (disposed) return;
          if (!wasOffline && this.snapshot.isOffline) {
            scheduleOfflineToast();
          } else if (wasOffline && reachable && this.snapshot.pendingCount === 0) {
            scheduleOnlineToast();
          }
          scheduleNextPoll();
        });
      }, delayMs);
    };

    const probeWithQuickRetry = () => {
      if (disposed || isTabHidden()) return;
      clearRetryTimers();

      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        this.setNetworkStatus("offline", { force: true });
        scheduleOfflineToast();
        scheduleNextPoll();
        return;
      }

      const wasOfflineBeforeProbe = this.snapshot.isOffline;
      lastReconcileAt = Date.now();
      void this.checkConnectivityAndSync(false).then((reachable) => {
        if (disposed) return;
        if (reachable) {
          if (wasOfflineBeforeProbe && this.snapshot.pendingCount === 0) {
            scheduleOnlineToast();
          }
          scheduleNextPoll();
          return;
        }
        if (!wasOfflineBeforeProbe && this.snapshot.isOffline) {
          scheduleOfflineToast();
        }
        // If recovering or confirming consecutive failure, schedule one bounded follow-up probe
        const tid = globalThis.setTimeout(() => {
          retryTimers.delete(tid);
          if (disposed || isTabHidden()) return;
          if (typeof navigator !== "undefined" && !navigator.onLine) return;
          const stillOffline = this.snapshot.isOffline;
          void this.checkConnectivityAndSync(false).then((ok) => {
            if (!disposed && ok && stillOffline && this.snapshot.pendingCount === 0) {
              scheduleOnlineToast();
            }
            if (!disposed) scheduleNextPoll();
          });
        }, 1500);
        retryTimers.add(tid);
      });
    };

    const handleOffline = () => {
      clearRetryTimers();
      clearPollTimer();
      const wasOffline = this.snapshot.isOffline;
      this.setNetworkStatus("offline", { force: true });
      if (!wasOffline) {
        scheduleOfflineToast();
      }
      scheduleNextPoll();
    };

    const handleOnline = () => {
      probeWithQuickRetry();
    };

    const handleVisibilityChange = () => {
      if (isTabHidden()) {
        // Pause nonessential background polling while tab is hidden
        clearRetryTimers();
        clearPollTimer();
        return;
      }
      // Tab visibility restored -> reconcile connectivity & pending queue
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        this.setNetworkStatus("offline", { force: true });
        scheduleNextPoll();
      } else {
        probeWithQuickRetry();
      }
    };

    const handleFocus = () => {
      if (isTabHidden()) return;
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        this.setNetworkStatus("offline", { force: true });
        return;
      }
      const needsReconcile =
        this.snapshot.isOffline ||
        this.snapshot.connectivityState === "RECOVERING" ||
        this.snapshot.consecutiveFailures > 0 ||
        Date.now() - lastReconcileAt > 10_000;
      if (needsReconcile) {
        probeWithQuickRetry();
      }
    };

    window.addEventListener("offline", handleOffline);
    window.addEventListener("online", handleOnline);
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", handleVisibilityChange);
    }
    window.addEventListener("focus", handleFocus);

    const navConnection =
      typeof navigator !== "undefined"
        ? (
            navigator as Navigator & {
              connection?: {
                addEventListener?: (type: string, listener: () => void) => void;
                removeEventListener?: (type: string, listener: () => void) => void;
              };
            }
          ).connection
        : undefined;
    navConnection?.addEventListener?.("change", handleOnline);

    if (typeof navigator !== "undefined" && navigator.onLine && this.snapshot.isOffline) {
      probeWithQuickRetry();
    } else if (!isTabHidden()) {
      scheduleNextPoll();
    }

    return () => {
      disposed = true;
      clearRetryTimers();
      clearPollTimer();
      cancelTransitionToasts();
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("online", handleOnline);
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", handleVisibilityChange);
      }
      window.removeEventListener("focus", handleFocus);
      navConnection?.removeEventListener?.("change", handleOnline);
    };
  }

  async syncNow(options: { silentIfEmpty?: boolean } = {}): Promise<{
    synced: number;
    conflicts: number;
    rejected: number;
  }> {
    if (this.activeSyncPromise) return this.activeSyncPromise;

    const run = async () => {
      const uid = this.snapshot.activeUserId;
      if (!uid) return { synced: 0, conflicts: 0, rejected: 0 };

      await this.reloadUserState(uid);
      const pendingItems = this.snapshot.queue
        .filter((q) => q.status === "PENDING")
        .sort((a, b) => a.seq - b.seq || a.clientTimestamp.localeCompare(b.clientTimestamp));

      if (pendingItems.length === 0) {
        if (!options.silentIfEmpty) {
          this.callbacks.onToast?.({
            id: "network-status",
            durationMs: 4000,
            tone: "info",
            messageAr: "جميع العمليات متزامنة بالفعل مع الخادم",
            messageEn: "All operations are already synced with the server",
          });
        }
        return { synced: 0, conflicts: 0, rejected: 0 };
      }

      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        this.updateSnapshot({ networkStatus: "offline" });
        if (!options.silentIfEmpty) {
          this.callbacks.onToast?.({
            id: "network-status",
            durationMs: 4000,
            tone: "info",
            messageAr: "لا يوجد اتصال بالإنترنت حالياً — ستبدأ المزامنة فور عودة الشبكة",
            messageEn: "Currently offline — sync will run automatically once connectivity returns",
          });
        }
        return { synced: 0, conflicts: 0, rejected: 0 };
      }

      this.updateSnapshot({ isSyncing: true });

      let synced = 0;
      let conflicts = 0;
      let rejected = 0;
      let aiAccepted = 0;
      let aiRejected = 0;
      const aiRejectedReasons: string[] = [];

      try {
        // Step 1: Authenticated ping + fresh CSRF token verification before replaying mutations
        const pingHeaders: Record<string, string> = { Accept: "application/json" };
        const bearer = this.callbacks.getSessionToken();
        if (bearer) pingHeaders["Authorization"] = `Bearer ${bearer}`;

        let pingRes: Response;
        try {
          pingRes = await fetch("/api/sync/ping", {
            method: "GET",
            cache: "no-store",
            credentials: "include",
            headers: pingHeaders,
          });
        } catch {
          this.recordProbeFailure("syncNow ping failed", false);
          return { synced: 0, conflicts: 0, rejected: 0 };
        }

        if (pingRes.status === 401) {
          this.recordProbeSuccess({ manual: true, authExpired: true });
          this.callbacks.onToast?.({
            tone: "error",
            messageAr:
              "انتهت صلاحية الجلسة — تم الاحتفاظ بجميع العمليات المعلقة بأمان. يرجى تسجيل الدخول لاستكمال المزامنة.",
            messageEn:
              "Your session expired — all queued actions are safely preserved. Please sign in to resume syncing.",
          });
          this.callbacks.onSessionExpired?.();
          return { synced: 0, conflicts: 0, rejected: 0 };
        }

        if (!pingRes.ok) {
          this.recordProbeFailure(`syncNow ping HTTP ${pingRes.status}`, false);
          return { synced: 0, conflicts: 0, rejected: 0 };
        }

        try {
          const pingData = (await pingRes.json()) as { csrfToken?: string; userId?: string };
          if (pingData.csrfToken) {
            this.callbacks.setCsrfToken(pingData.csrfToken);
          }
          // Safety guard: never replay another user's queued items into the current session
          if (pingData.userId && pingData.userId !== uid) {
            return { synced: 0, conflicts: 0, rejected: 0 };
          }
        } catch {
          // continue
        }

        this.updateSnapshot({ networkStatus: "online", servingCachedData: false });

        // Step 2: Deterministic FIFO sequential replay
        for (const item of pendingItems) {
          const syncingItem: OfflineQueueItem = {
            ...item,
            status: "SYNCING",
            attempts: item.attempts + 1,
            updatedAt: new Date().toISOString(),
          };
          await putQueueItem(syncingItem);
          await this.reloadUserState(uid);

          const uiLang = this.callbacks.getUiLanguage();
          const headers: Record<string, string> = {
            Accept: "application/json",
            "Accept-Language": uiLang,
            "X-App-Language": uiLang,
            "X-Requested-With": "XMLHttpRequest",
            "Idempotency-Key": item.idempotencyKey,
            "X-Correlation-Id": item.correlationId || `corr-${item.id}`,
            "X-Offline-Queued": "true",
            "X-Client-Timestamp": item.clientTimestamp,
          };
          if (item.body !== undefined) {
            headers["Content-Type"] = "application/json";
          }
          if (item.expectedUpdatedAt) {
            headers["X-Expected-Updated-At"] = item.expectedUpdatedAt;
          }
          const activeBearer = this.callbacks.getSessionToken();
          if (activeBearer) headers["Authorization"] = `Bearer ${activeBearer}`;
          const csrf = this.callbacks.getCsrfToken();
          if (csrf) headers["x-csrf-token"] = csrf;

          // Deferred AI verification + document upload on reconnect
          if (item.deferredVerify) {
            const dv = item.deferredVerify;
            let verifyRes: Response;
            try {
              verifyRes = await fetch("/api/candidates/verify-document", {
                method: "POST",
                headers: {
                  ...headers,
                  "Content-Type": "application/json",
                },
                credentials: "include",
                body: JSON.stringify({
                  candidateId: dv.candidateId,
                  docType: dv.docType,
                  autoClassify: Boolean(dv.autoClassify),
                  fileName: dv.fileName,
                  mimeType: dv.mimeType,
                  contentBase64: dv.contentBase64,
                }),
              });
            } catch {
              await putQueueItem({
                ...syncingItem,
                status: "PENDING",
                lastError:
                  uiLang === "ar"
                    ? "انقطع الاتصال أثناء فحص المستند — سيتم إعادة المحاولة تلقائياً"
                    : "Connection lost during document verification — will retry automatically",
                updatedAt: new Date().toISOString(),
              });
              this.updateSnapshot({ networkStatus: "offline" });
              break;
            }

            if (verifyRes.status === 401) {
              await putQueueItem({
                ...syncingItem,
                status: "PENDING",
                lastStatusCode: 401,
                updatedAt: new Date().toISOString(),
              });
              this.callbacks.onSessionExpired?.();
              break;
            }

            if (verifyRes.status >= 500) {
              await putQueueItem({
                ...syncingItem,
                status: "PENDING",
                lastStatusCode: verifyRes.status,
                updatedAt: new Date().toISOString(),
              });
              break;
            }

            const vData = (await verifyRes.json().catch(() => ({}))) as {
              verified?: boolean;
              pendingAiVerification?: boolean;
              detectedDocType?: string;
              reasonAr?: string;
              error?: string;
              extracted?: {
                fullName?: string | null;
                nationality?: string | null;
                dateOfBirth?: string | null;
                passportNumber?: string | null;
              } | null;
            };

            if (vData.pendingAiVerification) {
              // Gemini still unreachable; keep pending for next reconnect check
              await putQueueItem({
                ...syncingItem,
                status: "PENDING",
                updatedAt: new Date().toISOString(),
              });
              continue;
            }

            if (!verifyRes.ok || !vData.verified) {
              const reason =
                vData.reasonAr ||
                vData.error ||
                (uiLang === "ar"
                  ? "المستند المرفوع لا يطابق فئة المستند المطلوبة"
                  : "Document failed AI verification");
              await putQueueItem({
                ...syncingItem,
                status: "REJECTED",
                lastStatusCode: verifyRes.status || 422,
                lastError: reason,
                lastErrorCode: "AI_VERIFICATION_REJECTED",
                updatedAt: new Date().toISOString(),
              });
              rejected += 1;
              aiRejected += 1;
              aiRejectedReasons.push(`${dv.fileName}: ${reason}`);
              continue;
            }

            const resolvedDocType =
              vData.detectedDocType && vData.detectedDocType !== "OTHER"
                ? vData.detectedDocType
                : dv.docType || "OTHER";
            const uploadBody = {
              ...(typeof item.body === "object" && item.body !== null
                ? (item.body as Record<string, unknown>)
                : {}),
              entityType: "CANDIDATE",
              entityId: dv.candidateId,
              docType: resolvedDocType,
              fileName: dv.fileName,
              mimeType: dv.mimeType,
              contentBase64: dv.contentBase64,
              verificationStatus: "verified",
            };

            let uploadRes: Response;
            try {
              uploadRes = await fetch(`/api${item.path}`, {
                method: item.method,
                headers: {
                  ...headers,
                  "Content-Type": "application/json",
                },
                credentials: "include",
                body: JSON.stringify(uploadBody),
              });
            } catch {
              await putQueueItem({
                ...syncingItem,
                status: "PENDING",
                updatedAt: new Date().toISOString(),
              });
              this.recordProbeFailure("syncNow document upload network error", false);
              break;
            }

            if (uploadRes.ok) {
              if (vData.extracted) {
                const patch: Record<string, unknown> = {};
                if (vData.extracted.fullName) patch.fullName = vData.extracted.fullName;
                if (vData.extracted.nationality) patch.nationality = vData.extracted.nationality;
                if (vData.extracted.dateOfBirth) patch.dateOfBirth = vData.extracted.dateOfBirth;
                if (vData.extracted.passportNumber) patch.passportNumber = vData.extracted.passportNumber;
                if (Object.keys(patch).length > 0) {
                  await fetch(`/api/candidates/${dv.candidateId}`, {
                    method: "PATCH",
                    headers: { ...headers, "Content-Type": "application/json" },
                    credentials: "include",
                    body: JSON.stringify(patch),
                  }).catch(() => {});
                }
              }
              await deleteQueueItem(item.id);
              synced += 1;
              aiAccepted += 1;
              const prefixes = getCachePrefixForMutationPath(item.path);
              for (const p of prefixes) {
                await invalidateReadCachePrefix(uid, p);
              }
              this.updateSnapshot({ lastSyncedAt: new Date().toISOString() });
              continue;
            }
          }

          let res: Response;
          try {
            res = await fetch(`/api${item.path}`, {
              method: item.method,
              headers,
              credentials: "include",
              body: item.body !== undefined ? JSON.stringify(item.body) : undefined,
            });
          } catch {
            // Network dropped mid-sync -> restore item to PENDING and stop cleanly
            await putQueueItem({
              ...syncingItem,
              status: "PENDING",
              lastError:
                uiLang === "ar"
                  ? "انقطع الاتصال أثناء المزامنة — سيتم إعادة المحاولة تلقائياً"
                  : "Connection lost during sync — will retry automatically",
              updatedAt: new Date().toISOString(),
            });
            this.recordProbeFailure("syncNow replay network error", false);
            break;
          }

          if (res.ok) {
            await deleteQueueItem(item.id);
            synced += 1;
            const prefixes = getCachePrefixForMutationPath(item.path);
            for (const p of prefixes) {
              await invalidateReadCachePrefix(uid, p);
            }
            void this.recordSyncActivity(item, "SYNCED");
            this.updateSnapshot({ lastSyncedAt: new Date().toISOString() });
            continue;
          }

          let errMsg =
            uiLang === "ar"
              ? `فشل تنفيذ العملية (${res.status})`
              : `Operation failed (${res.status})`;
          let errCode: string | undefined;
          try {
            const ct = res.headers.get("content-type") || "";
            if (ct.includes("application/json")) {
              const json = (await res.json()) as { error?: string; code?: string };
              if (json.error) errMsg = json.error;
              if (json.code) errCode = json.code;
            }
          } catch {
            // ignore
          }

          if (res.status === 401) {
            await putQueueItem({
              ...syncingItem,
              status: "PENDING",
              lastStatusCode: 401,
              lastError: errMsg,
              lastErrorCode: errCode,
              updatedAt: new Date().toISOString(),
            });
            this.recordProbeSuccess({ manual: true, authExpired: true });
            this.callbacks.onSessionExpired?.();
            break;
          }

          if (res.status === 409) {
            await putQueueItem({
              ...syncingItem,
              status: "CONFLICT",
              lastStatusCode: 409,
              lastError: errMsg,
              lastErrorCode: errCode || "CONCURRENCY_CONFLICT",
              updatedAt: new Date().toISOString(),
            });
            void this.recordSyncActivity(item, "FAILED", errMsg);
            conflicts += 1;
            continue;
          }

          if (res.status >= 400 && res.status < 500) {
            await putQueueItem({
              ...syncingItem,
              status: "REJECTED",
              lastStatusCode: res.status,
              lastError: errMsg,
              lastErrorCode: errCode || (res.status === 403 ? "FORBIDDEN" : "VALIDATION_ERROR"),
              updatedAt: new Date().toISOString(),
            });
            void this.recordSyncActivity(item, "FAILED", errMsg);
            rejected += 1;
            continue;
          }

          // 5xx transient server failure -> bound retries to 5 attempts before DEAD_LETTER
          const maxOfflineAttempts = 5;
          await putQueueItem({
            ...syncingItem,
            status: syncingItem.attempts >= maxOfflineAttempts ? "DEAD_LETTER" : "PENDING",
            lastStatusCode: res.status,
            lastError:
              syncingItem.attempts >= maxOfflineAttempts
                ? `${errMsg} (تم تجاوز الحد الأقصى للمحاولات — DEAD_LETTER)`
                : errMsg,
            lastErrorCode: syncingItem.attempts >= maxOfflineAttempts ? "DEAD_LETTER_MAX_RETRIES" : errCode || "SERVER_ERROR",
            updatedAt: new Date().toISOString(),
          });
          break;
        }

        await this.reloadUserState(uid);

        if (synced > 0 || aiAccepted > 0 || aiRejected > 0) {
          if (typeof window !== "undefined") {
            window.dispatchEvent(
              new CustomEvent(SYNC_COMPLETED_EVENT, { detail: { synced, conflicts, rejected } })
            );
          }
          const aiSummaryAr =
            aiAccepted > 0 || aiRejected > 0
              ? ` · فحص المستندات: مقبول ${aiAccepted}${aiRejected > 0 ? `، مرفوض ${aiRejected} (${aiRejectedReasons[0]})` : ""}`
              : "";
          const aiSummaryEn =
            aiAccepted > 0 || aiRejected > 0
              ? ` · AI docs: ${aiAccepted} accepted${aiRejected > 0 ? `, ${aiRejected} rejected (${aiRejectedReasons[0]})` : ""}`
              : "";

          if (conflicts === 0 && rejected === 0) {
            this.callbacks.onToast?.({
              id: "network-status",
              durationMs: 4000,
              tone: "success",
              messageAr:
                (synced === 1
                  ? "تمت مزامنة عملية واحدة معلّقة مع الخادم بنجاح"
                  : `تمت مزامنة ${synced} عمليات معلّقة مع الخادم بنجاح`) + aiSummaryAr,
              messageEn:
                (synced === 1
                  ? "1 pending action synced with the server"
                  : `${synced} pending actions synced with the server`) + aiSummaryEn,
            });
          } else {
            this.callbacks.onToast?.({
              id: "network-status",
              durationMs: 4000,
              tone: "info",
              messageAr:
                `تمت مزامنة ${synced} عملية، وتوجد ${conflicts + rejected} عملية تتطلب مراجعة في مركز المزامنة` +
                aiSummaryAr,
              messageEn:
                `Synced ${synced} action(s); ${conflicts + rejected} item(s) need your review in Sync Center` +
                aiSummaryEn,
            });
          }
        } else if (conflicts > 0 || rejected > 0) {
          this.callbacks.onToast?.({
            id: "network-status",
            durationMs: 4000,
            tone: "info",
            messageAr: `تعذر مزامنة ${conflicts + rejected} عملية — يرجى مراجعة مركز المزامنة`,
            messageEn: `${conflicts + rejected} queued action(s) need attention — please review Sync Center`,
          });
        }
      } finally {
        this.updateSnapshot({ isSyncing: false });
        this.notifyCrossTabQueueUpdated(uid);
      }

      return { synced, conflicts, rejected };
    };

    this.activeSyncPromise = this.runWithCrossTabLock(run, {
      synced: 0,
      conflicts: 0,
      rejected: 0,
    }).finally(() => {
      this.activeSyncPromise = null;
    });
    return this.activeSyncPromise;
  }

  async retryItem(id: string, options: { forceOverwrite?: boolean } = {}): Promise<void> {
    const uid = this.snapshot.activeUserId;
    if (!uid) return;
    const item = this.snapshot.queue.find((q) => q.id === id);
    if (!item) return;

    let nextBody = item.body;
    const allowForce = options.forceOverwrite && item.status === "CONFLICT";
    if (allowForce && nextBody && typeof nextBody === "object" && !Array.isArray(nextBody)) {
      const cloned = { ...(nextBody as Record<string, unknown>) };
      delete cloned.expectedUpdatedAt;
      nextBody = cloned;
    }

    const updated: OfflineQueueItem = {
      ...item,
      body: nextBody,
      status: "PENDING",
      expectedUpdatedAt: allowForce ? undefined : item.expectedUpdatedAt,
      lastError: undefined,
      lastStatusCode: undefined,
      lastErrorCode: undefined,
      updatedAt: new Date().toISOString(),
    };
    await putQueueItem(updated);
    await this.reloadUserState(uid);
    await this.syncNow({ silentIfEmpty: true });
  }

  async retryAllFailed(): Promise<void> {
    const uid = this.snapshot.activeUserId;
    if (!uid) return;
    const targets = this.snapshot.queue.filter(
      (q) => q.status === "CONFLICT" || q.status === "REJECTED" || q.status === "DEAD_LETTER"
    );
    for (const item of targets) {
      await putQueueItem({
        ...item,
        status: "PENDING",
        attempts: item.status === "DEAD_LETTER" ? 0 : item.attempts,
        lastError: undefined,
        lastStatusCode: undefined,
        lastErrorCode: undefined,
        updatedAt: new Date().toISOString(),
      });
    }
    await this.reloadUserState(uid);
    await this.syncNow({ silentIfEmpty: true });
  }

  async discardAllFailed(): Promise<number> {
    const uid = this.snapshot.activeUserId;
    if (!uid) return 0;
    const targets = this.snapshot.queue.filter(
      (q) => q.status === "CONFLICT" || q.status === "REJECTED" || q.status === "DEAD_LETTER"
    );
    for (const item of targets) {
      void this.recordSyncActivity(item, "DISCARDED");
      await deleteQueueItem(item.id);
    }
    await this.reloadUserState(uid);
    this.notifyCrossTabQueueUpdated(uid);
    return targets.length;
  }

  private async recordSyncActivity(
    item: OfflineQueueItem,
    outcome: "SYNCED" | "FAILED" | "DISCARDED",
    detailsAr?: string
  ): Promise<void> {
    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      const csrf = this.callbacks.getCsrfToken();
      if (csrf) headers["x-csrf-token"] = csrf;
      await fetch("/api/audit-logs/sync-event", {
        method: "POST",
        headers,
        credentials: "include",
        body: JSON.stringify({
          actionLabelAr: item.labelAr,
          outcome,
          sectionLabelAr: item.section,
          detailsAr: detailsAr ? detailsAr.slice(0, 350) : undefined,
          actorName: item.actorName,
        }),
      });
    } catch {
      // ignore offline telemetry failure
    }
  }

  async discardItem(id: string): Promise<void> {
    const uid = this.snapshot.activeUserId;
    if (!uid) return;
    const item = this.snapshot.queue.find((q) => q.id === id);
    if (item) void this.recordSyncActivity(item, "DISCARDED");
    await deleteQueueItem(id);
    await this.reloadUserState(uid);
  }
}

export const syncManager = new OfflineSyncManager();

export function useSyncState(): SyncSnapshot {
  return useSyncExternalStore(syncManager.subscribe, syncManager.getSnapshot);
}
