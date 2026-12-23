import React, { useRef, useState } from "react";
import {
  AlertOctagon,
  CheckCircle2,
  Download,
  FileJson,
  FolderSync,
  HardDriveDownload,
  HardDriveUpload,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { devApiRequest, DevApiError } from "../core/security/authHelpers";
import type {
  DevVaultStatusResponse,
  GranularResetMode,
  GranularResetModuleKey,
} from "../shared/types";
import { DevVaultAuthModal, type VaultCredentialsPayload } from "./DevVaultAuthModal";

interface DevSystemResetBackupPanelProps {
  vaultStatus: DevVaultStatusResponse | null;
  onRefreshVault: () => Promise<void>;
  onRefreshOverview: () => Promise<void>;
  onGoToVaultSetup: () => void;
  onNotify: (msg: string, tone?: "success" | "error") => void;
}

const SELECTIVE_MODULE_ITEMS: Array<{
  key: GranularResetModuleKey;
  label: string;
  desc: string;
}> = [
  { key: "requests", label: "طلبات الاستقدام", desc: "مسح سجل الطلبات وتصفير عدّاد الطلبات." },
  { key: "candidates", label: "المرشحون", desc: "مسح بطاقات المرشحين والملفات المرتبطة بهم." },
  { key: "customers", label: "العملاء", desc: "مسح قائمة العملاء وتصفير عدّاد العملاء." },
  { key: "interviews_matching", label: "المقابلات والمطابقة", desc: "مسح العروض والحجوزات والمقابلات." },
  { key: "procedures", label: "الإجراءات الخارجية", desc: "مسح مسارات الإجراءات والتتبع الخارجي." },
  { key: "finance", label: "الحسابات والفواتير", desc: "مسح عروض الأسعار والفواتير والدفعات والمصروفات والسندات." },
  { key: "reports_audit", label: "التقارير وسجل التدقيق", desc: "مسح التقارير المخصصة وسجل تدقيق المكتب." },
  { key: "notifications_recycle", label: "الإشعارات وسلة المهملات", desc: "مسح الإشعارات والصادر والتذكيرات وسلة المهملات." },
];

type PendingSystemAction =
  | { type: "GRANULAR_RESET" }
  | { type: "BACKUP_EXPORT" }
  | { type: "BACKUP_RESTORE" };

function triggerJsonFileDownload(data: unknown, filename: string): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function DevSystemResetBackupPanel({
  vaultStatus,
  onRefreshVault,
  onRefreshOverview,
  onGoToVaultSetup,
  onNotify,
}: DevSystemResetBackupPanelProps) {
  // Granular Reset state
  const [resetMode, setResetMode] = useState<GranularResetMode>("SELECTIVE_MODULES");
  const [selectedModules, setSelectedModules] = useState<GranularResetModuleKey[]>([]);
  const [confirmationText, setConfirmationText] = useState("");
  const [lastResetResult, setLastResetResult] = useState<{
    message: string;
    clearedSummary: string[];
    backupFilename: string;
  } | null>(null);

  // Backup Restore state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [restoreFileName, setRestoreFileName] = useState<string | null>(null);
  const [parsedBackup, setParsedBackup] = useState<Record<string, unknown> | null>(null);
  const [restorePreview, setRestorePreview] = useState<{
    exportedAt: string;
    officeNameAr: string;
    users: number;
    customers: number;
    candidates: number;
    requests: number;
    hasSignature: boolean;
  } | null>(null);
  const [restoreParseError, setRestoreParseError] = useState<string | null>(null);

  // Vault Modal state
  const [pendingAction, setPendingAction] = useState<PendingSystemAction | null>(null);
  const [vaultModalBusy, setVaultModalBusy] = useState(false);
  const [vaultModalError, setVaultModalError] = useState<string | null>(null);

  const toggleModule = (key: GranularResetModuleKey) => {
    setSelectedModules((prev) =>
      prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key]
    );
  };

  const handleRequestReset = (e: React.FormEvent) => {
    e.preventDefault();
    if (resetMode === "SELECTIVE_MODULES" && selectedModules.length === 0) {
      onNotify("يرجى تحديد قسم واحد على الأقل للتهيئة الانتقائية.", "error");
      return;
    }
    if (confirmationText.trim() !== "RESET-WASIT") {
      onNotify('يرجى كتابة عبارة التأكيد "RESET-WASIT" بدقة قبل التنفيذ.', "error");
      return;
    }
    setVaultModalError(null);
    setPendingAction({ type: "GRANULAR_RESET" });
  };

  const handleBackupFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setRestoreParseError(null);
    setParsedBackup(null);
    setRestorePreview(null);
    const file = e.target.files?.[0];
    if (!file) {
      setRestoreFileName(null);
      return;
    }
    setRestoreFileName(file.name);
    try {
      const text = await file.text();
      const json = JSON.parse(text) as Record<string, unknown>;
      if (json.format !== "WASIT_AGENCY_BACKUP_V2" || !json.agencyState || typeof json.agencyState !== "object") {
        setRestoreParseError(
          "صيغة الملف غير متوافقة! يجب رفع ملف نسخة احتياطية رسمي بصيغة WASIT_AGENCY_BACKUP_V2."
        );
        return;
      }
      const st = json.agencyState as Record<string, unknown>;
      const office = (st.office || {}) as Record<string, unknown>;
      setParsedBackup(json);
      setRestorePreview({
        exportedAt: String(json.exportedAt || "—"),
        officeNameAr: String(office.nameAr || "غير مسمى"),
        users: Array.isArray(st.users) ? st.users.length : 0,
        customers: Array.isArray(st.customers) ? st.customers.length : 0,
        candidates: Array.isArray(st.candidates) ? st.candidates.length : 0,
        requests: Array.isArray(st.requests) ? st.requests.length : 0,
        hasSignature: typeof json.integritySha256 === "string" && json.integritySha256.length === 64,
      });
    } catch {
      setRestoreParseError("تعذر قراءة الملف كـ JSON صالح. تأكد من سلامة ملف النسخة الاحتياطية.");
    }
  };

  const executeVaultConfirmedAction = async (creds: VaultCredentialsPayload) => {
    if (!pendingAction) return;
    setVaultModalBusy(true);
    setVaultModalError(null);

    try {
      if (pendingAction.type === "GRANULAR_RESET") {
        const res = await devApiRequest<{
          message: string;
          clearedSummary: string[];
          emergencyBackupFilename: string;
          emergencyBackup: Record<string, unknown>;
        }>("/system/reset", {
          method: "POST",
          body: {
            ...creds,
            mode: resetMode,
            modules: resetMode === "SELECTIVE_MODULES" ? selectedModules : undefined,
            confirmationText: confirmationText.trim(),
          },
        });

        // Automatic pre-reset emergency backup download to developer device
        if (res.emergencyBackup) {
          triggerJsonFileDownload(res.emergencyBackup, res.emergencyBackupFilename);
        }

        setLastResetResult({
          message: res.message,
          clearedSummary: res.clearedSummary,
          backupFilename: res.emergencyBackupFilename,
        });
        setConfirmationText("");
        setSelectedModules([]);
        onNotify(res.message, "success");
        await onRefreshOverview();
      } else if (pendingAction.type === "BACKUP_EXPORT") {
        const res = await devApiRequest<{
          filename: string;
          backup: Record<string, unknown>;
          message: string;
        }>("/backup/export", {
          method: "POST",
          body: { ...creds },
        });
        triggerJsonFileDownload(res.backup, res.filename);
        onNotify(res.message, "success");
      } else if (pendingAction.type === "BACKUP_RESTORE") {
        if (!parsedBackup) {
          setVaultModalError("لا يوجد ملف نسخة احتياطية محمّل للاستعادة.");
          return;
        }
        const res = await devApiRequest<{ message: string }>("/backup/restore", {
          method: "POST",
          body: {
            ...creds,
            backup: parsedBackup,
          },
        });
        setParsedBackup(null);
        setRestorePreview(null);
        setRestoreFileName(null);
        if (fileInputRef.current) fileInputRef.current.value = "";
        onNotify(res.message, "success");
        await onRefreshOverview();
      }

      setPendingAction(null);
      await onRefreshVault();
    } catch (err) {
      const msg = err instanceof DevApiError ? err.message : "فشل تنفيذ العملية عبر درع الخزنة.";
      setVaultModalError(msg);
      await onRefreshVault();
    } finally {
      setVaultModalBusy(false);
    }
  };

  const modalMeta = (() => {
    switch (pendingAction?.type) {
      case "GRANULAR_RESET":
        return {
          title:
            resetMode === "FULL_FACTORY"
              ? "تأكيد تهيئة النظام بالكامل (إعداد المصنع)"
              : resetMode === "REOPEN_SETUP_WIZARD"
                ? "تأكيد إعادة فتح معالج تهيئة المكتب"
                : `تأكيد التهيئة الانتقائية (${selectedModules.length} أقسام)`,
          desc: "سيتم تلقائياً تنزيل نسخة احتياطية طارئة JSON قبل التنفيذ، مع الحفاظ التام على بوابة المطور ودرع الخزنة وسجل التدقيق الأمني.",
          tone: "danger" as const,
        };
      case "BACKUP_EXPORT":
        return {
          title: "تنزيل نسخة احتياطية كاملة (JSON)",
          desc: "تصدير لقطة كاملة لجميع بيانات المكتب وإعداداته مع حجب أسرار بوابة المطور وجلساتها.",
          tone: "primary" as const,
        };
      case "BACKUP_RESTORE":
        return {
          title: "استعادة نسخة احتياطية كاملة",
          desc: "سيتم فحص هيكل الملف وتوقيع SHA-256 واستعادة حالة المكتب مع الحفاظ الكامل على بيانات المطور والخزنة الحالية.",
          tone: "warning" as const,
        };
      default:
        return { title: "", desc: "", tone: "primary" as const };
    }
  })();

  return (
    <div className="space-y-6">
      {/* Vault Readiness Warning Banner if not configured yet */}
      {vaultStatus && !vaultStatus.vaultReady && (
        <div className="p-4 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs">
            <ShieldAlert className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <div className="font-bold">درع الخزنة غير مكتمل الإعداد بعد</div>
              <p className="mt-0.5">
                جميع عمليات التهيئة والنسخ الاحتياطي والاستعادة تتطلب تفعيل «مفتاح الخزنة + TOTP 2FA» أولاً من تبويب الأمان والخزنة.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onGoToVaultSetup}
            className="px-3.5 py-2 rounded-lg bg-[#17243A] hover:bg-[#1E2F4C] text-white text-xs font-semibold cursor-pointer"
          >
            إعداد درع الخزنة الآن
          </button>
        </div>
      )}

      {/* SECTION 1: GRANULAR SYSTEM RESET & SETUP WIZARD CONTROLLER */}
      <form
        onSubmit={handleRequestReset}
        className="bg-white border border-slate-200 rounded-xl p-5 space-y-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 flex items-center justify-center shrink-0">
              <RotateCcw className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-[#17243A]">
                مركز التهيئة الذكي ومعالج تأسيس المكتب (Granular System Reset)
              </h2>
              <p className="text-xs text-slate-500">
                اختر نمط التهيئة المطلوب بدقة — كل نمط محمي بدرع الخزنة (Vault Key + TOTP) + عبارة RESET-WASIT + نسخة طوارئ تلقائية.
              </p>
            </div>
          </div>
          <span className="px-2.5 py-1 rounded-md bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-bold">
            منطقة خطر معزولة
          </span>
        </div>

        {/* 3 Selectable Reset Modes */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
          {/* Mode 1: Full Factory Reset */}
          <label
            className={`p-4 rounded-xl border-2 cursor-pointer transition-all space-y-2 ${
              resetMode === "FULL_FACTORY"
                ? "border-rose-600 bg-rose-50/50"
                : "border-slate-200 hover:border-slate-300 bg-white"
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-rose-900 flex items-center gap-1.5">
                <AlertOctagon className="w-4 h-4 text-rose-600 shrink-0" />
                <span>1. تهيئة النظام بالكامل مع المالك</span>
              </span>
              <input
                type="radio"
                name="resetMode"
                checked={resetMode === "FULL_FACTORY"}
                onChange={() => setResetMode("FULL_FACTORY")}
                className="accent-rose-600 w-4 h-4"
              />
            </div>
            <p className="text-[11px] text-slate-600 leading-relaxed">
              تصفير شامل لكافة البيانات التشغيلية والموظفين وملف المكتب وحساب المالك، وتفعيل شاشة{" "}
              <strong>تهيئة المكتب لأول مرة</strong> لعميل جديد.{" "}
              <span className="text-emerald-800 font-semibold">
                لا يمس بوابة المطور أو الخزنة أو سجل التدقيق الأمني مطلقاً.
              </span>
            </p>
          </label>

          {/* Mode 2: Selective Module Reset */}
          <label
            className={`p-4 rounded-xl border-2 cursor-pointer transition-all space-y-2 ${
              resetMode === "SELECTIVE_MODULES"
                ? "border-[#167D83] bg-teal-50/40"
                : "border-slate-200 hover:border-slate-300 bg-white"
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#17243A] flex items-center gap-1.5">
                <Trash2 className="w-4 h-4 text-[#167D83] shrink-0" />
                <span>2. تهيئة قسم معين فقط (انتقائي)</span>
              </span>
              <input
                type="radio"
                name="resetMode"
                checked={resetMode === "SELECTIVE_MODULES"}
                onChange={() => setResetMode("SELECTIVE_MODULES")}
                className="accent-[#167D83] w-4 h-4"
              />
            </div>
            <p className="text-[11px] text-slate-600 leading-relaxed">
              تحديد أقسام بعينها من القائمة أدناه لمسح بياناتها فقط دون المساس ببقية الوحدات أو حساب المالك والموظفين.
            </p>
          </label>

          {/* Mode 3: Re-Open Office Setup Wizard Only */}
          <label
            className={`p-4 rounded-xl border-2 cursor-pointer transition-all space-y-2 ${
              resetMode === "REOPEN_SETUP_WIZARD"
                ? "border-amber-600 bg-amber-50/50"
                : "border-slate-200 hover:border-slate-300 bg-white"
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-amber-950 flex items-center gap-1.5">
                <FolderSync className="w-4 h-4 text-amber-600 shrink-0" />
                <span>3. إعادة فتح شاشة التهيئة فقط</span>
              </span>
              <input
                type="radio"
                name="resetMode"
                checked={resetMode === "REOPEN_SETUP_WIZARD"}
                onChange={() => setResetMode("REOPEN_SETUP_WIZARD")}
                className="accent-amber-600 w-4 h-4"
              />
            </div>
            <p className="text-[11px] text-slate-600 leading-relaxed">
              يعيد تفعيل شاشة <strong>معالج تهيئة المكتب لأول مرة</strong> ليتمكن العميل من تعديل هوية المكتب وبيانات المالك{" "}
              <strong>دون مسح أي سجلات تشغيلية</strong>.
            </p>
          </label>
        </div>

        {/* Selective Modules 8-Item Checklist */}
        {resetMode === "SELECTIVE_MODULES" && (
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-[#17243A]">
                حدد الأقسام المراد تصفيتها ({selectedModules.length} من {SELECTIVE_MODULE_ITEMS.length})
              </div>
              <div className="flex items-center gap-2 text-[11px]">
                <button
                  type="button"
                  onClick={() => setSelectedModules(SELECTIVE_MODULE_ITEMS.map((m) => m.key))}
                  className="text-[#167D83] font-semibold hover:underline cursor-pointer"
                >
                  تحديد الكل
                </button>
                <span className="text-slate-300">|</span>
                <button
                  type="button"
                  onClick={() => setSelectedModules([])}
                  className="text-slate-600 hover:underline cursor-pointer"
                >
                  إلغاء التحديد
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {SELECTIVE_MODULE_ITEMS.map((mod) => {
                const checked = selectedModules.includes(mod.key);
                return (
                  <label
                    key={mod.key}
                    className={`p-3 rounded-lg border cursor-pointer transition-colors flex items-start gap-2.5 ${
                      checked
                        ? "bg-teal-50/70 border-[#167D83] text-[#17243A]"
                        : "bg-white border-slate-200 hover:border-slate-300"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleModule(mod.key)}
                      className="w-4 h-4 mt-0.5 accent-[#167D83] shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-bold leading-snug">{mod.label}</div>
                      <div className="text-[10px] text-slate-500 mt-0.5 leading-relaxed">{mod.desc}</div>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>
        )}

        {/* Confirmation Input + Execute */}
        <div className="p-4 rounded-xl bg-rose-50/60 border border-rose-200 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="flex-1 space-y-1.5">
            <label className="block text-xs font-bold text-rose-950">
              للتأكيد، اكتب العبارة التالية بدقة:{" "}
              <code dir="ltr" className="px-1.5 py-0.5 rounded bg-white border border-rose-300 font-mono text-rose-700">
                RESET-WASIT
              </code>
            </label>
            <input
              type="text"
              dir="ltr"
              value={confirmationText}
              onChange={(e) => setConfirmationText(e.target.value)}
              placeholder="RESET-WASIT"
              className="w-full sm:max-w-xs px-3.5 py-2 text-sm font-mono font-bold rounded-lg border border-rose-300 bg-white focus:outline-none focus:ring-2 focus:ring-rose-400/40"
            />
            <p className="text-[11px] text-rose-800">
              سيتم تلقائياً تنزيل نسخة احتياطية طارئة (.json) على جهازك قبل تنفيذ التهيئة.
            </p>
          </div>

          <button
            type="submit"
            disabled={
              confirmationText.trim() !== "RESET-WASIT" ||
              (resetMode === "SELECTIVE_MODULES" && selectedModules.length === 0)
            }
            className="px-5 py-2.5 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-45 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer shrink-0"
          >
            <ShieldAlert className="w-4 h-4" />
            <span>تنفيذ التهيئة عبر درع الخزنة</span>
          </button>
        </div>

        {/* Last Reset Feedback */}
        {lastResetResult && (
          <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-950 text-xs space-y-1.5">
            <div className="font-bold flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-700" />
              <span>{lastResetResult.message}</span>
            </div>
            <div className="text-[11px] text-emerald-900">
              تم تنزيل نسخة الطوارئ التلقائية:{" "}
              <code dir="ltr" className="font-mono font-semibold">
                {lastResetResult.backupFilename}
              </code>
            </div>
          </div>
        )}
      </form>

      {/* SECTION 2: MANUAL 1-CLICK BACKUP EXPORT & SAFE SCHEMA-VALIDATED RESTORE */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* 1-Click Full Backup Export */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <HardDriveDownload className="w-4 h-4 text-[#167D83]" />
                <div>
                  <h3 className="text-sm font-bold text-[#17243A]">تنزيل نسخة احتياطية كاملة (JSON)</h3>
                  <p className="text-xs text-slate-500">
                    لقطة فورية مؤرخة وموقّعة بـ SHA-256 لكافة بيانات المكتب وإعداداته.
                  </p>
                </div>
              </div>
              <span className="px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-bold">
                محمي بدرع الخزنة
              </span>
            </div>

            <ul className="text-xs text-slate-600 space-y-1.5 pr-4 list-disc leading-relaxed">
              <li>يشمل هوية المكتب، الموظفين، الأدوار، العملاء، المرشحين، الطلبات، الإجراءات، الفواتير، والتقارير.</li>
              <li>يحجب تلقائياً أسرار بوابة المطور وجلساتها ومفاتيح الخزنة وسر TOTP من ملف التصدير.</li>
              <li>يُوقّع الملف ببصمة سلامة SHA-256 للتحقق التلقائي عند الاستعادة لاحقاً.</li>
            </ul>
          </div>

          <button
            type="button"
            onClick={() => {
              setVaultModalError(null);
              setPendingAction({ type: "BACKUP_EXPORT" });
            }}
            className="w-full py-2.5 px-4 rounded-lg bg-[#17243A] hover:bg-[#1E2F4C] text-white text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>تنزيل نسخة احتياطية كاملة JSON (عبر درع الخزنة)</span>
          </button>
        </div>

        {/* Safe Schema-Validated Backup Restore */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <HardDriveUpload className="w-4 h-4 text-amber-600" />
                <div>
                  <h3 className="text-sm font-bold text-[#17243A]">استعادة نسخة احتياطية آمنة</h3>
                  <p className="text-xs text-slate-500">
                    فحص صارم لبنية JSON وتوقيع SHA-256 قبل استبدال بيانات المكتب مع الحفاظ على بوابة المطور.
                  </p>
                </div>
              </div>
              <span className="px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-bold">
                فحص بنية صارم
              </span>
            </div>

            <div>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                onChange={(e) => void handleBackupFileSelected(e)}
                className="block w-full text-xs text-slate-600 file:ml-3 file:py-2 file:px-3.5 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-slate-100 file:text-[#17243A] hover:file:bg-slate-200 cursor-pointer border border-dashed border-slate-300 rounded-lg p-2.5"
              />
            </div>

            {restoreParseError && (
              <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
                {restoreParseError}
              </div>
            )}

            {restorePreview && (
              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-[#17243A] flex items-center gap-1.5">
                    <FileJson className="w-4 h-4 text-[#167D83]" />
                    <span dir="ltr" className="truncate max-w-[200px]">
                      {restoreFileName}
                    </span>
                  </span>
                  {restorePreview.hasSignature && (
                    <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold flex items-center gap-1">
                      <ShieldCheck className="w-3 h-3" />
                      <span>توقيع SHA-256 صالح</span>
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] pt-1">
                  <div className="bg-white border border-slate-200 rounded p-2">
                    <div className="text-slate-500">المكتب</div>
                    <div className="font-bold text-[#17243A] truncate">{restorePreview.officeNameAr}</div>
                  </div>
                  <div className="bg-white border border-slate-200 rounded p-2">
                    <div className="text-slate-500">الموظفون</div>
                    <div className="font-mono font-bold text-[#17243A]">{restorePreview.users}</div>
                  </div>
                  <div className="bg-white border border-slate-200 rounded p-2">
                    <div className="text-slate-500">الطلبات</div>
                    <div className="font-mono font-bold text-[#17243A]">{restorePreview.requests}</div>
                  </div>
                  <div className="bg-white border border-slate-200 rounded p-2">
                    <div className="text-slate-500">المرشحون</div>
                    <div className="font-mono font-bold text-[#17243A]">{restorePreview.candidates}</div>
                  </div>
                </div>
                <div className="text-[10px] text-slate-500">
                  تاريخ اللقطة: <span dir="ltr" className="font-mono">{restorePreview.exportedAt}</span>
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            disabled={!parsedBackup}
            onClick={() => {
              setVaultModalError(null);
              setPendingAction({ type: "BACKUP_RESTORE" });
            }}
            className="w-full py-2.5 px-4 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-45 text-white text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
          >
            <HardDriveUpload className="w-4 h-4" />
            <span>استعادة النسخة الاحتياطية الآن (عبر درع الخزنة)</span>
          </button>
        </div>
      </div>

      {/* Zero-Trust Vault Authorization Modal */}
      <DevVaultAuthModal
        open={Boolean(pendingAction)}
        actionTitle={modalMeta.title}
        actionDescription={modalMeta.desc}
        dangerTone={modalMeta.tone}
        vaultStatus={vaultStatus}
        busy={vaultModalBusy}
        errorMessage={vaultModalError}
        onClose={() => {
          if (!vaultModalBusy) {
            setPendingAction(null);
            setVaultModalError(null);
          }
        }}
        onGoToVaultSetup={onGoToVaultSetup}
        onConfirm={executeVaultConfirmedAction}
      />
    </div>
  );
}
