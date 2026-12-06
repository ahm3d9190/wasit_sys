import crypto from "crypto";
import {
  createTableSnapshot,
  getTableRowsRef,
  MANAGED_TABLES,
  maskRowForDisplay,
  resolveTableDescriptor,
} from "./repositories/storeRepository.ts";
import { getStore, saveStore } from "./store.ts";

/**
 * Guarded Parameterized SQL Engine for the Isolated Developer Portal.
 * - Supports $1, $2... positional parameter binding (never concatenates untrusted strings)
 * - Supports SHOW TABLES, DESCRIBE, SELECT (WHERE, ORDER BY, LIMIT, COUNT(*)), INSERT, UPDATE, DELETE, TRUNCATE
 * - Enforces Safety Guard confirmation + Automatic Table Snapshot Backup before any mutating query
 * - Protects append-only audit_logs from mutation
 */

export interface SqlExecutionRequest {
  sql: string;
  params?: unknown[];
  confirmDestructive?: boolean;
}

export interface SqlExecutionResult {
  requiresConfirmation?: boolean;
  kind: "READ" | "MUTATION";
  tableName: string | null;
  columns: string[];
  rows: Record<string, unknown>[];
  rowCount: number;
  affectedRowsEstimate?: number;
  snapshotId: string | null;
  durationMs: number;
  messageAr: string;
}

const MUTATING_VERBS = new Set(["INSERT", "UPDATE", "DELETE", "ALTER", "DROP", "TRUNCATE"]);

function parseValueLiteral(rawToken: string, params: unknown[]): unknown {
  const token = rawToken.trim();
  const paramMatch = token.match(/^\$(\d+)$/);
  if (paramMatch) {
    const idx = Number(paramMatch[1]) - 1;
    if (idx < 0 || idx >= params.length) {
      throw new Error(`المعامل $${paramMatch[1]} غير متوفر في قائمة المعاملات (params).`);
    }
    return params[idx];
  }
  if (/^null$/i.test(token)) return null;
  if (/^true$/i.test(token)) return true;
  if (/^false$/i.test(token)) return false;
  if (/^-?\d+(\.\d+)?$/.test(token)) return Number(token);
  if ((token.startsWith("'") && token.endsWith("'")) || (token.startsWith('"') && token.endsWith('"'))) {
    return token.slice(1, -1).replace(/''/g, "'");
  }
  return token;
}

function splitTopLevelCommas(input: string): string[] {
  const out: string[] = [];
  let current = "";
  let inSingle = false;
  let inDouble = false;
  let depth = 0;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (ch === "'" && !inDouble) {
      inSingle = !inSingle;
      current += ch;
    } else if (ch === '"' && !inSingle) {
      inDouble = !inDouble;
      current += ch;
    } else if (!inSingle && !inDouble) {
      if (ch === "(") depth += 1;
      if (ch === ")") depth = Math.max(0, depth - 1);
      if (ch === "," && depth === 0) {
        out.push(current.trim());
        current = "";
        continue;
      }
      current += ch;
    } else {
      current += ch;
    }
  }
  if (current.trim()) out.push(current.trim());
  return out;
}

