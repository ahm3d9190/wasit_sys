import express from "express";
import { createApiRouter } from "./routes.ts";
import {
  applyServerSecurityHeaders,
  applyStrictCorsPolicy,
} from "./core/security/serverHardening.ts";
import { isPostgresConfigured } from "./db/postgresPool.ts";
import { initializeStorageBackend } from "./db/storageHealth.ts";
import { isProductionRuntime } from "./security.ts";

function resolveTrustProxySetting(): boolean | number | string {
  const raw = (process.env.TRUST_PROXY || "").trim();
  if (!raw) return 1; // default: exactly one trusted proxy hop (Vercel/Railway/Nginx)
  const lower = raw.toLowerCase();
  if (lower === "false" || lower === "off" || lower === "no") return false;
  if (lower === "true" || lower === "on" || lower === "yes") return true;
  const hops = Number(raw);
  if (Number.isInteger(hops) && hops >= 0) return hops;
  return raw; // e.g. "loopback" or a comma-separated proxy list
}

export function assertProductionSecurityConfig(): void {
  if (!isProductionRuntime()) return;
  // Never seed the demo dataset (known default passwords) on a production host.
  if (process.env.SEED_DEMO_DATA !== "true") {
    process.env.FRESH_OFFICE_SETUP = "true";
  }
  if (process.env.ALLOW_INSECURE_BOOT === "true") {
    console.warn(
      "[SECURITY WARNING] ALLOW_INSECURE_BOOT=true — production secret validation is disabled. Do not use this in a real deployment."
    );
    return;
  }
  const secret = (process.env.SESSION_SECRET || "").trim();
  if (secret.length < 32) {
    throw new Error(
      "[SECURITY] Refusing to start in production without a strong SESSION_SECRET (>= 32 chars). " +
        "Set SESSION_SECRET in the environment before deploying."
    );
  }
  if (!isPostgresConfigured()) {
    throw new Error(
      "[SECURITY] Refusing to start in production without DATABASE_URL configured. " +
        "Set DATABASE_URL to your PostgreSQL connection string before deploying."
    );
  }
  if ((process.env.NODE_ENV || "").trim().toLowerCase() !== "production") {
    console.warn(
      "[SECURITY WARNING] Production host detected but NODE_ENV is not 'production'. Set NODE_ENV=production for full hardening."
    );
  }
}

let cachedAppPromise: Promise<express.Express> | null = null;

/**
 * Builds and initializes the Express API application once per process/cold start.
 * Safe for both standalone Node servers (`server.ts`) and Vercel Serverless (`api/index.ts`).
 */
export async function getInitializedApp(): Promise<express.Express> {
  if (cachedAppPromise) return cachedAppPromise;

  cachedAppPromise = (async () => {
    assertProductionSecurityConfig();

    const storageInit = await initializeStorageBackend();
    console.log(
      `[ESNAD 2] Storage backend initialized -> ${storageInit.activeBackend} (migration v${storageInit.migrationVersion})`
    );

    const app = express();
    app.set("trust proxy", resolveTrustProxySetting());
    app.disable("x-powered-by");
    app.use(applyServerSecurityHeaders);
    app.use(applyStrictCorsPolicy);
    app.use(express.json({ limit: process.env.MAX_JSON_BODY_SIZE || "20mb" }));
    app.use(express.urlencoded({ extended: true, limit: "2mb" }));

    app.use("/api", createApiRouter());

    return app;
  })();

  try {
    return await cachedAppPromise;
  } catch (err) {
    cachedAppPromise = null;
    throw err;
  }
}

