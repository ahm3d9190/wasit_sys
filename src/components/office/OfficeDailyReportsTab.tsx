import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Bell,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Database,
  Download,
  Eye,
  FileCode2,
  FileJson,
  FileSpreadsheet,
  FileText,
  Layers,
  Mail,
  MessageCircle,
  Play,
  RefreshCw,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
  XCircle,
} from "lucide-react";
import { apiRequest, ApiError, fetchProtectedFileBlob } from "../../lib/api.ts";
import { useI18n } from "../../i18n.tsx";
import {
  BTN_DANGER,
  BTN_PRIMARY,
  BTN_SECONDARY,
  BTN_TEAL,
  EmptyState,
  INPUT_CLS,
  InlineAlert,
  Modal,
  formatDateTime,
} from "../ui.tsx";
import {
  ALL_DAILY_REPORT_CHANNELS,
  ALL_DAILY_REPORT_FORMATS,
  ALL_DAILY_REPORT_ITEM_IDS,
  DAILY_REPORT_CATALOG,
  DAILY_REPORT_PRESETS,
  type DailyBackupRecord,
  type DailyReportCatalogSection,
  type DailyReportChannel,
  type DailyReportConfig,
  type DailyReportFormat,
  type DailyReportLanguageMode,
  type DailyReportRunRecord,
} from "../../shared/dailyReportsTypes.ts";

interface OfficeDailyReportsTabProps {
  onToast: (tone: "success" | "error" | "info", msg: string) => void;
}

type BackupMeta = Omit<DailyBackupRecord, "snapshot">;
type ReportRunMeta = Omit<DailyReportRunRecord, "pdfBase64" | "csvText" | "htmlText" | "jsonText"> & {
  hasPdf: boolean;
  hasCsv: boolean;
  hasHtml: boolean;
  hasJson: boolean;
};

interface ManagementRecipientOption {
  id: string;
  fullName: string;
  email: string;
  phone: string | null;
  isOwner: boolean;
}

interface DailyAutomationOverviewResponse {
  config: DailyReportConfig;
  catalog: DailyReportCatalogSection[];
  presets: typeof DAILY_REPORT_PRESETS;
  backups: BackupMeta[];
  runs: ReportRunMeta[];
  canManage: boolean;
  channelsStatus: {
    systemReady: boolean;
    whatsappConnected: boolean;
    emailConfigured: boolean;
  };
  managementRecipients: ManagementRecipientOption[];
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 KB";
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function OfficeDailyReportsTab({ onToast }: OfficeDailyReportsTabProps) {
  const { lang, t } = useI18n();
  const [loading, setLoading] = useState(true);
  const [savingConfig, setSavingConfig] = useState(false);
  const [runningBackup, setRunningBackup] = useState(false);
  const [runningReport, setRunningReport] = useState(false);
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);

  const [config, setConfig] = useState<DailyReportConfig | null>(null);
  const [backups, setBackups] = useState<BackupMeta[]>([]);
  const [runs, setRuns] = useState<ReportRunMeta[]>([]);
  const [canManage, setCanManage] = useState(false);
  const [channelsStatus, setChannelsStatus] = useState({
    systemReady: true,
    whatsappConnected: false,
    emailConfigured: false,
  });
  const [managementRecipients, setManagementRecipients] = useState<ManagementRecipientOption[]>([]);

  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({
    accounts: true,
    customersRequests: true,
    candidates: false,
    matchingInterviews: false,
    externalProcedures: false,
    whatsappAlerts: false,
  });

  const [historySubTab, setHistorySubTab] = useState<"reports" | "backups">("reports");
  const [previewRun, setPreviewRun] = useState<ReportRunMeta | null>(null);
  const [deleteTargetBackup, setDeleteTargetBackup] = useState<BackupMeta | null>(null);
  const [deleteReason, setDeleteReason] = useState("");
  const [deletingBackupId, setDeletingBackupId] = useState<string | null>(null);

