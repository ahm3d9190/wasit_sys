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
  "schema_migrations",
  ...COLLECTION_TABLE_MAP.map((m) => m.table),
]);

export function assertAllowedTable(tableName: string): string {
  if (!ALLOWED_TABLE_SET.has(tableName)) {
    throw new Error(`[WASIT PG] اسم الجدول غير مسموح به في القائمة البيضاء: ${tableName}`);
  }
  return tableName;
}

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

async function syncCollectionTable(
  client: PoolClient,
  table: PostgresCollectionTable,
  items: unknown[]
): Promise<void> {
  if (table === "sessions") {
    if (Array.isArray(items) && items.length > 0) {
      for (let i = 0; i < items.length; i += 1) {
        const item = items[i];
        const id = resolveRowId(item, i);
        await client.query(
          `INSERT INTO sessions (id, data, updated_at)
           VALUES ($1, $2::jsonb, NOW())
           ON CONFLICT (id) DO UPDATE SET
             data = CASE
               WHEN COALESCE((sessions.data->>'isRevoked')::boolean, false)
                 THEN jsonb_set(EXCLUDED.data, '{isRevoked}', 'true'::jsonb)
               ELSE EXCLUDED.data
             END,
             updated_at = NOW()`,
          [id, JSON.stringify(item)]
        );
      }
    }
    await client.query(
      `DELETE FROM sessions
       WHERE (data->>'absoluteExpiresAt') IS NOT NULL
         AND (data->>'absoluteExpiresAt')::timestamptz < NOW() - INTERVAL '7 days'`
    );
    return;
  }

  if (!Array.isArray(items) || items.length === 0) {
    await client.query(`DELETE FROM ${table}`);
    return;
  }

  const ids: string[] = [];
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    const id = resolveRowId(item, i);
    ids.push(id);
    await client.query(
      `INSERT INTO ${table} (id, data, updated_at)
       VALUES ($1, $2::jsonb, NOW())
       ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()`,
      [id, JSON.stringify(item)]
    );
  }

  await client.query(`DELETE FROM ${table} WHERE NOT (id = ANY($1::text[]))`, [ids]);
}

/**
 * Atomically persists the full DatabaseState to PostgreSQL.
 */
export async function saveDatabaseStateToPostgres(
  state: DatabaseState,
  pool: Pool = getPostgresPool()
): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const record = state as unknown as Record<string, unknown>;
    for (const key of KV_SCALAR_KEYS) {
      const val = record[key];
      if (val !== undefined) {
        await client.query(
          `INSERT INTO wasit_kv_state (key, value, updated_at)
           VALUES ($1, $2::jsonb, NOW())
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
          [key, JSON.stringify(val)]
        );
      }
    }

    // Also mirror botEngineConfig into its dedicated table for direct SQL observability
    if (state.botEngineConfig) {
      await syncCollectionTable(client, "bot_engine_config", [
        { id: "default", ...state.botEngineConfig },
      ]);
    }

    for (const mapping of COLLECTION_TABLE_MAP) {
      const arr = record[mapping.storeKey];
      await syncCollectionTable(client, mapping.table, Array.isArray(arr) ? arr : []);
    }

    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Loads DatabaseState from PostgreSQL. Returns null if the database is uninitialized (no office key).
 */
export async function loadDatabaseStateFromPostgres(
  pool: Pool = getPostgresPool()
): Promise<DatabaseState | null> {
  const client = await pool.connect();
  try {
    const kvRes = await client.query<{ key: string; value: unknown }>(
      "SELECT key, value FROM wasit_kv_state"
    );
    if (kvRes.rows.length === 0) {
      return null;
    }

    const loaded: Record<string, unknown> = {};
    for (const row of kvRes.rows) {
      loaded[row.key] = row.value;
    }

    if (!loaded.office) {
      return null;
    }

    for (const mapping of COLLECTION_TABLE_MAP) {
      const res = await client.query<{ data: unknown }>(
        `SELECT data FROM ${mapping.table} ORDER BY updated_at ASC`
      );
      loaded[mapping.storeKey] = res.rows.map((r) => r.data);
    }

    return loaded as unknown as DatabaseState;
  } finally {
    client.release();
  }
}

/**
 * Returns row counts for all PostgreSQL collection tables using Latin digits (0-9).
 */
export async function getPostgresCollectionCounts(
  pool: Pool = getPostgresPool()
): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  const client = await pool.connect();
  try {
    for (const table of POSTGRES_COLLECTION_TABLES) {
      const res = await client.query<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM ${table}`);
      counts[table] = Number(res.rows[0]?.cnt || 0);
    }
    return counts;
  } finally {
    client.release();
  }
}

let saveQueue: Promise<void> = Promise.resolve();

/**
 * Enqueues a non-blocking PostgreSQL persistence write, preserving strict ordering.
 */
export function enqueuePostgresSave(state: DatabaseState): void {
  const snapshot = structuredClone(state);
  saveQueue = saveQueue
    .then(() => saveDatabaseStateToPostgres(snapshot))
    .catch((err) => {
      console.error("[WASIT PG] Failed to persist state to PostgreSQL:", err instanceof Error ? err.message : err);
    });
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