function evaluateWhereClause(row: Record<string, unknown>, whereSql: string | undefined, params: unknown[]): boolean {
  if (!whereSql || !whereSql.trim()) return true;

  // Support AND-separated predicates cleanly
  const clauses = whereSql
    .trim()
    .split(/\s+AND\s+/i)
    .map((c) => c.trim())
    .filter(Boolean);

  for (const clause of clauses) {
    const isNullMatch = clause.match(/^([a-zA-Z_][a-zA-Z0-9_]*)\s+IS\s+(NOT\s+)?NULL$/i);
    if (isNullMatch) {
      const col = isNullMatch[1];
      const negated = Boolean(isNullMatch[2]);
      const val = row[col];
      const isNull = val === null || val === undefined;
      if (negated ? isNull : !isNull) return false;
      continue;
    }

    const opMatch = clause.match(
      /^([a-zA-Z_][a-zA-Z0-9_]*)\s*(=|!=|<>|>=|<=|>|<|ILIKE|LIKE)\s*(.+)$/i
    );
    if (!opMatch) {
      throw new Error(`صيغة شرط WHERE غير مدعومة: "${clause}"`);
    }

    const col = opMatch[1];
    const op = opMatch[2].toUpperCase();
    const expected = parseValueLiteral(opMatch[3], params);
    const actual = row[col];

    if (op === "=") {
      if (String(actual ?? "") !== String(expected ?? "")) return false;
    } else if (op === "!=" || op === "<>") {
      if (String(actual ?? "") === String(expected ?? "")) return false;
    } else if (op === ">" || op === ">=" || op === "<" || op === "<=") {
      const aNum = Number(actual);
      const eNum = Number(expected);
      const cmp =
        Number.isFinite(aNum) && Number.isFinite(eNum)
          ? aNum - eNum
          : String(actual ?? "").localeCompare(String(expected ?? ""));
      if (op === ">" && !(cmp > 0)) return false;
      if (op === ">=" && !(cmp >= 0)) return false;
      if (op === "<" && !(cmp < 0)) return false;
      if (op === "<=" && !(cmp <= 0)) return false;
    } else if (op === "LIKE" || op === "ILIKE") {
      const rawLike = String(expected ?? "");
      if (rawLike.length > 200) {
        throw new Error("نمط البحث LIKE/ILIKE طويل جداً (الحد الأقصى 200 حرف).");
      }
      const collapsed = rawLike.replace(/%+/g, "%");
      const pattern = collapsed
        .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
        .replace(/%/g, ".*")
        .replace(/_/g, ".");
      const re = new RegExp(`^${pattern}$`, op === "ILIKE" ? "i" : "");
      if (!re.test(String(actual ?? ""))) return false;
    }
  }
  return true;
}

