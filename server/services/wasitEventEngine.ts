import fs from "fs";
import path from "path";
import crypto from "crypto";
import type {
  EventCorrelationAlert,
  EventCoverageDomainEntry,
  EventSyncState,
  PermissionCode,
  SyncControlCenterSnapshot,
  WasitDomainEvent,
  WasitEventDomain,
} from "../../src/shared/types.ts";
import {
  createDefaultEventSyncState,
  getActiveStorageDir,
  getStore,
  saveStore,
} from "../store.ts";
import { matchesCountryScope } from "../middleware/auth.ts";

export interface EmitDomainEventInput {
  eventType: string;
  domain: WasitEventDomain;
  entityType: string;
  entityId: string;
  actorUserId?: string | null;
  countryScope?: string | null;
  correlationId?: string | null;
  causationId?: string | null;
  dedupKey?: string | null;
  payload?: Record<string, unknown>;
  eventVersion?: number;
  maxRetries?: number;
  entityVersion?: number | null;
  allowWhenFrozen?: boolean;
}

export interface EventSyncTransportResult {
  ok: boolean;
  conflict?: boolean;
  error?: string;
}

export type EventSyncTransport = (
  event: WasitDomainEvent
) => Promise<EventSyncTransportResult> | EventSyncTransportResult;

export interface EventActorContext {
  userId: string;
  isOwner: boolean;
  roles?: string[];
  permissions?: PermissionCode[];
  user?: {
    countryScopedAccess?: boolean;
    delegateCountry?: string | null;
  };
  countryScopedAccess?: boolean;
  delegateCountry?: string | null;
}

const MAX_IN_MEMORY_EVENTS = 5000;
const SENSITIVE_KEY_PATTERN =
  /password|passcode|secret|token|authorization|cookie|apikey|api_key|privatekey|private_key|refreshtoken|refresh_token|accesstoken|access_token|passport|nationalid|national_id|iqama|ssn|pin|otp|cvv/i;

const READ_OR_SYSTEM_EVENT_TYPES = new Set([
  "SYSTEM_FREEZE_TOGGLED",
  "AUDIT_VIEW",
  "HEALTH_CHECK",
  "EVENT_OUTBOX_SYNCED",
  "EVENT_JOURNAL_RECONCILED",
]);

interface DomainDefinition {
  domain: WasitEventDomain;
  labelAr: string;
  labelEn: string;
  trackedEventTypes: string[];
}

const ERP_DOMAIN_DEFINITIONS: DomainDefinition[] = [
  {
    domain: "EMPLOYEES_TASKS",
    labelAr: "الموظفون والمهام",
    labelEn: "Employees & Tasks",
    trackedEventTypes: ["EMPLOYEE_CREATED", "EMPLOYEE_UPDATED", "TASK_ASSIGNED", "TASK_COMPLETED", "TASK_ESCALATED"],
  },
  {
    domain: "CANDIDATES",
    labelAr: "المرشحون والسير",
    labelEn: "Candidates",
    trackedEventTypes: ["CANDIDATE_CREATED", "CANDIDATE_UPDATED", "CANDIDATE_RESERVED", "CANDIDATE_STAGE_CHANGED"],
  },
  {
    domain: "CUSTOMERS",
    labelAr: "العملاء",
    labelEn: "Customers",
    trackedEventTypes: ["CUSTOMER_CREATED", "CUSTOMER_UPDATED", "CUSTOMER_ARCHIVED"],
  },
  {
    domain: "REQUESTS_ORDERS",
    labelAr: "الطلبات والعقود",
    labelEn: "Requests & Orders",
    trackedEventTypes: ["REQUEST_CREATED", "REQUEST_UPDATED", "REQUEST_STATUS_CHANGED", "PROCEDURE_UPDATED"],
  },
  {
    domain: "FINANCE_DEBTS",
    labelAr: "المالية والمديونيات",
    labelEn: "Finance & Debts",
    trackedEventTypes: ["INVOICE_CREATED", "QUOTE_CREATED", "EXPENSE_RECORDED", "VOUCHER_CREATED", "JOURNAL_POSTED"],
  },
  {
    domain: "PAYMENTS_PROMISES",
    labelAr: "المدفوعات ووعود السداد",
    labelEn: "Payments & Promises",
    trackedEventTypes: ["PAYMENT_RECORDED", "PAYMENT_PROMISE_CREATED", "PAYMENT_PROMISE_UPDATED", "REPAYMENT_RECORDED"],
  },
  {
    domain: "WHATSAPP",
    labelAr: "واتساب والمراسلات",
    labelEn: "WhatsApp",
    trackedEventTypes: ["WHATSAPP_MESSAGE_SENT", "WHATSAPP_DELIVERY_UPDATED", "WHATSAPP_INBOUND_RECEIVED", "WHATSAPP_CAMPAIGN_SENT"],
  },
  {
    domain: "DOCUMENTS",
    labelAr: "المستندات والأرشفة",
    labelEn: "Documents",
    trackedEventTypes: ["DOCUMENT_UPLOADED", "DOCUMENT_ACCESSED", "DOCUMENT_DELETED", "DOCUMENT_RESTORED"],
  },
  {
    domain: "APPROVALS_OFFICE",
    labelAr: "الموافقات وإدارة المكتب",
    labelEn: "Approvals & Office",
    trackedEventTypes: ["APPROVAL_DECIDED", "OFFICE_SETTINGS_UPDATED", "ROLE_UPDATED", "SYSTEM_FREEZE_TOGGLED"],
  },
  {
    domain: "INTEGRATIONS_HEALTH",
    labelAr: "التكاملات وصحة النظام",
    labelEn: "Integrations & Health",
    trackedEventTypes: ["INTEGRATION_CONNECTED", "SUPERVISOR_TICK", "PROVIDER_FAILOVER", "EVENT_JOURNAL_RECONCILED"],
  },
];

