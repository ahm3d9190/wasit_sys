import crypto from "crypto";
import fs from "fs";
import path from "path";
import { pathToFileURL } from "url";
import { Pool } from "pg";
import dotenv from "dotenv";
import { ROLE_DEFAULT_PERMISSIONS } from "../src/shared/permissionCatalog.ts";
import {
  CANONICAL_ROLE_NAMES,
  type CanonicalRoleName,
  type RoleRecord,
  type WhatsAppShortcut,
  type WhatsAppTemplate,
} from "../src/shared/types.ts";
import {
  hashPasswordSync,
  validatePasswordStrength,
} from "../server/security.ts";
import {
  type DatabaseState,
  type InternalUser,
} from "../server/store.ts";

dotenv.config({ quiet: true });

// ---------------------------------------------------------------------------
// Types & Constants
// ---------------------------------------------------------------------------

export type ResetMode = "dry-run" | "confirm-clean-production";

export interface ParsedCliOptions {
  mode: ResetMode;
  includePostgres: boolean;
}

export type RecordClassificationKind = "TEST_VERIFIED" | "AMBIGUOUS" | "LEGITIMATE";

export interface RecordClassification {
  classification: RecordClassificationKind;
  reason: string;
  matchedEvidence?: string;
}

export interface AmbiguousRecordReport {
  collection: string;
  id: string;
  reason: string;
  matchedEvidence?: string;
}

export interface CollectionBreakdown {
  collection: string;
  total: number;
  testVerified: number;
  ambiguous: number;
  preserved: number;
}

export interface WalFileStat {
  fileName: string;
  filePath: string;
  bytes: number;
  entries: number;
}

export interface WalInspectionReport {
  totalBytes: number;
  totalEntries: number;
  files: WalFileStat[];
  checkpointPresent: boolean;
  checkpointBytes: number;
}

export interface DryRunAnalysis {
  storageDir: string;
  stateFilePath: string;
  totalRecords: number;
  testVerifiedCount: number;
  preservedCount: number;
  ambiguousCount: number;
  ambiguousRecords: AmbiguousRecordReport[];
  collections: CollectionBreakdown[];
  wal: WalInspectionReport;
  ownerStatus: {
    hasLegitimateOwner: boolean;
    ownerId: string | null;
    action: "PRESERVE_EXISTING" | "BOOTSTRAP_FROM_ENV";
  };
}

export interface BackupFileEntry {
  name: string;
  originalPath: string;
  backupPath: string;
  sizeBytes: number;
  sha256: string;
}

export interface BackupManifest {
  createdAt: string;
  backupDir: string;
  files: BackupFileEntry[];
  verified: boolean;
}

export interface PgBackupManifest {
  createdAt: string;
  backupDir: string;
  snapshotFile: string;
  sizeBytes: number;
  sha256: string;
  tables: Record<string, number>;
  verified: boolean;
}

export const BASELINE_FINANCE_TAGS = [
  "أتعاب استقدام",
  "رسوم تأشيرة",
  "تذكرة طيران",
  "فحص طبي",
  "رسوم مساند",
] as const;

const PROTECTED_PG_TABLES = new Set([
  "schema_migrations",
  "pg_stat_statements",
  "spatial_ref_sys",
]);

const TEST_ID_PREFIX_RE = /^(test|e2e|qa|verify|phase\d+[-_]test|fixture|seed[-_]test)[-_]/i;
const TEST_EMAIL_DOMAIN_RE = /@(example\.(com|org|net)|test\.local|wasit\.test|invalid\.test)$/i;
const TEST_PROVENANCE_VALUES = new Set([
  "test",
  "e2e",
  "playwright",
  "qa",
  "verify_script",
  "test-runner",
  "qa-bot",
  "vitest",
  "jest",
]);
const AMBIGUOUS_WORD_RE = /\b(test|demo|sample|dummy|fake|mock)\b|(تجريبي|تجربة|اختبار)/i;

const STORE_ARRAY_COLLECTIONS: ReadonlyArray<keyof DatabaseState> = [
  "users",
  "sessions",
  "loginAttempts",
  "activationTokens",
  "passwordResetTokens",
  "staffPasswordResetRequests",
  "customers",
  "candidates",
  "intakeTokens",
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
  "documentAccessLogs",
  "notifications",
  "outbox",
  "auditLogs",
  "supportTickets",
  "supportGuideArticles",
  "closureRequests",
  "idempotencyRecords",
  "customReports",
  "reminders",
  "recycleBin",
  "delegateCountries",
  "aiThreads",
  "aiMessages",
  "aiProposals",
  "aiUsageRecords",
  "aiCustomKbEntries",
  "whatsappAccounts",
  "whatsappChats",
  "whatsappMessages",
  "whatsappConversationMeta",
  "whatsappInternalNotes",
  "whatsappTemplates",
  "whatsappPaymentPromises",
  "whatsappFollowupTasks",
  "whatsappBulkCampaigns",
  "whatsappAutomationRules",
  "whatsappScheduledMessages",
  "whatsappShortcuts",
  "entityActivityLogs",
  "financeAuditLogs",
  "treasuryAccounts",
  "journalEntries",
  "candidateRepayments",
  "payrolls",
  "botLearnedPatterns",
  "botWorkflowExecutions",
  "botWorkerHealth",
  "botEpisodicMemory",
  "botLearnedSynonyms",
  "botLearnedSkills",
  "botKnowledgeSources",
  "botInternalActivityLog",
  "botEmployeeTasks",
  "botLearningQueue",
  "eventJournal",
  "eventDeadLetters",
  "correlatedRisks",
  "operationalIncidents",
];

