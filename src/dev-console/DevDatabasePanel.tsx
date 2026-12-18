import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Database,
  Download,
  Edit3,
  History,
  Play,
  Plus,
  RotateCcw,
  Search,
  Table2,
  Terminal,
  Trash2,
} from "lucide-react";
import { devApiRequest, DevApiError } from "../core/security/authHelpers";
import type { DevVaultStatusResponse, SqlHistoryEntry } from "../shared/types";
import { DevVaultAuthModal, type VaultCredentialsPayload } from "./DevVaultAuthModal";

export interface DbHealthSummary {
  engine: string;
  status: string;
  uptimeSeconds: number;
  storageBytes: number;
  heapUsedMb: number;
  rssMb: number;
  totalTables: number;
  totalRows: number;
  tables: Array<{ name: string; labelAr: string; rowCount: number; readOnly: boolean }>;
}

interface SnapshotMeta {
  id: string;
  label: string;
  tableName: string;
  rowCount: number;
  triggerSql: string;
  createdAt: string;
  restoredAt: string | null;
}

interface SqlResultState {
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

interface DevDatabasePanelProps {
  dbHealth: DbHealthSummary;
  onRefreshOverview: () => Promise<void>;
  onNotify: (msg: string, tone?: "success" | "error") => void;
  vaultStatus: DevVaultStatusResponse | null;
  onGoToVaultSetup: () => void;
}

type PendingDbAction =
  | { type: "SAVE_ROW"; mode: "ADD" | "EDIT"; rowId?: string; payload: Record<string, unknown> }
  | { type: "DELETE_ROW"; rowId: string }
  | { type: "SQL"; sql: string; params: unknown[]; confirmDestructive: boolean }
  | { type: "RESTORE"; snapshotId: string };

const SQL_KEYWORDS = new Set([
  "SELECT",
  "FROM",
  "WHERE",
  "AND",
  "OR",
  "ORDER",
  "BY",
  "ASC",
  "DESC",
  "LIMIT",
  "INSERT",
  "INTO",
  "VALUES",
  "UPDATE",
  "SET",
  "DELETE",
  "SHOW",
  "TABLES",
  "DESCRIBE",
  "DESC",
  "TRUNCATE",
  "TABLE",
  "DROP",
  "ALTER",
  "IS",
  "NOT",
  "NULL",
  "LIKE",
  "ILIKE",
  "COUNT",
]);

function renderHighlightedSql(sql: string): React.ReactNode {
  const tokens = sql.split(/(\s+|,|'[^']*'|\$\d+|\(|\))/g);
  return tokens.map((tok, i) => {
    if (!tok) return null;
    if (SQL_KEYWORDS.has(tok.toUpperCase())) {
      return (
        <span key={i} className="text-sky-300 font-bold">
          {tok}
        </span>
      );
    }
    if (/^\$\d+$/.test(tok)) {
      return (
        <span key={i} className="text-amber-300 font-bold">
          {tok}
        </span>
      );
    }
    if (tok.startsWith("'") && tok.endsWith("'")) {
      return (
        <span key={i} className="text-emerald-300">
          {tok}
        </span>
      );
    }
    return <span key={i}>{tok}</span>;
  });
}

function formatCellValue(val: unknown): string {
  if (val === null || val === undefined) return "—";
  if (typeof val === "object") {
    const s = JSON.stringify(val);
    return s.length > 72 ? `${s.slice(0, 72)}…` : s;
  }
  const str = String(val);
  return str.length > 72 ? `${str.slice(0, 72)}…` : str;
}

export function DevDatabasePanel({ dbHealth, onRefreshOverview, onNotify, vaultStatus, onGoToVaultSetup }: DevDatabasePanelProps) {
  const [subTab, setSubTab] = useState<"explorer" | "sql">("explorer");
  const [pendingVaultAction, setPendingVaultAction] = useState<PendingDbAction | null>(null);
  const [vaultBusy, setVaultBusy] = useState(false);
  const [vaultError, setVaultError] = useState<string | null>(null);

  // Explorer state
  const [selectedTable, setSelectedTable] = useState<string>(dbHealth.tables[0]?.name || "users");
  const [tableSearch, setTableSearch] = useState("");
  const [tableData, setTableData] = useState<{
    table: { name: string; labelAr: string; readOnly: boolean; maskedFields: string[] };
    totalRows: number;
    totalMatched: number;
    columns: string[];
    rows: Record<string, unknown>[];
  } | null>(null);
  const [loadingTable, setLoadingTable] = useState(false);

  // Row editor modal state
  const [rowModal, setRowModal] = useState<{
    mode: "ADD" | "EDIT";
    rowId?: string;
    jsonText: string;
  } | null>(null);

  // SQL Console state
  const [sqlText, setSqlText] = useState("SELECT id, fullName, email, status FROM users LIMIT 20");
  const [paramsJson, setParamsJson] = useState("[]");
  const [sqlResult, setSqlResult] = useState<SqlResultState | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<{
    sql: string;
    params: unknown[];
    messageAr: string;
    affectedRowsEstimate: number;
  } | null>(null);
  const [sqlRunning, setSqlRunning] = useState(false);
  const [sqlHistory, setSqlHistory] = useState<SqlHistoryEntry[]>([]);
  const [snapshots, setSnapshots] = useState<SnapshotMeta[]>([]);

  const loadTable = async (tableName = selectedTable, query = tableSearch) => {
    setLoadingTable(true);
    try {
      const qs = new URLSearchParams();
      if (query.trim()) qs.set("q", query.trim());
      qs.set("limit", "60");
      const res = await devApiRequest<{
        table: { name: string; labelAr: string; readOnly: boolean; maskedFields: string[] };
        totalRows: number;
        totalMatched: number;
        columns: string[];
        rows: Record<string, unknown>[];
      }>(`/db/tables/${tableName}?${qs.toString()}`);
      setTableData(res);
    } catch (err) {
      onNotify(err instanceof DevApiError ? err.message : "تعذر قراءة بيانات الجدول.", "error");
    } finally {
      setLoadingTable(false);
    }
  };

  const loadSqlMeta = async () => {
    try {
      const res = await devApiRequest<{ history: SqlHistoryEntry[]; snapshots: SnapshotMeta[] }>("/sql/meta");
      setSqlHistory(res.history);
      setSnapshots(res.snapshots);
    } catch {
      // Ignore silent meta failure
    }
  };

  useEffect(() => {
    void loadTable(selectedTable, "");
  }, [selectedTable]);

  useEffect(() => {
    void loadSqlMeta();
  }, []);

  const handleSaveRowModal = () => {
    if (!rowModal) return;
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(rowModal.jsonText) as Record<string, unknown>;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("invalid");
      }
    } catch {
      onNotify("صيغة JSON غير صالحة. يرجى التحقق من الأقواس والفواصل.", "error");
      return;
    }

    setVaultError(null);
    setPendingVaultAction({
      type: "SAVE_ROW",
      mode: rowModal.mode,
      rowId: rowModal.rowId,
      payload: parsed,
    });
  };