let outboxInFlight: Promise<ProcessOutboxResult> | null = null;

export interface ProcessOutboxResult {
  ok: boolean;
  skipped?: boolean;
  reason?: string;
  processed: number;
  synced: number;
  failed: number;
  conflicts: number;
  deadLettered: number;
  recoveredSyncing: number;
  syncState: EventSyncState;
}

export function getEventJournalFilePath(): string {
  return path.join(getActiveStorageDir(), "event_journal.jsonl");
}

function scrubStringValue(val: string): string {
  let out = val;
  if (/Bearer\s+[A-Za-z0-9._-]+/i.test(out)) {
    out = out.replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [REDACTED]");
  }
  if (/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/.test(out)) {
    out = out.replace(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}(\.[A-Za-z0-9_-]+)?/g, "[REDACTED_JWT]");
  }
  return out.length > 2000 ? `${out.slice(0, 2000)}…` : out;
}

function scrubValue(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (depth > 5) return "[TRUNCATED]";
  if (typeof value === "string") return scrubStringValue(value);
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (Array.isArray(value)) {
    return value.slice(0, 100).map((item) => scrubValue(item, depth + 1));
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(k)) {
        out[k] = "[REDACTED]";
      } else {
        out[k] = scrubValue(v, depth + 1);
      }
    }
    return out;
  }
  return String(value);
}

export function scrubEventPayload(payload?: Record<string, unknown> | null): Record<string, unknown> {
  if (!payload || typeof payload !== "object") return {};
  return scrubValue(payload, 0) as Record<string, unknown>;
}

function appendToEventJournalWal(event: WasitDomainEvent): void {
  const filePath = getEventJournalFilePath();
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.appendFileSync(filePath, `${JSON.stringify(event)}\n`, "utf8");
  } catch (err) {
    console.error("[WASIT EventEngine] Failed to append to JSONL WAL:", err);
  }
}

function readEventJournalWal(): WasitDomainEvent[] {
  const filePath = getEventJournalFilePath();
  if (!fs.existsSync(filePath)) return [];
  try {
    const raw = fs.readFileSync(filePath, "utf8");
    const lines = raw.split(/\r?\n/);
    const parsed: WasitDomainEvent[] = [];
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const obj = JSON.parse(trimmed) as WasitDomainEvent;
        if (obj && typeof obj.id === "string" && typeof obj.eventType === "string") {
          parsed.push(obj);
        }
      } catch {
        // Ignore truncated/corrupted trailing WAL lines
      }
    }
    return parsed;
  } catch (err) {
    console.error("[WASIT EventEngine] Failed to read JSONL WAL:", err);
    return [];
  }
}

function ensureEventStoreCollections(store: ReturnType<typeof getStore>): void {
  if (!Array.isArray(store.eventJournal)) store.eventJournal = [];
  if (!Array.isArray(store.eventDeadLetters)) store.eventDeadLetters = [];
  if (!Array.isArray(store.correlatedRisks)) store.correlatedRisks = [];
  if (!store.eventSyncState) store.eventSyncState = createDefaultEventSyncState();
}

function refreshSyncStateCounters(store: ReturnType<typeof getStore>): EventSyncState {
  ensureEventStoreCollections(store);
  const state = store.eventSyncState!;
  const journal = store.eventJournal!;
  const deadLetters = store.eventDeadLetters!;

  let synced = 0;
  let failed = 0;
  let conflicts = 0;
  let pending = 0;
  let deadInJournal = 0;

  for (const ev of journal) {
    if (ev.status === "SYNCED") synced += 1;
    else if (ev.status === "FAILED") failed += 1;
    else if (ev.status === "CONFLICT") conflicts += 1;
    else if (ev.status === "DEAD_LETTER") deadInJournal += 1;
    else if (ev.status === "PENDING" || ev.status === "SYNCING") pending += 1;
  }

  state.totalSynced = synced;
  state.totalFailed = failed;
  state.totalConflicts = conflicts;
  state.totalDeadLetter = Math.max(deadLetters.length, deadInJournal);
  state.pendingCount = pending;
  return state;
}

function trimInMemoryJournal(store: ReturnType<typeof getStore>): void {
  const journal = store.eventJournal!;
  if (journal.length <= MAX_IN_MEMORY_EVENTS) return;
  const nonSynced = journal.filter((e) => e.status !== "SYNCED");
  const synced = journal.filter((e) => e.status === "SYNCED");
  const keepSynced = Math.max(0, MAX_IN_MEMORY_EVENTS - nonSynced.length);
  store.eventJournal = [...nonSynced, ...synced.slice(-keepSynced)].sort((a, b) =>
    a.occurredAt.localeCompare(b.occurredAt)
  );
}

/**
 * Emits a durable, idempotent, scrubbed domain event into the local WAL and store outbox.
 */
let deferredSaveTimer: ReturnType<typeof setTimeout> | null = null;
let intelligenceEventHook: ((event: WasitDomainEvent) => void) | null = null;

export function registerEventIntelligenceHook(
  hook: ((event: WasitDomainEvent) => void) | null
): void {
  intelligenceEventHook = hook;
}

