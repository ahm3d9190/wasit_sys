import { getStore, hydrateStoreState, getWalSizeBytesForHealth } from "../store.ts";
import { getMigrationStatus, LATEST_MIGRATION_VERSION, runMigrations } from "./migrations.ts";
import {
  COLLECTION_TABLE_MAP,
  flushPostgresSave,
  getPostgresCollectionCounts,
  loadDatabaseStateFromPostgres,
  saveDatabaseStateToPostgres,
} from "./postgresPersistence.ts";
import { isPostgresConfigured, testPostgresConnection, getPostgresPool } from "./postgresPool.ts";

let lastSuccessfulHealthCheckAt: string | null = null;

export type StorageBackendType = "POSTGRESQL" | "LOCAL_JSON_WAL";

export interface StorageBackendInitResult {
  activeBackend: StorageBackendType;
  migrationVersion: number;
  appliedMigrations: number;
}

export interface StorageHealthReport {
  activeBackend: StorageBackendType;
  connectionStatus: "CONNECTED" | "DISCONNECTED" | "LOCAL_ONLY";
  migrationStatus: {
    status: "UP_TO_DATE" | "PENDING" | "NOT_APPLICABLE";
    currentVersion: number;
    latestVersion: number;
  };
  migrationVersion: number;
  existingTableCount: number;
  registeredCollectionCount: number;
  persistedCollectionCount: number;
  missingCollectionCount: number;
  collectionCounts: Record<string, number>;
  walSizeBytes: number | null;
  lastSuccessfulHealthCheckAt: string | null;
  diagnostics: {
    singleTenantOffice: string;
    walProtected: boolean;
    parameterizedQueriesOnly: boolean;
  };
  timestamp: string;
}

/**
 * Validates and initializes the active storage backend at server startup.
 * When DATABASE_URL is configured, PostgreSQL is authoritative and any connection
 * or migration failure throws immediately (never silently falls back to local JSON).
 */
export async function initializeStorageBackend(): Promise<StorageBackendInitResult> {
  if (!isPostgresConfigured()) {
    getStore();
    return {
      activeBackend: "LOCAL_JSON_WAL",
      migrationVersion: 0,
      appliedMigrations: 0,
    };
  }

  const conn = await testPostgresConnection();
  if (!conn.ok) {
    throw new Error(
      `[WASIT STORAGE] PostgreSQL connection failed during startup: ${conn.error || "Unknown error"}`
    );
  }

  const migrationResult = await runMigrations();
  const existingState = await loadDatabaseStateFromPostgres();

  if (existingState) {
    hydrateStoreState(existingState);
  } else {
    const seeded = getStore();
    await flushPostgresSave();
    await saveDatabaseStateToPostgres(seeded);
  }

  return {
    activeBackend: "POSTGRESQL",
    migrationVersion: migrationResult.currentVersion,
    appliedMigrations: migrationResult.appliedCount,
  };
}

/**
 * Returns a sanitized storage health report with Latin digits (0-9) and
 * zero secrets, connection strings, or filesystem paths.
 */
export async function getStorageHealthReport(): Promise<StorageHealthReport> {
  const timestamp = new Date().toISOString();
  const registeredCollectionCount = COLLECTION_TABLE_MAP.length;

  if (!isPostgresConfigured()) {
    const store = getStore() as unknown as Record<string, unknown>;
    const collectionCounts: Record<string, number> = {};
    let persistedCollectionCount = 0;
    for (const mapping of COLLECTION_TABLE_MAP) {
      const val = store[mapping.storeKey];
      const count = Array.isArray(val) ? val.length : 0;
      collectionCounts[mapping.table] = count;
      if (Array.isArray(val)) {
        persistedCollectionCount += 1;
      }
    }
    lastSuccessfulHealthCheckAt = timestamp;

    return {
      activeBackend: "LOCAL_JSON_WAL",
      connectionStatus: "LOCAL_ONLY",
      migrationStatus: {
        status: "NOT_APPLICABLE",
        currentVersion: 0,
        latestVersion: LATEST_MIGRATION_VERSION,
      },
      migrationVersion: 0,
      existingTableCount: 0,
      registeredCollectionCount,
      persistedCollectionCount,
      missingCollectionCount: Math.max(0, registeredCollectionCount - persistedCollectionCount),
      collectionCounts,
      walSizeBytes: getWalSizeBytesForHealth(),
      lastSuccessfulHealthCheckAt,
      diagnostics: {
        singleTenantOffice: "وسيط التعاون للاستقدام",
        walProtected: true,
        parameterizedQueriesOnly: true,
      },
      timestamp,
    };
  }

  const conn = await testPostgresConnection();
  if (!conn.ok) {
    return {
      activeBackend: "POSTGRESQL",
      connectionStatus: "DISCONNECTED",
      migrationStatus: {
        status: "PENDING",
        currentVersion: 0,
        latestVersion: LATEST_MIGRATION_VERSION,
      },
      migrationVersion: 0,
      existingTableCount: 0,
      registeredCollectionCount,
      persistedCollectionCount: 0,
      missingCollectionCount: registeredCollectionCount,
      collectionCounts: {},
      walSizeBytes: null,
      lastSuccessfulHealthCheckAt,
      diagnostics: {
        singleTenantOffice: "وسيط التعاون للاستقدام",
        walProtected: false,
        parameterizedQueriesOnly: true,
      },
      timestamp,
    };
  }

  const [migrationStatus, collectionCounts, tableCountRes] = await Promise.all([
    getMigrationStatus(),
    getPostgresCollectionCounts(),
    getPostgresPool().query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM information_schema.tables WHERE table_schema = current_schema() AND table_type = 'BASE TABLE'`
    ),
  ]);

  const existingTableCount = Number(tableCountRes.rows[0]?.cnt || 0);
  const persistedCollectionCount = Object.keys(collectionCounts).length;
  const missingCollectionCount = Math.max(0, registeredCollectionCount - persistedCollectionCount);
  lastSuccessfulHealthCheckAt = timestamp;

  return {
    activeBackend: "POSTGRESQL",
    connectionStatus: "CONNECTED",
    migrationStatus,
    migrationVersion: migrationStatus.currentVersion,
    existingTableCount,
    registeredCollectionCount,
    persistedCollectionCount,
    missingCollectionCount,
    collectionCounts,
    walSizeBytes: null,
    lastSuccessfulHealthCheckAt,
    diagnostics: {
      singleTenantOffice: "وسيط التعاون للاستقدام",
      walProtected: false,
      parameterizedQueriesOnly: true,
    },
    timestamp,
  };
}