  const handleDeleteRow = (rowId: string) => {
    setVaultError(null);
    setPendingVaultAction({ type: "DELETE_ROW", rowId });
  };

  const executeSql = (confirmDestructive = false) => {
    let parsedParams: unknown[] = [];
    const trimmedParams = paramsJson.trim();
    if (trimmedParams) {
      try {
        const p = JSON.parse(trimmedParams);
        if (!Array.isArray(p)) throw new Error("not-array");
        parsedParams = p;
      } catch {
        onNotify("معاملات الاستعلام (Params) يجب أن تكون مصفوفة JSON صالحة مثل: [\"ACTIVE\"]", "error");
        return;
      }
    }

    setVaultError(null);
    setPendingVaultAction({
      type: "SQL",
      sql: sqlText,
      params: parsedParams,
      confirmDestructive,
    });
  };

  const handleRestoreSnapshot = (snapshotId: string) => {
    setVaultError(null);
    setPendingVaultAction({ type: "RESTORE", snapshotId });
  };

  const executeDbVaultAction = async (creds: VaultCredentialsPayload) => {
    if (!pendingVaultAction) return;
    setVaultBusy(true);
    setVaultError(null);
    try {
      switch (pendingVaultAction.type) {
        case "SAVE_ROW": {
          if (pendingVaultAction.mode === "ADD") {
            const res = await devApiRequest<{ message: string }>(`/db/tables/${selectedTable}/rows`, {
              method: "POST",
              body: { row: pendingVaultAction.payload, ...creds },
            });
            onNotify(res.message, "success");
          } else if (pendingVaultAction.rowId) {
            const res = await devApiRequest<{ message: string }>(
              `/db/tables/${selectedTable}/rows/${encodeURIComponent(pendingVaultAction.rowId)}`,
              { method: "PATCH", body: { updates: pendingVaultAction.payload, ...creds } }
            );
            onNotify(res.message, "success");
          }
          setRowModal(null);
          await Promise.all([loadTable(), loadSqlMeta(), onRefreshOverview()]);
          break;
        }
        case "DELETE_ROW": {
          const res = await devApiRequest<{ message: string }>(
            `/db/tables/${selectedTable}/rows/${encodeURIComponent(pendingVaultAction.rowId)}`,
            { method: "DELETE", body: { ...creds } }
          );
          onNotify(res.message, "success");
          await Promise.all([loadTable(), loadSqlMeta(), onRefreshOverview()]);
          break;
        }
        case "SQL": {
          setSqlRunning(true);
          const res = await devApiRequest<SqlResultState>("/sql/execute", {
            method: "POST",
            body: {
              sql: pendingVaultAction.sql,
              params: pendingVaultAction.params,
              confirmDestructive: pendingVaultAction.confirmDestructive,
              ...creds,
            },
          });

          if (res.requiresConfirmation) {
            setPendingConfirm({
              sql: pendingVaultAction.sql,
              params: pendingVaultAction.params,
              messageAr: res.messageAr,
              affectedRowsEstimate: res.affectedRowsEstimate || 0,
            });
            break;
          }

          setPendingConfirm(null);
          setSqlResult(res);
          onNotify(res.messageAr, "success");
          await Promise.all([loadSqlMeta(), onRefreshOverview()]);
          if (res.kind === "MUTATION") {
            await loadTable();
          }
          break;
        }
        case "RESTORE": {
          const res = await devApiRequest<{ message: string }>(
            `/sql/snapshots/${pendingVaultAction.snapshotId}/restore`,
            { method: "POST", body: { ...creds } }
          );
          onNotify(res.message, "success");
          await Promise.all([loadTable(), loadSqlMeta(), onRefreshOverview()]);
          break;
        }
      }
      setPendingVaultAction(null);
    } catch (err) {
      setVaultError(err instanceof DevApiError ? err.message : "تعذر تنفيذ الإجراء عبر درع الخزنة.");
    } finally {
      setVaultBusy(false);
      setSqlRunning(false);
    }
  };

