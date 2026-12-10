import crypto from "crypto";
import type {
  DailyAutomationTrigger,
  DailyBackupEntityCounts,
  DailyBackupRecord,
  DailyReportConfig,
} from "../../src/shared/dailyReportsTypes.ts";
import {
  appendAuditLog,
  createDefaultDailyReportConfig,
  getStore,
  saveStore,
  type DatabaseState,
} from "../store.ts";

export function getRiyadhDateYmd(date: Date = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Riyadh",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(date);
    const y = parts.find((p) => p.type === "year")?.value || "2026";
    const m = parts.find((p) => p.type === "month")?.value || "01";
    const d = parts.find((p) => p.type === "day")?.value || "01";
    return `${y}-${m}-${d}`;
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

export function getRiyadhTimeHm(date: Date = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Riyadh",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(date);
    const hh = parts.find((p) => p.type === "hour")?.value || "00";
    const mm = parts.find((p) => p.type === "minute")?.value || "00";
    return `${hh}:${mm}`;
  } catch {
    return date.toISOString().slice(11, 16);
  }
}

export function ensureDailyReportConfig(store: DatabaseState): DailyReportConfig {
  if (!store.dailyReportConfig) {
    store.dailyReportConfig = createDefaultDailyReportConfig(store.office);
  }
  return store.dailyReportConfig;
}

function buildSanitizedBackupSnapshot(store: DatabaseState): {
  snapshot: Record<string, unknown>;
  entityCounts: DailyBackupEntityCounts;
  sizeBytes: number;
} {
  const entityCounts: DailyBackupEntityCounts = {
    users: store.users.length,
    customers: store.customers.length,
    candidates: store.candidates.length,
    requests: store.requests.length,
    offers: store.offers.length,
    reservations: store.reservations.length,
    interviews: store.interviews.length,
    procedures: store.procedures.length,
    invoices: store.invoices.length,
    payments: store.payments.length,
    expenses: store.expenses.length,
    documents: store.documents.length,
    auditLogs: store.auditLogs.length,
  };

  // Strip volatile auth tokens, portal secrets, and previous binary backup blobs
  const sanitizedState = {
    ...store,
    sessions: [],
    loginAttempts: [],
    passwordResetTokens: [],
    activationTokens: [],
    googleDriveIntegration: store.googleDriveIntegration
      ? {
          connectedEmail: store.googleDriveIntegration.connectedEmail,
          connectedAt: store.googleDriveIntegration.connectedAt,
        }
      : null,
    devPortal: undefined,
    dailyBackups: [],
    dailyReportRuns: (store.dailyReportRuns || []).map((run) => ({
      ...run,
      pdfBase64: null,
      htmlText: null,
    })),
  };

  const serialized = JSON.stringify(sanitizedState);
  return {
    snapshot: JSON.parse(serialized) as Record<string, unknown>,
    entityCounts,
    sizeBytes: Buffer.byteLength(serialized, "utf8"),
  };
}

export function listDailyBackupsMetadata(): Array<Omit<DailyBackupRecord, "snapshot">> {
  const store = getStore();
  const list = Array.isArray(store.dailyBackups) ? store.dailyBackups : [];
  return [...list]
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .map(({ snapshot: _omit, ...meta }) => meta);
}

export function getDailyBackupDownloadPayload(backupId: string): {
  record: DailyBackupRecord;
  jsonString: string;
} | null {
  const store = getStore();
  const list = Array.isArray(store.dailyBackups) ? store.dailyBackups : [];
  const found = list.find((b) => b.id === backupId);
  if (!found) return null;
  const payload = {
    format: "WASIT_DAILY_BACKUP_V1",
    backupId: found.id,
    code: found.code,
    createdAt: found.createdAt,
    dateYmd: found.dateYmd,
    trigger: found.trigger,
    officeName: store.office?.nameAr || "",
    entityCounts: found.entityCounts,
    backup: found.snapshot || {},
  };
  return {
    record: found,
    jsonString: JSON.stringify(payload, null, 2),
  };
}