function scheduleDeferredStoreSave(): void {
  if (deferredSaveTimer) return;
  deferredSaveTimer = setTimeout(() => {
    deferredSaveTimer = null;
    try {
      saveStore();
    } catch {
      // WAL already holds durable record
    }
  }, 150);
  if (typeof deferredSaveTimer.unref === "function") {
    deferredSaveTimer.unref();
  }
}

export function emitDomainEvent(input: EmitDomainEventInput): WasitDomainEvent | null {
  const store = getStore();
  ensureEventStoreCollections(store);

  const isFrozen = Boolean(store.office?.settings?.systemFrozen);
  if (
    isFrozen &&
    !input.allowWhenFrozen &&
    !READ_OR_SYSTEM_EVENT_TYPES.has(input.eventType) &&
    !input.eventType.startsWith("SYSTEM_FREEZE")
  ) {
    return null;
  }

  const dedupKey =
    input.dedupKey?.trim() ||
    `${input.domain}:${input.eventType}:${input.entityType}:${input.entityId}:${crypto.randomUUID()}`;

  const existing =
    store.eventJournal!.find((e) => e.dedupKey === dedupKey) ||
    store.eventDeadLetters!.find((e) => e.dedupKey === dedupKey);
  if (existing) {
    return existing;
  }

  const nowIso = new Date().toISOString();
  const event: WasitDomainEvent = {
    id: `evt-${crypto.randomUUID()}`,
    eventVersion: input.eventVersion ?? 1,
    eventType: input.eventType,
    domain: input.domain,
    entityType: input.entityType,
    entityId: input.entityId,
    actorUserId: input.actorUserId ?? null,
    countryScope: input.countryScope ?? null,
    correlationId: input.correlationId?.trim() || `corr-${crypto.randomUUID()}`,
    causationId: input.causationId ?? null,
    dedupKey,
    payload: scrubEventPayload(input.payload),
    status: "PENDING",
    retryCount: 0,
    maxRetries: Math.max(1, input.maxRetries ?? 5),
    lastError: null,
    occurredAt: nowIso,
    syncedAt: null,
    nextRetryAt: null,
    entityVersion: input.entityVersion ?? null,
    conflictDetails: null,
  };

  // Persist to durable append-only WAL BEFORE any remote sync (O(1) append, zero full-store rewrite blocking)
  appendToEventJournalWal(event);

  store.eventJournal!.push(event);
  trimInMemoryJournal(store);
  refreshSyncStateCounters(store);
  scheduleDeferredStoreSave();

  if (
    intelligenceEventHook &&
    event.eventType !== "OPERATIONAL_INCIDENT_DETECTED" &&
    event.eventType !== "PERF_PROBE_EVENT"
  ) {
    try {
      intelligenceEventHook(event);
    } catch {
      // Never let intelligence hook failure break event persistence
    }
  }

  return event;
}

export function setConnectivityMode(online: boolean): EventSyncState {
  const store = getStore();
  ensureEventStoreCollections(store);
  store.eventSyncState!.online = Boolean(online);
  refreshSyncStateCounters(store);
  saveStore();
  return store.eventSyncState!;
}

export function getConnectivityMode(): boolean {
  const store = getStore();
  ensureEventStoreCollections(store);
  return Boolean(store.eventSyncState!.online);
}

function sortEventsCausally(events: WasitDomainEvent[]): WasitDomainEvent[] {
  const byId = new Map(events.map((e) => [e.id, e]));
  const visited = new Set<string>();
  const visiting = new Set<string>();
  const ordered: WasitDomainEvent[] = [];

  const sortedBase = [...events].sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));

  function visit(ev: WasitDomainEvent): void {
    if (visited.has(ev.id) || visiting.has(ev.id)) return;
    visiting.add(ev.id);
    if (ev.causationId && byId.has(ev.causationId)) {
      visit(byId.get(ev.causationId)!);
    }
    visiting.delete(ev.id);
    visited.add(ev.id);
    ordered.push(ev);
  }

  for (const ev of sortedBase) {
    visit(ev);
  }
  return ordered;
}

const defaultLocalTransport: EventSyncTransport = () => ({ ok: true });

/**
 * Processes PENDING and eligible FAILED events in causal order when online.
 */
