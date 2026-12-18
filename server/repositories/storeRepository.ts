import crypto from "crypto";
import fs from "fs";
import path from "path";
import type { SqlSnapshotEntry } from "../../src/shared/types.ts";
import { getActiveStateFilePath, getStore, saveStore, type DatabaseState } from "../store.ts";

/**
 * Clean Store Repository Facade
 * Decouples table inspection, safe masked reads, row CRUD, and pre-mutation snapshot backups
 * from Express HTTP routes.
 */

export interface ManagedTableDescriptor {
  name: string;
  labelAr: string;
  storeKey: keyof DatabaseState;
  readOnly?: boolean;
  maskedFields?: string[];
}

export const MANAGED_TABLES: ManagedTableDescriptor[] = [
  { name: "users", labelAr: "المستخدمون والموظفون", storeKey: "users", maskedFields: ["passwordHash"] },
  { name: "roles", labelAr: "الأدوار الوظيفية", storeKey: "roles" },
  { name: "customers", labelAr: "العملاء", storeKey: "customers" },
  { name: "requests", labelAr: "طلبات الاستقدام", storeKey: "requests" },
  { name: "candidates", labelAr: "المرشحون", storeKey: "candidates", maskedFields: ["encryptedPassport"] },
  { name: "offers", labelAr: "العروض وإفادات العملاء", storeKey: "offers" },
  { name: "reservations", labelAr: "الحجوزات الذرية", storeKey: "reservations" },
  { name: "interviews", labelAr: "المقابلات", storeKey: "interviews" },
  { name: "procedures", labelAr: "الإجراءات الخارجية", storeKey: "procedures" },
  { name: "quotes", labelAr: "عروض الأسعار", storeKey: "quotes" },
  { name: "invoices", labelAr: "الفواتير", storeKey: "invoices" },
  { name: "payments", labelAr: "الدفعات وسندات القبض", storeKey: "payments" },
  { name: "expenses", labelAr: "المصروفات", storeKey: "expenses" },
  { name: "vouchers", labelAr: "السندات المالية", storeKey: "vouchers" },
  { name: "documents", labelAr: "المستندات المحمية", storeKey: "documents", maskedFields: ["contentBase64"] },
  { name: "notifications", labelAr: "الإشعارات", storeKey: "notifications" },
  { name: "support_tickets", labelAr: "تذاكر الدعم الفني", storeKey: "supportTickets" },
  { name: "reminders", labelAr: "التذكيرات اليدوية", storeKey: "reminders" },
  { name: "recycle_bin", labelAr: "سلة المهملات", storeKey: "recycleBin" },
  { name: "audit_logs", labelAr: "سجل التدقيق غير القابل للتعديل", storeKey: "auditLogs", readOnly: true },
  { name: "bot_custom_prompts", labelAr: "موجهات ومعرفة المساعد المخصصة", storeKey: "botCustomPrompts" },
];

const TABLE_ALIASES: Record<string, string> = {
  clients: "customers",
  external_procedures: "procedures",
  supporttickets: "support_tickets",
  recyclebin: "recycle_bin",
  auditlogs: "audit_logs",
};

export function resolveTableDescriptor(tableName: string): ManagedTableDescriptor | null {
  const clean = (tableName || "").trim().toLowerCase();
  const canonical = TABLE_ALIASES[clean] || clean;
  return MANAGED_TABLES.find((t) => t.name === canonical) || null;
}

export function getTableRowsRef(store: DatabaseState, tableName: string): Record<string, unknown>[] {
  const desc = resolveTableDescriptor(tableName);
  if (!desc) {
    throw new Error(`الجدول "${tableName}" غير موجود في مخطط قاعدة البيانات.`);
  }
  const value = store[desc.storeKey];
  if (!Array.isArray(value)) {
    return [];
  }
  return value as unknown as Record<string, unknown>[];
}