// ---------------------------------------------------------------------------
// 1. CLI & Environment Validation
// ---------------------------------------------------------------------------

export function parseCliArgs(argv: string[]): ParsedCliOptions {
  const allowed = new Set([
    "--dry-run",
    "--confirm-clean-production",
    "--include-postgres",
  ]);

  let hasDryRun = false;
  let hasConfirm = false;
  let includePostgres = false;

  for (const arg of argv) {
    if (!allowed.has(arg)) {
      throw new Error(`Unknown or unsupported CLI flag: ${arg}`);
    }
    if (arg === "--dry-run") hasDryRun = true;
    if (arg === "--confirm-clean-production") hasConfirm = true;
    if (arg === "--include-postgres") includePostgres = true;
  }

  if (hasDryRun && hasConfirm) {
    throw new Error(
      "Conflicting CLI flags: --dry-run and --confirm-clean-production cannot be used together."
    );
  }
  if (!hasDryRun && !hasConfirm) {
    throw new Error(
      "Missing mode flag: specify either --dry-run or --confirm-clean-production."
    );
  }

  return {
    mode: hasDryRun ? "dry-run" : "confirm-clean-production",
    includePostgres,
  };
}

export function validatePostgresUrl(databaseUrl: string | undefined): URL {
  const raw = (databaseUrl || "").trim();
  if (!raw) {
    throw new Error("DATABASE_URL is required when --include-postgres is specified.");
  }
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error("DATABASE_URL is not a valid URL.");
  }
  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    throw new Error(`Invalid DATABASE_URL protocol: ${parsed.protocol}`);
  }
  if (!parsed.hostname || !parsed.pathname || parsed.pathname === "/") {
    throw new Error("Invalid DATABASE_URL: hostname and database name are required.");
  }
  const dbName = parsed.pathname.replace(/^\/+/, "");
  if (!dbName || /^(template0|template1|postgres)$/i.test(dbName)) {
    throw new Error(`Unsafe or invalid production database target: ${dbName || "(empty)"}`);
  }
  return parsed;
}

export function validateEnvironmentForReset(
  options: ParsedCliOptions,
  env: NodeJS.ProcessEnv = process.env,
  hasLegitimateOwner = true
): void {
  if (options.includePostgres) {
    validatePostgresUrl(env.DATABASE_URL);
    if (
      options.mode === "confirm-clean-production" &&
      env.WASIT_ALLOW_PG_CLEAN !== "true"
    ) {
      throw new Error(
        "PostgreSQL cleanup requires explicit authorization: set WASIT_ALLOW_PG_CLEAN=true."
      );
    }
  }

  if (options.mode === "confirm-clean-production" && !hasLegitimateOwner) {
    const ownerEmail = (env.WASIT_OWNER_EMAIL || "").trim();
    const ownerPassword = env.WASIT_OWNER_PASSWORD || "";
    if (!ownerEmail || !ownerPassword) {
      throw new Error(
        "No legitimate OWNER found. Bootstrap requires WASIT_OWNER_EMAIL and WASIT_OWNER_PASSWORD."
      );
    }
    const strength = validatePasswordStrength(ownerPassword);
    if (!strength.isValid) {
      throw new Error(
        `WASIT_OWNER_PASSWORD does not meet password policy: ${strength.errors.join("; ")}`
      );
    }
  }
}

// ---------------------------------------------------------------------------
// 2. Conservative Test-Data Classification
// ---------------------------------------------------------------------------

function extractRecordId(record: Record<string, unknown>, fallbackIndex?: number): string {
  if (typeof record.id === "string" && record.id.trim()) return record.id.trim();
  if (typeof record.code === "string" && record.code.trim()) return record.code.trim();
  if (typeof record.command === "string" && record.command.trim()) return record.command.trim();
  return fallbackIndex !== undefined ? `idx_${fallbackIndex}` : "unknown";
}

export function findLegitimateOwner(store: DatabaseState): InternalUser | null {
  const ownerId = store.office?.ownerId;
  if (!ownerId) return null;
  const user = (store.users || []).find(
    (u) =>
      u.id === ownerId &&
      !u.deletedAt &&
      u.status === "ACTIVE" &&
      Boolean(u.passwordHash)
  );
  if (!user) return null;
  const cls = classifyRecord("users", user, { ownerId });
  if (cls.classification === "TEST_VERIFIED") return null;
  return user;
}