export async function processEventOutbox(
  syncTransport: EventSyncTransport = defaultLocalTransport
): Promise<ProcessOutboxResult> {
  if (outboxInFlight) return outboxInFlight;

  outboxInFlight = (async (): Promise<ProcessOutboxResult> => {
    const store = getStore();
    ensureEventStoreCollections(store);
    const state = store.eventSyncState!;

    // Recover any interrupted SYNCING events back to PENDING
    let recoveredSyncing = 0;
    for (const ev of store.eventJournal!) {
      if (ev.status === "SYNCING") {
        ev.status = "PENDING";
        recoveredSyncing += 1;
      }
    }

    if (!state.online) {
      state.syncInProgress = false;
      refreshSyncStateCounters(store);
      if (recoveredSyncing > 0) saveStore();
      return {
        ok: true,
        skipped: true,
        reason: "OFFLINE",
        processed: 0,
        synced: 0,
        failed: 0,
        conflicts: 0,
        deadLettered: 0,
        recoveredSyncing,
        syncState: { ...state },
      };
    }

    const nowMs = Date.now();
    const candidates = store.eventJournal!.filter((ev) => {
      if (ev.status === "PENDING") return true;
      if (ev.status === "FAILED") {
        if (!ev.nextRetryAt) return true;
        const nextMs = Date.parse(ev.nextRetryAt);
        return Number.isNaN(nextMs) || nextMs <= nowMs;
      }
      return false;
    });

    if (candidates.length === 0) {
      state.syncInProgress = false;
      refreshSyncStateCounters(store);
      if (recoveredSyncing > 0) saveStore();
      return {
        ok: true,
        processed: 0,
        synced: 0,
        failed: 0,
        conflicts: 0,
        deadLettered: 0,
        recoveredSyncing,
        syncState: { ...state },
      };
    }

    const ordered = sortEventsCausally(candidates);
    state.transportMode = syncTransport === defaultLocalTransport ? "LOCAL_ONLY" : "REMOTE_HTTP";
    state.syncInProgress = true;
    state.lastError = null;

    let synced = 0;
    let failed = 0;
    let conflicts = 0;
    let deadLettered = 0;

    for (const ev of ordered) {
      ev.status = "SYNCING";
      try {
        const res = await syncTransport(ev);
        if (res.ok) {
          ev.status = "SYNCED";
          ev.syncedAt = new Date().toISOString();
          ev.lastError = null;
          ev.nextRetryAt = null;
          synced += 1;
        } else if (res.conflict) {
          ev.status = "CONFLICT";
          ev.lastError = res.error || "Version conflict during sync";
          ev.conflictDetails = ev.lastError;
          conflicts += 1;
        } else {
          throw new Error(res.error || "Sync transport rejected event");
        }
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err);
        ev.retryCount += 1;
        ev.lastError = errMsg;
        state.lastError = errMsg;
        if (ev.retryCount >= ev.maxRetries) {
          ev.status = "DEAD_LETTER";
          ev.nextRetryAt = null;
          if (!store.eventDeadLetters!.some((d) => d.id === ev.id)) {
            store.eventDeadLetters!.push({ ...ev });
          }
          deadLettered += 1;
        } else {
          ev.status = "FAILED";
          const backoffMs = Math.min(3_600_000, 1000 * Math.pow(2, ev.retryCount));
          ev.nextRetryAt = new Date(Date.now() + backoffMs).toISOString();
          failed += 1;
        }
      }
    }

    state.syncInProgress = false;
    state.lastSyncAt = new Date().toISOString();
    refreshSyncStateCounters(store);
    saveStore();

    return {
      ok: true,
      processed: ordered.length,
      synced,
      failed,
      conflicts,
      deadLettered,
      recoveredSyncing,
      syncState: { ...state },
    };
  })();

  try {
    return await outboxInFlight;
  } finally {
    outboxInFlight = null;
  }
}

function reconcileWalWithStore(store: ReturnType<typeof getStore>): {
  reconciledCount: number;
  recoveredSyncingCount: number;
} {
  ensureEventStoreCollections(store);
  const walEvents = readEventJournalWal();
  const byId = new Map<string, WasitDomainEvent>();
  const byDedup = new Set<string>();

  for (const ev of store.eventJournal!) {
    byId.set(ev.id, ev);
    byDedup.add(ev.dedupKey);
  }
  for (const dl of store.eventDeadLetters!) {
    byDedup.add(dl.dedupKey);
  }

  let reconciledCount = 0;
  for (const walEv of walEvents) {
    if (!byId.has(walEv.id) && !byDedup.has(walEv.dedupKey)) {
      const restored: WasitDomainEvent = {
        ...walEv,
        status: walEv.status === "SYNCING" ? "PENDING" : walEv.status,
      };
      store.eventJournal!.push(restored);
      byId.set(restored.id, restored);
      byDedup.add(restored.dedupKey);
      reconciledCount += 1;
    }
  }

  let recoveredSyncingCount = 0;
  for (const ev of store.eventJournal!) {
    if (ev.status === "SYNCING") {
      ev.status = "PENDING";
      recoveredSyncingCount += 1;
    }
  }

  trimInMemoryJournal(store);
  return { reconciledCount, recoveredSyncingCount };
}

/**
 * Replays/repairs the local JSONL WAL into store.eventJournal on server boot.
 */
export function recoverEventJournalOnBoot(): {
  reconciledCount: number;
  recoveredSyncingCount: number;
  syncState: EventSyncState;
} {
  const store = getStore();
  ensureEventStoreCollections(store);
  store.eventSyncState!.recoveryStatus = "RECOVERING";

  const { reconciledCount, recoveredSyncingCount } = reconcileWalWithStore(store);
  const totalRecovered = reconciledCount + recoveredSyncingCount;

  store.eventSyncState!.syncInProgress = false;
  store.eventSyncState!.recoveryStatus = totalRecovered > 0 ? "RECOVERED" : "IDLE";
  store.eventSyncState!.recoveredCount = totalRecovered;
  if (totalRecovered > 0) {
    store.eventSyncState!.lastRecoveredAt = new Date().toISOString();
  }

  correlateOperationalEvents(store);
  refreshSyncStateCounters(store);
  saveStore();

  return {
    reconciledCount,
    recoveredSyncingCount,
    syncState: { ...store.eventSyncState! },
  };
}

/**
 * Detects cross-domain operational risks and consolidates them into connected EventCorrelationAlerts.
 */
