import React, { useRef, useState } from "react";
import { Download, Upload, ShieldCheck, AlertTriangle, FileJson, Lock } from "lucide-react";
import { apiRequest, ApiError } from "../../lib/api.ts";
import { useI18n } from "../../i18n.tsx";
import { BTN_DANGER, BTN_PRIMARY, BTN_TEAL, Field, INPUT_CLS, InlineAlert, Modal, formatDateTime } from "../ui.tsx";
import type { OfficeProfile } from "../../shared/types.ts";

interface BackupSummary {
  users: number;
  customers: number;
  candidates: number;
  requests: number;
  procedures: number;
  invoices: number;
  auditLogs?: number;
}

interface ParsedBackupEnvelope {
  format?: string;
  exportedAt?: string;
  officeName?: string;
  backup: Record<string, unknown>;
  summary: BackupSummary;
}

export function BackupRestoreTab({
  onOfficeUpdated,
  onRefreshUser,
  onToast,
}: {
  onOfficeUpdated?: (office: OfficeProfile) => void;
  onRefreshUser: () => Promise<void>;
  onToast: (tone: "success" | "error" | "info", msg: string) => void;
}) {
  const { lang, t } = useI18n();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [exporting, setExporting] = useState(false);
  const [lastExportInfo, setLastExportInfo] = useState<{
    exportedAt: string;
    summary: BackupSummary;
  } | null>(null);

  const [pendingRestore, setPendingRestore] = useState<ParsedBackupEnvelope | null>(null);
  const [restorePassword, setRestorePassword] = useState("");
  const [restoring, setRestoring] = useState(false);

  const handleExport = async () => {
    setExporting(true);
    try {
      const res = await apiRequest<{
        format: string;
        exportedAt: string;
        officeName: string;
        summary: BackupSummary;
        backup: Record<string, unknown>;
      }>("/settings/backup/export");

      const blob = new Blob([JSON.stringify(res, null, 2)], {
        type: "application/json;charset=utf-8",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
      a.href = url;
      a.download = `wasit-system-backup-${stamp}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      setLastExportInfo({ exportedAt: res.exportedAt, summary: res.summary });
      onToast(
        "success",
        t("تم تصدير وتحميل النسخة الاحتياطية الكاملة للنظام بنجاح", "Full system backup exported and downloaded")
      );
    } catch (err) {
      onToast(
        "error",
        err instanceof ApiError ? err.message : t("تعذر تصدير النسخة الاحتياطية", "Backup export failed")
      );
    } finally {
      setExporting(false);
    }
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    try {
      const rawText = await file.text();
      const json = JSON.parse(rawText) as Record<string, unknown>;
      const candidateBackup =
        json.backup && typeof json.backup === "object"
          ? (json.backup as Record<string, unknown>)
          : json;

      const requiredArrays = ["users", "roles", "customers", "candidates", "requests", "invoices", "auditLogs"];
      const missing = requiredArrays.filter((k) => !Array.isArray(candidateBackup[k]));
      if (!candidateBackup.office || typeof candidateBackup.office !== "object" || missing.length > 0) {
        onToast(
          "error",
          t(
            "الملف المختار لا يطابق بنية النسخة الاحتياطية المعتمدة لنظام وسيط التعاون",
            "Selected JSON file is not a valid WASIT backup"
          )
        );
        return;
      }

      const officeObj = candidateBackup.office as Record<string, unknown>;
      setPendingRestore({
        format: typeof json.format === "string" ? json.format : "WASIT_FULL_BACKUP",
        exportedAt: typeof json.exportedAt === "string" ? json.exportedAt : undefined,
        officeName:
          typeof json.officeName === "string"
            ? json.officeName
            : typeof officeObj.nameAr === "string"
              ? officeObj.nameAr
              : "",
        backup: candidateBackup,
        summary: {
          users: (candidateBackup.users as unknown[]).length,
          customers: (candidateBackup.customers as unknown[]).length,
          candidates: (candidateBackup.candidates as unknown[]).length,
          requests: (candidateBackup.requests as unknown[]).length,
          procedures: Array.isArray(candidateBackup.procedures) ? candidateBackup.procedures.length : 0,
          invoices: (candidateBackup.invoices as unknown[]).length,
          auditLogs: (candidateBackup.auditLogs as unknown[]).length,
        },
      });
      setRestorePassword("");
    } catch {
      onToast("error", t("تعذر قراءة ملف JSON — تأكد من سلامة الملف", "Failed to parse JSON backup file"));
    }
  };

  const handleConfirmRestore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingRestore) return;
    setRestoring(true);
    try {
      const res = await apiRequest<{
        success: boolean;
        office: OfficeProfile;
        summary: BackupSummary;
      }>("/settings/backup/restore", {
        method: "POST",
        body: {
          currentPassword: restorePassword,
          backup: pendingRestore.backup,
        },
      });
      setPendingRestore(null);
      setRestorePassword("");
      if (res.office && onOfficeUpdated) onOfficeUpdated(res.office);
      await onRefreshUser();
      onToast(
        "success",
        t(
          "تمت استعادة النسخة الاحتياطية بنجاح مع الحفاظ على جلستك الحالية وسجل التدقيق",
          "System backup restored successfully while preserving active Owner session"
        )
      );
    } catch (err) {
      onToast(
        "error",
        err instanceof ApiError ? err.message : t("فشلت عملية استعادة النسخة الاحتياطية", "Restore failed")
      );
    } finally {
      setRestoring(false);
    }
  };

  return (
    <div className="space-y-5">
      <InlineAlert tone="warn" title={t("صلاحية سيادية — مالك المكتب فقط", "Sovereign Permission — Office Owner Only")}>
        {t(
          "تشمل النسخة الاحتياطية بيانات المكتب والموظفين والعملاء والمرشحين وطلبات الاستقدام والإجراءات والحسابات وسجل التدقيق غير القابل للتعديل (مع استثناء رموز الجلسات النشطة).",
          "Backups cover office settings, staff, clients, candidates, requests, procedures, accounts, and the immutable audit log (excluding active session secrets)."
        )}
      </InlineAlert>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Export Card */}
        <section className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between gap-4">
          <div className="space-y-2.5">
            <div className="flex items-center gap-2 font-bold text-[#17243A]">
              <Download className="w-4 h-4 text-[#167D83]" />
              <span>{t("تصدير نسخة احتياطية كاملة (JSON)", "Export Full System Backup (JSON)")}</span>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              {t(
                "ينشئ ملف JSON مؤرخ ومختوم يمكن الاحتفاظ به في خزينة المكتب الآمنة واستخدامه لاستعادة الحالة الكاملة عند الحاجة.",
                "Generates a timestamped JSON archive for offline vault storage and verified point-in-time recovery."
              )}
            </p>
            {lastExportInfo && (
              <div className="border border-emerald-200 bg-emerald-50/70 rounded-lg p-3 text-xs space-y-1">
                <div className="font-bold text-emerald-900 flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>{t("آخر تصدير مكتمل:", "Last Export:")} {formatDateTime(lastExportInfo.exportedAt, lang)}</span>
                </div>
                <div className="text-emerald-800 tabular-nums">
                  {t("المستخدمون:", "Users:")} {lastExportInfo.summary.users} ·{" "}
                  {t("الطلبات:", "Requests:")} {lastExportInfo.summary.requests} ·{" "}
                  {t("الفواتير:", "Invoices:")} {lastExportInfo.summary.invoices}
                </div>
              </div>
            )}
          </div>
          <button type="button" onClick={() => void handleExport()} disabled={exporting} className={BTN_TEAL}>
            <Download className="w-4 h-4" />
            <span>
              {exporting ? t("جارٍ تجهيز الملف...", "Preparing Backup...") : t("تصدير النسخة الاحتياطية الآن", "Download System Backup")}
            </span>
          </button>
        </section>

        {/* Restore Card */}
        <section className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between gap-4">
          <div className="space-y-2.5">
            <div className="flex items-center gap-2 font-bold text-[#17243A]">
              <Upload className="w-4 h-4 text-rose-700" />
              <span>{t("استعادة النظام من نسخة احتياطية", "Restore System from JSON Backup")}</span>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              {t(
                "اختر ملف نسخة احتياطية بصيغة JSON للتحقق من سلامة بنيته وعرض ملخص السجلات قبل تأكيد الاستعادة بكلمة مرور مالك المكتب.",
                "Select a valid JSON backup file to inspect its schema and record counts before confirming restore with Owner password."
              )}
            </p>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={(e) => void handleFileSelected(e)}
              className="hidden"
            />
          </div>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className={BTN_PRIMARY}
          >
            <FileJson className="w-4 h-4" />
            <span>{t("اختيار ملف نسخة احتياطية للاستعادة", "Select Backup JSON File")}</span>
          </button>
        </section>
      </div>

      {/* Verification & Password Confirmation Modal */}
      <Modal
        open={Boolean(pendingRestore)}
        onClose={() => !restoring && setPendingRestore(null)}
        title={t("تأكيد استعادة النسخة الاحتياطية", "Confirm System Backup Restore")}
        subtitle={t("سيتم استبدال بيانات النظام الحالية بمحتوى النسخة المختارة.", "Current state will be replaced by the selected backup.")}
        maxWidth="max-w-lg"
      >
        {pendingRestore && (
          <form onSubmit={handleConfirmRestore} className="space-y-4">
            <div className="border border-amber-300 bg-amber-50/80 rounded-xl p-3.5 flex items-start gap-3 text-xs text-amber-950">
              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="font-bold">
                  {t("تنبيه هام قبل الاستعادة", "Important Pre-Restore Check")}
                </div>
                <p>
                  {t(
                    "تأكد من أخذ نسخة احتياطية من الحالة الحالية أولاً. ستبقى جلستك الحالية كمالك للمكتب نشطة تلقائياً.",
                    "Ensure you exported the current state first. Your active Office Owner session will be preserved automatically."
                  )}
                </p>
              </div>
            </div>

            <div className="border border-slate-200 rounded-xl p-3.5 bg-slate-50/70 text-xs space-y-1.5">
              <div className="font-bold text-[#17243A]">
                {t("ملخص محتوى الملف:", "Backup File Summary:")} {pendingRestore.officeName || "—"}
              </div>
              {pendingRestore.exportedAt && (
                <div className="text-slate-500">
                  {t("تاريخ التصدير:", "Exported At:")} {formatDateTime(pendingRestore.exportedAt, lang)}
                </div>
              )}
              <div className="grid grid-cols-3 gap-2 pt-1 tabular-nums">
                <div>{t("الموظفون:", "Users:")} <strong>{pendingRestore.summary.users}</strong></div>
                <div>{t("العملاء:", "Clients:")} <strong>{pendingRestore.summary.customers}</strong></div>
                <div>{t("المرشحون:", "Candidates:")} <strong>{pendingRestore.summary.candidates}</strong></div>
                <div>{t("الطلبات:", "Requests:")} <strong>{pendingRestore.summary.requests}</strong></div>
                <div>{t("الإجراءات:", "Procedures:")} <strong>{pendingRestore.summary.procedures}</strong></div>
                <div>{t("الفواتير:", "Invoices:")} <strong>{pendingRestore.summary.invoices}</strong></div>
              </div>
            </div>

            <Field label={t("أدخل كلمة مرور مالك المكتب لتنفيذ الاستعادة", "Enter Owner Current Password to Confirm")} required>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute top-2.5 start-3 pointer-events-none" />
                <input
                  type="password"
                  required
                  dir="ltr"
                  className={`${INPUT_CLS} ps-9`}
                  value={restorePassword}
                  onChange={(e) => setRestorePassword(e.target.value)}
                />
              </div>
            </Field>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPendingRestore(null)}
                disabled={restoring}
                className="px-3.5 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-[#17243A] cursor-pointer"
              >
                {t("إلغاء", "Cancel")}
              </button>
              <button type="submit" disabled={restoring} className={BTN_DANGER}>
                {restoring ? t("جارٍ الاستعادة...", "Restoring...") : t("تأكيد واستعادة النظام الآن", "Confirm & Restore System")}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