export function classifyRecord(
  collectionName: string,
  record: unknown,
  context?: { ownerId?: string | null }
): RecordClassification {
  if (!record || typeof record !== "object") {
    return { classification: "LEGITIMATE", reason: "Non-object record preserved" };
  }

  const obj = record as Record<string, unknown>;
  const id = extractRecordId(obj);
  const meta =
    obj.metadata && typeof obj.metadata === "object"
      ? (obj.metadata as Record<string, unknown>)
      : null;

  // Positive test evidence #1: explicit test boolean flags
  const explicitBoolFlags = [
    "isTest",
    "isDemo",
    "isSeed",
    "testData",
    "__isTest",
    "synthetic",
  ] as const;
  for (const flag of explicitBoolFlags) {
    if (obj[flag] === true) {
      return {
        classification: "TEST_VERIFIED",
        reason: `Explicit boolean test flag: ${flag}=true`,
        matchedEvidence: flag,
      };
    }
    if (meta && meta[flag] === true) {
      return {
        classification: "TEST_VERIFIED",
        reason: `Explicit metadata test flag: metadata.${flag}=true`,
        matchedEvidence: `metadata.${flag}`,
      };
    }
  }

  // Positive test evidence #2: explicit testRunId or test provenance
  if (typeof obj.testRunId === "string" && obj.testRunId.trim()) {
    return {
      classification: "TEST_VERIFIED",
      reason: "Explicit testRunId provenance",
      matchedEvidence: obj.testRunId.trim(),
    };
  }
  if (meta && typeof meta.testRunId === "string" && meta.testRunId.trim()) {
    return {
      classification: "TEST_VERIFIED",
      reason: "Explicit metadata.testRunId provenance",
      matchedEvidence: meta.testRunId.trim(),
    };
  }

  for (const provKey of ["source", "provenance", "createdBy"] as const) {
    const val = obj[provKey];
    if (typeof val === "string" && TEST_PROVENANCE_VALUES.has(val.trim().toLowerCase())) {
      return {
        classification: "TEST_VERIFIED",
        reason: `Explicit test provenance in ${provKey}`,
        matchedEvidence: `${provKey}=${val.trim()}`,
      };
    }
  }

  // Positive test evidence #3: verified automated test ID prefix
  if (TEST_ID_PREFIX_RE.test(id)) {
    return {
      classification: "TEST_VERIFIED",
      reason: "Known automated test ID prefix",
      matchedEvidence: id,
    };
  }

  // Positive test evidence #4: RFC 2606 / synthetic test email domains
  if (typeof obj.email === "string" && TEST_EMAIL_DOMAIN_RE.test(obj.email.trim())) {
    return {
      classification: "TEST_VERIFIED",
      reason: "Verified synthetic test email domain",
      matchedEvidence: obj.email.trim(),
    };
  }

  // Never mark active legitimate owner as ambiguous/purged
  if (collectionName === "users" && context?.ownerId && id === context.ownerId) {
    return { classification: "LEGITIMATE", reason: "Active legitimate OWNER preserved" };
  }

  // Conservative ambiguity check: suspicious words WITHOUT positive provenance -> PRESERVE & REPORT
  const stringFieldsToScan = [
    "fullName",
    "name",
    "nameAr",
    "nameEn",
    "title",
    "email",
    "notes",
    "description",
    "subject",
    "body",
    "command",
  ];
  for (const field of stringFieldsToScan) {
    const value = obj[field];
    if (typeof value === "string" && AMBIGUOUS_WORD_RE.test(value)) {
      return {
        classification: "AMBIGUOUS",
        reason: `Contains test-like keyword in '${field}' without positive test provenance; preserved for manual review`,
        matchedEvidence: field,
      };
    }
  }

  return { classification: "LEGITIMATE", reason: "No test indicators found" };
}

// ---------------------------------------------------------------------------
// 3. Read-Only Storage & WAL Inspection
// ---------------------------------------------------------------------------

export function resolveStorageDir(env: NodeJS.ProcessEnv = process.env): string {
  return env.STORAGE_DIR
    ? path.resolve(env.STORAGE_DIR)
    : path.resolve(process.cwd(), "storage");
}

export function inspectWalFiles(storageDir: string): WalInspectionReport {
  if (!fs.existsSync(storageDir)) {
    return {
      totalBytes: 0,
      totalEntries: 0,
      files: [],
      checkpointPresent: false,
      checkpointBytes: 0,
    };
  }

  const entries = fs.readdirSync(storageDir, { withFileTypes: true });
  const walFiles: WalFileStat[] = [];
  let totalBytes = 0;
  let totalEntries = 0;
  let checkpointPresent = false;
  let checkpointBytes = 0;

  for (const entry of entries) {
    if (!entry.isFile()) continue;
    if (entry.name === "event_wal_checkpoint.json") {
      const fullPath = path.join(storageDir, entry.name);
      const stat = fs.statSync(fullPath);
      checkpointPresent = true;
      checkpointBytes = stat.size;
      continue;
    }
    if (
      entry.name === "event_journal.jsonl" ||
      /^event_journal_archive_.*\.jsonl$/.test(entry.name)
    ) {
      const fullPath = path.join(storageDir, entry.name);
      const stat = fs.statSync(fullPath);
      const raw = fs.readFileSync(fullPath, "utf8");
      const lines = raw
        .split(/\r?\n/)
        .filter((line) => line.trim().length > 0).length;
      walFiles.push({
        fileName: entry.name,
        filePath: fullPath,
        bytes: stat.size,
        entries: lines,
      });
      totalBytes += stat.size;
      totalEntries += lines;
    }
  }

  return {
    totalBytes,
    totalEntries,
    files: walFiles,
    checkpointPresent,
    checkpointBytes,
  };
}

export function readStoreReadOnly(stateFilePath: string): DatabaseState | null {
  if (!fs.existsSync(stateFilePath)) return null;
  const raw = fs.readFileSync(stateFilePath, "utf8");
  return JSON.parse(raw) as DatabaseState;
}

