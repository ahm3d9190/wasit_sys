import type { Pool } from "pg";
import { getPostgresPool } from "./postgresPool.ts";

export interface MigrationRecord {
  version: number;
  name: string;
  appliedAt: string;
}

export interface MigrationRunResult {
  currentVersion: number;
  latestVersion: number;
  appliedCount: number;
  migrations: MigrationRecord[];
}

/**
 * Canonical list of all PostgreSQL collection tables in WASIT ERP.
 * Each table uses (id TEXT PRIMARY KEY, data JSONB NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()).
 */
export const POSTGRES_COLLECTION_TABLES = [
  // Core ERP & RBAC
  "permissions",
  "roles",
  "users",
  "sessions",
  "login_attempts",
  "activation_tokens",
  "password_reset_tokens",
  "staff_password_reset_requests",
  "customers",
  "candidates",
  "intake_tokens",
  "requests",
  "offers",
  "reservations",
  "interviews",
  "procedures",
  "quotes",
  "invoices",
  "payments",
  "expenses",
  "vouchers",
  "documents",
  "document_access_logs",
  "notifications",
  "outbox",
  "audit_logs",
  "support_tickets",
  "support_guide_articles",
  "closure_requests",
  "idempotency_records",
  "custom_reports",
  "reminders",
  "recycle_bin",
  "delegate_countries",
  "entity_activity_logs",
  "finance_audit_logs",
  "treasury_accounts",
  "journal_entries",
  "candidate_repayments",
  "payrolls",

  // AI & Assistant
  "ai_threads",
  "ai_messages",
  "ai_proposals",
  "ai_usage_records",
  "ai_custom_kb_entries",

  // WhatsApp & WhatsApp Ops Center
  "whatsapp_accounts",
  "whatsapp_chats",
  "whatsapp_messages",
  "whatsapp_conversation_meta",
  "whatsapp_internal_notes",
  "whatsapp_templates",
  "whatsapp_payment_promises",
  "whatsapp_followups",
  "whatsapp_bulk_campaigns",
  "whatsapp_automation_rules",
  "whatsapp_scheduled_messages",
  "whatsapp_shortcuts",

  // AI V3 & Phase 9
  "bot_engine_config",
  "bot_learned_skills",
  "bot_knowledge_sources",
  "bot_internal_activity_log",
  "bot_employee_tasks",
  "bot_learning_queue",
  "bot_learned_patterns",
  "bot_procedural_memory",
  "bot_failure_memory",
  "bot_supervisor_heartbeats",
  "bot_conversations",
  "bot_messages",
  "bot_action_logs",
  "bot_workflow_executions",
  "bot_worker_health",
  "bot_episodic_memory",
  "bot_learned_synonyms",
  "bot_experience_memory",

  // Event & Intelligence
  "event_journal",
  "event_dead_letters",
  "correlated_risks",
  "operational_incidents",
] as const;

export type PostgresCollectionTable = (typeof POSTGRES_COLLECTION_TABLES)[number];

interface MigrationDefinition {
  version: number;
  name: string;
  upSql: string[];
}

const MIGRATIONS: MigrationDefinition[] = [
  {
    version: 1,
    name: "001_initial_wasit_kv_and_collections",
    upSql: [
      `CREATE TABLE IF NOT EXISTS wasit_kv_state (
        key TEXT PRIMARY KEY,
        value JSONB NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      ...POSTGRES_COLLECTION_TABLES.map(
        (table) => `CREATE TABLE IF NOT EXISTS ${table} (
          id TEXT PRIMARY KEY,
          data JSONB NOT NULL,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )`
      ),
    ],
  },
  {
    version: 2,
    name: "002_wasit_sequences_and_revision",
    upSql: [
      `CREATE TABLE IF NOT EXISTS wasit_code_sequences (
        name TEXT PRIMARY KEY,
        last_val BIGINT NOT NULL DEFAULT 0,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `INSERT INTO wasit_kv_state (key, value, updated_at)
       VALUES ('__pg_revision', '1'::jsonb, NOW())
       ON CONFLICT (key) DO NOTHING`,
      `CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions ((data->>'userId'))`,
      `CREATE INDEX IF NOT EXISTS idx_sessions_token_hash ON sessions ((data->>'tokenHash'))`,
      `CREATE INDEX IF NOT EXISTS idx_recycle_bin_entity_type ON recycle_bin ((data->>'entityType'))`,
    ],
  },
];

export const LATEST_MIGRATION_VERSION = MIGRATIONS[MIGRATIONS.length - 1].version;

/**
 * Ensures schema_migrations exists and applies any pending additive migrations.
 */
export async function runMigrations(pool: Pool = getPostgresPool()): Promise<MigrationRunResult> {
  const client = await pool.connect();
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    const appliedRes = await client.query<{ version: number; name: string; applied_at: Date }>(
      "SELECT version, name, applied_at FROM schema_migrations ORDER BY version ASC"
    );
    const appliedVersions = new Set(appliedRes.rows.map((r) => r.version));

    let appliedCount = 0;
    for (const migration of MIGRATIONS) {
      if (appliedVersions.has(migration.version)) continue;

      await client.query("BEGIN");
      try {
        for (const stmt of migration.upSql) {
          await client.query(stmt);
        }
        await client.query(
          "INSERT INTO schema_migrations (version, name) VALUES ($1, $2) ON CONFLICT (version) DO NOTHING",
          [migration.version, migration.name]
        );
        await client.query("COMMIT");
        appliedCount += 1;
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      }
    }

    const finalRes = await client.query<{ version: number; name: string; applied_at: Date }>(
      "SELECT version, name, applied_at FROM schema_migrations ORDER BY version ASC"
    );
    const migrations: MigrationRecord[] = finalRes.rows.map((r) => ({
      version: r.version,
      name: r.name,
      appliedAt: r.applied_at.toISOString(),
    }));
    const currentVersion = migrations.length > 0 ? migrations[migrations.length - 1].version : 0;

    return {
      currentVersion,
      latestVersion: LATEST_MIGRATION_VERSION,
      appliedCount,
      migrations,
    };
  } finally {
    client.release();
  }
}

/**
 * Reads current migration status without mutating schema.
 */
export async function getMigrationStatus(
  pool: Pool = getPostgresPool()
): Promise<{ status: "UP_TO_DATE" | "PENDING"; currentVersion: number; latestVersion: number }> {
  try {
    const res = await pool.query<{ max_version: number | null }>(
      "SELECT MAX(version) AS max_version FROM schema_migrations"
    );
    const currentVersion = Number(res.rows[0]?.max_version || 0);
    return {
      status: currentVersion >= LATEST_MIGRATION_VERSION ? "UP_TO_DATE" : "PENDING",
      currentVersion,
      latestVersion: LATEST_MIGRATION_VERSION,
    };
  } catch {
    return {
      status: "PENDING",
      currentVersion: 0,
      latestVersion: LATEST_MIGRATION_VERSION,
    };
  }
}