export function maskRowForDisplay(row: Record<string, unknown>, desc: ManagedTableDescriptor): Record<string, unknown> {
  if (!desc.maskedFields || desc.maskedFields.length === 0) return { ...row };
  const copy: Record<string, unknown> = { ...row };
  for (const field of desc.maskedFields) {
    if (field in copy && copy[field] !== null && copy[field] !== undefined) {
      copy[field] = "[محمي / REDACTED]";
    }
  }
  return copy;
}

export function getDatabaseHealthSummary() {
  const store = getStore();
  const statePath = getActiveStateFilePath();
  let storageBytes = 0;
  try {
    if (fs.existsSync(statePath)) {
      storageBytes = fs.statSync(statePath).size;
    }
  } catch {
    storageBytes = 0;
  }

  const tables = MANAGED_TABLES.map((t) => {
    const rows = getTableRowsRef(store, t.name);
    return {
      name: t.name,
      labelAr: t.labelAr,
      rowCount: rows.length,
      readOnly: Boolean(t.readOnly),
    };
  });

  const mem = process.memoryUsage();
  const totalRows = tables.reduce((sum, t) => sum + t.rowCount, 0);

  return {
    engine: process.env.DATABASE_URL ? "PostgreSQL + Local Sync Store" : "Local Store (PostgreSQL-Compatible Schema)",
    status: "HEALTHY" as const,
    uptimeSeconds: Math.floor(process.uptime()),
    storageBytes,
    heapUsedMb: Math.round((mem.heapUsed / 1024 / 1024) * 10) / 10,
    rssMb: Math.round((mem.rss / 1024 / 1024) * 10) / 10,
    totalTables: tables.length,
    totalRows,
    tables,
  };
}

export function createTableSnapshot(tableName: string, triggerSql: string, label?: string): SqlSnapshotEntry {
  const store = getStore();
  const desc = resolveTableDescriptor(tableName);
  if (!desc) {
    throw new Error(`لا يمكن أخذ نسخة احتياطية لجدول غير معروف: ${tableName}`);
  }
  const rows = getTableRowsRef(store, desc.name);
  const snapshot: SqlSnapshotEntry = {
    id: `SNAP-${crypto.randomBytes(4).toString("hex").toUpperCase()}`,
    label: label || `نسخة تلقائية قبل تعديل جدول ${desc.name}`,
    tableName: desc.name,
    rowCount: rows.length,
    triggerSql: triggerSql.slice(0, 600),
    createdAt: new Date().toISOString(),
    restoredAt: null,
    rowsJson: JSON.stringify(rows),
  };

  store.devPortal.sqlSnapshots.unshift(snapshot);
  // Keep latest 25 snapshots to control JSON file size
  if (store.devPortal.sqlSnapshots.length > 25) {
    store.devPortal.sqlSnapshots = store.devPortal.sqlSnapshots.slice(0, 25);
  }
  saveStore();
  return snapshot;
}

export function restoreTableSnapshot(snapshotId: string): { snapshot: SqlSnapshotEntry; restoredCount: number } {
  const store = getStore();
  const snapshot = store.devPortal.sqlSnapshots.find((s) => s.id === snapshotId);
  if (!snapshot) {
    throw new Error("النسخة الاحتياطية المطلوبة غير موجودة.");
  }
  const desc = resolveTableDescriptor(snapshot.tableName);
  if (!desc || desc.readOnly) {
    throw new Error("لا يمكن استعادة هذا الجدول.");
  }
  const parsedRows = JSON.parse(snapshot.rowsJson) as unknown[];
  if (!Array.isArray(parsedRows)) {
    throw new Error("بيانات النسخة الاحتياطية غير صالحة.");
  }
  (store as unknown as Record<string, unknown>)[desc.storeKey] = parsedRows;
  snapshot.restoredAt = new Date().toISOString();
  saveStore();
  return { snapshot, restoredCount: parsedRows.length };
}