export function analyzeStoreForReset(
  store: DatabaseState,
  storageDir: string
): DryRunAnalysis {
  const stateFilePath = path.join(storageDir, "esnad2_state.json");
  const legitimateOwner = findLegitimateOwner(store);
  const ownerId = legitimateOwner?.id ?? null;

  let totalRecords = 0;
  let testVerifiedCount = 0;
  let preservedCount = 0;
  let ambiguousCount = 0;
  const ambiguousRecords: AmbiguousRecordReport[] = [];
  const collections: CollectionBreakdown[] = [];

  for (const key of STORE_ARRAY_COLLECTIONS) {
    const arr = store[key];
    if (!Array.isArray(arr) || arr.length === 0) continue;

    let colTest = 0;
    let colAmbig = 0;
    let colPreserved = 0;

    for (let i = 0; i < arr.length; i += 1) {
      const item = arr[i];
      totalRecords += 1;
      const cls = classifyRecord(String(key), item, { ownerId });
      if (cls.classification === "TEST_VERIFIED") {
        colTest += 1;
        testVerifiedCount += 1;
      } else if (cls.classification === "AMBIGUOUS") {
        colAmbig += 1;
        ambiguousCount += 1;
        colPreserved += 1;
        preservedCount += 1;
        ambiguousRecords.push({
          collection: String(key),
          id: extractRecordId((item as unknown as Record<string, unknown>) || {}, i),
          reason: cls.reason,
          matchedEvidence: cls.matchedEvidence,
        });
      } else {
        colPreserved += 1;
        preservedCount += 1;
      }
    }

    collections.push({
      collection: String(key),
      total: arr.length,
      testVerified: colTest,
      ambiguous: colAmbig,
      preserved: colPreserved,
    });
  }

  return {
    storageDir,
    stateFilePath,
    totalRecords,
    testVerifiedCount,
    preservedCount,
    ambiguousCount,
    ambiguousRecords,
    collections,
    wal: inspectWalFiles(storageDir),
    ownerStatus: {
      hasLegitimateOwner: Boolean(legitimateOwner),
      ownerId,
      action: legitimateOwner ? "PRESERVE_EXISTING" : "BOOTSTRAP_FROM_ENV",
    },
  };
}

// ---------------------------------------------------------------------------
// 4. Backup & Integrity Verification
// ---------------------------------------------------------------------------

export function computeFileSha256(filePath: string): { sha256: string; sizeBytes: number } {
  const buf = fs.readFileSync(filePath);
  const sha256 = crypto.createHash("sha256").update(buf).digest("hex");
  return { sha256, sizeBytes: buf.byteLength };
}

export function formatBackupTimestamp(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-` +
    `${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
  );
}

export function createAndVerifyBackup(
  storageDir: string,
  backupDir: string
): BackupManifest {
  fs.mkdirSync(backupDir, { recursive: true });

  const candidateNames = new Set<string>(["esnad2_state.json", "event_journal.jsonl", "event_wal_checkpoint.json"]);
  if (fs.existsSync(storageDir)) {
    for (const entry of fs.readdirSync(storageDir, { withFileTypes: true })) {
      if (entry.isFile() && /^event_journal_archive_.*\.jsonl$/.test(entry.name)) {
        candidateNames.add(entry.name);
      }
    }
  }

  const files: BackupFileEntry[] = [];
  for (const name of candidateNames) {
    const srcPath = path.join(storageDir, name);
    if (!fs.existsSync(srcPath)) continue;
    const dstPath = path.join(backupDir, name);
    const srcMeta = computeFileSha256(srcPath);
    fs.copyFileSync(srcPath, dstPath);

    // Immediate integrity verification against source & destination
    const dstMeta = computeFileSha256(dstPath);
    if (dstMeta.sizeBytes !== srcMeta.sizeBytes || dstMeta.sha256 !== srcMeta.sha256) {
      throw new Error(
        `Backup integrity verification failed for ${name}: checksum or size mismatch.`
      );
    }

    files.push({
      name,
      originalPath: srcPath,
      backupPath: dstPath,
      sizeBytes: dstMeta.sizeBytes,
      sha256: dstMeta.sha256,
    });
  }

  const manifest: BackupManifest = {
    createdAt: new Date().toISOString(),
    backupDir,
    files,
    verified: true,
  };

  const manifestPath = path.join(backupDir, "manifest.json");
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), "utf8");

  // Re-read manifest and verify every entry on disk
  const reloaded = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as BackupManifest;
  for (const item of reloaded.files) {
    if (!fs.existsSync(item.backupPath)) {
      throw new Error(`Backup verification failed: missing ${item.backupPath}`);
    }
    const check = computeFileSha256(item.backupPath);
    if (check.sha256 !== item.sha256 || check.sizeBytes !== item.sizeBytes) {
      throw new Error(`Backup manifest verification failed for ${item.name}`);
    }
  }

  return manifest;
}

// ---------------------------------------------------------------------------
// 5. PostgreSQL Inspection, Backup & Cleanup
// ---------------------------------------------------------------------------

function quotePgIdent(identifier: string): string {
  return `"${identifier.replace(/"/g, '""')}"`;
}