export function correlateOperationalEvents(
  existingStore?: ReturnType<typeof getStore>
): EventCorrelationAlert[] {
  const store = existingStore || getStore();
  ensureEventStoreCollections(store);

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const deadlineWindowMs = 72 * 3600 * 1000;
  const detectedAlerts: EventCorrelationAlert[] = [];

  // 1. Candidate missing docs + active order approaching deadline + employee no follow-up
  const activeRequests = (store.requests || []).filter(
    (r) => !["COMPLETED", "CANCELLED", "CLOSED", "REJECTED"].includes(r.status)
  );
  for (const req of activeRequests) {
    const deadlineIso = (req as unknown as { expectedArrivalDate?: string | null }).expectedArrivalDate;
    const deadlineMs = deadlineIso ? Date.parse(deadlineIso) : NaN;
    const ageMs = nowMs - Date.parse(req.createdAt || nowIso);
    const approachingDeadline =
      (!Number.isNaN(deadlineMs) && deadlineMs - nowMs <= deadlineWindowMs) ||
      ageMs > 5 * 24 * 3600 * 1000;
    if (!approachingDeadline) continue;

    const linkedCandidateIds = new Set<string>();
    for (const res of store.reservations || []) {
      if (res.requestId === req.id && res.candidateId) linkedCandidateIds.add(res.candidateId);
    }
    for (const off of store.offers || []) {
      if (off.requestId === req.id && off.candidateId) linkedCandidateIds.add(off.candidateId);
    }
    for (const proc of store.procedures || []) {
      if (proc.requestId === req.id && proc.candidateId) linkedCandidateIds.add(proc.candidateId);
    }

    for (const candId of linkedCandidateIds) {
      const cand = (store.candidates || []).find((c) => c.id === candId);
      if (!cand) continue;

      const candDocs = (store.documents || []).filter(
        (d) => d.entityType === "CANDIDATE" && d.entityId === cand.id
      );
      const missingDocs = candDocs.length === 0 || !cand.passportMasked;
      if (!missingDocs) continue;

      const pendingFollowup = (store.botEmployeeTasks || []).find(
        (t) =>
          (t.status === "PENDING" || t.status === "OVERDUE") &&
          (t.entityCode === req.code ||
            t.entityCode === cand.code ||
            t.description?.includes(req.id) ||
            t.description?.includes(cand.id))
      );

      if (pendingFollowup) {
        const isPastDue = !Number.isNaN(deadlineMs) && deadlineMs < nowMs;
        detectedAlerts.push({
          id: `corr-alert-${crypto.randomUUID()}`,
          correlationKey: `MISSING_DOCS_DEADLINE_NO_FOLLOWUP:${req.id}:${cand.id}`,
          severity: isPastDue ? "CRITICAL" : "HIGH",
          titleAr: `خطر مترابط: نقص مستندات المرشح ${cand.fullName} مع اقتراب موعد الطلب ${req.code}`,
          titleEn: `Correlated Risk: Missing candidate docs for ${cand.fullName} near deadline on ${req.code}`,
          summaryAr: `الطلب ${req.code} يقترب من الموعد النهائي بينما تنقص مستندات المرشح ${cand.fullName} وتوجد مهمة متابعة غير مكتملة (${pendingFollowup.assigneeName}).`,
          domains: ["CANDIDATES", "DOCUMENTS", "REQUESTS_ORDERS", "EMPLOYEES_TASKS"],
          entityRefs: [
            { domain: "REQUESTS_ORDERS", entityType: "REQUEST", entityId: req.id, label: req.code },
            { domain: "CANDIDATES", entityType: "CANDIDATE", entityId: cand.id, label: cand.fullName },
            { domain: "EMPLOYEES_TASKS", entityType: "TASK", entityId: pendingFollowup.id, label: pendingFollowup.title },
          ],
          countryScope: cand.nationality || req.lineItems?.[0]?.nationality || null,
          detectedAt: nowIso,
          resolvedAt: null,
          status: "OPEN",
          recommendedActionAr: "استكمال مستندات المرشح وتوجيه الموظف المسؤول للمتابعة الفورية.",
        });
      }
    }
  }

  // 2. Overdue payment promise + open invoice balance + WhatsApp follow-up
  for (const promise of store.whatsappPaymentPromises || []) {
    if (promise.status !== "PENDING" && promise.status !== "BROKEN") continue;
    const dueMs = Date.parse(promise.promisedDate || "");
    if (Number.isNaN(dueMs) || dueMs >= nowMs) continue;

    const openInvoice = (store.invoices || []).find(
      (inv) =>
        (promise.invoiceId && inv.id === promise.invoiceId) ||
        (promise.customerId &&
          inv.customerId === promise.customerId &&
          inv.status !== "PAID" &&
          inv.status !== "VOIDED" &&
          inv.status !== "REFUNDED")
    );
    if (!openInvoice) continue;

    detectedAlerts.push({
      id: `corr-alert-${crypto.randomUUID()}`,
      correlationKey: `OVERDUE_PROMISE_INVOICE:${promise.id}:${openInvoice.id}`,
      severity: "HIGH",
      titleAr: `تأخر وعد سداد مرتبط بفاتورة مفتوحة (${openInvoice.code})`,
      titleEn: `Overdue payment promise linked to open invoice (${openInvoice.code})`,
      summaryAr: `تجاوز وعد السداد (${promise.promisedAmount} ر.س) تاريخ الاستحقاق مع وجود رصيد مفتوح على الفاتورة ${openInvoice.code}.`,
      domains: ["PAYMENTS_PROMISES", "FINANCE_DEBTS", "WHATSAPP"],
      entityRefs: [
        { domain: "PAYMENTS_PROMISES", entityType: "PAYMENT_PROMISE", entityId: promise.id },
        { domain: "FINANCE_DEBTS", entityType: "INVOICE", entityId: openInvoice.id, label: openInvoice.code },
      ],
      countryScope: null,
      detectedAt: nowIso,
      resolvedAt: null,
      status: "OPEN",
      recommendedActionAr: "إرسال تذكير سداد عبر واتساب ومتابعة التحصيل المالي.",
    });
  }

  // 3. Dead-letter / Conflict outbox health alert
  const deadCount = store.eventDeadLetters!.length;
  const conflictCount = store.eventJournal!.filter((e) => e.status === "CONFLICT").length;
  if (deadCount > 0 || conflictCount > 0) {
    detectedAlerts.push({
      id: `corr-alert-${crypto.randomUUID()}`,
      correlationKey: "EVENT_OUTBOX_HEALTH_DEGRADED",
      severity: deadCount > 0 ? "HIGH" : "MEDIUM",
      titleAr: `تنبيه مزامنة الأحداث: ${deadCount} ميتة / ${conflictCount} تعارض`,
      titleEn: `Event Sync Alert: ${deadCount} dead-letter / ${conflictCount} conflicts`,
      summaryAr: `توجد أحداث متعثرة في صندوق الصادر (${deadCount} في Dead-Letter و${conflictCount} تعارض نسخة) تتطلب مراجعة ومصالحة.`,
      domains: ["INTEGRATIONS_HEALTH"],
      entityRefs: [],
      countryScope: null,
      detectedAt: nowIso,
      resolvedAt: null,
      status: "OPEN",
      recommendedActionAr: "تشغيل مصالحة سجل الأحداث ومراجعة العناصر المتعارضة.",
    });
  }

  // Merge into store.correlatedRisks by correlationKey
  const activeKeys = new Set(detectedAlerts.map((a) => a.correlationKey));
  const existingByKey = new Map(store.correlatedRisks!.map((a) => [a.correlationKey, a]));

  for (const alert of detectedAlerts) {
    const prev = existingByKey.get(alert.correlationKey);
    if (prev) {
      if (prev.status === "OPEN") {
        prev.severity = alert.severity;
        prev.summaryAr = alert.summaryAr;
        prev.entityRefs = alert.entityRefs;
        prev.countryScope = alert.countryScope;
      }
    } else {
      store.correlatedRisks!.push(alert);
    }
  }

  for (const existing of store.correlatedRisks!) {
    if (existing.status === "OPEN" && !activeKeys.has(existing.correlationKey)) {
      existing.status = "RESOLVED";
      existing.resolvedAt = nowIso;
    }
  }

  return store.correlatedRisks!;
}

