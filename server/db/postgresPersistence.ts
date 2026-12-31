import crypto from "crypto";
import type { Pool, PoolClient } from "pg";
import type {
  InAppNotification,
  ManualReminder,
  NotificationSystemSettings,
  OfficeProfile,
  PermissionCatalogItem,
  ReminderRecurrence,
  RoleRecord,
} from "../../src/shared/types.ts";
import {
  getReminderLinkedSection,
  sanitizeArabicNotificationText,
} from "../../src/core/notifications/arabicLabels.ts";
import type { DatabaseState, InternalSession, InternalUser } from "../store.ts";
import type { PostgresCollectionTable } from "./migrations.ts";
import { POSTGRES_COLLECTION_TABLES } from "./migrations.ts";
import { getPostgresPool } from "./postgresPool.ts";

export interface CollectionMapping {
  storeKey: string;
  table: PostgresCollectionTable;
}

/**
 * Complete parity matrix mapping DatabaseState collections to PostgreSQL tables.
 */
export const COLLECTION_TABLE_MAP: CollectionMapping[] = [
  // Core ERP & RBAC
  { storeKey: "permissions", table: "permissions" },
  { storeKey: "roles", table: "roles" },
  { storeKey: "users", table: "users" },
  { storeKey: "sessions", table: "sessions" },
  { storeKey: "loginAttempts", table: "login_attempts" },
  { storeKey: "activationTokens", table: "activation_tokens" },
  { storeKey: "passwordResetTokens", table: "password_reset_tokens" },
  { storeKey: "authChallenges", table: "auth_otp_challenges" },
  { storeKey: "staffPasswordResetRequests", table: "staff_password_reset_requests" },
  { storeKey: "customers", table: "customers" },
  { storeKey: "candidates", table: "candidates" },
  { storeKey: "intakeTokens", table: "intake_tokens" },
  { storeKey: "requests", table: "requests" },
  { storeKey: "offers", table: "offers" },
  { storeKey: "reservations", table: "reservations" },
  { storeKey: "interviews", table: "interviews" },
  { storeKey: "procedures", table: "procedures" },
  { storeKey: "quotes", table: "quotes" },
  { storeKey: "invoices", table: "invoices" },
  { storeKey: "payments", table: "payments" },
  { storeKey: "expenses", table: "expenses" },
  { storeKey: "vouchers", table: "vouchers" },
  { storeKey: "documents", table: "documents" },
  { storeKey: "documentAccessLogs", table: "document_access_logs" },
  { storeKey: "notifications", table: "notifications" },
  { storeKey: "outbox", table: "outbox" },
  { storeKey: "auditLogs", table: "audit_logs" },
  { storeKey: "supportTickets", table: "support_tickets" },
  { storeKey: "supportGuideArticles", table: "support_guide_articles" },
  { storeKey: "closureRequests", table: "closure_requests" },
  { storeKey: "idempotencyRecords", table: "idempotency_records" },
  { storeKey: "customReports", table: "custom_reports" },
  { storeKey: "reminders", table: "reminders" },
  { storeKey: "recycleBin", table: "recycle_bin" },
  { storeKey: "delegateCountries", table: "delegate_countries" },
  { storeKey: "entityActivityLogs", table: "entity_activity_logs" },
  { storeKey: "financeAuditLogs", table: "finance_audit_logs" },
  { storeKey: "treasuryAccounts", table: "treasury_accounts" },
  { storeKey: "journalEntries", table: "journal_entries" },
  { storeKey: "candidateRepayments", table: "candidate_repayments" },
  { storeKey: "payrolls", table: "payrolls" },

  // AI & Assistant
  { storeKey: "aiThreads", table: "ai_threads" },
  { storeKey: "aiMessages", table: "ai_messages" },
  { storeKey: "aiProposals", table: "ai_proposals" },
  { storeKey: "aiUsageRecords", table: "ai_usage_records" },
  { storeKey: "aiCustomKbEntries", table: "ai_custom_kb_entries" },

  // WhatsApp & WhatsApp Ops Center
  { storeKey: "whatsappAccounts", table: "whatsapp_accounts" },
  { storeKey: "whatsappChats", table: "whatsapp_chats" },
  { storeKey: "whatsappMessages", table: "whatsapp_messages" },
  { storeKey: "whatsappConversationMeta", table: "whatsapp_conversation_meta" },
  { storeKey: "whatsappInternalNotes", table: "whatsapp_internal_notes" },
  { storeKey: "whatsappTemplates", table: "whatsapp_templates" },
  { storeKey: "whatsappPaymentPromises", table: "whatsapp_payment_promises" },
  { storeKey: "whatsappFollowupTasks", table: "whatsapp_followups" },
  { storeKey: "whatsappBulkCampaigns", table: "whatsapp_bulk_campaigns" },
  { storeKey: "whatsappAutomationRules", table: "whatsapp_automation_rules" },
  { storeKey: "whatsappScheduledMessages", table: "whatsapp_scheduled_messages" },
  { storeKey: "whatsappShortcuts", table: "whatsapp_shortcuts" },

  // AI V3 & Phase 9
  { storeKey: "botLearnedSkills", table: "bot_learned_skills" },
  { storeKey: "botKnowledgeSources", table: "bot_knowledge_sources" },
  { storeKey: "botInternalActivityLog", table: "bot_internal_activity_log" },
  { storeKey: "botEmployeeTasks", table: "bot_employee_tasks" },
  { storeKey: "botLearningQueue", table: "bot_learning_queue" },
  { storeKey: "botLearnedPatterns", table: "bot_learned_patterns" },
  { storeKey: "botProceduralMemory", table: "bot_procedural_memory" },
  { storeKey: "botFailureMemory", table: "bot_failure_memory" },
  { storeKey: "botSupervisorHeartbeats", table: "bot_supervisor_heartbeats" },
  { storeKey: "botConversations", table: "bot_conversations" },
  { storeKey: "botMessages", table: "bot_messages" },
  { storeKey: "botActionLogs", table: "bot_action_logs" },
  { storeKey: "botWorkflowExecutions", table: "bot_workflow_executions" },
  { storeKey: "botWorkerHealth", table: "bot_worker_health" },
  { storeKey: "botEpisodicMemory", table: "bot_episodic_memory" },
  { storeKey: "botLearnedSynonyms", table: "bot_learned_synonyms" },
  { storeKey: "botExperienceMemory", table: "bot_experience_memory" },
  { storeKey: "botCustomPrompts", table: "bot_custom_prompts" },

  // Event & Intelligence
  { storeKey: "eventJournal", table: "event_journal" },
  { storeKey: "eventDeadLetters", table: "event_dead_letters" },
  { storeKey: "correlatedRisks", table: "correlated_risks" },
  { storeKey: "operationalIncidents", table: "operational_incidents" },

  // Owner Automated Daily Backups & Daily Reports
  { storeKey: "dailyBackups", table: "daily_backups" },
  { storeKey: "dailyReportRuns", table: "daily_report_runs" },
];