  const loadOverview = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await apiRequest<DailyAutomationOverviewResponse>("/office/daily-automation");
      setConfig(res.config);
      setBackups(res.backups || []);
      setRuns(res.runs || []);
      setCanManage(Boolean(res.canManage));
      setChannelsStatus(
        res.channelsStatus || {
          systemReady: true,
          whatsappConnected: false,
          emailConfigured: false,
        }
      );
      setManagementRecipients(res.managementRecipients || []);
    } catch (err) {
      if (!silent) {
        onToast("error", err instanceof ApiError ? err.message : t("تعذر تحميل إعدادات التقارير اليومية", "Failed to load daily automation settings"));
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, [onToast, t]);

  useEffect(() => {
    void loadOverview(false);
  }, [loadOverview]);

  const selectedSet = useMemo(() => new Set(config?.selectedItems || []), [config?.selectedItems]);

  const toggleSectionExpand = (sectionKey: string) => {
    setExpandedSections((prev) => ({ ...prev, [sectionKey]: !prev[sectionKey] }));
  };

  const toggleItem = (itemId: string) => {
    if (!config || !canManage) return;
    const next = new Set(config.selectedItems);
    if (next.has(itemId)) next.delete(itemId);
    else next.add(itemId);
    setConfig({ ...config, selectedItems: Array.from(next) });
  };

  const toggleWholeSection = (section: DailyReportCatalogSection) => {
    if (!config || !canManage) return;
    const sectionItemIds = section.items.map((it) => it.id);
    const allSelected = sectionItemIds.every((id) => selectedSet.has(id));
    const next = new Set(config.selectedItems);
    if (allSelected) {
      for (const id of sectionItemIds) next.delete(id);
    } else {
      for (const id of sectionItemIds) next.add(id);
    }
    setConfig({ ...config, selectedItems: Array.from(next) });
  };

  const applyPreset = (items: string[]) => {
    if (!config || !canManage) return;
    setConfig({ ...config, selectedItems: [...items] });
    // Expand any section that has selected items when applying a narrow preset
    if (items.length > 0 && items.length < ALL_DAILY_REPORT_ITEM_IDS.length) {
      const expanded: Record<string, boolean> = {};
      for (const sec of DAILY_REPORT_CATALOG) {
        expanded[sec.key] = sec.items.some((it) => items.includes(it.id));
      }
      setExpandedSections(expanded);
    }
  };

  const toggleFormat = (fmt: DailyReportFormat) => {
    if (!config || !canManage) return;
    const set = new Set(config.formats);
    if (set.has(fmt)) {
      if (set.size === 1) return; // keep at least 1 format
      set.delete(fmt);
    } else {
      set.add(fmt);
    }
    setConfig({ ...config, formats: Array.from(set) });
  };

  const toggleAllFormats = () => {
    if (!config || !canManage) return;
    const hasAll = ALL_DAILY_REPORT_FORMATS.every((f) => config.formats.includes(f));
    setConfig({
      ...config,
      formats: hasAll ? ["PDF"] : [...ALL_DAILY_REPORT_FORMATS],
    });
  };

  const toggleChannel = (ch: DailyReportChannel) => {
    if (!config || !canManage) return;
    const set = new Set(config.channels);
    if (set.has(ch)) {
      if (set.size === 1) return; // keep at least 1 channel
      set.delete(ch);
    } else {
      set.add(ch);
    }
    setConfig({ ...config, channels: Array.from(set) });
  };

  const toggleAllChannels = () => {
    if (!config || !canManage) return;
    const hasAll = ALL_DAILY_REPORT_CHANNELS.every((c) => config.channels.includes(c));
    setConfig({
      ...config,
      channels: hasAll ? ["SYSTEM"] : [...ALL_DAILY_REPORT_CHANNELS],
    });
  };

  const toggleRecipientUser = (uid: string) => {
    if (!config || !canManage) return;
    const set = new Set(config.recipientUserIds || []);
    if (set.has(uid)) set.delete(uid);
    else set.add(uid);
    setConfig({ ...config, recipientUserIds: Array.from(set) });
  };

  const handleSaveConfig = async (overrideCfg?: DailyReportConfig) => {
    const target = overrideCfg || config;
    if (!target || !canManage) return;
    setSavingConfig(true);
    try {
      const res = await apiRequest<{ config: DailyReportConfig }>("/office/daily-automation/config", {
        method: "PUT",
        body: {
          backupEnabled: target.backupEnabled,
          backupTime: target.backupTime,
          backupRetentionCount: target.backupRetentionCount,
          reportEnabled: target.reportEnabled,
          reportTime: target.reportTime,
          selectedItems: target.selectedItems,
          formats: target.formats,
          channels: target.channels,
          recipientName: target.recipientName,
          recipientEmail: target.recipientEmail,
          recipientWhatsapp: target.recipientWhatsapp,
          recipientUserIds: target.recipientUserIds,
          language: target.language,
        },
      });
      setConfig(res.config);
      onToast("success", t("تم حفظ إعدادات النسخ الاحتياطي والتقارير اليومية بنجاح", "Daily backup & report settings saved"));
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("تعذر حفظ الإعدادات", "Failed to save settings"));
    } finally {
      setSavingConfig(false);
    }
  };

  const handleRunBackupNow = async () => {
    if (!canManage) return;
    setRunningBackup(true);
    try {
      const res = await apiRequest<{ backup: BackupMeta; config: DailyReportConfig }>(
        "/office/daily-backups/run",
        { method: "POST" }
      );
      if (res.config) setConfig(res.config);
      setBackups((prev) => [res.backup, ...prev.filter((b) => b.id !== res.backup.id)]);
      setHistorySubTab("backups");
      if (res.backup.status === "SUCCESS") {
        onToast("success", t(`تم حفظ النسخة الاحتياطية ${res.backup.code} في PostgreSQL بنجاح`, `Backup ${res.backup.code} saved successfully`));
      } else {
        onToast("error", res.backup.errorMessage || t("تعذر إتمام النسخة الاحتياطية", "Backup failed"));
      }
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("تعذر تشغيل النسخ الاحتياطي", "Backup failed"));
    } finally {
      setRunningBackup(false);
    }
  };

  const handleRunReportNow = async () => {
    if (!config || !canManage) return;
    if (config.selectedItems.length === 0) {
      onToast("error", t("يرجى اختيار بند واحد على الأقل ضمن نطاق التقرير", "Select at least one metric in the report scope"));
      return;
    }
    setRunningReport(true);
    try {
      // Persist current UI selections first so manual and scheduled runs match
      await apiRequest<{ config: DailyReportConfig }>("/office/daily-automation/config", {
        method: "PUT",
        body: {
          backupEnabled: config.backupEnabled,
          backupTime: config.backupTime,
          backupRetentionCount: config.backupRetentionCount,
          reportEnabled: config.reportEnabled,
          reportTime: config.reportTime,
          selectedItems: config.selectedItems,
          formats: config.formats,
          channels: config.channels,
          recipientName: config.recipientName,
          recipientEmail: config.recipientEmail,
          recipientWhatsapp: config.recipientWhatsapp,
          recipientUserIds: config.recipientUserIds,
          language: config.language,
        },
      });

      const res = await apiRequest<{ run: ReportRunMeta; config: DailyReportConfig }>(
        "/office/daily-reports/run",
        {
          method: "POST",
          body: {
            selectedItems: config.selectedItems,
            formats: config.formats,
            channels: config.channels,
            language: config.language,
            recipientName: config.recipientName,
            recipientEmail: config.recipientEmail,
            recipientWhatsapp: config.recipientWhatsapp,
          },
        }
      );

      if (res.config) setConfig(res.config);
      setRuns((prev) => [res.run, ...prev.filter((r) => r.id !== res.run.id)]);
      setHistorySubTab("reports");

      const sentCount = res.run.deliveries.filter((d) => d.status === "sent").length;
      if (res.run.status === "SUCCESS") {
        onToast("success", t(`تم إصدار التقرير ${res.run.code} وإرساله عبر ${sentCount} قناة`, `Report ${res.run.code} generated & sent via ${sentCount} channel(s)`));
      } else if (res.run.status === "PARTIAL") {
        onToast("info", t(`تم إصدار التقرير ${res.run.code} وتوفر للتحميل (بعض القنوات غير مهيأة أو تعذر إرسالها)`, `Report ${res.run.code} generated (check channel delivery statuses)`));
      } else {
        onToast("info", t(`تم حفظ التقرير ${res.run.code} ويمكن تحميله مباشرة من السجل`, `Report ${res.run.code} saved for direct download`));
      }
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("تعذر إنشاء وإرسال التقرير اليومي", "Failed to run daily report"));
    } finally {
      setRunningReport(false);
    }
  };

  const handleDownloadBlob = async (apiPath: string, fileName: string, key: string) => {
    setDownloadingKey(key);
    try {
      const { blob } = await fetchProtectedFileBlob(apiPath);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
    } catch (err) {
      onToast("error", err instanceof ApiError ? err.message : t("تعذر تحميل الملف", "Download failed"));
    } finally {
      setDownloadingKey(null);
    }
  };

  const handleConfirmDeleteBackup = async () => {
    if (!deleteTargetBackup || !canManage) return;
    const target = deleteTargetBackup;
    setDeletingBackupId(target.id);
    try {
      const reason = deleteReason.trim();
      await apiRequest<{ ok: boolean }>(`/office/daily-backups/${encodeURIComponent(target.id)}`, {
        method: "DELETE",
        ...(reason ? { body: { reason } } : {}),
      });
      setBackups((prev) => prev.filter((item) => item.id !== target.id));
      setDeleteTargetBackup(null);
      setDeleteReason("");
      onToast(
        "success",
        t(
          `تم نقل النسخة الاحتياطية ${target.code} إلى سلة المهملات`,
          `Backup ${target.code} moved to Recycle Bin`
        )
      );
    } catch (err) {
      onToast(
        "error",
        err instanceof ApiError
          ? err.message
          : t("تعذر نقل النسخة الاحتياطية إلى سلة المهملات", "Failed to move backup to Recycle Bin")
      );
    } finally {
      setDeletingBackupId(null);
    }
  };

  if (loading || !config) {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl p-10 text-center text-sm text-slate-500 dark:text-slate-400">
        <RefreshCw className="w-5 h-5 animate-spin inline-block mb-2 text-[#0F766E]" />
        <div>{t("جارٍ تحميل إعدادات النسخ الاحتياطي والتقارير اليومية...", "Loading daily backups & reports setup...")}</div>
      </div>
    );
  }

  const formatLabels: Record<DailyReportFormat, { labelAr: string; labelEn: string; icon: React.ReactNode }> = {
    PDF: { labelAr: "PDF (رسمي)", labelEn: "PDF (Official)", icon: <FileText className="w-3.5 h-3.5" /> },
    SUMMARY: { labelAr: "ملخص نصي", labelEn: "Text Summary", icon: <MessageCircle className="w-3.5 h-3.5" /> },
    CSV: { labelAr: "CSV (جداول)", labelEn: "CSV Sheet", icon: <FileSpreadsheet className="w-3.5 h-3.5" /> },
    HTML: { labelAr: "HTML (ويب)", labelEn: "HTML Web", icon: <FileCode2 className="w-3.5 h-3.5" /> },
    JSON: { labelAr: "JSON (بيانات)", labelEn: "JSON Data", icon: <FileJson className="w-3.5 h-3.5" /> },
  };

  const channelMeta: Record<DailyReportChannel, { labelAr: string; labelEn: string; icon: React.ReactNode; statusNoteAr: string; statusNoteEn: string; ready: boolean }> = {
    SYSTEM: {
      labelAr: "إشعار وصندوق النظام",
      labelEn: "In-System Inbox",
      icon: <Bell className="w-3.5 h-3.5" />,
      statusNoteAr: "متصل دائماً داخل النظام",
      statusNoteEn: "Always active inside WASIT",
      ready: true,
    },
    EMAIL: {
      labelAr: "البريد الإلكتروني",
      labelEn: "Email",
      icon: <Mail className="w-3.5 h-3.5" />,
      statusNoteAr: channelsStatus.emailConfigured ? "مزود البريد مهيأ" : "يتطلب RESEND_API_KEY أو Webhook",
      statusNoteEn: channelsStatus.emailConfigured ? "Email provider ready" : "Requires RESEND_API_KEY or Webhook",
      ready: channelsStatus.emailConfigured,
    },
    WHATSAPP: {
      labelAr: "واتساب",
      labelEn: "WhatsApp",
      icon: <MessageCircle className="w-3.5 h-3.5" />,
      statusNoteAr: channelsStatus.whatsappConnected ? "حساب واتساب متصل" : "لا يوجد واتساب متصل حالياً",
      statusNoteEn: channelsStatus.whatsappConnected ? "WhatsApp connected" : "No active WhatsApp link",
      ready: channelsStatus.whatsappConnected,
    },
  };

  const triggerLabel = (tr: string) => {
    if (tr === "MANUAL") return t("يدوي", "Manual");
    if (tr === "AUTO_CRON") return t("مجدول Cron", "Cron Auto");
    return t("تلقائي مجدول", "Scheduled Auto");
  };

  const allSelectedCount = config.selectedItems.length;
  const totalCatalogCount = ALL_DAILY_REPORT_ITEM_IDS.length;
  const allFormatsSelected = ALL_DAILY_REPORT_FORMATS.every((f) => config.formats.includes(f));
  const allChannelsSelected = ALL_DAILY_REPORT_CHANNELS.every((c) => config.channels.includes(c));

  return (
    <div className="space-y-5">
      {!canManage && (
        <InlineAlert tone="info" title={t("وضع العرض فقط", "Read-Only View")}>
          {t(
            "تعديل إعدادات النسخ الاحتياطي وتخصيص التقارير اليومية متاح لمالك المكتب أو المدير العام فقط.",
            "Editing daily backup schedules and report scopes is restricted to the Office Owner or General Manager."
          )}
        </InlineAlert>
      )}

      {/* ================================================================= */}
      {/* TOP CONTROL DECK: DAILY BACKUP + DAILY REPORT SCHEDULE            */}
      {/* ================================================================= */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Daily Auto Backup Card */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200 dark:border-teal-800 flex items-center justify-center shrink-0 text-[#0F766E] dark:text-teal-400">
                <Database className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-[#0F2933] dark:text-slate-100">
                  {t("النسخة الاحتياطية اليومية التلقائية (PostgreSQL)", "Automatic Daily Backup (PostgreSQL)")}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {t(
                    "حفظ لقطة مشفّرة ومنظفة لبيانات المكتب يومياً مع سجل للحالة والتوقيت.",
                    "Automatically snapshots sanitized office data daily into PostgreSQL with full audit history."
                  )}
                </p>
              </div>
            </div>

            <button
              type="button"
              disabled={!canManage || runningBackup}
              onClick={() => void handleRunBackupNow()}
              className={`${BTN_SECONDARY} w-full sm:w-auto justify-center min-h-[38px] sm:min-h-0 !py-1.5 !px-3 text-xs whitespace-nowrap shrink-0`}
            >
              {runningBackup ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5 text-[#0F766E]" />}
              <span>{runningBackup ? t("جارٍ الحفظ...", "Backing up...") : t("نسخة احتياطية الآن", "Backup Now")}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center pt-1">
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#0F2933] dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                disabled={!canManage}
                checked={config.backupEnabled}
                onChange={(e) => setConfig({ ...config, backupEnabled: e.target.checked })}
                className="rounded border-slate-300 text-[#0F766E] focus:ring-[#0F766E]"
              />
              <span>{t("تفعيل النسخ اليومي", "Enable Auto Backup")}</span>
            </label>

            <div className="flex items-center gap-2">
              <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span className="text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">{t("الوقت:", "Time:")}</span>
              <input
                type="time"
                dir="ltr"
                disabled={!canManage}
                value={config.backupTime}
                onChange={(e) => setConfig({ ...config, backupTime: e.target.value })}
                className={`${INPUT_CLS} !py-1.5 text-xs font-mono`}
              />
            </div>

            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">{t("الاحتفاظ بـ:", "Keep:")}</span>
              <select
                disabled={!canManage}
                value={config.backupRetentionCount}
                onChange={(e) => setConfig({ ...config, backupRetentionCount: Number(e.target.value) })}
                className={`${INPUT_CLS} !py-1.5 text-xs`}
              >
                <option value={7}>{t("7 نسخ", "7 snapshots")}</option>
                <option value={14}>{t("14 نسخة", "14 snapshots")}</option>
                <option value={21}>{t("21 نسخة", "21 snapshots")}</option>
                <option value={30}>{t("30 نسخة", "30 snapshots")}</option>
              </select>
            </div>
          </div>

          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
              <ShieldCheck className="w-4 h-4 text-[#0F766E] shrink-0" />
              <span>{t("آخر نسخة:", "Last Backup:")}</span>
              <span className="font-mono tabular-nums font-semibold text-[#0F2933] dark:text-slate-100" dir="ltr">
                {config.lastAutoBackupAt ? formatDateTime(config.lastAutoBackupAt, lang) : t("لم تُنفّذ بعد", "None yet")}
              </span>
            </div>
            {config.lastAutoBackupStatus && (
              <span
                className={`px-2 py-0.5 rounded-md font-bold text-[11px] ${
                  config.lastAutoBackupStatus === "SUCCESS"
                    ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                    : "bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300"
                }`}
              >
                {config.lastAutoBackupStatus === "SUCCESS" ? t("ناجحة ✓", "Success ✓") : t("فشلت", "Failed")}
              </span>
            )}
          </div>
        </div>

        {/* Daily Report Schedule Card */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 flex items-center justify-center shrink-0 text-[#B45309] dark:text-amber-300">
                <FileText className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-[#0F2933] dark:text-slate-100">
                  {t("التقرير اليومي المرن بصيغة PDF للإدارة", "Flexible Daily PDF Owner Report")}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {t(
                    "إرسال تلقائي يومي لملف PDF حسب الأقسام أو البنود الدقيقة المختارة فقط.",
                    "Automatically generates & dispatches PDF daily reports scoped strictly to chosen items."
                  )}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:flex items-center gap-2 w-full sm:w-auto shrink-0">
              <button
                type="button"
                disabled={!canManage || savingConfig}
                onClick={() => void handleSaveConfig()}
                className={`${BTN_PRIMARY} w-full sm:w-auto justify-center min-h-[38px] sm:min-h-0 !py-1.5 !px-3 text-xs whitespace-nowrap shrink-0`}
              >
                <Save className="w-3.5 h-3.5" />
                <span>{savingConfig ? t("جارٍ الحفظ...", "Saving...") : t("حفظ الإعدادات", "Save Settings")}</span>
              </button>
              <button
                type="button"
                disabled={!canManage || runningReport}
                onClick={() => void handleRunReportNow()}
                className={`${BTN_TEAL} w-full sm:w-auto justify-center min-h-[38px] sm:min-h-0 !py-1.5 !px-3 text-xs whitespace-nowrap shrink-0`}
              >
                {runningReport ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
                <span>{runningReport ? t("جارٍ الإصدار...", "Generating...") : t("إرسال تقرير الآن", "Send Report Now")}</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center pt-1">
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#0F2933] dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                disabled={!canManage}
                checked={config.reportEnabled}
                onChange={(e) => setConfig({ ...config, reportEnabled: e.target.checked })}
                className="rounded border-slate-300 text-[#0F766E] focus:ring-[#0F766E]"
              />
              <span>{t("تفعيل التقرير التلقائي", "Enable Auto Report")}</span>
            </label>

            <div className="flex items-center gap-2">
              <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span className="text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">{t("الموعد:", "Time:")}</span>
              <input
                type="time"
                dir="ltr"
                disabled={!canManage}
                value={config.reportTime}
                onChange={(e) => setConfig({ ...config, reportTime: e.target.value })}
                className={`${INPUT_CLS} !py-1.5 text-xs font-mono`}
              />
            </div>

            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">{t("لغة PDF:", "Language:")}</span>
              <select
                disabled={!canManage}
                value={config.language}
                onChange={(e) => setConfig({ ...config, language: e.target.value as DailyReportLanguageMode })}
                className={`${INPUT_CLS} !py-1.5 text-xs`}
              >
                <option value="BILINGUAL">{t("ثنائي اللغة (عربي / EN)", "Bilingual (AR/EN)")}</option>
                <option value="AR">{t("العربية فقط", "Arabic Only")}</option>
                <option value="EN">{t("الإنجليزية فقط", "English Only")}</option>
              </select>
            </div>
          </div>

          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
              <Sparkles className="w-4 h-4 text-[#C9A227] shrink-0" />
              <span>{t("آخر تقرير صادر:", "Last Report:")}</span>
              <span className="font-mono tabular-nums font-semibold text-[#0F2933] dark:text-slate-100" dir="ltr">
                {config.lastAutoReportAt ? formatDateTime(config.lastAutoReportAt, lang) : t("لم يُصدر بعد", "None yet")}
              </span>
            </div>
            <span className="font-semibold text-[#0F766E] dark:text-teal-400 tabular-nums">
              {t(`النطاق المختار: ${allSelectedCount}/${totalCatalogCount} بند`, `Scope: ${allSelectedCount}/${totalCatalogCount} items`)}
            </span>
          </div>
        </div>
      </div>

      {/* ================================================================= */}
      {/* GRANULAR REPORT SCOPE BUILDER                                     */}
      {/* ================================================================= */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-[#0F2933] dark:text-slate-100 flex items-center gap-2">
              <Layers className="w-4 h-4 text-[#0F766E]" />
              <span>{t("منشئ نطاق التقرير المرن (الأقسام والبنود الدقيقة)", "Granular Report Scope Builder")}</span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {t(
                "اختر كامل الأقسام، أو افتح أي قسم واختر بنداً واحداً فقط (مثال: من الحسابات اختر «المديونية» فقط).",
                "Select full sections or drill down to individual metrics (e.g. under Accounts pick ONLY Receivables/Debt)."
              )}
            </p>
          </div>

          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full sm:w-auto">
            <button
              type="button"
              disabled={!canManage}
              onClick={() => applyPreset(ALL_DAILY_REPORT_ITEM_IDS)}
              className={`${BTN_SECONDARY} w-full sm:w-auto justify-center min-h-[38px] sm:min-h-0 !py-1.5 !px-3 text-xs whitespace-nowrap shrink-0`}
            >
              {t("تحديد الكل", "Select All")}
            </button>
            <button
              type="button"
              disabled={!canManage}
              onClick={() => applyPreset([])}
              className={`${BTN_SECONDARY} w-full sm:w-auto justify-center min-h-[38px] sm:min-h-0 !py-1.5 !px-3 text-xs whitespace-nowrap shrink-0`}
            >
              {t("إلغاء الكل", "Clear All")}
            </button>
          </div>
        </div>

        {/* Presets Bar */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1.5 sm:pb-1 sm:flex-wrap border-b border-slate-100 dark:border-slate-800">
          <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
            {t("قوالب جاهزة:", "Quick Presets:")}
          </span>
          {DAILY_REPORT_PRESETS.map((preset) => {
            const isExactMatch =
              preset.selectedItems.length === config.selectedItems.length &&
              preset.selectedItems.every((id) => selectedSet.has(id));
            return (
              <button
                key={preset.id}
                type="button"
                disabled={!canManage}
                onClick={() => applyPreset(preset.selectedItems)}
                title={lang === "ar" ? preset.descriptionAr : preset.descriptionEn}
                className={`px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  isExactMatch
                    ? "bg-[#0F2933] text-white border-[#0F2933] dark:bg-[#0F766E] dark:border-[#0F766E]"
                    : "bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-[#0F766E]"
                }`}
              >
                {lang === "ar" ? preset.labelAr : preset.labelEn}
              </button>
            );
          })}
        </div>

        {/* Hierarchical Sections & Sub-items */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {DAILY_REPORT_CATALOG.map((section) => {
            const sectionSelectedCount = section.items.filter((it) => selectedSet.has(it.id)).length;
            const totalInSec = section.items.length;
            const allChecked = sectionSelectedCount === totalInSec;
            const partialChecked = sectionSelectedCount > 0 && sectionSelectedCount < totalInSec;
            const isExpanded = Boolean(expandedSections[section.key]);

            return (
              <div
                key={section.key}
                className={`rounded-xl border transition-colors ${
                  sectionSelectedCount > 0
                    ? "border-[#0F766E]/45 bg-teal-50/20 dark:bg-teal-950/15 dark:border-teal-700/60"
                    : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                }`}
              >
                <div className="px-3.5 py-3 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <input
                      type="checkbox"
                      disabled={!canManage}
                      checked={allChecked}
                      ref={(el) => {
                        if (el) el.indeterminate = partialChecked;
                      }}
                      onChange={() => toggleWholeSection(section)}
                      className="rounded border-slate-300 text-[#0F766E] focus:ring-[#0F766E] cursor-pointer"
                    />
                    <button
                      type="button"
                      onClick={() => toggleSectionExpand(section.key)}
                      className="text-start min-w-0 cursor-pointer"
                    >
                      <div className="text-xs font-bold text-[#0F2933] dark:text-slate-100 truncate">
                        {lang === "ar" ? section.labelAr : section.labelEn}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {lang === "ar" ? section.descriptionAr : section.descriptionEn}
                      </div>
                    </button>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className={`text-[11px] font-bold px-2 py-0.5 rounded-md tabular-nums ${
                        sectionSelectedCount > 0
                          ? "bg-teal-50 text-[#0F766E] dark:bg-teal-950/70 dark:text-teal-300"
                          : "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400"
                      }`}
                    >
                      {sectionSelectedCount}/{totalInSec}
                    </span>
                    <button
                      type="button"
                      onClick={() => toggleSectionExpand(section.key)}
                      className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
                      aria-label={t("توسيع البنود", "Toggle section items")}
                    >
                      {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {isExpanded && (
                  <div className="px-3.5 pb-3 pt-1 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
                    {section.items.map((item) => {
                      const checked = selectedSet.has(item.id);
                      return (
                        <label
                          key={item.id}
                          className={`flex items-start gap-2.5 p-2 rounded-lg border cursor-pointer transition-colors ${
                            checked
                              ? "bg-white dark:bg-slate-900 border-[#0F766E]/40 dark:border-teal-700"
                              : "bg-slate-50/70 dark:bg-slate-800/40 border-transparent hover:border-slate-200 dark:hover:border-slate-700"
                          }`}
                        >
                          <input
                            type="checkbox"
                            disabled={!canManage}
                            checked={checked}
                            onChange={() => toggleItem(item.id)}
                            className="mt-0.5 rounded border-slate-300 text-[#0F766E] focus:ring-[#0F766E]"
                          />
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-[#0F2933] dark:text-slate-100">
                              {lang === "ar" ? item.labelAr : item.labelEn}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              {lang === "ar" ? item.descriptionAr : item.descriptionEn}
                            </div>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* ================================================================= */}
      {/* FORMATS + CHANNELS + RECIPIENT SETTINGS                           */}
      {/* ================================================================= */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Formats Card */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-[#0F2933] dark:text-slate-100">
                {t("صيغ التقرير المطلوبة", "Report Formats")}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {t("PDF هو الصيغة الافتراضية الأساسية مع إمكانية إضافة CSV أو ملخص نصي.", "PDF is default primary output; optionally combine with CSV, Summary, HTML, or JSON.")}
              </p>
            </div>
            <button
              type="button"
              disabled={!canManage}
              onClick={toggleAllFormats}
              className={`${BTN_SECONDARY} !py-1 !px-2.5 text-xs whitespace-nowrap shrink-0`}
            >
              {allFormatsSelected ? t("الاكتفاء بـ PDF", "PDF Only") : t("تحديد الجميع", "Select All")}
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {ALL_DAILY_REPORT_FORMATS.map((fmt) => {
              const active = config.formats.includes(fmt);
              const meta = formatLabels[fmt];
              return (
                <button
                  key={fmt}
                  type="button"
                  disabled={!canManage}
                  onClick={() => toggleFormat(fmt)}
                  className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? "bg-teal-50/70 dark:bg-teal-950/60 border-[#0F766E] text-[#0F2933] dark:text-teal-200"
                      : "bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5">
                    {meta.icon}
                    <span>{lang === "ar" ? meta.labelAr : meta.labelEn}</span>
                  </span>
                  {active && <Check className="w-3.5 h-3.5 text-[#0F766E] dark:text-teal-300 shrink-0" />}
                </button>
              );
            })}
          </div>
        </div>

        {/* Channels & Recipients Card */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-[#0F2933] dark:text-slate-100">
                {t("قنوات الإرسال والمستلمون", "Delivery Channels & Recipients")}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {t("اختر قناة واحدة أو أكثر لإيصال التقرير اليومي تلقائياً لصاحب المكتب.", "Pick one or multiple channels to automatically deliver the report to management.")}
              </p>
            </div>
            <button
              type="button"
              disabled={!canManage}
              onClick={toggleAllChannels}
              className={`${BTN_SECONDARY} !py-1 !px-2.5 text-xs whitespace-nowrap shrink-0`}
            >
              {allChannelsSelected ? t("داخل النظام فقط", "System Only") : t("تحديد الجميع", "Select All")}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {ALL_DAILY_REPORT_CHANNELS.map((ch) => {
              const active = config.channels.includes(ch);
              const meta = channelMeta[ch];
              return (
                <button
                  key={ch}
                  type="button"
                  disabled={!canManage}
                  onClick={() => toggleChannel(ch)}
                  className={`text-start p-2.5 rounded-xl border transition-colors cursor-pointer ${
                    active
                      ? "bg-teal-50/70 dark:bg-teal-950/60 border-[#0F766E] text-[#0F2933] dark:text-teal-200"
                      : "bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                  }`}
                >
                  <div className="flex items-center justify-between gap-1 text-xs font-bold">
                    <span className="inline-flex items-center gap-1.5">
                      {meta.icon}
                      <span>{lang === "ar" ? meta.labelAr : meta.labelEn}</span>
                    </span>
                    {active && <Check className="w-3.5 h-3.5 text-[#0F766E] dark:text-teal-300 shrink-0" />}
                  </div>
                  <div
                    className={`text-[10px] mt-1 ${
                      meta.ready ? "text-emerald-700 dark:text-emerald-300" : "text-amber-700 dark:text-amber-300"
                    }`}
                  >
                    {lang === "ar" ? meta.statusNoteAr : meta.statusNoteEn}
                  </div>
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
            <div>
              <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                {t("اسم المستلم (المدير)", "Recipient Name")}
              </label>
              <input
                type="text"
                disabled={!canManage}
                value={config.recipientName}
                onChange={(e) => setConfig({ ...config, recipientName: e.target.value })}
                className={`${INPUT_CLS} !py-1.5 text-xs`}
                placeholder={t("مالك المكتب", "Office Owner")}
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                {t("بريد التقرير", "Report Email")}
              </label>
              <input
                type="email"
                dir="ltr"
                disabled={!canManage}
                value={config.recipientEmail}
                onChange={(e) => setConfig({ ...config, recipientEmail: e.target.value })}
                className={`${INPUT_CLS} !py-1.5 text-xs`}
                placeholder="owner@office.sa"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                {t("رقم واتساب", "WhatsApp Number")}
              </label>
              <input
                type="tel"
                dir="ltr"
                disabled={!canManage}
                value={config.recipientWhatsapp}
                onChange={(e) => setConfig({ ...config, recipientWhatsapp: e.target.value })}
                className={`${INPUT_CLS} !py-1.5 text-xs font-mono`}
                placeholder="+9665XXXXXXXX"
              />
            </div>
          </div>

          {managementRecipients.length > 0 && (
            <div className="pt-1 flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                {t("مستلمو إشعارات النظام:", "In-System Recipients:")}
              </span>
              {managementRecipients.map((mr) => {
                const checked = (config.recipientUserIds || []).includes(mr.id) || mr.isOwner;
                return (
                  <label
                    key={mr.id}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-[#0F2933] dark:text-slate-200 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      disabled={!canManage || mr.isOwner}
                      checked={checked}
                      onChange={() => toggleRecipientUser(mr.id)}
                      className="rounded border-slate-300 text-[#0F766E] focus:ring-[#0F766E]"
                    />
                    <span>{mr.fullName}</span>
                  </label>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* ================================================================= */}
      {/* LOGS & DOWNLOAD HISTORY: GENERATED REPORTS & DAILY BACKUPS        */}
      {/* ================================================================= */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-3 bg-slate-50/70 dark:bg-slate-800/50">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setHistorySubTab("reports")}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                historySubTab === "reports"
                  ? "bg-[#0F2933] text-white dark:bg-[#0F766E]"
                  : "text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-700/60"
              }`}
            >
              {t(`سجل التقارير اليومية (${runs.length})`, `Daily Reports Log (${runs.length})`)}
            </button>
            <button
              type="button"
              onClick={() => setHistorySubTab("backups")}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                historySubTab === "backups"
                  ? "bg-[#0F2933] text-white dark:bg-[#0F766E]"
                  : "text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-700/60"
              }`}
            >
              {t(`سجل النسخ الاحتياطية (${backups.length})`, `Daily Backups Log (${backups.length})`)}
            </button>
          </div>

          <button
            type="button"
            onClick={() => void loadOverview(false)}
            className={`${BTN_SECONDARY} !py-1.5 !px-3 text-xs whitespace-nowrap shrink-0`}
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>{t("تحديث السجل", "Refresh")}</span>
          </button>
        </div>

        {historySubTab === "reports" ? (
          runs.length === 0 ? (
            <div className="p-8">
              <EmptyState
                message={t(
                  "لم تصدر تقارير يومية مرنة بعد. اضبط النطاق أعلاه واضغط «إرسال تقرير الآن».",
                  "No daily reports generated yet. Configure your scope above and click Send Report Now."
                )}
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/80 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-700">
                  <tr>
                    <th className="text-start font-semibold px-4 py-2.5">{t("المرجع والتوقيت", "Code & Timestamp")}</th>
                    <th className="text-start font-semibold px-4 py-2.5">{t("النطاق والأقسام", "Scope")}</th>
                    <th className="text-start font-semibold px-4 py-2.5">{t("حالة القنوات", "Channel Deliveries")}</th>
                    <th className="text-start font-semibold px-4 py-2.5">{t("تحميل الصيغ والمعاينة", "Downloads & Preview")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {runs.map((run) => (
                    <tr key={run.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40 align-top">
                      <td className="px-4 py-3">
                        <div className="font-mono font-bold text-[#0F2933] dark:text-slate-100" dir="ltr">
                          {run.code}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 flex items-center gap-1.5">
                          <span>{triggerLabel(run.trigger)}</span>
                          <span>·</span>
                          <span className="font-mono tabular-nums" dir="ltr">
                            {formatDateTime(run.createdAt, lang)}
                          </span>
                        </div>
                      </td>

                      <td className="px-4 py-3">
                        <div className="font-semibold text-[#0F766E] dark:text-teal-300 tabular-nums">
                          {t(`${run.selectedItems.length} بند مختار`, `${run.selectedItems.length} selected items`)}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 max-w-xs">
                          {run.reportData?.sections?.map((s) => (lang === "ar" ? s.labelAr : s.labelEn)).join("، ") || "—"}
                        </div>
                      </td>

                      <td className="px-4 py-3 space-y-1">
                        {run.deliveries.map((del) => (
                          <div key={del.channel} className="flex items-center gap-1.5 text-[11px]">
                            {del.status === "sent" || del.status === "queued" ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                            ) : (
                              <XCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                            )}
                            <span className="font-bold text-[#0F2933] dark:text-slate-200">{del.channel}:</span>
                            <span className="text-slate-600 dark:text-slate-300">{del.detail}</span>
                          </div>
                        ))}
                      </td>

                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setPreviewRun(run)}
                            className={`${BTN_SECONDARY} !py-1 !px-2.5 text-[11px] whitespace-nowrap shrink-0`}
                          >
                            <Eye className="w-3 h-3" />
                            <span>{t("معاينة", "Preview")}</span>
                          </button>

                          {run.hasPdf && (
                            <button
                              type="button"
                              disabled={downloadingKey === `${run.id}:PDF`}
                              onClick={() =>
                                void handleDownloadBlob(
                                  `/office/daily-reports/${run.id}/download?format=PDF`,
                                  `${run.code}.pdf`,
                                  `${run.id}:PDF`
                                )
                              }
                              className={`${BTN_TEAL} !py-1 !px-2.5 text-[11px] whitespace-nowrap shrink-0`}
                            >
                              <Download className="w-3 h-3" />
                              <span>PDF</span>
                            </button>
                          )}

                          {run.hasCsv && (
                            <button
                              type="button"
                              onClick={() =>
                                void handleDownloadBlob(
                                  `/office/daily-reports/${run.id}/download?format=CSV`,
                                  `${run.code}.csv`,
                                  `${run.id}:CSV`
                                )
                              }
                              className={`${BTN_SECONDARY} !py-1 !px-2.5 text-[11px] whitespace-nowrap shrink-0`}
                            >
                              <Download className="w-3 h-3" />
                              <span>CSV</span>
                            </button>
                          )}

                          {run.hasHtml && (
                            <button
                              type="button"
                              onClick={() =>
                                void handleDownloadBlob(
                                  `/office/daily-reports/${run.id}/download?format=HTML`,
                                  `${run.code}.html`,
                                  `${run.id}:HTML`
                                )
                              }
                              className={`${BTN_SECONDARY} !py-1 !px-2.5 text-[11px] whitespace-nowrap shrink-0`}
                            >
                              <Download className="w-3 h-3" />
                              <span>HTML</span>
                            </button>
                          )}

                          {run.hasJson && (
                            <button
                              type="button"
                              onClick={() =>
                                void handleDownloadBlob(
                                  `/office/daily-reports/${run.id}/download?format=JSON`,
                                  `${run.code}.json`,
                                  `${run.id}:JSON`
                                )
                              }
                              className={`${BTN_SECONDARY} !py-1 !px-2.5 text-[11px] whitespace-nowrap shrink-0`}
                            >
                              <Download className="w-3 h-3" />
                              <span>JSON</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : backups.length === 0 ? (
          <div className="p-8">
            <EmptyState
              message={t(
                "لا توجد نسخ احتياطية يومية مسجلة بعد. اضغط «نسخة احتياطية الآن» لأخذ أول لقطة.",
                "No daily backups recorded yet. Click Backup Now to create the first snapshot."
              )}
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/80 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-700">
                <tr>
                  <th className="text-start font-semibold px-4 py-2.5">{t("رمز النسخة والتوقيت", "Code & Timestamp")}</th>
                  <th className="text-start font-semibold px-4 py-2.5">{t("الحجم والحالة", "Size & Status")}</th>
                  <th className="text-start font-semibold px-4 py-2.5">{t("محتويات اللقطة", "Snapshot Counts")}</th>
                  <th className="text-start font-semibold px-4 py-2.5">{t("الإجراءات", "Actions")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {backups.map((b) => (
                  <tr key={b.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3">
                      <div className="font-mono font-bold text-[#0F2933] dark:text-slate-100" dir="ltr">
                        {b.code}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 flex items-center gap-1.5">
                        <span>{triggerLabel(b.trigger)}</span>
                        <span>·</span>
                        <span className="font-mono tabular-nums" dir="ltr">
                          {formatDateTime(b.createdAt, lang)}
                        </span>
                      </div>
                    </td>

                    <td className="px-4 py-3">
                      <span
                        className={`inline-block px-2 py-0.5 rounded-md font-bold text-[11px] ${
                          b.status === "SUCCESS"
                            ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                            : "bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300"
                        }`}
                      >
                        {b.status === "SUCCESS" ? t("ناجحة", "Success") : t("فشلت", "Failed")}
                      </span>
                      <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-1" dir="ltr">
                        {formatBytes(b.sizeBytes)}
                      </div>
                    </td>

                    <td className="px-4 py-3 text-[11px] text-slate-600 dark:text-slate-300 tabular-nums">
                      {t(
                        `${b.entityCounts.customers} عميل · ${b.entityCounts.candidates} مرشح · ${b.entityCounts.requests} طلب · ${b.entityCounts.invoices} فاتورة · ${b.entityCounts.procedures} إجراء`,
                        `${b.entityCounts.customers} customers · ${b.entityCounts.candidates} candidates · ${b.entityCounts.requests} requests · ${b.entityCounts.invoices} invoices`
                      )}
                    </td>

                    <td className="px-4 py-3">
                      {canManage && (
                        <div className="flex items-center gap-2">
                          {b.status === "SUCCESS" && (
                            <button
                              type="button"
                              disabled={downloadingKey === `bkp:${b.id}`}
                              onClick={() =>
                                void handleDownloadBlob(
                                  `/office/daily-backups/${b.id}/download`,
                                  `${b.code}.json`,
                                  `bkp:${b.id}`
                                )
                              }
                              className={`${BTN_SECONDARY} !py-1 !px-2.5 text-[11px] whitespace-nowrap shrink-0`}
                            >
                              <Download className="w-3 h-3" />
                              <span>{t("تحميل JSON", "Download JSON")}</span>
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={deletingBackupId === b.id}
                            onClick={() => {
                              setDeleteReason("");
                              setDeleteTargetBackup(b);
                            }}
                            title={t("حذف النسخة ونقلها إلى سلة المهملات", "Move backup to Recycle Bin")}
                            aria-label={t(`حذف النسخة الاحتياطية ${b.code}`, `Delete backup ${b.code}`)}
                            className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/30 text-rose-600 dark:text-rose-400 hover:bg-rose-100 hover:border-rose-300 dark:hover:bg-rose-900/50 transition-colors cursor-pointer shrink-0 disabled:opacity-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Report Preview Modal */}
      {previewRun && (
        <Modal
          open={Boolean(previewRun)}
          title={t(`معاينة التقرير اليومي — ${previewRun.code}`, `Daily Report Preview — ${previewRun.code}`)}
          onClose={() => setPreviewRun(null)}
        >
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/80 rounded-xl p-3 border border-slate-200 dark:border-slate-700">
              <span>
                {t(`البنود المختارة: ${previewRun.selectedItems.length}`, `Selected items: ${previewRun.selectedItems.length}`)}
              </span>
              <span className="font-mono tabular-nums" dir="ltr">
                {formatDateTime(previewRun.createdAt, lang)}
              </span>
            </div>

            <pre className="whitespace-pre-wrap text-xs leading-relaxed bg-slate-50 dark:bg-slate-950 text-[#0F2933] dark:text-slate-100 p-4 rounded-xl border border-slate-200 dark:border-slate-800 max-h-96 overflow-y-auto font-sans">
              {previewRun.summaryText}
            </pre>

            <div className="flex justify-end gap-2">
              {previewRun.hasPdf && (
                <button
                  type="button"
                  onClick={() =>
                    void handleDownloadBlob(
                      `/office/daily-reports/${previewRun.id}/download?format=PDF`,
                      `${previewRun.code}.pdf`,
                      `modal:${previewRun.id}`
                    )
                  }
                  className={BTN_TEAL}
                >
                  <Download className="w-4 h-4" />
                  <span>{t("تحميل PDF", "Download PDF")}</span>
                </button>
              )}
              <button type="button" onClick={() => setPreviewRun(null)} className={BTN_SECONDARY}>
                {t("إغلاق", "Close")}
              </button>
            </div>
          </div>
        </Modal>
      )}
      {/* Delete Daily Backup -> Recycle Bin Confirmation Modal */}
      {deleteTargetBackup && (
        <Modal
          open={Boolean(deleteTargetBackup)}
          title={t("نقل النسخة الاحتياطية إلى سلة المهملات", "Move Backup to Recycle Bin")}
          subtitle={deleteTargetBackup.code}
          onClose={() => {
            if (!deletingBackupId) setDeleteTargetBackup(null);
          }}
        >
          <div className="space-y-4">
            <InlineAlert tone="warn">
              {t(
                `سيتم إزالة النسخة الاحتياطية (${deleteTargetBackup.code}) من سجل النسخ ونقلها بأمان إلى سلة المهملات، ويمكنك استعادتها أو حذفها نهائياً لاحقاً.`,
                `Backup (${deleteTargetBackup.code}) will be removed from the log and safely archived in the Recycle Bin where it can be restored or purged later.`
              )}
            </InlineAlert>

            <div>
              <label className="block text-xs font-semibold text-[#0F2933] dark:text-slate-200 mb-1.5">
                {t("سبب الحذف (اختياري)", "Deletion Reason (Optional)")}
              </label>
              <input
                type="text"
                value={deleteReason}
                onChange={(e) => setDeleteReason(e.target.value)}
                maxLength={200}
                className={INPUT_CLS}
                placeholder={t("مثال: تنظيف النسخ القديمة أو نسخة مكررة", "e.g. Old snapshot cleanup")}
              />
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-700">
              <button
                type="button"
                disabled={Boolean(deletingBackupId)}
                onClick={() => setDeleteTargetBackup(null)}
                className={BTN_SECONDARY}
              >
                {t("إلغاء", "Cancel")}
              </button>
              <button
                type="button"
                disabled={Boolean(deletingBackupId)}
                onClick={() => void handleConfirmDeleteBackup()}
                className={BTN_DANGER}
              >
                <Trash2 className="w-4 h-4 shrink-0" />
                <span>
                  {deletingBackupId
                    ? t("جارٍ النقل...", "Moving...")
                    : t("نقل إلى سلة المهملات", "Move to Recycle Bin")}
                </span>
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