/**
 * Reconciles the durable WAL with store.eventJournal, resolves stuck states, and runs correlation.
 */
export function reconcileEventJournal(): {
  ok: boolean;
  reconciledCount: number;
  recoveredSyncingCount: number;
  alertsCount: number;
  syncState: EventSyncState;
} {
  const store = getStore();
  ensureEventStoreCollections(store);

  const { reconciledCount, recoveredSyncingCount } = reconcileWalWithStore(store);
  const alerts = correlateOperationalEvents(store);

  store.eventSyncState!.lastReconcileAt = new Date().toISOString();
  refreshSyncStateCounters(store);
  saveStore();

  return {
    ok: true,
    reconciledCount,
    recoveredSyncingCount,
    alertsCount: alerts.filter((a) => a.status === "OPEN").length,
    syncState: { ...store.eventSyncState! },
  };
}

export function getActorCountryScope(actor: EventActorContext): string | null {
  if (actor.isOwner) return null;
  const scoped = actor.user?.countryScopedAccess ?? actor.countryScopedAccess;
  const country = actor.user?.delegateCountry ?? actor.delegateCountry;
  if (scoped && country?.trim()) return country.trim();
  return null;
}

export function isItemInActorScope(
  itemCountryScope: string | null | undefined,
  itemActorUserId: string | null | undefined,
  actor: EventActorContext,
  effectiveScope: string | null
): boolean {
  if (!effectiveScope) return true;
  if (itemActorUserId && itemActorUserId === actor.userId) return true;
  if (!itemCountryScope) return false;
  return matchesCountryScope(itemCountryScope, effectiveScope);
}

export function isDomainAllowedForActor(domain: WasitEventDomain, actor: EventActorContext): boolean {
  if (actor.isOwner) return true;
  const perms = new Set<string>(actor.permissions || []);
  const hasAny = (list: string[]) => list.some((p) => perms.has(p));
  switch (String(domain).toLowerCase()) {
    case "finance":
    case "finance_debts":
    case "payments":
    case "payments_promises":
      return hasAny(["finance:view", "finance:invoices:view", "finance:payment:record", "finance:invoice:create"]);
    case "candidates":
      return hasAny(["candidates:view", "candidates:manage"]);
    case "customers":
      return hasAny(["customers:view", "customers:manage"]);
    case "requests":
    case "requests_orders":
      return hasAny(["requests:view", "requests:manage"]);
    case "employees":
    case "employees_tasks":
      return hasAny(["employees:view", "office:view", "office:manage", "logs:employee_tasks:view"]);
    case "approvals":
    case "approvals_office":
      return hasAny(["office:view", "office:manage", "audit:view"]);
    case "whatsapp":
      return hasAny(["customers:view", "interviews:view", "whatsapp:view"]);
    case "documents":
      return hasAny(["documents:view", "candidates:view", "external:procedures:view", "requests:view"]);
    case "system_health":
    case "integrations_health":
      return hasAny(["office:view", "audit:view", "reports:view"]);
    default:
      return false;
  }
}

/**
 * Returns RBAC & countryScope-filtered Sync Control Center snapshot.
 */