const ALLOWED_TABLE_SET = new Set<string>([
  "wasit_kv_state",
  "wasit_code_sequences",
  "schema_migrations",
  ...COLLECTION_TABLE_MAP.map((m) => m.table),
  "bot_engine_config",
]);

export function assertAllowedTable(tableName: string): string {
  if (!ALLOWED_TABLE_SET.has(tableName)) {
    throw new Error(`[WASIT PG] اسم الجدول غير مسموح به في القائمة البيضاء: ${tableName}`);
  }
  return tableName;
}

export type CodeCounterKey = keyof DatabaseState["codeCounters"];

export interface CodeCounterTarget {
  table: PostgresCollectionTable;
  recycleEntityTypes: string[];
}

export const CODE_COUNTER_TABLE_MAP: Record<CodeCounterKey, CodeCounterTarget> = {
  customer: { table: "customers", recycleEntityTypes: ["CUSTOMER"] },
  candidate: { table: "candidates", recycleEntityTypes: ["CANDIDATE"] },
  request: { table: "requests", recycleEntityTypes: ["REQUEST"] },
  offer: { table: "offers", recycleEntityTypes: [] },
  reservation: { table: "reservations", recycleEntityTypes: [] },
  procedure: { table: "procedures", recycleEntityTypes: [] },
  quote: { table: "quotes", recycleEntityTypes: ["FINANCE_QUOTE"] },
  invoice: { table: "invoices", recycleEntityTypes: ["FINANCE_INVOICE"] },
  payment: { table: "payments", recycleEntityTypes: [] },
  expense: { table: "expenses", recycleEntityTypes: ["FINANCE_EXPENSE"] },
  voucher: { table: "vouchers", recycleEntityTypes: [] },
  ticket: { table: "support_tickets", recycleEntityTypes: ["SUPPORT_TICKET"] },
};

const STORE_KEY_BY_CODE_COUNTER: Record<CodeCounterKey, string> = {
  customer: "customers",
  candidate: "candidates",
  request: "requests",
  offer: "offers",
  reservation: "reservations",
  procedure: "procedures",
  quote: "quotes",
  invoice: "invoices",
  payment: "payments",
  expense: "expenses",
  voucher: "vouchers",
  ticket: "supportTickets",
};

/**
 * Scalar / singleton keys stored in wasit_kv_state.
 * Includes officeProfile (managerName, managerSignatureDataUrl, stampDataUrl, eodReportEnabled, eodReportTime, etc.)
 * and botEngineConfig.
 */
const KV_SCALAR_KEYS = [
  "version",
  "auditSeq",
  "codeCounters",
  "office",
  "rbacLeastPrivilegeV2Applied",
  "ownerRecoveryKeyHash",
  "googleDriveIntegration",
  "aiSettings",
  "notificationSettings",
  "botOperatingMode",
  "botPilotMode",
  "botMaintenanceMode",
  "botEngineConfig",
  "botEngineStats",
  "eventSyncState",
  "devPortal",
  "dailyReportConfig",
] as const;

let lastSyncedRevision = 0;
const lastSyncedSerialized = new Map<string, string>();
const lastSyncedCollectionRows = new Map<string, Map<string, string>>();

function hashSerializedValue(serialized: string): string {
  return crypto.createHash("sha256").update(serialized).digest("hex");
}

export function getLastSyncedPostgresRevision(): number {
  return lastSyncedRevision;
}

export function resetPostgresSyncTracking(): void {
  lastSyncedRevision = 0;
  lastSyncedSerialized.clear();
  lastSyncedCollectionRows.clear();
}

function resolveRowId(item: unknown, index: number): string {
  if (item && typeof item === "object") {
    const obj = item as Record<string, unknown>;
    const candidate =
      obj.id ??
      obj.code ??
      obj.workerId ??
      obj.sourceId ??
      obj.key ??
      obj.token ??
      obj.chatId ??
      obj.phone;
    if (typeof candidate === "string" && candidate.trim().length > 0) {
      return candidate;
    }
    if (typeof candidate === "number") {
      return String(candidate);
    }
  }
  return `row-${index}`;
}

function buildCollectionRowMap(items: unknown[]): Map<string, string> {
  const map = new Map<string, string>();
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    const id = resolveRowId(item, i);
    map.set(id, JSON.stringify(item));
  }
  return map;
}

function isPlainRecord(val: unknown): val is Record<string, unknown> {
  return Boolean(val) && typeof val === "object" && !Array.isArray(val);
}

function mergeArrayByIdOrUnion(baseArr: unknown[], dbArr: unknown[], localArr: unknown[]): unknown[] {
  const canKeyById = [...dbArr, ...localArr].every(
    (el) => isPlainRecord(el) && (typeof el.id === "string" || typeof el.id === "number")
  );
  if (!canKeyById) {
    const dbSerialized = JSON.stringify(dbArr);
    const baseSerialized = JSON.stringify(baseArr);
    if (dbSerialized === baseSerialized) return localArr;
    return localArr.length >= dbArr.length ? localArr : dbArr;
  }

  const baseById = new Map<string, string>();
  for (const el of baseArr) {
    if (isPlainRecord(el) && el.id !== undefined) {
      baseById.set(String(el.id), JSON.stringify(el));
    }
  }
  const dbById = new Map<string, { serialized: string; item: unknown }>();
  for (const el of dbArr) {
    if (isPlainRecord(el) && el.id !== undefined) {
      dbById.set(String(el.id), { serialized: JSON.stringify(el), item: el });
    }
  }
  const localIds = new Set<string>();
  const merged: unknown[] = [];

  for (const el of localArr) {
    const id = String((el as Record<string, unknown>).id);
    localIds.add(id);
    const localSer = JSON.stringify(el);
    const baseSer = baseById.get(id);
    const dbEntry = dbById.get(id);
    if (!dbEntry) {
      if (!baseSer || localSer !== baseSer) {
        merged.push(el);
      }
    } else if (baseSer && localSer === baseSer) {
      merged.push(dbEntry.item);
    } else if (baseSer && dbEntry.serialized === baseSer) {
      merged.push(el);
    } else {
      merged.push(mergeThreeWayRecord(undefined, dbEntry.item, el));
    }
  }

  for (const [id, dbEntry] of dbById.entries()) {
    if (!localIds.has(id) && !baseById.has(id)) {
      merged.push(dbEntry.item);
    }
  }
  return merged;
}