export async function listCleanablePostgresTables(pool: Pool): Promise<string[]> {
  const result = await pool.query<{ tablename: string }>(
    `SELECT tablename
     FROM pg_tables
     WHERE schemaname = 'public'
     ORDER BY tablename ASC`
  );
  return result.rows
    .map((r) => r.tablename)
    .filter((name) => !PROTECTED_PG_TABLES.has(name) && !name.startsWith("pg_"));
}

export async function inspectPostgresTableCounts(
  databaseUrl: string
): Promise<Record<string, number>> {
  const pool = new Pool({ connectionString: databaseUrl, max: 2 });
  try {
    const tables = await listCleanablePostgresTables(pool);
    const counts: Record<string, number> = {};
    for (const table of tables) {
      const res = await pool.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM ${quotePgIdent("public")}.${quotePgIdent(table)}`
      );
      counts[table] = Number(res.rows[0]?.cnt ?? 0);
    }
    return counts;
  } finally {
    await pool.end();
  }
}

export async function createAndVerifyPostgresBackup(
  databaseUrl: string,
  pgBackupDir: string
): Promise<PgBackupManifest> {
  fs.mkdirSync(pgBackupDir, { recursive: true });
  const pool = new Pool({ connectionString: databaseUrl, max: 2 });
  try {
    const tables = await listCleanablePostgresTables(pool);
    const snapshot: Record<string, unknown[]> = {};
    const tableCounts: Record<string, number> = {};

    for (const table of tables) {
      const res = await pool.query(
        `SELECT * FROM ${quotePgIdent("public")}.${quotePgIdent(table)}`
      );
      snapshot[table] = res.rows;
      tableCounts[table] = res.rows.length;
    }

    const snapshotFile = path.join(pgBackupDir, "pg_snapshot.json");
    fs.writeFileSync(
      snapshotFile,
      JSON.stringify(
        {
          exportedAt: new Date().toISOString(),
          tables: snapshot,
        },
        null,
        2
      ),
      "utf8"
    );

    const { sha256, sizeBytes } = computeFileSha256(snapshotFile);
    if (sizeBytes === 0) {
      throw new Error("PostgreSQL backup verification failed: snapshot file is empty.");
    }

    const manifest: PgBackupManifest = {
      createdAt: new Date().toISOString(),
      backupDir: pgBackupDir,
      snapshotFile,
      sizeBytes,
      sha256,
      tables: tableCounts,
      verified: true,
    };

    const manifestPath = path.join(pgBackupDir, "pg_manifest.json");
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), "utf8");

    // Re-verify artifact checksum
    const verifyCheck = computeFileSha256(snapshotFile);
    if (verifyCheck.sha256 !== manifest.sha256 || verifyCheck.sizeBytes !== manifest.sizeBytes) {
      throw new Error("PostgreSQL backup checksum verification failed.");
    }

    return manifest;
  } finally {
    await pool.end();
  }
}

export async function cleanPostgresTables(
  databaseUrl: string,
  allowCleanEnv: string | undefined
): Promise<{ cleanedTables: string[]; preservedTables: string[] }> {
  if (allowCleanEnv !== "true") {
    throw new Error(
      "Refusing to clean PostgreSQL without WASIT_ALLOW_PG_CLEAN=true."
    );
  }
  const pool = new Pool({ connectionString: databaseUrl, max: 2 });
  const client = await pool.connect();
  try {
    const tables = await listCleanablePostgresTables(pool);
    await client.query("BEGIN");
    if (tables.length > 0) {
      const qualified = tables
        .map((t) => `${quotePgIdent("public")}.${quotePgIdent(t)}`)
        .join(", ");
      await client.query(`TRUNCATE TABLE ${qualified} RESTART IDENTITY CASCADE`);
    }
    await client.query("COMMIT");
    return {
      cleanedTables: tables,
      preservedTables: Array.from(PROTECTED_PG_TABLES),
    };
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // Ignore rollback error
    }
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

// ---------------------------------------------------------------------------
// 6. Clean Baseline Seeding & Atomic Store Write
// ---------------------------------------------------------------------------

function buildBaselineRoles(): RoleRecord[] {
  const roleMeta: Record<
    CanonicalRoleName,
    { id: string; displayNameAr: string; descriptionAr: string; descriptionEn: string; hierarchyTier?: RoleRecord["hierarchyTier"] }
  > = {
    "General Manager": {
      id: "role-gm",
      displayNameAr: "مدير المكتب (المدير العام)",
      descriptionAr: "يمتلك جميع الصلاحيات التشغيلية ويمكنه منح أو سحب أي صلاحية غير سيادية للموظفين",
      descriptionEn: "Holds all operational permissions and can grant or revoke any non-sovereign permission for staff",
      hierarchyTier: "OFFICE_MANAGER",
    },
    "Operations Manager": {
      id: "role-om",
      displayNameAr: "مدير العمليات",
      descriptionAr: "إدارة وتنسيق العمليات التشغيلية والطلبات والمقابلات والمرشحين",
      descriptionEn: "Coordinate recruitment operations, requests, matching, candidates, and interviews",
    },
    Supervisor: {
      id: "role-sup",
      displayNameAr: "المشرف التشغيلي / مشرف الإجراءات",
      descriptionAr: "الإشراف المباشر على الإجراءات الخارجية والتعقيب والتسليم الرسمي",
      descriptionEn: "Direct supervision of external procedures, tracking, and official handovers",
    },
    Representative: {
      id: "role-rep",
      displayNameAr: "المندوب الخارجي",
      descriptionAr: "متابعة الإجراءات الخارجية والمرشحين ضمن الدولة المخصصة فقط",
      descriptionEn: "Track external procedures and candidates strictly within assigned country scope",
    },
    "Candidate Officer": {
      id: "role-co",
      displayNameAr: "مسؤول المرشحين",
      descriptionAr: "استلام وفحص السير الذاتية وإجراء المقابلات الداخلية وتجهيز ملفات العمالة",
      descriptionEn: "Intake CVs, screen candidates, conduct internal interviews, and prepare profiles",
    },
    "Customer Service": {
      id: "role-cs",
      displayNameAr: "خدمة العملاء",
      descriptionAr: "استقبال العملاء ومتابعة طلباتهم وتنسيق المقابلات والعروض",
      descriptionEn: "Manage customers, follow up requests, coordinate interviews and offers",
    },
  };

  return CANONICAL_ROLE_NAMES.map((name) => {
    const meta = roleMeta[name];
    return {
      id: meta.id,
      name,
      displayNameAr: meta.displayNameAr,
      descriptionAr: meta.descriptionAr,
      descriptionEn: meta.descriptionEn,
      isSystem: false,
      isCustom: false,
      ...(meta.hierarchyTier ? { hierarchyTier: meta.hierarchyTier } : {}),
      permissionCodes: [...ROLE_DEFAULT_PERMISSIONS[name]],
    };
  });
}

function buildBaselineArabicTemplates(ownerId: string, nowIso: string): WhatsAppTemplate[] {
  return [
    {
      id: "tmpl-baseline-welcome",
      nameAr: "ترحيب بالعميل الجديد",
      nameEn: "New Customer Welcome",
      categoryAr: "خدمة العملاء",
      body: "السلام عليكم أ/ {customer_name}، أهلاً بكم في مكتبنا للاستقدام. يسعدنا خدمتكم ومتابعة طلبكم رقم ({request_code}).",
      variables: ["customer_name", "request_code"],
      hasAttachment: false,
      attachmentType: null,
      isActive: true,
      createdByUserId: ownerId,
      createdAt: nowIso,
    },
    {
      id: "tmpl-baseline-quote",
      nameAr: "إرسال عرض سعر",
      nameEn: "Send Quotation",
      categoryAr: "المالية",
      body: "السلام عليكم أ/ {customer_name}، مرفق لكم عرض السعر رقم ({quote_number}) بمبلغ إجمالي {amount_sar} ر.س.",
      variables: ["customer_name", "quote_number", "amount_sar"],
      hasAttachment: true,
      attachmentType: "quote_pdf",
      isActive: true,
      createdByUserId: ownerId,
      createdAt: nowIso,
    },
    {
      id: "tmpl-baseline-payment-reminder",
      nameAr: "تذكير بسداد دفعة",
      nameEn: "Payment Reminder",
      categoryAr: "المالية",
      body: "السلام عليكم أ/ {customer_name}، نذكركم باستحقاق الفاتورة رقم ({invoice_number}) بمبلغ متبقٍ قدره {remaining_sar} ر.س.",
      variables: ["customer_name", "invoice_number", "remaining_sar"],
      hasAttachment: true,
      attachmentType: "invoice_pdf",
      isActive: true,
      createdByUserId: ownerId,
      createdAt: nowIso,
    },
    {
      id: "tmpl-baseline-interview",
      nameAr: "تأكيد موعد مقابلة",
      nameEn: "Interview Confirmation",
      categoryAr: "المقابلات",
      body: "السلام عليكم أ/ {customer_name}، تم تحديد موعد المقابلة للطلب ({request_code}) بتاريخ {interview_date}.",
      variables: ["customer_name", "request_code", "interview_date"],
      hasAttachment: false,
      attachmentType: null,
      isActive: true,
      createdByUserId: ownerId,
      createdAt: nowIso,
    },
  ];
}

function buildBaselineShortcuts(ownerId: string, nowIso: string): WhatsAppShortcut[] {
  return [
    {
      id: "sh-baseline-welcome",
      command: "/welcome",
      title: "ترحيب بالعميل",
      content: "السلام عليكم ورحمة الله وبركاته، أهلاً بكم في مكتبنا للاستقدام. كيف يمكننا خدمتكم اليوم؟",
      category: "عام",
      createdByUserId: ownerId,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: "sh-baseline-docs",
      command: "/docs",
      title: "المستندات المطلوبة",
      content: "يرجى تزويدنا بصورة الهوية الوطنية ورقم التأشيرة الصادرة من مساند لاستكمال إجراءات الطلب.",
      category: "الطلبات",
      createdByUserId: ownerId,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: "sh-baseline-payment",
      command: "/payment",
      title: "بيانات السداد",
      content: "يمكنكم إتمام السداد عبر التحويل البنكي لحساب المكتب الرسمي وإرسال إيصال التحويل لتأكيد العملية.",
      category: "المالية",
      createdByUserId: ownerId,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: "sh-baseline-status",
      command: "/status",
      title: "تحديث حالة الطلب",
      content: "طلبكم قيد المتابعة النشطة حالياً، وسنوافيكم بأي تحديث فور صدوره.",
      category: "المتابعة",
      createdByUserId: ownerId,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];
}

export function applyCleanBaseline(
  store: DatabaseState,
  options: { env?: NodeJS.ProcessEnv; nowIso?: string } = {}
): {
  nextStore: DatabaseState;
  ownerAction: "PRESERVED" | "BOOTSTRAPPED";
  seededRolesCount: number;
  seededTemplatesCount: number;
  seededShortcutsCount: number;
  seededFinanceTagsCount: number;
  botPilotMode: "OBSERVE_ONLY";
} {
  const env = options.env ?? process.env;
  const nowIso = options.nowIso ?? new Date().toISOString();
  const nextStore: DatabaseState = JSON.parse(JSON.stringify(store)) as DatabaseState;

  // 1. Identify or bootstrap legitimate OWNER
  const existingOwner = findLegitimateOwner(nextStore);
  let ownerId: string;
  let ownerAction: "PRESERVED" | "BOOTSTRAPPED";

  if (existingOwner) {
    ownerId = existingOwner.id;
    ownerAction = "PRESERVED";
  } else {
    const email = (env.WASIT_OWNER_EMAIL || "").trim().toLowerCase();
    const password = env.WASIT_OWNER_PASSWORD || "";
    const fullName = (env.WASIT_OWNER_NAME || "مالك المكتب").trim();
    const phone = (env.WASIT_OWNER_PHONE || "").trim() || null;

    if (!email || !password) {
      throw new Error(
        "Cannot bootstrap OWNER: WASIT_OWNER_EMAIL and WASIT_OWNER_PASSWORD are required."
      );
    }
    const strength = validatePasswordStrength(password);
    if (!strength.isValid) {
      throw new Error(
        `Bootstrap OWNER password rejected: ${strength.errors.join("; ")}`
      );
    }

    ownerId = "user-owner";
    const ownerUser: InternalUser = {
      id: ownerId,
      email,
      passwordHash: hashPasswordSync(password),
      fullName,
      phone,
      status: "ACTIVE",
      roleIds: [],
      lastLoginAt: null,
      createdAt: nowIso,
      deletedAt: null,
      notificationPrefs: {
        inApp: true,
        whatsapp: true,
        sms: false,
        consentGiven: true,
        quietHoursStart: "23:00",
        quietHoursEnd: "07:00",
      },
    };
    nextStore.users = [...(nextStore.users || []), ownerUser];
    ownerAction = "BOOTSTRAPPED";
  }

  nextStore.office = {
    ...nextStore.office,
    ownerId,
    isInitialized: true,
  };

  // 2. Conservative purge of TEST_VERIFIED records only (preserve AMBIGUOUS & LEGITIMATE)
  for (const key of STORE_ARRAY_COLLECTIONS) {
    const arr = nextStore[key];
    if (!Array.isArray(arr)) continue;
    (nextStore as unknown as Record<string, unknown>)[key] = arr.filter((item) => {
      const cls = classifyRecord(String(key), item, { ownerId });
      return cls.classification !== "TEST_VERIFIED";
    });
  }

  // 3. Seed ROLE_DEFAULT_PERMISSIONS (6 canonical roles + Owner sovereign identity = 7 roles)
  const baselineRoles = buildBaselineRoles();
  const existingCustomRoles = (nextStore.roles || []).filter((r) => r.isCustom);
  nextStore.roles = [...baselineRoles, ...existingCustomRoles];
  nextStore.rbacLeastPrivilegeV2Applied = true;

  // 4. Seed Arabic WhatsApp templates (merge without duplicating existing active templates)
  const existingTemplates = nextStore.whatsappTemplates || [];
  const baselineTemplates = buildBaselineArabicTemplates(ownerId, nowIso);
  const existingTemplateIds = new Set(existingTemplates.map((t) => t.id));
  const mergedTemplates = [
    ...existingTemplates,
    ...baselineTemplates.filter((t) => !existingTemplateIds.has(t.id)),
  ];
  nextStore.whatsappTemplates = mergedTemplates;

  // 5. Seed valid slash shortcuts (all commands start with '/')
  const existingShortcuts = (nextStore.whatsappShortcuts || []).filter((s) =>
    typeof s.command === "string" && s.command.startsWith("/")
  );
  const baselineShortcuts = buildBaselineShortcuts(ownerId, nowIso);
  const existingCommands = new Set(existingShortcuts.map((s) => s.command));
  const mergedShortcuts = [
    ...existingShortcuts,
    ...baselineShortcuts.filter((s) => !existingCommands.has(s.command)),
  ];
  nextStore.whatsappShortcuts = mergedShortcuts;

  // 6. Seed 5 finance tags in office financeSettings
  const currentFinance = nextStore.office.settings.financeSettings;
  if (currentFinance) {
    (
      currentFinance as typeof currentFinance & { lineItemTags?: string[] }
    ).lineItemTags = [...BASELINE_FINANCE_TAGS];
  }

  // 7. Set AI pilot mode to OBSERVE_ONLY
  nextStore.botPilotMode = "OBSERVE_ONLY";

  return {
    nextStore,
    ownerAction,
    seededRolesCount: baselineRoles.length + 1, // 6 canonical roles + OWNER sovereign identity
    seededTemplatesCount: mergedTemplates.length,
    seededShortcutsCount: mergedShortcuts.length,
    seededFinanceTagsCount: BASELINE_FINANCE_TAGS.length,
    botPilotMode: "OBSERVE_ONLY",
  };
}

export function writeStoreAtomically(
  stateFilePath: string,
  nextState: DatabaseState
): void {
  const dir = path.dirname(stateFilePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpFile = `${stateFilePath}.${process.pid}.${Date.now()}.${crypto
    .randomBytes(4)
    .toString("hex")}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(nextState), "utf8");
  fs.renameSync(tmpFile, stateFilePath);
}

// ---------------------------------------------------------------------------
// 7. CLI Orchestrator
// ---------------------------------------------------------------------------

export async function runResetProductionClean(
  argv: string[] = process.argv.slice(2),
  env: NodeJS.ProcessEnv = process.env
): Promise<number> {
  const options = parseCliArgs(argv);
  const storageDir = resolveStorageDir(env);
  const stateFilePath = path.join(storageDir, "esnad2_state.json");
  const store = readStoreReadOnly(stateFilePath);

  if (!store) {
    throw new Error(`Store file not found at ${stateFilePath}`);
  }

  const legitimateOwner = findLegitimateOwner(store);
  validateEnvironmentForReset(options, env, Boolean(legitimateOwner));

  const analysis = analyzeStoreForReset(store, storageDir);
  let pgCounts: Record<string, number> | null = null;
  if (options.includePostgres && env.DATABASE_URL) {
    pgCounts = await inspectPostgresTableCounts(env.DATABASE_URL);
  }

  if (options.mode === "dry-run") {
    const report = {
      mode: "dry-run",
      readOnly: true,
      totalStoreRecords: analysis.totalRecords,
      verifiedTestRecords: analysis.testVerifiedCount,
      preservedRecords: analysis.preservedCount,
      ambiguousRecordsCount: analysis.ambiguousCount,
      ambiguousRecords: analysis.ambiguousRecords,
      collections: analysis.collections,
      wal: {
        totalEntries: analysis.wal.totalEntries,
        totalBytes: analysis.wal.totalBytes,
        checkpointPresent: analysis.wal.checkpointPresent,
        checkpointBytes: analysis.wal.checkpointBytes,
        files: analysis.wal.files.map((f) => ({
          fileName: f.fileName,
          entries: f.entries,
          bytes: f.bytes,
        })),
      },
      postgresAffectedTableCounts: pgCounts,
      proposedCleanupAndSeeding: {
        owner: analysis.ownerStatus.action,
        rolesCount: CANONICAL_ROLE_NAMES.length + 1,
        arabicWhatsappTemplates: true,
        validSlashShortcuts: true,
        financeTags: [...BASELINE_FINANCE_TAGS],
        aiPilotMode: "OBSERVE_ONLY",
      },
      backupRequirements: {
        targetDirPattern: path.join(storageDir, "backups", "pre-clean-<YYYYMMDD-HHmmss>"),
        requiresManifestWithSha256: true,
        requiresPostgresBackup: options.includePostgres,
      },
    };
    console.log(JSON.stringify(report, null, 2));
    return 0;
  }

  // --confirm-clean-production: Backup-first + verify before any mutation
  const backupDir = path.join(
    storageDir,
    "backups",
    `pre-clean-${formatBackupTimestamp()}`
  );
  const backupManifest = createAndVerifyBackup(storageDir, backupDir);

  let pgBackupManifest: PgBackupManifest | null = null;
  let pgCleanResult: { cleanedTables: string[]; preservedTables: string[] } | null = null;

  if (options.includePostgres && env.DATABASE_URL) {
    pgBackupManifest = await createAndVerifyPostgresBackup(
      env.DATABASE_URL,
      path.join(backupDir, "postgres")
    );
    pgCleanResult = await cleanPostgresTables(
      env.DATABASE_URL,
      env.WASIT_ALLOW_PG_CLEAN
    );
  }

  const baselineResult = applyCleanBaseline(store, { env });
  writeStoreAtomically(stateFilePath, baselineResult.nextStore);

  console.log(
    JSON.stringify(
      {
        mode: "confirm-clean-production",
        status: "SUCCESS",
        backupDir: backupManifest.backupDir,
        backedUpFiles: backupManifest.files.length,
        backupVerified: backupManifest.verified,
        pgBackupVerified: pgBackupManifest?.verified ?? null,
        pgCleanedTables: pgCleanResult?.cleanedTables ?? null,
        pgPreservedTables: pgCleanResult?.preservedTables ?? null,
        purgedTestRecords: analysis.testVerifiedCount,
        preservedAmbiguousRecords: analysis.ambiguousCount,
        ownerAction: baselineResult.ownerAction,
        seededRolesCount: baselineResult.seededRolesCount,
        seededTemplatesCount: baselineResult.seededTemplatesCount,
        seededShortcutsCount: baselineResult.seededShortcutsCount,
        seededFinanceTagsCount: baselineResult.seededFinanceTagsCount,
        botPilotMode: baselineResult.botPilotMode,
      },
      null,
      2
    )
  );
  return 0;
}

function isDirectExecution(): boolean {
  if (!process.argv[1]) return false;
  try {
    return import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
  } catch {
    return false;
  }
}

if (isDirectExecution()) {
  runResetProductionClean()
    .then((code) => process.exit(code))
    .catch((err) => {
      console.error("[reset-production-clean] ERROR:", err instanceof Error ? err.message : String(err));
      process.exit(1);
    });
}