export function getSyncControlCenterSnapshot(actor: EventActorContext): SyncControlCenterSnapshot {
  const store = getStore();
  ensureEventStoreCollections(store);
  const syncState = { ...refreshSyncStateCounters(store) };
  const effectiveScope = getActorCountryScope(actor);

  const recentEvents = store.eventJournal!
    .filter(
      (ev) =>
        isDomainAllowedForActor(ev.domain, actor) &&
        isItemInActorScope(ev.countryScope, ev.actorUserId, actor, effectiveScope)
    )
    .slice(-100)
    .reverse();

  const deadLetters = store.eventDeadLetters!
    .filter(
      (ev) =>
        isDomainAllowedForActor(ev.domain, actor) &&
        isItemInActorScope(ev.countryScope, ev.actorUserId, actor, effectiveScope)
    )
    .slice(-100)
    .reverse();

  const correlatedRisks = store.correlatedRisks!
    .filter(
      (al) =>
        al.domains.some((d) => isDomainAllowedForActor(d, actor)) &&
        isItemInActorScope(al.countryScope, null, actor, effectiveScope)
    )
    .slice(-100)
    .reverse();

  return {
    syncState,
    recentEvents,
    deadLetters,
    correlatedRisks,
    coverageMatrix: getEventCoverageMatrix(),
    scopedCountry: effectiveScope,
  };
}

/**
 * Returns machine-readable coverage matrix across all 10 ERP domains.
 */
export function getEventCoverageMatrix(): EventCoverageDomainEntry[] {
  const store = getStore();
  ensureEventStoreCollections(store);
  const journal = store.eventJournal!;

  return ERP_DOMAIN_DEFINITIONS.map((def) => {
    const domainEvents = journal.filter((e) => e.domain === def.domain);
    let pendingCount = 0;
    let syncedCount = 0;
    let failedCount = 0;
    let deadLetterCount = 0;
    let lastEventAt: string | null = null;

    for (const ev of domainEvents) {
      if (ev.status === "PENDING" || ev.status === "SYNCING") pendingCount += 1;
      else if (ev.status === "SYNCED") syncedCount += 1;
      else if (ev.status === "FAILED" || ev.status === "CONFLICT") failedCount += 1;
      else if (ev.status === "DEAD_LETTER") deadLetterCount += 1;

      if (!lastEventAt || ev.occurredAt > lastEventAt) {
        lastEventAt = ev.occurredAt;
      }
    }

    return {
      domain: def.domain,
      labelAr: def.labelAr,
      labelEn: def.labelEn,
      trackedEventTypes: def.trackedEventTypes,
      emittedCount: domainEvents.length,
      pendingCount,
      syncedCount,
      failedCount,
      deadLetterCount,
      lastEventAt,
      covered: domainEvents.length > 0,
    };
  });
}

// ── Phase 6: Crash-Safe WAL Lifecycle Management (Compaction & Archival) ────

export interface WalCheckpointSegment {
  segmentFile: string;
  recordCount: number;
  sha256: string;
  createdAt: string;
}

export interface WalCheckpointState {
  lastCompactedAt: string | null;
  totalArchivedRecords: number;
  segments: WalCheckpointSegment[];
}

export function getWalCheckpointFilePath(): string {
  return path.join(getActiveStorageDir(), "event_wal_checkpoint.json");
}

function readWalCheckpoint(): WalCheckpointState {
  const cpPath = getWalCheckpointFilePath();
  try {
    if (fs.existsSync(cpPath)) {
      const parsed = JSON.parse(fs.readFileSync(cpPath, "utf8")) as Partial<WalCheckpointState>;
      return {
        lastCompactedAt: parsed.lastCompactedAt || null,
        totalArchivedRecords: Number(parsed.totalArchivedRecords || 0),
        segments: Array.isArray(parsed.segments) ? parsed.segments : [],
      };
    }
  } catch {
    // Fallback to empty checkpoint if corrupted
  }
  return { lastCompactedAt: null, totalArchivedRecords: 0, segments: [] };
}

export function getWalLifecycleStats(): {
  walPath: string;
  exists: boolean;
  sizeBytes: number;
  walRecordCount: number;
  inMemoryCount: number;
  unsyncedCount: number;
  deadLetterCount: number;
  checkpoint: WalCheckpointState;
} {
  const walPath = getEventJournalFilePath();
  const store = getStore();
  ensureEventStoreCollections(store);
  let exists = false;
  let sizeBytes = 0;
  try {
    if (fs.existsSync(walPath)) {
      exists = true;
      sizeBytes = fs.statSync(walPath).size;
    }
  } catch {
    exists = false;
  }
  const walEvents = readEventJournalWal();
  const unsyncedCount = store.eventJournal!.filter((e) => e.status !== "SYNCED").length;
  return {
    walPath,
    exists,
    sizeBytes,
    walRecordCount: walEvents.length,
    inMemoryCount: store.eventJournal!.length,
    unsyncedCount,
    deadLetterCount: store.eventDeadLetters!.length,
    checkpoint: readWalCheckpoint(),
  };
}

