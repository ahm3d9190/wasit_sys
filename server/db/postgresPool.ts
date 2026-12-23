import { Pool, type PoolConfig } from "pg";

let poolInstance: Pool | null = null;

/**
 * Returns true when DATABASE_URL is configured and non-empty.
 */
export function isPostgresConfigured(): boolean {
  return Boolean(process.env.DATABASE_URL && process.env.DATABASE_URL.trim().length > 0);
}

function buildPoolConfig(): PoolConfig {
  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) {
    throw new Error("DATABASE_URL is not configured.");
  }

  const requiresSsl =
    process.env.PGSSLMODE === "require" ||
    connectionString.includes("sslmode=require") ||
    process.env.NODE_ENV === "production";

  return {
    connectionString,
    max: Number(process.env.PG_POOL_MAX || 10),
    idleTimeoutMillis: Number(process.env.PG_IDLE_TIMEOUT_MS || 30_000),
    connectionTimeoutMillis: Number(process.env.PG_CONNECT_TIMEOUT_MS || 10_000),
    ...(requiresSsl ? { ssl: { rejectUnauthorized: false } } : {}),
  };
}

/**
 * Returns the singleton PostgreSQL connection pool.
 * Throws if DATABASE_URL is not configured.
 */
export function getPostgresPool(): Pool {
  if (!poolInstance) {
    poolInstance = new Pool(buildPoolConfig());
    poolInstance.on("error", (err) => {
      console.error("[WASIT PG POOL] Unexpected idle client error:", err.message);
    });
  }
  return poolInstance;
}

export function setPostgresPoolForTesting(pool: Pool | null): void {
  poolInstance = pool;
}

/**
 * Validates PostgreSQL connectivity without exposing connection strings or credentials.
 */
export async function testPostgresConnection(
  pool: Pool = getPostgresPool()
): Promise<{ ok: boolean; latencyMs: number; serverVersion?: string; error?: string }> {
  const startedAt = Date.now();
  try {
    const result = await pool.query<{ version: string }>("SELECT version() AS version");
    const latencyMs = Date.now() - startedAt;
    const rawVersion = result.rows[0]?.version || "";
    const shortVersion = rawVersion.split(",")[0]?.trim() || "PostgreSQL";
    return {
      ok: true,
      latencyMs,
      serverVersion: shortVersion,
    };
  } catch (err) {
    const latencyMs = Date.now() - startedAt;
    const message = err instanceof Error ? err.message : "Unknown PostgreSQL connection error";
    // Sanitize any accidental URL/credential fragments
    const sanitized = message.replace(/postgres(?:ql)?:\/\/[^\s]+/gi, "[REDACTED_CONNECTION_URI]");
    return {
      ok: false,
      latencyMs,
      error: sanitized,
    };
  }
}

/**
 * Gracefully closes the singleton PostgreSQL pool.
 */
export async function closePostgresPool(): Promise<void> {
  if (poolInstance) {
    const p = poolInstance;
    poolInstance = null;
    await p.end();
  }
}
