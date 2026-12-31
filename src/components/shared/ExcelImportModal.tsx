import React, { useRef, useState } from "react";
import {
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Upload,
  AlertTriangle,
  X,
} from "lucide-react";
import { Modal } from "../ui";
import {
  ExcelColumnDef,
  ParsedImportResult,
  downloadExcelTemplate,
  parseSpreadsheetFile,
} from "../../shared/excelEngine";
import { toLatinDigits } from "../../shared/latinDigits";

export interface ExcelImportModalProps<T = Record<string, unknown>> {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  templateFilename: string;
  sheetName: string;
  columns: ExcelColumnDef<T>[];
  rowValidator?: (
    mapped: Record<string, unknown>,
    raw: Record<string, string>,
    rowNumber: number
  ) => string[];
  onCommit: (validRows: T[]) => Promise<{ importedCount: number; message?: string } | void>;
  onToast?: (type: "success" | "error" | "info", message: string) => void;
}

export function ExcelImportModal<T = Record<string, unknown>>({
  open,
  onClose,
  title,
  subtitle,
  templateFilename,
  sheetName,
  columns,
  rowValidator,
  onCommit,
  onToast,
}: ExcelImportModalProps<T>) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [parsing, setParsing] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [result, setResult] = useState<ParsedImportResult<T> | null>(null);

  const resetState = () => {
    setResult(null);
    setParseError(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleClose = () => {
    if (committing) return;
    resetState();
    onClose();
  };

  const handleDownloadTemplate = async () => {
    try {
      await downloadExcelTemplate({
        filename: templateFilename,
        sheetName,
        columns,
      });
      onToast?.("success", "تم تحميل قالب الإكسل الجاهز (.xlsx) بنجاح");
    } catch (err) {
      onToast?.("error", err instanceof Error ? err.message : "تعذر إنشاء قالب الإكسل");
    }
  };

  const handleFile = async (file: File) => {
    setParsing(true);
    setParseError(null);
    try {
      const parsed = await parseSpreadsheetFile<T>(file, columns, rowValidator);
      setResult(parsed);
      if (parsed.totalRows === 0) {
        setParseError("لم يتم العثور على صفوف بيانات صالحة داخل الملف.");
      }
    } catch (err) {
      setResult(null);
      setParseError(err instanceof Error ? err.message : "تعذر قراءة الملف المرفق");
    } finally {
      setParsing(false);
    }
  };

  const handleCommit = async () => {
    if (!result || result.validRows.length === 0) return;
    setCommitting(true);
    try {
      const validMapped = result.validRows.map((r) => r.mapped);
      const res = await onCommit(validMapped);
      const count = res && typeof res.importedCount === "number" ? res.importedCount : validMapped.length;
      onToast?.(
        "success",
        res?.message || `تم استيراد ${toLatinDigits(count)} صف بنجاح`
      );
      resetState();
      onClose();
    } catch (err) {
      onToast?.("error", err instanceof Error ? err.message : "فشل اعتماد الاستيراد");
    } finally {
      setCommitting(false);
    }
  };

  const previewCols = columns.slice(0, 6);

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title={title}
      subtitle={subtitle || "يدعم ملفات Excel (.xlsx / .xls) وملفات CSV العربية متعددة الأعمدة"}
      maxWidth="max-w-4xl"
    >
      <div className="space-y-4">
        {/* Top Action Bar: Template Download + File Picker */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-teal-200/80 bg-teal-50/60 p-3.5">
          <div className="flex items-center gap-2.5 text-xs text-teal-900">
            <FileSpreadsheet className="h-5 w-5 shrink-0 text-teal-700" />
            <div>
              <p className="font-bold">لضمان تطابق الأعمدة 100%</p>
              <p className="text-teal-700/90">
                حمّل قالب الإكسل الجاهز، املأ البيانات ثم ارفع الملف للمعاينة والتحقق قبل الحفظ.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleDownloadTemplate}
            className="inline-flex items-center gap-1.5 rounded-xl border border-teal-300 bg-white px-3.5 py-2 text-xs font-bold text-teal-800 shadow-xs transition hover:bg-teal-50 active:scale-[0.98]"
          >
            <Download className="h-4 w-4 text-teal-700" />
            <span>تحميل قالب اكسل جاهز (.xlsx)</span>
          </button>
        </div>

        {/* File Dropzone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
          onDrop={(e) => {
            e.preventDefault();
            e.stopPropagation();
            const f = e.dataTransfer.files?.[0];
            if (f) void handleFile(f);
          }}
          onClick={() => fileInputRef.current?.click()}
          className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50/70 px-4 py-6 text-center transition hover:border-teal-500 hover:bg-teal-50/30"
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls,.csv,.tsv"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleFile(f);
            }}
          />
          <Upload className="h-7 w-7 text-teal-700" />
          <div className="text-sm font-bold text-slate-800">
            {parsing ? "جاري تحليل الملف وقراءة الأعمدة..." : "اسحب ملف (.xlsx / .xls / .csv) هنا أو اضغط للاختيار"}
          </div>
          <p className="text-xs text-slate-500">
            يتم تحويل الأرقام تلقائياً إلى الإنجليزية (0-9) وفحص صحة كل صف قبل الاعتماد
          </p>
        </div>

        {parseError && (
          <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{parseError}</span>
          </div>
        )}

        {/* Pre-Import Preview & Validation Table */}
        {result && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs">
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-bold text-slate-800">{result.fileName}</span>
                <span className="rounded-lg bg-slate-100 px-2.5 py-1 font-semibold text-slate-700">
                  الإجمالي: {toLatinDigits(result.totalRows)}
                </span>
                <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-700 border border-emerald-200">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  صالح: {toLatinDigits(result.validRows.length)}
                </span>
                {result.invalidRows.length > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-lg bg-rose-50 px-2.5 py-1 font-semibold text-rose-700 border border-rose-200">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    أخطاء: {toLatinDigits(result.invalidRows.length)}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={resetState}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-slate-500 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-3.5 w-3.5" />
                <span>مسح</span>
              </button>
            </div>

            <div className="max-h-72 overflow-auto rounded-xl border border-slate-200 bg-white">
              <table className="w-full text-right text-xs">
                <thead className="sticky top-0 z-10 bg-teal-700 text-white">
                  <tr>
                    <th className="px-3 py-2 font-bold">#</th>
                    <th className="px-3 py-2 font-bold">الحالة</th>
                    {previewCols.map((col) => (
                      <th key={col.key} className="px-3 py-2 font-bold whitespace-nowrap">
                        {col.header}
                      </th>
                    ))}
                    <th className="px-3 py-2 font-bold">ملاحظات التحقق</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {result.allRows.slice(0, 100).map((row) => (
                    <tr
                      key={row.rowNumber}
                      className={row.isValid ? "hover:bg-slate-50" : "bg-rose-50/50"}
                    >
                      <td className="px-3 py-2 font-mono text-slate-500">
                        {toLatinDigits(row.rowNumber)}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        {row.isValid ? (
                          <span className="inline-flex items-center gap-1 rounded-md bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800">
                            صالح
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-md bg-rose-100 px-2 py-0.5 text-[11px] font-bold text-rose-800">
                            خطأ
                          </span>
                        )}
                      </td>
                      {previewCols.map((col) => (
                        <td
                          key={col.key}
                          className="max-w-[160px] truncate px-3 py-2 text-slate-700"
                        >
                          {toLatinDigits(
                            String((row.mapped as Record<string, unknown>)[col.key] ?? "")
                          ) || "-"}
                        </td>
                      ))}
                      <td className="px-3 py-2 text-rose-700">
                        {row.errors.length > 0 ? row.errors.join(" • ") : "جاهز للاستيراد"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-3">
          <button
            type="button"
            onClick={handleClose}
            disabled={committing}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            إلغاء
          </button>
          <button
            type="button"
            onClick={handleCommit}
            disabled={committing || !result || result.validRows.length === 0}
            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-5 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50 active:scale-[0.98]"
          >
            <CheckCircle2 className="h-4 w-4" />
            <span>
              {committing
                ? "جاري الاستيراد..."
                : `اعتماد واستيراد (${toLatinDigits(result?.validRows.length || 0)} صف)`}
            </span>
          </button>
        </div>
      </div>
    </Modal>
  );
}

