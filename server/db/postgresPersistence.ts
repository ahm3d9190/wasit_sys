import type { Pool, PoolClient } from "pg";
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

  // Event & Intelligence
  { storeKey: "eventJournal", table: "event_journal" },
  { storeKey: "eventDeadLetters", table: "event_dead_letters" },
  { storeKey: "correlatedRisks", table: "correlated_risks" },
  { storeKey: "operationalIncidents", table: "operational_incidents" },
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
] as const;

let lastSyncedRevision = 0;
const lastSyncedSerialized = new Map<string, string>();

export function getLastSyncedPostgresRevision(): number {
  return lastSyncedRevision;
}

export function resetPostgresSyncTracking(): void {
  lastSyncedRevision = 0;
  lastSyncedSerialized.clear();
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
}

/**
 * Atomically persists DatabaseState (or only modified slices when changedOnly=true) to PostgreSQL.
 */
export async function saveDatabaseStateToPostgres(
  state: DatabaseState,
  pool: Pool = getPostgresPool(),
  options: SavePostgresOptions = {}
): Promise<void> {
  const canDiff = Boolean(options.changedOnly && lastSyncedSerialized.size > 0);
  const record = state as unknown as Record<string, unknown>;

  const pendingKvWrites: Array<{ key: string; serialized: string }> = [];
  for (const key of KV_SCALAR_KEYS) {
    const val = record[key];
    if (val === undefined) continue;
    const serialized = JSON.stringify(val);
    if (!canDiff || lastSyncedSerialized.get(`kv:${key}`) !== serialized) {
      pendingKvWrites.push({ key, serialized });
    }
  }

  const pendingCollections: Array<{ mapping: CollectionMapping; items: unknown[]; serialized: string }> = [];
  for (const mapping of COLLECTION_TABLE_MAP) {
    const arr = Array.isArray(record[mapping.storeKey]) ? (record[mapping.storeKey] as unknown[]) : [];
    const serialized = JSON.stringify(arr);
    if (!canDiff || lastSyncedSerialized.get(`col:${mapping.storeKey}`) !== serialized) {
      pendingCollections.push({ mapping, items: arr, serialized });
    }
  }

  const botConfigChanged =
    Boolean(state.botEngineConfig) &&
    (!canDiff ||
      pendingKvWrites.some((item) => item.key === "botEngineConfig"));

  if (canDiff && pendingKvWrites.length === 0 && pendingCollections.length === 0 && !botConfigChanged) {
    return;
  }

  const client = await pool.connect();
  let newRevision = lastSyncedRevision + 1;
  try {
    await client.query("BEGIN");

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
    for (const col of pendingCollections) {
      lastSyncedSerialized.set(`col:${col.mapping.storeKey}`, col.serialized);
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
 * Loads DatabaseState from PostgreSQL in a single UNION ALL round trip.
 * Returns null if the database is uninitialized (no office key).
 */
export async function loadDatabaseStateFromPostgres(
  pool: Pool = getPostgresPool()
): Promise<DatabaseState | null> {
  const client = await pool.connect();
  try {
    const unionParts = [
      `SELECT 'kv'::text AS kind, key AS k, value AS v FROM wasit_kv_state`,
      ...COLLECTION_TABLE_MAP.map(
        (m) =>
          `SELECT 'col'::text AS kind, '${m.storeKey}'::text AS k, COALESCE(jsonb_agg(data ORDER BY updated_at ASC), '[]'::jsonb) AS v FROM ${assertAllowedTable(m.table)}`
      ),
    ];

    const res = await client.query<{ kind: "kv" | "col"; k: string; v: unknown }>(
      unionParts.join("\nUNION ALL\n")
    );

    if (res.rows.length === 0) {
      return null;
    }

    const loaded: Record<string, unknown> = {};
    let loadedRev = 1;

    for (const row of res.rows) {
      if (row.kind === "kv") {
        if (row.k === "__pg_revision") {
          const parsed = Number(row.v || 1);
          if (Number.isFinite(parsed) && parsed > 0) loadedRev = parsed;
          continue;
        }
        loaded[row.k] = row.v;
      } else {
        loaded[row.k] = Array.isArray(row.v) ? row.v : [];
      }
    }

    if (!loaded.office) {
      return null;
    }

    reconcileCodeCountersFromState(loaded);

    lastSyncedRevision = loadedRev;
    lastSyncedSerialized.clear();
    for (const key of KV_SCALAR_KEYS) {
      if (loaded[key] !== undefined) {
        lastSyncedSerialized.set(`kv:${key}`, JSON.stringify(loaded[key]));
      }
    }
    for (const mapping of COLLECTION_TABLE_MAP) {
      const arr = Array.isArray(loaded[mapping.storeKey]) ? loaded[mapping.storeKey] : [];
      lastSyncedSerialized.set(`col:${mapping.storeKey}`, JSON.stringify(arr));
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