export function runDailyBackupSnapshot(params: {
  trigger: DailyAutomationTrigger;
  actorUserId?: string | null;
  actorName?: string;
  ipAddress?: string;
}): DailyBackupRecord {
  const store = getStore();
  const cfg = ensureDailyReportConfig(store);
  if (!Array.isArray(store.dailyBackups)) {
    store.dailyBackups = [];
  }

  const now = new Date();
  const nowIso = now.toISOString();
  const dateYmd = getRiyadhDateYmd(now);
  const code = `BKP-${dateYmd.replace(/-/g, "")}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;
  const actorId = params.actorUserId ?? store.office?.ownerId ?? null;
  const actorName = params.actorName || (params.trigger === "MANUAL" ? "إدارة المكتب" : "الجدولة اليومية التلقائية");

  try {
    const { snapshot, entityCounts, sizeBytes } = buildSanitizedBackupSnapshot(store);
    const record: DailyBackupRecord = {
      id: crypto.randomUUID(),
      code,
      trigger: params.trigger,
      status: "SUCCESS",
      dateYmd,
      createdAt: nowIso,
      createdByUserId: actorId,
      createdByName: actorName,
      sizeBytes,
      entityCounts,
      errorMessage: null,
      snapshot,
    };

    store.dailyBackups.unshift(record);

    const retention = Math.max(3, Math.min(30, Number(cfg.backupRetentionCount || 14)));
    if (store.dailyBackups.length > retention) {
      store.dailyBackups = store.dailyBackups.slice(0, retention);
    }

    cfg.lastAutoBackupAt = nowIso;
    cfg.lastAutoBackupDate = dateYmd;
    cfg.lastAutoBackupStatus = "SUCCESS";
    cfg.lastAutoBackupError = null;

    appendAuditLog({
      actorUserId: actorId,
      action: "DAILY_BACKUP_COMPLETED",
      entityName: "DailyBackup",
      entityId: record.id,
      ipAddress: params.ipAddress || "127.0.0.1",
      newValues: {
        code: record.code,
        trigger: params.trigger,
        sizeBytes,
        entityCounts,
      },
    });

    saveStore();
    return record;
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : "فشل إنشاء النسخة الاحتياطية اليومية";
    const failedRecord: DailyBackupRecord = {
      id: crypto.randomUUID(),
      code,
      trigger: params.trigger,
      status: "FAILED",
      dateYmd,
      createdAt: nowIso,
      createdByUserId: actorId,
      createdByName: actorName,
      sizeBytes: 0,
      entityCounts: {
        users: store.users.length,
        customers: store.customers.length,
        candidates: store.candidates.length,
        requests: store.requests.length,
        offers: store.offers.length,
        reservations: store.reservations.length,
        interviews: store.interviews.length,
        procedures: store.procedures.length,
        invoices: store.invoices.length,
        payments: store.payments.length,
        expenses: store.expenses.length,
        documents: store.documents.length,
        auditLogs: store.auditLogs.length,
      },
      errorMessage: errMsg,
      snapshot: null,
    };

    store.dailyBackups.unshift(failedRecord);
    cfg.lastAutoBackupAt = nowIso;
    cfg.lastAutoBackupDate = dateYmd;
    cfg.lastAutoBackupStatus = "FAILED";
    cfg.lastAutoBackupError = errMsg;

    appendAuditLog({
      actorUserId: actorId,
      action: "DAILY_BACKUP_FAILED",
      entityName: "DailyBackup",
      entityId: failedRecord.id,
      ipAddress: params.ipAddress || "127.0.0.1",
      newValues: {
        code: failedRecord.code,
        trigger: params.trigger,
        errorMessage: errMsg,
      },
    });

    saveStore();
    return failedRecord;
  }
}