export function executeGuardedSql(req: SqlExecutionRequest): SqlExecutionResult {
  const started = Date.now();
  const rawSql = (req.sql || "").trim().replace(/;+\s*$/, "");
  const params = Array.isArray(req.params) ? req.params : [];

  if (!rawSql) {
    throw new Error("يرجى كتابة استعلام SQL قبل التنفيذ.");
  }

  // Disallow stacked multi-statement queries to prevent SQL injection chaining
  if (rawSql.includes(";")) {
    throw new Error("لأسباب أمنية، لا يُسمح بتنفيذ أكثر من استعلام واحد في نفس الطلب.");
  }

  const firstWord = (rawSql.match(/^([a-zA-Z]+)/)?.[1] || "").toUpperCase();
  const kind: "READ" | "MUTATION" = MUTATING_VERBS.has(firstWord) ? "MUTATION" : "READ";
  const store = getStore();

  // 1. SHOW TABLES
  if (/^SHOW\s+TABLES$/i.test(rawSql)) {
    const rows = MANAGED_TABLES.map((t) => ({
      table_name: t.name,
      label_ar: t.labelAr,
      row_count: getTableRowsRef(store, t.name).length,
      access: t.readOnly ? "READ_ONLY" : "READ_WRITE",
    }));
    return {
      kind: "READ",
      tableName: null,
      columns: ["table_name", "label_ar", "row_count", "access"],
      rows,
      rowCount: rows.length,
      snapshotId: null,
      durationMs: Date.now() - started,
      messageAr: `تم عرض ${rows.length} جدولاً في مخطط النظام.`,
    };
  }

  // 2. DESCRIBE <table>
  const descMatch = rawSql.match(/^(?:DESCRIBE|DESC)\s+([a-zA-Z_][a-zA-Z0-9_]*)$/i);
  if (descMatch) {
    const desc = resolveTableDescriptor(descMatch[1]);
    if (!desc) throw new Error(`الجدول "${descMatch[1]}" غير موجود.`);
    const tableRows = getTableRowsRef(store, desc.name);
    const sample = tableRows[0] || {};
    const keys = Object.keys(sample);
    const rows = keys.map((k) => ({
      column_name: k,
      sample_type: sample[k] === null ? "null" : Array.isArray(sample[k]) ? "array" : typeof sample[k],
      masked: desc.maskedFields?.includes(k) ? "YES" : "NO",
    }));
    return {
      kind: "READ",
      tableName: desc.name,
      columns: ["column_name", "sample_type", "masked"],
      rows,
      rowCount: rows.length,
      snapshotId: null,
      durationMs: Date.now() - started,
      messageAr: `تم استعراض أعمدة جدول ${desc.name}.`,
    };
  }

  // 3. SELECT
  if (firstWord === "SELECT") {
    const selectMatch = rawSql.match(
      /^SELECT\s+(.+?)\s+FROM\s+([a-zA-Z_][a-zA-Z0-9_]*)(?:\s+WHERE\s+(.+?))?(?:\s+ORDER\s+BY\s+([a-zA-Z_][a-zA-Z0-9_]*)(?:\s+(ASC|DESC))?)?(?:\s+LIMIT\s+(\d+))?$/i
    );
    if (!selectMatch) {
      throw new Error(
        "صيغة SELECT المدعومة: SELECT * | col1, col2 | COUNT(*) FROM table [WHERE col = $1] [ORDER BY col DESC] [LIMIT 50]"
      );
    }

    const [, colsExpr, rawTable, whereClause, orderCol, orderDir, limitStr] = selectMatch;
    const desc = resolveTableDescriptor(rawTable);
    if (!desc) throw new Error(`الجدول "${rawTable}" غير موجود.`);

    const allRows = getTableRowsRef(store, desc.name);
    let matched = allRows.filter((row) => evaluateWhereClause(row, whereClause, params));

    if (/^COUNT\(\s*\*\s*\)(?:\s+AS\s+[a-zA-Z_][a-zA-Z0-9_]*)?$/i.test(colsExpr.trim())) {
      const rows = [{ count: matched.length }];
      return {
        kind: "READ",
        tableName: desc.name,
        columns: ["count"],
        rows,
        rowCount: 1,
        snapshotId: null,
        durationMs: Date.now() - started,
        messageAr: `إجمالي السجلات المطابقة في ${desc.name}: ${matched.length}.`,
      };
    }

    if (orderCol) {
      const dir = (orderDir || "ASC").toUpperCase() === "DESC" ? -1 : 1;
      matched = [...matched].sort((a, b) => {
        const av = a[orderCol];
        const bv = b[orderCol];
        if (typeof av === "number" && typeof bv === "number") return (av - bv) * dir;
        return String(av ?? "").localeCompare(String(bv ?? "")) * dir;
      });
    }

    const limit = Math.min(200, Math.max(1, limitStr ? Number(limitStr) : 100));
    const sliced = matched.slice(0, limit).map((r) => maskRowForDisplay(r, desc));

    const requestedCols =
      colsExpr.trim() === "*"
        ? Array.from(new Set(sliced.flatMap((r) => Object.keys(r))))
        : splitTopLevelCommas(colsExpr).map((c) => c.trim());

    const projected = sliced.map((r) => {
      const out: Record<string, unknown> = {};
      for (const col of requestedCols) {
        out[col] = col in r ? r[col] : null;
      }
      return out;
    });

    return {
      kind: "READ",
      tableName: desc.name,
      columns: requestedCols,
      rows: projected,
      rowCount: projected.length,
      snapshotId: null,
      durationMs: Date.now() - started,
      messageAr: `تم استرجاع ${projected.length} سجل من أصل ${matched.length} في جدول ${desc.name}.`,
    };
  }

  // 4. MUTATING STATEMENTS (UPDATE / DELETE / INSERT / TRUNCATE / ALTER / DROP)
  if (firstWord === "DROP" || firstWord === "ALTER") {
    const tblMatch = rawSql.match(/^(?:DROP|ALTER)\s+TABLE\s+([a-zA-Z_][a-zA-Z0-9_]*)/i);
    const tblName = tblMatch?.[1] || null;
    if (!req.confirmDestructive) {
      return {
        requiresConfirmation: true,
        kind: "MUTATION",
        tableName: tblName,
        columns: [],
        rows: [],
        rowCount: 0,
        affectedRowsEstimate: 0,
        snapshotId: null,
        durationMs: Date.now() - started,
        messageAr: `تحذير حرج: هذا أمر بنية بيانات (${firstWord}). يتطلب تأكيد الحماية الأمنية قبل المتابعة.`,
      };
    }
    throw new Error(
      `تم حظر تنفيذ ${firstWord} على جداول النظام الأساسية لحماية تكامل المخطط التشغيلي (PostgreSQL-Compatible Core Schema). استخدم أوامر UPDATE/DELETE المقيّدة أو مستكشف الجداول.`
    );
  }

  if (firstWord === "TRUNCATE") {
    const truncMatch = rawSql.match(/^TRUNCATE(?:\s+TABLE)?\s+([a-zA-Z_][a-zA-Z0-9_]*)$/i);
    if (!truncMatch) throw new Error("صيغة TRUNCATE غير صالحة.");
    const desc = resolveTableDescriptor(truncMatch[1]);
    if (!desc) throw new Error(`الجدول "${truncMatch[1]}" غير موجود.`);
    if (desc.readOnly) throw new Error(`الجدول "${desc.name}" محمي للقراءة فقط ولا يمكن تفريغه.`);

    const currentRows = getTableRowsRef(store, desc.name);
    if (!req.confirmDestructive) {
      return {
        requiresConfirmation: true,
        kind: "MUTATION",
        tableName: desc.name,
        columns: [],
        rows: [],
        rowCount: 0,
        affectedRowsEstimate: currentRows.length,
        snapshotId: null,
        durationMs: Date.now() - started,
        messageAr: `تحذير: سيؤدي أمر TRUNCATE إلى حذف جميع السجلات (${currentRows.length}) من جدول ${desc.name}. سيتم أخذ نسخة احتياطية تلقائية قبل التنفيذ.`,
      };
    }

    const snap = createTableSnapshot(desc.name, rawSql, `نسخة تلقائية قبل TRUNCATE لجدول ${desc.name}`);
    const deletedCount = currentRows.length;
    currentRows.splice(0, currentRows.length);
    saveStore();
    return {
      kind: "MUTATION",
      tableName: desc.name,
      columns: ["affected_rows", "snapshot_id"],
      rows: [{ affected_rows: deletedCount, snapshot_id: snap.id }],
      rowCount: deletedCount,
      snapshotId: snap.id,
      durationMs: Date.now() - started,
      messageAr: `تم تفريغ ${deletedCount} سجل من جدول ${desc.name} وحفظ نسخة احتياطية (${snap.id}).`,
    };
  }

  if (firstWord === "UPDATE") {
    const updMatch = rawSql.match(
      /^UPDATE\s+([a-zA-Z_][a-zA-Z0-9_]*)\s+SET\s+(.+?)(?:\s+WHERE\s+(.+))?$/i
    );
    if (!updMatch) {
      throw new Error("صيغة UPDATE المدعومة: UPDATE table SET col = $1 [, col2 = $2] [WHERE id = $3]");
    }
    const [, rawTable, setClause, whereClause] = updMatch;
    const desc = resolveTableDescriptor(rawTable);
    if (!desc) throw new Error(`الجدول "${rawTable}" غير موجود.`);
    if (desc.readOnly) throw new Error(`الجدول "${desc.name}" للقراءة فقط (سجل تدقيق غير قابل للتعديل).`);

    const assignments = splitTopLevelCommas(setClause).map((part) => {
      const m = part.match(/^([a-zA-Z_][a-zA-Z0-9_]*)\s*=\s*(.+)$/);
      if (!m) throw new Error(`تعيين غير صالح في SET: "${part}"`);
      return { col: m[1], val: parseValueLiteral(m[2], params) };
    });

    const tableRows = getTableRowsRef(store, desc.name);
    const targets = tableRows.filter((row) => evaluateWhereClause(row, whereClause, params));

    if (!req.confirmDestructive) {
      return {
        requiresConfirmation: true,
        kind: "MUTATION",
        tableName: desc.name,
        columns: [],
        rows: [],
        rowCount: 0,
        affectedRowsEstimate: targets.length,
        snapshotId: null,
        durationMs: Date.now() - started,
        messageAr: `سيتم تعديل ${targets.length} سجل في جدول ${desc.name}. سيتم أخذ نسخة احتياطية تلقائية للجدول قبل التنفيذ.`,
      };
    }

    const snap = createTableSnapshot(desc.name, rawSql, `نسخة تلقائية قبل UPDATE على ${desc.name}`);
    for (const row of targets) {
      for (const a of assignments) {
        if (desc.maskedFields?.includes(a.col)) continue;
        row[a.col] = a.val;
      }
    }
    saveStore();
    return {
      kind: "MUTATION",
      tableName: desc.name,
      columns: ["affected_rows", "snapshot_id"],
      rows: [{ affected_rows: targets.length, snapshot_id: snap.id }],
      rowCount: targets.length,
      snapshotId: snap.id,
      durationMs: Date.now() - started,
      messageAr: `تم تحديث ${targets.length} سجل في جدول ${desc.name} مع حفظ نسخة احتياطية (${snap.id}).`,
    };
  }

  if (firstWord === "DELETE") {
    const delMatch = rawSql.match(/^DELETE\s+FROM\s+([a-zA-Z_][a-zA-Z0-9_]*)(?:\s+WHERE\s+(.+))?$/i);
    if (!delMatch) {
      throw new Error("صيغة DELETE المدعومة: DELETE FROM table [WHERE id = $1]");
    }
    const [, rawTable, whereClause] = delMatch;
    const desc = resolveTableDescriptor(rawTable);
    if (!desc) throw new Error(`الجدول "${rawTable}" غير موجود.`);
    if (desc.readOnly) throw new Error(`الجدول "${desc.name}" محمي ولا يمكن الحذف منه.`);

    const tableRows = getTableRowsRef(store, desc.name);
    const targets = tableRows.filter((row) => evaluateWhereClause(row, whereClause, params));

    if (!req.confirmDestructive) {
      return {
        requiresConfirmation: true,
        kind: "MUTATION",
        tableName: desc.name,
        columns: [],
        rows: [],
        rowCount: 0,
        affectedRowsEstimate: targets.length,
        snapshotId: null,
        durationMs: Date.now() - started,
        messageAr: `تحذير: سيؤدي هذا الاستعلام إلى حذف ${targets.length} سجل من جدول ${desc.name}. سيتم أخذ نسخة احتياطية تلقائية قبل الحذف.`,
      };
    }

    const snap = createTableSnapshot(desc.name, rawSql, `نسخة تلقائية قبل DELETE على ${desc.name}`);
    const remaining = tableRows.filter((row) => !evaluateWhereClause(row, whereClause, params));
    const removedCount = tableRows.length - remaining.length;
    tableRows.splice(0, tableRows.length, ...remaining);
    saveStore();
    return {
      kind: "MUTATION",
      tableName: desc.name,
      columns: ["deleted_rows", "snapshot_id"],
      rows: [{ deleted_rows: removedCount, snapshot_id: snap.id }],
      rowCount: removedCount,
      snapshotId: snap.id,
      durationMs: Date.now() - started,
      messageAr: `تم حذف ${removedCount} سجل من جدول ${desc.name} وحفظ نسخة احتياطية (${snap.id}).`,
    };
  }

  if (firstWord === "INSERT") {
    const insMatch = rawSql.match(
      /^INSERT\s+INTO\s+([a-zA-Z_][a-zA-Z0-9_]*)\s*\(([^)]+)\)\s*VALUES\s*\(([^)]+)\)$/i
    );
    if (!insMatch) {
      throw new Error("صيغة INSERT المدعومة: INSERT INTO table (col1, col2) VALUES ($1, $2)");
    }
    const [, rawTable, colsRaw, valsRaw] = insMatch;
    const desc = resolveTableDescriptor(rawTable);
    if (!desc) throw new Error(`الجدول "${rawTable}" غير موجود.`);
    if (desc.readOnly) throw new Error(`الجدول "${desc.name}" محمي ولا يمكن الإدراج اليدوي فيه.`);

    const cols = splitTopLevelCommas(colsRaw).map((c) => c.trim());
    const vals = splitTopLevelCommas(valsRaw).map((v) => parseValueLiteral(v, params));
    if (cols.length !== vals.length) {
      throw new Error("عدد الأعمدة لا يطابق عدد القيم في جملة INSERT.");
    }

    if (!req.confirmDestructive) {
      return {
        requiresConfirmation: true,
        kind: "MUTATION",
        tableName: desc.name,
        columns: [],
        rows: [],
        rowCount: 0,
        affectedRowsEstimate: 1,
        snapshotId: null,
        durationMs: Date.now() - started,
        messageAr: `سيتم إدراج سجل جديد في جدول ${desc.name} مع حفظ نسخة احتياطية تلقائية قبل الإضافة.`,
      };
    }

    const snap = createTableSnapshot(desc.name, rawSql, `نسخة تلقائية قبل INSERT على ${desc.name}`);
    const newRow: Record<string, unknown> = {
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
    };
    cols.forEach((c, idx) => {
      newRow[c] = vals[idx];
    });
    const tableRows = getTableRowsRef(store, desc.name);
    tableRows.unshift(newRow);
    saveStore();
    return {
      kind: "MUTATION",
      tableName: desc.name,
      columns: ["inserted_id", "snapshot_id"],
      rows: [{ inserted_id: newRow.id, snapshot_id: snap.id }],
      rowCount: 1,
      snapshotId: snap.id,
      durationMs: Date.now() - started,
      messageAr: `تم إدراج السجل الجديد (${String(newRow.id)}) في جدول ${desc.name} وحفظ نسخة احتياطية (${snap.id}).`,
    };
  }

  throw new Error(`نوع الاستعلام "${firstWord || rawSql.slice(0, 12)}" غير مدعوم في وحدة SQL.`);
}