  const exportResult = (format: "json" | "csv") => {
    if (!sqlResult || sqlResult.rows.length === 0) return;
    let content = "";
    let mime = "application/json;charset=utf-8";
    if (format === "json") {
      content = JSON.stringify(sqlResult.rows, null, 2);
    } else {
      mime = "text/csv;charset=utf-8";
      const header = sqlResult.columns.join(",");
      const lines = sqlResult.rows.map((r) =>
        sqlResult.columns
          .map((c) => {
            const raw = r[c] === null || r[c] === undefined ? "" : typeof r[c] === "object" ? JSON.stringify(r[c]) : String(r[c]);
            return `"${raw.replace(/"/g, '""')}"`;
          })
          .join(",")
      );
      content = `\uFEFF${[header, ...lines].join("\n")}`;
    }

    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `wasit-sql-result-${Date.now()}.${format}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const visibleColumns = useMemo(() => {
    if (!tableData) return [];
    return tableData.columns.slice(0, 7);
  }, [tableData]);

  const storageKb = Math.round(dbHealth.storageBytes / 1024);

  return (
    <div className="space-y-5">
      {/* Database Health KPI Bar */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <div className="text-[11px] text-slate-500">محرك التخزين</div>
          <div className="text-xs font-bold text-[#17243A] mt-1">{dbHealth.engine}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <div className="text-[11px] text-slate-500">الجداول / السجلات</div>
          <div dir="ltr" className="text-base font-bold text-[#167D83] tabular-nums mt-1 text-right">
            {dbHealth.totalTables} / {dbHealth.totalRows.toLocaleString("en-US")}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <div className="text-[11px] text-slate-500">حجم ملف التخزين</div>
          <div dir="ltr" className="text-base font-bold text-[#17243A] tabular-nums mt-1 text-right">
            {storageKb.toLocaleString("en-US")} KB
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <div className="text-[11px] text-slate-500">ذاكرة الخادم (Heap / RSS)</div>
          <div dir="ltr" className="text-base font-bold text-[#17243A] tabular-nums mt-1 text-right">
            {dbHealth.heapUsedMb} / {dbHealth.rssMb} MB
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <div className="text-[11px] text-slate-500">النسخ الاحتياطية التلقائية</div>
          <div dir="ltr" className="text-base font-bold text-[#D69A36] tabular-nums mt-1 text-right">
            {snapshots.length} Snapshots
          </div>
        </div>
      </div>

      {/* Sub-Tabs Switcher */}
      <div className="flex items-center gap-2 border-b border-slate-200 pb-3">
        <button
          type="button"
          onClick={() => setSubTab("explorer")}
          className={`px-4 py-2 rounded-lg text-xs font-semibold flex items-center gap-2 cursor-pointer ${
            subTab === "explorer"
              ? "bg-[#17243A] text-white"
              : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-50"
          }`}
        >
          <Table2 className="w-4 h-4" />
          <span>مستكشف الجداول والسجلات (CRUD)</span>
        </button>
        <button
          type="button"
          onClick={() => setSubTab("sql")}
          className={`px-4 py-2 rounded-lg text-xs font-semibold flex items-center gap-2 cursor-pointer ${
            subTab === "sql"
              ? "bg-[#17243A] text-white"
              : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-50"
          }`}
        >
          <Terminal className="w-4 h-4" />
          <span>وحدة أوامر SQL المحمية (Parameterized)</span>
        </button>
      </div>

      {subTab === "explorer" ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Tables List */}
          <div className="lg:col-span-3 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center gap-2">
              <Database className="w-4 h-4 text-[#167D83]" />
              <span className="text-xs font-bold text-[#17243A]">جداول قاعدة البيانات</span>
            </div>
            <div className="divide-y divide-slate-100 max-h-[540px] overflow-y-auto">
              {dbHealth.tables.map((t) => {
                const active = selectedTable === t.name;
                return (
                  <button
                    key={t.name}
                    type="button"
                    onClick={() => {
                      setSelectedTable(t.name);
                      setTableSearch("");
                    }}
                    className={`w-full px-3.5 py-2.5 flex items-center justify-between text-right text-xs transition-colors cursor-pointer ${
                      active ? "bg-[#167D83]/10 text-[#17243A] font-bold" : "hover:bg-slate-50 text-slate-700"
                    }`}
                  >
                    <div>
                      <div>{t.labelAr}</div>
                      <div dir="ltr" className="text-[11px] font-mono text-slate-400 text-right">
                        {t.name}
                      </div>
                    </div>
                    <span
                      dir="ltr"
                      className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-mono text-[11px] tabular-nums"
                    >
                      {t.rowCount}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Table Rows Grid */}
          <div className="lg:col-span-9 bg-white border border-slate-200 rounded-xl p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-[#17243A]">
                  {tableData?.table.labelAr || selectedTable}{" "}
                  <span dir="ltr" className="font-mono text-xs text-slate-500">
                    ({selectedTable})
                  </span>
                </h3>
                <p className="text-[11px] text-slate-500">
                  {tableData?.table.readOnly
                    ? "جدول محمي للقراءة فقط لضمان سلامة سجل التدقيق غير القابل للتعديل."
                    : "يتم حفظ نسخة احتياطية تلقائية للجدول قبل أي إضافة أو تعديل أو حذف."}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={tableSearch}
                    onChange={(e) => setTableSearch(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") void loadTable(selectedTable, tableSearch);
                    }}
                    placeholder="بحث داخل الجدول..."
                    className="pr-8 pl-3 py-1.5 text-xs rounded-lg border border-slate-300 w-48"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => void loadTable(selectedTable, tableSearch)}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold cursor-pointer"
                >
                  بحث
                </button>
                {!tableData?.table.readOnly && (
                  <button
                    type="button"
                    onClick={() =>
                      setRowModal({
                        mode: "ADD",
                        jsonText: JSON.stringify({ title: "", notes: "" }, null, 2),
                      })
                    }
                    className="px-3 py-1.5 rounded-lg bg-[#167D83] hover:bg-[#12686D] text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>إضافة سجل</span>
                  </button>
                )}
              </div>
            </div>

            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-xs text-right border-collapse">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    {visibleColumns.map((col) => (
                      <th key={col} dir="ltr" className="px-3 py-2.5 font-mono font-semibold text-left">
                        {col}
                      </th>
                    ))}
                    {!tableData?.table.readOnly && <th className="px-3 py-2.5 text-center">إجراءات</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loadingTable ? (
                    <tr>
                      <td colSpan={visibleColumns.length + 1} className="p-6 text-center text-slate-400">
                        جارٍ تحميل السجلات...
                      </td>
                    </tr>
                  ) : !tableData || tableData.rows.length === 0 ? (
                    <tr>
                      <td colSpan={visibleColumns.length + 1} className="p-6 text-center text-slate-400">
                        لا توجد سجلات مطابقة في هذا الجدول.
                      </td>
                    </tr>
                  ) : (
                    tableData.rows.map((row, idx) => {
                      const rowId = String(row.id ?? idx);
                      return (
                        <tr key={rowId} className="hover:bg-slate-50/70">
                          {visibleColumns.map((col) => (
                            <td
                              key={col}
                              className="px-3 py-2 text-slate-700 font-mono text-[11px] max-w-[200px] truncate"
                              title={formatCellValue(row[col])}
                            >
                              {formatCellValue(row[col])}
                            </td>
                          ))}
                          {!tableData.table.readOnly && (
                            <td className="px-3 py-2 text-center whitespace-nowrap">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setRowModal({
                                      mode: "EDIT",
                                      rowId,
                                      jsonText: JSON.stringify(row, null, 2),
                                    })
                                  }
                                  className="p-1.5 rounded text-[#167D83] hover:bg-[#167D83]/10 cursor-pointer"
                                  title="تعديل JSON"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteRow(rowId)}
                                  className="p-1.5 rounded text-rose-600 hover:bg-rose-50 cursor-pointer"
                                  title="حذف السجل"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          )}
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        /* Guarded SQL Console Tab */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-8 space-y-4">
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-[#17243A]">محرر استعلامات SQL المحمي</h3>
                <div className="flex flex-wrap items-center gap-1.5">
                  {[
                    { label: "SHOW TABLES", q: "SHOW TABLES", p: "[]" },
                    { label: "SELECT users", q: "SELECT id, fullName, email, status FROM users LIMIT 20", p: "[]" },
                    { label: "COUNT requests", q: "SELECT COUNT(*) FROM requests", p: "[]" },
                    {
                      label: "Parameterized WHERE",
                      q: "SELECT id, code, status FROM requests WHERE status = $1 LIMIT 20",
                      p: '["OPEN"]',
                    },
                  ].map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => {
                        setSqlText(preset.q);
                        setParamsJson(preset.p);
                        setPendingConfirm(null);
                      }}
                      className="px-2.5 py-1 rounded bg-slate-100 hover:bg-slate-200 text-[11px] font-mono text-slate-700 cursor-pointer"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Syntax Highlighted Live Preview */}
              <div
                dir="ltr"
                className="p-3 rounded-lg bg-[#0F1828] text-slate-100 font-mono text-xs leading-relaxed whitespace-pre-wrap break-all min-h-[44px]"
              >
                {renderHighlightedSql(sqlText)}
              </div>

              <textarea
                dir="ltr"
                rows={4}
                value={sqlText}
                onChange={(e) => {
                  setSqlText(e.target.value);
                  setPendingConfirm(null);
                }}
                placeholder="SELECT * FROM customers LIMIT 20"
                className="w-full p-3 rounded-lg border border-slate-300 font-mono text-xs focus:outline-none focus:border-[#167D83]"
              />

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                <div className="sm:col-span-8">
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    معاملات الربط الآمن ($1, $2...) بصيغة مصفوفة JSON
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={paramsJson}
                    onChange={(e) => setParamsJson(e.target.value)}
                    placeholder='["ACTIVE", 10]'
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300"
                  />
                </div>
                <div className="sm:col-span-4 flex justify-end">
                  <button
                    type="button"
                    disabled={sqlRunning}
                    onClick={() => void executeSql(false)}
                    className="w-full py-2 px-4 rounded-lg bg-[#167D83] hover:bg-[#12686D] disabled:opacity-60 text-white text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>{sqlRunning ? "جارٍ التنفيذ..." : "تنفيذ الاستعلام"}</span>
                  </button>
                </div>
              </div>

              {/* Safety Guard Confirmation Alert */}
              {pendingConfirm && (
                <div className="p-4 rounded-lg bg-amber-50 border border-amber-300 space-y-3">
                  <div className="flex items-start gap-2.5 text-amber-900">
                    <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5 text-amber-700" />
                    <div className="text-xs space-y-1">
                      <div className="font-bold">حماية التنفيذ التدميري (Safety Guard)</div>
                      <p>{pendingConfirm.messageAr}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={sqlRunning}
                      onClick={() => void executeSql(true)}
                      className="px-3.5 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer"
                    >
                      تأكيد أخذ نسخة احتياطية وتنفيذ التعديل
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingConfirm(null)}
                      className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 cursor-pointer"
                    >
                      إلغاء
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* SQL Results Table */}
            {sqlResult && (
              <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs">
                    <span className="font-bold text-[#17243A]">{sqlResult.messageAr}</span>
                    <span dir="ltr" className="mr-2 font-mono text-slate-500 tabular-nums">
                      ({sqlResult.durationMs}ms)
                    </span>
                  </div>
                  {sqlResult.rows.length > 0 && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => exportResult("csv")}
                        className="px-2.5 py-1 rounded border border-slate-200 hover:bg-slate-50 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>CSV</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => exportResult("json")}
                        className="px-2.5 py-1 rounded border border-slate-200 hover:bg-slate-50 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>JSON</span>
                      </button>
                    </div>
                  )}
                </div>

                {sqlResult.columns.length > 0 && (
                  <div className="overflow-x-auto border border-slate-200 rounded-lg max-h-80">
                    <table className="w-full text-xs text-right border-collapse">
                      <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                        <tr>
                          {sqlResult.columns.map((c) => (
                            <th key={c} dir="ltr" className="px-3 py-2 font-mono font-semibold text-left">
                              {c}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {sqlResult.rows.map((r, i) => (
                          <tr key={i} className="hover:bg-slate-50">
                            {sqlResult.columns.map((c) => (
                              <td key={c} className="px-3 py-2 font-mono text-[11px] text-slate-700">
                                {formatCellValue(r[c])}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Right Sidebar: Snapshots & Query History */}
          <div className="lg:col-span-4 space-y-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
              <div className="flex items-center gap-2">
                <RotateCcw className="w-4 h-4 text-[#D69A36]" />
                <h4 className="text-xs font-bold text-[#17243A]">
                  النسخ الاحتياطية التلقائية للجداول ({snapshots.length})
                </h4>
              </div>
              <div className="divide-y divide-slate-100 max-h-56 overflow-y-auto border border-slate-200 rounded-lg">
                {snapshots.length === 0 ? (
                  <div className="p-4 text-center text-[11px] text-slate-400">
                    تُحفظ تلقائياً قبل أي أمر تعديل أو حذف.
                  </div>
                ) : (
                  snapshots.map((snap) => (
                    <div key={snap.id} className="p-2.5 flex items-center justify-between gap-2 text-[11px]">
                      <div className="min-w-0">
                        <div dir="ltr" className="font-mono font-bold text-[#17243A] text-right">
                          {snap.id} ({snap.tableName})
                        </div>
                        <div className="text-slate-500 truncate">{snap.rowCount} سجل</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleRestoreSnapshot(snap.id)}
                        className="px-2.5 py-1 rounded bg-[#17243A] hover:bg-[#1E2F4C] text-white font-semibold shrink-0 cursor-pointer"
                      >
                        استعادة
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
              <div className="flex items-center gap-2">
                <History className="w-4 h-4 text-[#167D83]" />
                <h4 className="text-xs font-bold text-[#17243A]">سجل الاستعلامات الأخيرة</h4>
              </div>
              <div className="divide-y divide-slate-100 max-h-56 overflow-y-auto border border-slate-200 rounded-lg">
                {sqlHistory.length === 0 ? (
                  <div className="p-4 text-center text-[11px] text-slate-400">لا يوجد سجل استعلامات بعد.</div>
                ) : (
                  sqlHistory.slice(0, 15).map((h) => (
                    <button
                      key={h.id}
                      type="button"
                      onClick={() => setSqlText(h.sql)}
                      className="w-full text-right p-2.5 hover:bg-slate-50 text-[11px] space-y-1 cursor-pointer"
                    >
                      <div dir="ltr" className="font-mono text-slate-800 truncate text-left">
                        {h.sql}
                      </div>
                      <div className="flex items-center justify-between text-slate-400">
                        <span className={h.success ? "text-emerald-700" : "text-rose-600"}>
                          {h.success ? `${h.rowCount} rows` : "ERROR"}
                        </span>
                        <span dir="ltr" className="tabular-nums">
                          {new Date(h.executedAt).toLocaleTimeString("en-GB")}
                        </span>
                      </div>
                    </button>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Row Add / Edit Modal */}
      {rowModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-xl p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-bold text-[#17243A]">
                {rowModal.mode === "ADD"
                  ? `إضافة سجل جديد في جدول ${selectedTable}`
                  : `تعديل السجل (${rowModal.rowId}) في جدول ${selectedTable}`}
              </h3>
              <button
                type="button"
                onClick={() => setRowModal(null)}
                className="text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                إغلاق
              </button>
            </div>

            <textarea
              dir="ltr"
              rows={12}
              value={rowModal.jsonText}
              onChange={(e) => setRowModal({ ...rowModal, jsonText: e.target.value })}
              className="w-full p-3 font-mono text-xs rounded-lg border border-slate-300 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#167D83]"
            />

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setRowModal(null)}
                className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={() => void handleSaveRowModal()}
                className="px-4 py-2 rounded-lg bg-[#167D83] hover:bg-[#12686D] text-white text-xs font-semibold cursor-pointer"
              >
                حفظ التغييرات مع نسخة احتياطية تلقائية
              </button>
            </div>
          </div>
        </div>
      )}

      <DevVaultAuthModal
        open={Boolean(pendingVaultAction)}
        actionTitle={
          pendingVaultAction?.type === "SQL"
            ? "تنفيذ استعلام SQL محمي"
            : pendingVaultAction?.type === "RESTORE"
              ? "استعادة نسخة احتياطية للجدول"
              : pendingVaultAction?.type === "DELETE_ROW"
                ? "حذف سجل من الجدول"
                : "تعديل بيانات الجدول"
        }
        actionDescription="جميع عمليات الكتابة على قاعدة البيانات واستعلامات SQL واستعادة النسخ تتطلب التحقق عبر مفتاح الخزنة ورمز TOTP."
        dangerTone={pendingVaultAction?.type === "DELETE_ROW" || pendingVaultAction?.type === "RESTORE" ? "danger" : "warning"}
        vaultStatus={vaultStatus}
        busy={vaultBusy}
        errorMessage={vaultError}
        onClose={() => {
          if (!vaultBusy) {
            setPendingVaultAction(null);
            setVaultError(null);
          }
        }}
        onGoToVaultSetup={onGoToVaultSetup}
        onConfirm={executeDbVaultAction}
      />
    </div>
  );
}