function mergeThreeWayRecord(baseRaw: unknown, dbRaw: unknown, localRaw: unknown): unknown {
  if (!isPlainRecord(dbRaw) || !isPlainRecord(localRaw)) {
    return localRaw;
  }
  const base = isPlainRecord(baseRaw) ? baseRaw : {};
  const dbUpdated = typeof dbRaw.updatedAt === "string" ? Date.parse(dbRaw.updatedAt) : NaN;
  const localUpdated = typeof localRaw.updatedAt === "string" ? Date.parse(localRaw.updatedAt) : NaN;
  const preferDbOnConflict =
    Number.isFinite(dbUpdated) && Number.isFinite(localUpdated) && dbUpdated > localUpdated;

  const merged: Record<string, unknown> = {};
  const keys = new Set([...Object.keys(base), ...Object.keys(dbRaw), ...Object.keys(localRaw)]);

  for (const key of keys) {
    const hasBase = Object.prototype.hasOwnProperty.call(base, key);
    const hasDb = Object.prototype.hasOwnProperty.call(dbRaw, key);
    const hasLocal = Object.prototype.hasOwnProperty.call(localRaw, key);
    const baseSer = hasBase ? JSON.stringify(base[key]) : undefined;
    const dbSer = hasDb ? JSON.stringify(dbRaw[key]) : undefined;
    const localSer = hasLocal ? JSON.stringify(localRaw[key]) : undefined;

    if (localSer === baseSer) {
      if (hasDb) merged[key] = dbRaw[key];
      continue;
    }
    if (dbSer === baseSer) {
      if (hasLocal) merged[key] = localRaw[key];
      continue;
    }
    if (dbSer === localSer) {
      if (hasLocal) merged[key] = localRaw[key];
      continue;
    }
    if (Array.isArray(dbRaw[key]) && Array.isArray(localRaw[key])) {
      merged[key] = mergeArrayByIdOrUnion(
        Array.isArray(base[key]) ? (base[key] as unknown[]) : [],
        dbRaw[key] as unknown[],
        localRaw[key] as unknown[]
      );
      continue;
    }
    if (isPlainRecord(dbRaw[key]) && isPlainRecord(localRaw[key])) {
      merged[key] = mergeThreeWayRecord(base[key], dbRaw[key], localRaw[key]);
      continue;
    }
    if (preferDbOnConflict && hasDb) {
      merged[key] = dbRaw[key];
    } else if (hasLocal) {
      merged[key] = localRaw[key];
    } else if (hasDb) {
      merged[key] = dbRaw[key];
    }
  }
  return merged;
}

function mergeCollectionThreeWay(
  baseMap: Map<string, string>,
  dbItems: Array<{ id: string; data: unknown }>,
  localItems: unknown[]
): unknown[] {
  const dbMap = new Map<string, { serialized: string; item: unknown }>();
  for (const row of dbItems) {
    dbMap.set(row.id, { serialized: JSON.stringify(row.data), item: row.data });
  }

  const localSeen = new Set<string>();
  const merged: unknown[] = [];

  for (let i = 0; i < localItems.length; i += 1) {
    const localItem = localItems[i];
    const id = resolveRowId(localItem, i);
    localSeen.add(id);
    const localSer = JSON.stringify(localItem);
    const baseSer = baseMap.get(id);
    const dbEntry = dbMap.get(id);

    if (!dbEntry) {
      // If it was in baseMap, another instance deleted it; only keep if local modified it
      if (baseSer === undefined || localSer !== baseSer) {
        merged.push(localItem);
      }
      continue;
    }

    if (baseSer === undefined) {
      // Both instances inserted the same ID concurrently
      merged.push(
        localSer === dbEntry.serialized
          ? localItem
          : mergeThreeWayRecord(undefined, dbEntry.item, localItem)
      );
      continue;
    }

    if (localSer === baseSer) {
      merged.push(dbEntry.item);
    } else if (dbEntry.serialized === baseSer) {
      merged.push(localItem);
    } else if (localSer === dbEntry.serialized) {
      merged.push(localItem);
    } else {
      let baseItem: unknown;
      try {
        baseItem = JSON.parse(baseSer);
      } catch {
        baseItem = undefined;
      }
      merged.push(mergeThreeWayRecord(baseItem, dbEntry.item, localItem));
    }
  }

  // Preserve rows inserted concurrently in PostgreSQL that were NOT in our baseline
  for (const row of dbItems) {
    if (!localSeen.has(row.id) && !baseMap.has(row.id)) {
      merged.push(row.data);
    }
  }

  return merged;
}

export function extractTrailingCodeNumber(code: unknown): number {
  if (typeof code !== "string" || !code.trim()) return 0;
  const match = code.trim().match(/(\d+)$/);
  if (!match) return 0;
  const parsed = Number(match[1]);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

export function reconcileCodeCountersFromState(state: Record<string, unknown>): void {
  const existing = (state.codeCounters && typeof state.codeCounters === "object"
    ? state.codeCounters
    : {}) as Record<string, number>;
  const recycleBin = Array.isArray(state.recycleBin) ? state.recycleBin : [];

  for (const counterKey of Object.keys(CODE_COUNTER_TABLE_MAP) as CodeCounterKey[]) {
    const storeKey = STORE_KEY_BY_CODE_COUNTER[counterKey];
    const target = CODE_COUNTER_TABLE_MAP[counterKey];
    let maxVal = Number(existing[counterKey] || 0);
    if (!Number.isFinite(maxVal) || maxVal < 0) maxVal = 0;

    const collection = state[storeKey];
    if (Array.isArray(collection)) {
      for (const item of collection) {
        if (item && typeof item === "object") {
          const n = extractTrailingCodeNumber((item as Record<string, unknown>).code);
          if (n > maxVal) maxVal = n;
        }
      }
    }

    if (target.recycleEntityTypes.length > 0 && recycleBin.length > 0) {
      for (const binItem of recycleBin) {
        if (binItem && typeof binItem === "object") {
          const rec = binItem as Record<string, unknown>;
          if (
            typeof rec.entityType === "string" &&
            target.recycleEntityTypes.includes(rec.entityType) &&
            rec.payload &&
            typeof rec.payload === "object"
          ) {
            const n = extractTrailingCodeNumber((rec.payload as Record<string, unknown>).code);
            if (n > maxVal) maxVal = n;
          }
        }
      }
    }

    existing[counterKey] = maxVal;
  }

  state.codeCounters = existing;
}

async function syncCollectionTable(
  client: PoolClient,
  table: PostgresCollectionTable,
  items: unknown[]
): Promise<void> {
  const safeTable = assertAllowedTable(table);
  if (safeTable === "sessions") {
    if (Array.isArray(items) && items.length > 0) {
      const deduped = new Map<string, unknown>();
      for (let i = 0; i < items.length; i += 1) {
        const item = items[i];
        deduped.set(resolveRowId(item, i), item);
      }
      const ids = Array.from(deduped.keys());
      const rows = Array.from(deduped.values());
      await client.query(
        `INSERT INTO sessions (id, data, updated_at)
         SELECT k.id, v.data, NOW()
         FROM jsonb_array_elements_text($1::jsonb) WITH ORDINALITY AS k(id, ord)
         JOIN jsonb_array_elements($2::jsonb) WITH ORDINALITY AS v(data, ord)
           ON k.ord = v.ord
         ON CONFLICT (id) DO UPDATE SET
           data = CASE
             WHEN COALESCE((sessions.data->>'isRevoked')::boolean, false)
               THEN jsonb_set(EXCLUDED.data, '{isRevoked}', 'true'::jsonb)
             ELSE EXCLUDED.data
           END,
           updated_at = NOW()`,
        [JSON.stringify(ids), JSON.stringify(rows)]
      );
    }
    await client.query(
      `DELETE FROM sessions
       WHERE (data->>'absoluteExpiresAt') IS NOT NULL
         AND (data->>'absoluteExpiresAt')::timestamptz < NOW() - INTERVAL '7 days'`
    );
    return;
  }

  if (!Array.isArray(items) || items.length === 0) {
    await client.query(`DELETE FROM ${safeTable}`);
    return;
  }

  const deduped = new Map<string, unknown>();
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    deduped.set(resolveRowId(item, i), item);
  }
  const ids = Array.from(deduped.keys());
  const rows = Array.from(deduped.values());

  await client.query(
    `INSERT INTO ${safeTable} (id, data, updated_at)
     SELECT k.id, v.data, NOW()
     FROM jsonb_array_elements_text($1::jsonb) WITH ORDINALITY AS k(id, ord)
     JOIN jsonb_array_elements($2::jsonb) WITH ORDINALITY AS v(data, ord)
       ON k.ord = v.ord
     ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()`,
    [JSON.stringify(ids), JSON.stringify(rows)]
  );

  await client.query(`DELETE FROM ${safeTable} WHERE NOT (id = ANY($1::text[]))`, [ids]);
}