export function verifyWalArchiveSegment(segmentPath: string, expectedSha256?: string): {
  valid: boolean;
  recordCount: number;
  sha256: string;
  error?: string;
} {
  try {
    if (!fs.existsSync(segmentPath)) {
      return { valid: false, recordCount: 0, sha256: "", error: "Archive segment missing" };
    }
    const raw = fs.readFileSync(segmentPath, "utf8");
    const sha256 = crypto.createHash("sha256").update(raw, "utf8").digest("hex");
    if (expectedSha256 && sha256 !== expectedSha256) {
      return { valid: false, recordCount: 0, sha256, error: "SHA-256 checksum mismatch" };
    }
    const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
    for (const line of lines) {
      const parsed = JSON.parse(line) as Partial<WasitDomainEvent>;
      if (!parsed.id || !parsed.eventType) {
        return { valid: false, recordCount: 0, sha256, error: "Malformed record in archive segment" };
      }
    }
    return { valid: true, recordCount: lines.length, sha256 };
  } catch (err) {
    return {
      valid: false,
      recordCount: 0,
      sha256: "",
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export function compactEventJournalWal(options?: {
  dryRun?: boolean;
  retentionDays?: number;
  maxRetainedSynced?: number;
}): {
  ok: boolean;
  dryRun: boolean;
  totalWalRecords: number;
  archivedCount: number;
  retainedCount: number;
  archiveSegmentPath: string | null;
  sha256: string | null;
} {
  const dryRun = Boolean(options?.dryRun);
  const retentionDays = Math.max(1, options?.retentionDays ?? 30);
  const maxRetainedSynced = Math.max(0, options?.maxRetainedSynced ?? 1000);
  const cutoffMs = Date.now() - retentionDays * 86_400_000;

  const store = getStore();
  ensureEventStoreCollections(store);
  const walPath = getEventJournalFilePath();
  const storageDir = getActiveStorageDir();

  // Clean up any leftover interrupted compaction tmp file safely
  const staleTmp = `${walPath}.compact.tmp`;
  try {
    if (fs.existsSync(staleTmp)) fs.unlinkSync(staleTmp);
  } catch {
    // ignore
  }

  const walEvents = readEventJournalWal();
  if (walEvents.length === 0) {
    return {
      ok: true,
      dryRun,
      totalWalRecords: 0,
      archivedCount: 0,
      retainedCount: 0,
      archiveSegmentPath: null,
      sha256: null,
    };
  }

  // Deduplicate WAL records by id, keeping latest store status when available
  const storeById = new Map(store.eventJournal!.map((e) => [e.id, e]));
  const deadIds = new Set(store.eventDeadLetters!.map((d) => d.id));
  const uniqueById = new Map<string, WasitDomainEvent>();
  for (const ev of walEvents) {
    const authoritative = storeById.get(ev.id) || ev;
    uniqueById.set(ev.id, authoritative);
  }
  const allUnique = Array.from(uniqueById.values());

  const mustRetain: WasitDomainEvent[] = [];
  const syncedCandidates: WasitDomainEvent[] = [];

  for (const ev of allUnique) {
    if (ev.status !== "SYNCED" || deadIds.has(ev.id)) {
      mustRetain.push(ev);
    } else {
      syncedCandidates.push(ev);
    }
  }

  syncedCandidates.sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
  const keepRecentCount = Math.min(maxRetainedSynced, syncedCandidates.length);
  const recentCutoffIdx = syncedCandidates.length - keepRecentCount;

  const toArchive: WasitDomainEvent[] = [];
  for (let i = 0; i < syncedCandidates.length; i++) {
    const ev = syncedCandidates[i];
    const occurredMs = Date.parse(ev.occurredAt);
    const isOld = Number.isFinite(occurredMs) && occurredMs < cutoffMs;
    if (i < recentCutoffIdx && isOld) {
      toArchive.push(ev);
    } else {
      mustRetain.push(ev);
    }
  }

  if (toArchive.length === 0 || dryRun) {
    return {
      ok: true,
      dryRun,
      totalWalRecords: allUnique.length,
      archivedCount: toArchive.length,
      retainedCount: mustRetain.length,
      archiveSegmentPath: null,
      sha256: null,
    };
  }

  const segmentName = `event_journal_archive_${Date.now()}.jsonl`;
  const segmentPath = path.join(storageDir, segmentName);
  const archivePayload = toArchive.map((e) => JSON.stringify(e)).join("\n") + "\n";
  fs.mkdirSync(storageDir, { recursive: true });
  fs.writeFileSync(segmentPath, archivePayload, "utf8");

  const verified = verifyWalArchiveSegment(segmentPath);
  if (!verified.valid || verified.recordCount !== toArchive.length) {
    try {
      if (fs.existsSync(segmentPath)) fs.unlinkSync(segmentPath);
    } catch {
      // ignore
    }
    throw new Error(`WAL archive segment verification failed: ${verified.error || "count mismatch"}`);
  }

  // Update checkpoint BEFORE replacing active WAL so recovery always knows segment is durable
  const cp = readWalCheckpoint();
  cp.lastCompactedAt = new Date().toISOString();
  cp.totalArchivedRecords += toArchive.length;
  cp.segments.push({
    segmentFile: segmentName,
    recordCount: toArchive.length,
    sha256: verified.sha256,
    createdAt: cp.lastCompactedAt,
  });
  const cpTmp = `${getWalCheckpointFilePath()}.tmp`;
  fs.writeFileSync(cpTmp, JSON.stringify(cp, null, 2), "utf8");
  fs.renameSync(cpTmp, getWalCheckpointFilePath());

  // Atomically replace active WAL with retained events
  mustRetain.sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
  const retainedPayload = mustRetain.length > 0 ? mustRetain.map((e) => JSON.stringify(e)).join("\n") + "\n" : "";
  fs.writeFileSync(staleTmp, retainedPayload, "utf8");
  fs.renameSync(staleTmp, walPath);

  return {
    ok: true,
    dryRun: false,
    totalWalRecords: allUnique.length,
    archivedCount: toArchive.length,
    retainedCount: mustRetain.length,
    archiveSegmentPath: segmentPath,
    sha256: verified.sha256,
  };
}