export interface SavePostgresOptions {
  changedOnly?: boolean;
  onConflictMerged?: (committedState: DatabaseState, revision: number) => void;
}

const PG_STATE_ADVISORY_LOCK_KEY = 74289103;

/**
 * Atomically persists DatabaseState (or only modified slices when changedOnly=true) to PostgreSQL.
 * Uses a transaction-scoped PostgreSQL advisory lock + 3-way row merge when another serverless
 * instance committed concurrently so no writes are silently overwritten or lost.
 */
export async function saveDatabaseStateToPostgres(
  state: DatabaseState,
  pool: Pool = getPostgresPool(),
  options: SavePostgresOptions = {}
): Promise<void> {
  const canDiff = Boolean(options.changedOnly && lastSyncedSerialized.size > 0);
  const record = state as unknown as Record<string, unknown>;

  const pendingKvWrites: Array<{ key: string; value: unknown; serialized: string }> = [];
  for (const key of KV_SCALAR_KEYS) {
    const val = record[key];
    if (val === undefined) continue;
    const serialized = JSON.stringify(val);
    if (!canDiff || lastSyncedSerialized.get(`kv:${key}`) !== serialized) {
      pendingKvWrites.push({ key, value: val, serialized });
    }
  }

  const pendingCollections: Array<{
    mapping: CollectionMapping;
    items: unknown[];
    digest: string;
  }> = [];
  for (const mapping of COLLECTION_TABLE_MAP) {
    const arr = Array.isArray(record[mapping.storeKey]) ? (record[mapping.storeKey] as unknown[]) : [];
    const digest = hashSerializedValue(JSON.stringify(arr));
    if (!canDiff || lastSyncedSerialized.get(`col:${mapping.storeKey}`) !== digest) {
      pendingCollections.push({ mapping, items: arr, digest });
    }
  }

  let botConfigChanged =
    Boolean(state.botEngineConfig) &&
    (!canDiff || pendingKvWrites.some((item) => item.key === "botEngineConfig"));

  if (canDiff && pendingKvWrites.length === 0 && pendingCollections.length === 0 && !botConfigChanged) {
    return;
  }

  const client = await pool.connect();
  let newRevision = lastSyncedRevision + 1;
  let mergedFromConflict = false;
  const refreshedUntouchedCollections = new Map<string, { items: unknown[]; digest: string }>();
  const refreshedUntouchedKv = new Map<string, { serialized: string }>();

  try {
    await client.query("BEGIN");
    await client.query(`SELECT pg_advisory_xact_lock(${PG_STATE_ADVISORY_LOCK_KEY})`);

    const curRevRes = await client.query<{ rev: string | null }>(
      `SELECT (value #>> '{}')::text AS rev FROM wasit_kv_state WHERE key = '__pg_revision' LIMIT 1`
    );
    const parsedCurRev = Number(curRevRes.rows[0]?.rev || 0);
    const currentDbRev = Number.isFinite(parsedCurRev) && parsedCurRev > 0 ? parsedCurRev : 0;
    const hasConcurrentAdvance =
      lastSyncedRevision > 0 && currentDbRev > 0 && currentDbRev !== lastSyncedRevision;

    if (hasConcurrentAdvance) {
      mergedFromConflict = true;

      // 1. Reconcile KV scalar keys with current PostgreSQL values
      const kvRows = await client.query<{ key: string; value: unknown }>(
        `SELECT key, value FROM wasit_kv_state WHERE key = ANY($1::text[])`,
        [Array.from(KV_SCALAR_KEYS)]
      );
      const dbKvMap = new Map<string, unknown>();
      for (const r of kvRows.rows) {
        dbKvMap.set(r.key, r.value);
      }

      const pendingKvKeys = new Set(pendingKvWrites.map((k) => k.key));
      for (const kv of pendingKvWrites) {
        if (!dbKvMap.has(kv.key)) continue;
        const dbVal = dbKvMap.get(kv.key);
        const baseSer = lastSyncedSerialized.get(`kv:${kv.key}`);
        let baseVal: unknown = undefined;
        if (baseSer !== undefined) {
          try {
            baseVal = JSON.parse(baseSer);
          } catch {
            baseVal = undefined;
          }
        }

        if (kv.key === "auditSeq") {
          const baseSeq = Number(baseVal ?? 0);
          const dbSeq = Number(dbVal ?? 0);
          const localSeq = Number(kv.value ?? 0);
          const localDelta = Math.max(0, localSeq - baseSeq);
          const mergedSeq = Math.max(dbSeq, localSeq) + (dbSeq > baseSeq ? localDelta : 0);
          kv.value = mergedSeq;
          kv.serialized = JSON.stringify(mergedSeq);
          record.auditSeq = mergedSeq;
        } else if (kv.key === "codeCounters" && isPlainRecord(dbVal) && isPlainRecord(kv.value)) {
          const mergedCounters: Record<string, number> = {};
          const cKeys = new Set([...Object.keys(dbVal), ...Object.keys(kv.value)]);
          for (const ck of cKeys) {
            mergedCounters[ck] = Math.max(Number(dbVal[ck] || 0), Number(kv.value[ck] || 0));
          }
          kv.value = mergedCounters;
          kv.serialized = JSON.stringify(mergedCounters);
          record.codeCounters = mergedCounters;
        } else if (isPlainRecord(dbVal) && isPlainRecord(kv.value)) {
          const mergedObj = mergeThreeWayRecord(baseVal, dbVal, kv.value);
          kv.value = mergedObj;
          kv.serialized = JSON.stringify(mergedObj);
          record[kv.key] = mergedObj;
        }
      }

      for (const key of KV_SCALAR_KEYS) {
        if (!pendingKvKeys.has(key) && dbKvMap.has(key)) {
          const dbVal = dbKvMap.get(key);
          const serialized = JSON.stringify(dbVal);
          record[key] = dbVal;
          refreshedUntouchedKv.set(key, { serialized });
        }
      }
      botConfigChanged =
        Boolean(state.botEngineConfig) &&
        pendingKvWrites.some((item) => item.key === "botEngineConfig");

      // 2. Perform deterministic 3-way row merge for each locally modified collection
      const pendingStoreKeys = new Set(pendingCollections.map((c) => c.mapping.storeKey));
      for (const col of pendingCollections) {
        const safeTable = assertAllowedTable(col.mapping.table);
        const dbColRes = await client.query<{ id: string; data: unknown }>(
          `SELECT id, data FROM ${safeTable} ORDER BY updated_at ASC`
        );
        const baseMap = lastSyncedCollectionRows.get(col.mapping.storeKey) ?? new Map<string, string>();
        const mergedItems = mergeCollectionThreeWay(baseMap, dbColRes.rows, col.items);
        col.items = mergedItems;
        col.digest = hashSerializedValue(JSON.stringify(mergedItems));
        record[col.mapping.storeKey] = mergedItems;
      }

      // 3. Refresh untouched collections in small batches so memory stays bounded
      const untouchedMappings = COLLECTION_TABLE_MAP.filter(
        (m) => !pendingStoreKeys.has(m.storeKey)
      );
      for (let i = 0; i < untouchedMappings.length; i += 8) {
        const batch = untouchedMappings.slice(i, i + 8);
        const unionSql = batch
          .map(
            (m) =>
              `SELECT '${m.storeKey}'::text AS k, COALESCE(jsonb_agg(data ORDER BY updated_at ASC), '[]'::jsonb) AS v FROM ${assertAllowedTable(m.table)}`
          )
          .join("\nUNION ALL\n");
        const untouchedRes = await client.query<{ k: string; v: unknown }>(unionSql);
        for (const row of untouchedRes.rows) {
          const arr = Array.isArray(row.v) ? row.v : [];
          record[row.k] = arr;
          refreshedUntouchedCollections.set(row.k, {
            items: arr,
            digest: hashSerializedValue(JSON.stringify(arr)),
          });
        }
      }
    }

    for (const kv of pendingKvWrites) {
      await client.query(
        `INSERT INTO wasit_kv_state (key, value, updated_at)
         VALUES ($1, $2::jsonb, NOW())
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
        [kv.key, kv.serialized]
      );
    }

    // Also mirror botEngineConfig into its dedicated table for direct SQL observability
    if (botConfigChanged && state.botEngineConfig) {
      await syncCollectionTable(client, "bot_engine_config", [
        { id: "default", ...state.botEngineConfig },
      ]);
    }

    for (const col of pendingCollections) {
      await syncCollectionTable(client, col.mapping.table, col.items);
    }

    const revRes = await client.query<{ rev: string }>(
      `INSERT INTO wasit_kv_state (key, value, updated_at)
       VALUES ('__pg_revision', '2'::jsonb, NOW())
       ON CONFLICT (key) DO UPDATE SET
         value = to_jsonb((
           CASE
             WHEN jsonb_typeof(wasit_kv_state.value) = 'number'
               THEN (wasit_kv_state.value #>> '{}')::bigint
             ELSE 1
           END
         ) + 1),
         updated_at = NOW()
       RETURNING (value #>> '{}')::text AS rev`
    );
    const parsedRev = Number(revRes.rows[0]?.rev || 0);
    if (Number.isFinite(parsedRev) && parsedRev > 0) {
      newRevision = parsedRev;
    }

    await client.query("COMMIT");

    lastSyncedRevision = newRevision;
    for (const kv of pendingKvWrites) {
      lastSyncedSerialized.set(`kv:${kv.key}`, kv.serialized);
    }
    for (const [k, entry] of refreshedUntouchedKv.entries()) {
      lastSyncedSerialized.set(`kv:${k}`, entry.serialized);
    }
    for (const col of pendingCollections) {
      lastSyncedSerialized.set(`col:${col.mapping.storeKey}`, col.digest);
      lastSyncedCollectionRows.set(col.mapping.storeKey, buildCollectionRowMap(col.items));
    }
    for (const [storeKey, entry] of refreshedUntouchedCollections.entries()) {
      lastSyncedSerialized.set(`col:${storeKey}`, entry.digest);
      lastSyncedCollectionRows.set(storeKey, buildCollectionRowMap(entry.items));
    }

    if (mergedFromConflict && options.onConflictMerged) {
      options.onConflictMerged(state, newRevision);
    }
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Reads the current global PostgreSQL revision number for multi-instance staleness checks.
 */
export async function getPostgresRevision(pool: Pool = getPostgresPool()): Promise<number> {
  const res = await pool.query<{ rev: string | null }>(
    `SELECT (value #>> '{}')::text AS rev FROM wasit_kv_state WHERE key = '__pg_revision' LIMIT 1`
  );
  const parsed = Number(res.rows[0]?.rev || 0);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

/**
 * Loads DatabaseState from PostgreSQL in chunked batches to prevent V8/PG memory spikes on Serverless.
 * Returns null if the database is uninitialized (no office key).
 */
export async function loadDatabaseStateFromPostgres(
  pool: Pool = getPostgresPool()
): Promise<DatabaseState | null> {
  const client = await pool.connect();
  try {
    const kvRes = await client.query<{ k: string; v: unknown }>(
      `SELECT key AS k, value AS v FROM wasit_kv_state`
    );

    if (kvRes.rows.length === 0) {
      return null;
    }

    const loaded: Record<string, unknown> = {};
    let loadedRev = 1;

    for (const row of kvRes.rows) {
      if (row.k === "__pg_revision") {
        const parsed = Number(row.v || 1);
        if (Number.isFinite(parsed) && parsed > 0) loadedRev = parsed;
        continue;
      }
      loaded[row.k] = row.v;
    }

    if (!loaded.office) {
      return null;
    }

    // Isolate potentially large tables (e.g. documents with base64 attachments) into single-table queries
    // and query remaining tables in small batches of 8 to keep peak heap bounded.
    const heavyTables = new Set([
      "documents",
      "whatsapp_messages",
      "entity_activity_logs",
      "audit_logs",
      "daily_backups",
      "daily_report_runs",
    ]);
    const lightMappings: CollectionMapping[] = [];
    const heavyMappings: CollectionMapping[] = [];
    for (const m of COLLECTION_TABLE_MAP) {
      if (heavyTables.has(m.table)) {
        heavyMappings.push(m);
      } else {
        lightMappings.push(m);
      }
    }

    for (let i = 0; i < lightMappings.length; i += 8) {
      const batch = lightMappings.slice(i, i + 8);
      const sql = batch
        .map(
          (m) =>
            `SELECT '${m.storeKey}'::text AS k, COALESCE(jsonb_agg(data ORDER BY updated_at ASC), '[]'::jsonb) AS v FROM ${assertAllowedTable(m.table)}`
        )
        .join("\nUNION ALL\n");
      const batchRes = await client.query<{ k: string; v: unknown }>(sql);
      for (const row of batchRes.rows) {
        loaded[row.k] = Array.isArray(row.v) ? row.v : [];
      }
    }

    for (const m of heavyMappings) {
      const safeTable = assertAllowedTable(m.table);
      const colRes = await client.query<{ data: unknown }>(
        `SELECT data FROM ${safeTable} ORDER BY updated_at ASC`
      );
      loaded[m.storeKey] = colRes.rows.map((r) => r.data);
    }

    reconcileCodeCountersFromState(loaded);

    lastSyncedRevision = loadedRev;
    lastSyncedSerialized.clear();
    lastSyncedCollectionRows.clear();
    for (const key of KV_SCALAR_KEYS) {
      if (loaded[key] !== undefined) {
        lastSyncedSerialized.set(`kv:${key}`, JSON.stringify(loaded[key]));
      }
    }
    for (const mapping of COLLECTION_TABLE_MAP) {
      const arr = Array.isArray(loaded[mapping.storeKey]) ? (loaded[mapping.storeKey] as unknown[]) : [];
      lastSyncedSerialized.set(`col:${mapping.storeKey}`, hashSerializedValue(JSON.stringify(arr)));
      lastSyncedCollectionRows.set(mapping.storeKey, buildCollectionRowMap(arr));
    }

    return loaded as unknown as DatabaseState;
  } finally {
    client.release();
  }
}

/**
 * Atomically allocates the next serial code number in PostgreSQL across all serverless instances,
 * scanning the authoritative table + recycle_bin + existing sequence ceiling to guarantee uniqueness.
 */
export async function allocateNextCodeCounterInPostgres(
  counterKey: CodeCounterKey,
  minFloor = 0,
  pool: Pool = getPostgresPool()
): Promise<number> {
  const target = CODE_COUNTER_TABLE_MAP[counterKey];
  if (!target) {
    throw new Error(`[WASIT PG] عداد الأكواد غير معروف: ${String(counterKey)}`);
  }
  const safeTable = assertAllowedTable(target.table);
  const safeRecycleTable = assertAllowedTable("recycle_bin");
  assertAllowedTable("wasit_code_sequences");

  const maxTableRes = await pool.query<{ max_num: string | null }>(
    `SELECT COALESCE(MAX((regexp_match(data->>'code', '(\\d+)$'))[1]::bigint), 0)::text AS max_num FROM ${safeTable}`
  );
  let maxObserved = Math.max(0, Number(maxTableRes.rows[0]?.max_num || 0), minFloor);

  if (target.recycleEntityTypes.length > 0) {
    const maxRecycleRes = await pool.query<{ max_num: string | null }>(
      `SELECT COALESCE(MAX((regexp_match(data->'payload'->>'code', '(\\d+)$'))[1]::bigint), 0)::text AS max_num
       FROM ${safeRecycleTable}
       WHERE data->>'entityType' = ANY($1::text[])`,
      [target.recycleEntityTypes]
    );
    maxObserved = Math.max(maxObserved, Number(maxRecycleRes.rows[0]?.max_num || 0));
  }

  const seqRes = await pool.query<{ next_val: string }>(
    `INSERT INTO wasit_code_sequences (name, last_val, updated_at)
     VALUES ($1, $2::bigint + 1, NOW())
     ON CONFLICT (name) DO UPDATE SET
       last_val = GREATEST(wasit_code_sequences.last_val, $2::bigint) + 1,
       updated_at = NOW()
     RETURNING last_val::text AS next_val`,
    [counterKey, String(maxObserved)]
  );
  const nextVal = Number(seqRes.rows[0]?.next_val || maxObserved + 1);
  return Number.isFinite(nextVal) && nextVal > 0 ? nextVal : maxObserved + 1;
}

/**
 * Returns live row counts for all PostgreSQL collection tables using a single UNION ALL query.
 */
export async function getPostgresCollectionCounts(
  pool: Pool = getPostgresPool()
): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const table of POSTGRES_COLLECTION_TABLES) {
    counts[table] = 0;
  }

  const sql = POSTGRES_COLLECTION_TABLES.map(
    (table) =>
      `SELECT '${assertAllowedTable(table)}'::text AS tbl, COUNT(*)::bigint AS cnt FROM ${assertAllowedTable(table)}`
  ).join("\nUNION ALL\n");

  const res = await pool.query<{ tbl: string; cnt: string }>(sql);
  for (const row of res.rows) {
    counts[row.tbl] = Number(row.cnt || 0);
  }
  return counts;
}

let saveQueue: Promise<void> = Promise.resolve();

/**
 * Enqueues a sequential PostgreSQL persistence write (diff-aware when baseline revision is synced).
 */
export function enqueuePostgresSave(
  state: DatabaseState,
  options: SavePostgresOptions = { changedOnly: true }
): Promise<void> {
  const snapshot = structuredClone(state);
  saveQueue = saveQueue
    .catch(() => {})
    .then(() => saveDatabaseStateToPostgres(snapshot, getPostgresPool(), options));
  return saveQueue;
}

/**
 * Awaits all pending PostgreSQL writes.
 */
export async function flushPostgresSave(): Promise<void> {
  await saveQueue;
}

/**
 * Persists a single session row directly to PostgreSQL (serverless-safe, atomic).
 */
export async function upsertSessionInPostgres(
  session: InternalSession,
  pool: Pool = getPostgresPool()
): Promise<void> {
  await pool.query(
    `INSERT INTO sessions (id, data, updated_at)
     VALUES ($1, $2::jsonb, NOW())
     ON CONFLICT (id) DO UPDATE SET
       data = CASE
         WHEN COALESCE((sessions.data->>'isRevoked')::boolean, false)
           THEN jsonb_set(EXCLUDED.data, '{isRevoked}', 'true'::jsonb)
         ELSE EXCLUDED.data
       END,
       updated_at = NOW()`,
    [session.id, JSON.stringify(session)]
  );
}

/**
 * Looks up a session directly in PostgreSQL by session id or tokenHash.
 */
export async function findSessionInPostgres(
  tokenHash: string,
  sessionId?: string | null,
  pool: Pool = getPostgresPool()
): Promise<InternalSession | null> {
  if (sessionId) {
    const res = await pool.query<{ data: InternalSession }>(
      `SELECT data FROM sessions WHERE id = $1 LIMIT 1`,
      [sessionId]
    );
    if (res.rows[0]?.data) {
      return res.rows[0].data;
    }
  }
  const byHash = await pool.query<{ data: InternalSession }>(
    `SELECT data FROM sessions WHERE data->>'tokenHash' = $1 ORDER BY updated_at DESC LIMIT 1`,
    [tokenHash]
  );
  return byHash.rows[0]?.data || null;
}

/**
 * Lists all active (non-revoked, non-expired) sessions for a user directly from PostgreSQL.
 */
export async function listUserActiveSessionsInPostgres(
  userId: string,
  pool: Pool = getPostgresPool()
): Promise<InternalSession[]> {
  const res = await pool.query<{ data: InternalSession }>(
    `SELECT data FROM sessions
     WHERE data->>'userId' = $1
       AND COALESCE((data->>'isRevoked')::boolean, false) = false
       AND (data->>'expiresAt')::timestamptz > NOW()
     ORDER BY updated_at DESC`,
    [userId]
  );
  return res.rows.map((r) => r.data);
}

/**
 * Immediately marks a single session as revoked in PostgreSQL.
 */
export async function revokeSessionInPostgres(
  sessionId: string,
  pool: Pool = getPostgresPool()
): Promise<void> {
  await pool.query(
    `UPDATE sessions
     SET data = jsonb_set(data, '{isRevoked}', 'true'::jsonb), updated_at = NOW()
     WHERE id = $1`,
    [sessionId]
  );
}

/**
 * Immediately marks all active sessions for a user as revoked in PostgreSQL.
 */
export async function revokeUserSessionsInPostgres(
  userId: string,
  exceptSessionId?: string,
  pool: Pool = getPostgresPool()
): Promise<number> {
  const res = await pool.query(
    `UPDATE sessions
     SET data = jsonb_set(data, '{isRevoked}', 'true'::jsonb), updated_at = NOW()
     WHERE data->>'userId' = $1
       AND ($2::text IS NULL OR id <> $2)
       AND COALESCE((data->>'isRevoked')::boolean, false) = false`,
    [userId, exceptSessionId ?? null]
  );
  return res.rowCount ?? 0;
}

/**
 * Fetches a single user record directly from PostgreSQL.
 */
export async function findUserInPostgres(
  userId: string,
  pool: Pool = getPostgresPool()
): Promise<InternalUser | null> {
  const res = await pool.query<{ data: InternalUser }>(
    `SELECT data FROM users WHERE id = $1 LIMIT 1`,
    [userId]
  );
  return res.rows[0]?.data || null;
}

/**
 * Persists a single user record directly to PostgreSQL.
 */
export async function upsertUserInPostgres(
  user: InternalUser,
  pool: Pool = getPostgresPool()
): Promise<void> {
  await pool.query(
    `INSERT INTO users (id, data, updated_at)
     VALUES ($1, $2::jsonb, NOW())
     ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()`,
    [user.id, JSON.stringify(user)]
  );
}

/**
 * Fetches all user records directly from PostgreSQL (used on login across serverless instances).
 */
export async function findAllUsersInPostgres(
  pool: Pool = getPostgresPool()
): Promise<InternalUser[]> {
  const res = await pool.query<{ data: InternalUser }>(
    `SELECT data FROM users ORDER BY updated_at ASC`
  );
  return res.rows.map((r) => r.data);
}

/**
 * Reads the office scalar state from wasit_kv_state directly.
 */
export async function findOfficeKvInPostgres(
  pool: Pool = getPostgresPool()
): Promise<Record<string, unknown> | null> {
  const res = await pool.query<{ value: Record<string, unknown> }>(
    `SELECT value FROM wasit_kv_state WHERE key = 'office' LIMIT 1`
  );
  return res.rows[0]?.value || null;
}

function advanceReminderTimestampPg(currentIso: string, recurrence: ReminderRecurrence): string {
  const dt = new Date(currentIso);
  if (Number.isNaN(dt.getTime())) return new Date(Date.now() + 86_400_000).toISOString();
  const next = new Date(dt.getTime());
  const nowMs = Date.now();
  let guard = 0;
  while (next.getTime() <= nowMs && guard < 60) {
    if (recurrence === "DAILY") next.setDate(next.getDate() + 1);
    else if (recurrence === "WEEKLY") next.setDate(next.getDate() + 7);
    else if (recurrence === "MONTHLY") next.setMonth(next.getMonth() + 1);
    else break;
    guard++;
  }
  return next.toISOString();
}

export interface PostgresNotificationsPollResult {
  notifications: InAppNotification[];
  notificationSettings: NotificationSystemSettings | null;
  dueTriggeredCount: number;
}

/**
 * Lightweight, indexed PostgreSQL notification poller.
 * Queries ONLY notificationSettings, due reminders, and the calling user's notifications
 * without loading full DatabaseState into Serverless memory.
 */
export async function pollNotificationsFromPostgres(params: {
  userId: string;
  userInAppEnabled: boolean;
  limit?: number;
  pool?: Pool;
}): Promise<PostgresNotificationsPollResult> {
  const pool = params.pool ?? getPostgresPool();
  const limit = Math.max(20, Math.min(300, params.limit ?? 250));
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  // 1. Read lightweight scalar notificationSettings (1 row)
  const settingsRes = await pool.query<{ value: NotificationSystemSettings }>(
    `SELECT value FROM wasit_kv_state WHERE key = 'notificationSettings' LIMIT 1`
  );
  const notificationSettings = settingsRes.rows[0]?.value ?? null;

  // 2. Unsnooze any expired snoozed notifications for this user using the partial snooze index
  const snoozedRes = await pool.query<{ id: string; snoozed_until: string }>(
    `SELECT id, data->>'snoozedUntil' AS snoozed_until
     FROM notifications
     WHERE data->>'userId' = $1
       AND jsonb_typeof(data->'snoozedUntil') = 'string'
     LIMIT 100`,
    [params.userId]
  );
  const expiredSnoozeIds: string[] = [];
  for (const row of snoozedRes.rows) {
    const ms = Date.parse(row.snoozed_until);
    if (Number.isFinite(ms) && ms <= nowMs) {
      expiredSnoozeIds.push(row.id);
    }
  }
  if (expiredSnoozeIds.length > 0) {
    await pool.query(
      `UPDATE notifications
       SET data = jsonb_set(jsonb_set(data, '{snoozedUntil}', 'null'::jsonb), '{isRead}', 'false'::jsonb),
           updated_at = NOW()
       WHERE id = ANY($1::text[])
         AND data->>'userId' = $2`,
      [expiredSnoozeIds, params.userId]
    );
  }

  // 3. Process due manual reminders assigned to or created by this user (indexed, max 50)
  let dueTriggeredCount = 0;
  const dueRemindersRes = await pool.query<{ id: string; data: ManualReminder }>(
    `SELECT id, data
     FROM reminders
     WHERE COALESCE((data->>'isCompleted')::boolean, false) = false
       AND COALESCE((data->>'isPaused')::boolean, false) = false
       AND (data->>'userId' = $1 OR data->>'assignedToUserId' = $1)
     ORDER BY updated_at DESC
     LIMIT 50`,
    [params.userId]
  );

  for (const row of dueRemindersRes.rows) {
    const r = row.data;
    if (!r || !r.remindAt) continue;
    const dueMs = Date.parse(r.remindAt);
    if (!Number.isFinite(dueMs) || dueMs > nowMs) continue;
    const lastTrigMs = r.lastTriggeredAt ? Date.parse(r.lastTriggeredAt) : 0;
    if (Number.isFinite(lastTrigMs) && lastTrigMs >= dueMs) continue;

    const targetUserId = r.assignedToUserId || r.userId;
    const recurrence: ReminderRecurrence = r.recurrence || "ONCE";
    const mappedPriority: "LOW" | "MEDIUM" | "HIGH" | "URGENT" =
      r.priority === "URGENT" ? "URGENT" : r.priority === "IMPORTANT" ? "HIGH" : "MEDIUM";

    if (!r.isMuted && targetUserId === params.userId && params.userInAppEnabled) {
      const sourceKey = `reminder-due:${r.id}:${r.remindAt}`;
      const dupCheck = await pool.query(
        `SELECT 1 FROM notifications WHERE data->>'userId' = $1 AND data->>'sourceKey' = $2 LIMIT 1`,
        [targetUserId, sourceKey]
      );
      if (dupCheck.rowCount === 0) {
        const linkedSection = getReminderLinkedSection(r.linkedType);
        const notif: InAppNotification = {
          id: crypto.randomUUID(),
          userId: targetUserId,
          titleAr: sanitizeArabicNotificationText(`موعد تذكير: ${r.title}`),
          titleEn: `Reminder Due: ${r.title}`,
          bodyAr: sanitizeArabicNotificationText(
            (r.notes ? `${r.notes} — ` : "") +
              (r.linkedName ? `مرتبط بـ: ${r.linkedName}` : "تذكير يدوي مجدول حان موعده الآن.")
          ),
          bodyEn:
            (r.notes ? `${r.notes} — ` : "") +
            (r.linkedName ? `Linked to: ${r.linkedName}` : "Scheduled manual reminder is now due."),
          priority: mappedPriority,
          category: "REMINDER",
          linkedSection,
          isRead: false,
          isSystemSmartAlert: false,
          soundType: "reminder",
          countryScope: r.countryScope || null,
          sourceKey,
          actionTarget: {
            section: linkedSection,
            ...(r.linkedId ? { highlight: r.linkedId } : {}),
          },
          createdAt: nowIso,
        };
        await pool.query(
          `INSERT INTO notifications (id, data, updated_at)
           VALUES ($1, $2::jsonb, NOW())
           ON CONFLICT (id) DO NOTHING`,
          [notif.id, JSON.stringify(notif)]
        );
        dueTriggeredCount += 1;
      }
    }

    const updatedReminder: ManualReminder = {
      ...r,
      lastTriggeredAt: nowIso,
      remindAt: recurrence !== "ONCE" ? advanceReminderTimestampPg(r.remindAt, recurrence) : r.remindAt,
      updatedAt: nowIso,
    };
    await pool.query(
      `UPDATE reminders SET data = $2::jsonb, updated_at = NOW() WHERE id = $1`,
      [row.id, JSON.stringify(updatedReminder)]
    );
  }

  // 4. Fetch active notifications for this user using the indexed (userId, createdAt DESC) query
  const notifRes = await pool.query<{ data: InAppNotification }>(
    `SELECT data
     FROM notifications
     WHERE data->>'userId' = $1
     ORDER BY (data->>'createdAt') DESC
     LIMIT $2`,
    [params.userId, limit]
  );

  const notifications: InAppNotification[] = [];
  for (const row of notifRes.rows) {
    const n = row.data;
    if (!n) continue;
    if (n.snoozedUntil) {
      const snoozeMs = Date.parse(n.snoozedUntil);
      if (Number.isFinite(snoozeMs) && snoozeMs > nowMs) continue;
    }
    notifications.push(n);
  }

  return {
    notifications,
    notificationSettings,
    dueTriggeredCount,
  };
}

/**
 * Resolves country nationalities ONLY for a small list of notification highlight tokens
 * when a country-scoped user receives notifications that lack an explicit countryScope.
 */
export async function resolveNotificationScopeHintsFromPostgres(
  highlightTokens: string[],
  pool: Pool = getPostgresPool()
): Promise<Map<string, string>> {
  const hints = new Map<string, string>();
  const uniqueTokens = Array.from(new Set(highlightTokens.filter(Boolean))).slice(0, 40);
  if (uniqueTokens.length === 0) return hints;

  const candRes = await pool.query<{ id: string; code: string | null; nat: string | null }>(
    `SELECT id, data->>'code' AS code, data->>'nationality' AS nat
     FROM candidates
     WHERE id = ANY($1::text[]) OR data->>'code' = ANY($1::text[])`,
    [uniqueTokens]
  );
  for (const row of candRes.rows) {
    if (row.nat) {
      hints.set(row.id, row.nat);
      if (row.code) hints.set(row.code, row.nat);
    }
  }

  const missingTokens = uniqueTokens.filter((t) => !hints.has(t));
  if (missingTokens.length === 0) return hints;

  const procRes = await pool.query<{ id: string; code: string | null; nat: string | null }>(
    `SELECT p.id, p.data->>'code' AS code, c.data->>'nationality' AS nat
     FROM procedures p
     LEFT JOIN candidates c ON c.id = p.data->>'candidateId'
     WHERE p.id = ANY($1::text[]) OR p.data->>'code' = ANY($1::text[])`,
    [missingTokens]
  );
  for (const row of procRes.rows) {
    if (row.nat) {
      hints.set(row.id, row.nat);
      if (row.code) hints.set(row.code, row.nat);
    }
  }

  const stillMissing = missingTokens.filter((t) => !hints.has(t));
  if (stillMissing.length === 0) return hints;

  const reqRes = await pool.query<{ id: string; code: string | null; nat: string | null }>(
    `SELECT id, data->>'code' AS code, data->'lineItems'->0->>'nationality' AS nat
     FROM requests
     WHERE id = ANY($1::text[]) OR data->>'code' = ANY($1::text[])`,
    [stillMissing]
  );
  for (const row of reqRes.rows) {
    if (row.nat) {
      hints.set(row.id, row.nat);
      if (row.code) hints.set(row.code, row.nat);
    }
  }

  return hints;
}

export interface PostgresAuthMeta {
  office: OfficeProfile | null;
  roles: RoleRecord[];
  permissions: PermissionCatalogItem[];
}

/**
 * Fetches ONLY office metadata, roles, and permissions for lightweight authenticated endpoints
 * (such as GET /api/notifications/poll) on a cold Serverless instance without loading full DatabaseState.
 */
export async function loadAuthMetaFromPostgres(
  pool: Pool = getPostgresPool()
): Promise<PostgresAuthMeta> {
  const [officeRes, rbacRes] = await Promise.all([
    pool.query<{ value: OfficeProfile }>(
      `SELECT value FROM wasit_kv_state WHERE key = 'office' LIMIT 1`
    ),
    pool.query<{ roles: RoleRecord[]; permissions: PermissionCatalogItem[] }>(
      `SELECT
         COALESCE((SELECT jsonb_agg(data ORDER BY updated_at ASC) FROM roles), '[]'::jsonb) AS roles,
         COALESCE((SELECT jsonb_agg(data ORDER BY updated_at ASC) FROM permissions), '[]'::jsonb) AS permissions`
    ),
  ]);

  return {
    office: officeRes.rows[0]?.value ?? null,
    roles: Array.isArray(rbacRes.rows[0]?.roles) ? rbacRes.rows[0].roles : [],
    permissions: Array.isArray(rbacRes.rows[0]?.permissions) ? rbacRes.rows[0].permissions : [],
  };
}

