import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Clock,
  Eye,
  GitMerge,
  Globe,
  Lock,
  RotateCcw,
  Search,
  Settings2,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import { ApiError, apiRequest } from "../lib/api.ts";
import { useAutoSync } from "../hooks/useAutoSync.ts";
import { useI18n } from "../i18n.tsx";
import {
  BTN_DANGER,
  BTN_PRIMARY,
  BTN_SECONDARY,
  BTN_TEAL,
  EmptyState,
  Field,
  INPUT_CLS,
  InlineAlert,
  Modal,
  PageHeader,
  StatusText,
  TabStrip,
  formatDateTime,
} from "../components/ui.tsx";
import {
  RecycleBinPreviewModal,
  type MissingParentItem,
  type RecycleBinPreviewData,
} from "../components/recycle/RecycleBinPreviewModal.tsx";
import { RecycleBinSettingsModal } from "../components/recycle/RecycleBinSettingsModal.tsx";
import {
  DEFAULT_RECYCLE_BIN_SETTINGS,
  type PublicUser,
  type RecycleBinEntityType,
  type RecycleBinSettings,
} from "../shared/types.ts";

type RecycleTabKey =
  | "ALL"
  | "FINANCE"
  | "CANDIDATE"
  | "CUSTOMER"
  | "REQUEST"
  | "DOCUMENT"
  | "CUSTOM_REPORT"
  | "MANUAL_REMINDER"
  | "SUPPORT_TICKET"
  | "DAILY_BACKUP";

interface RecycleBinSummary {
  id: string;
  entityType: RecycleBinEntityType;
  categoryTab: Exclude<RecycleTabKey, "ALL">;
  entityId: string;
  displayTitle: string;
  displaySubtitle: string;
  deletionReason?: string | null;
  countryHint?: string | null;
  deletedByUserId: string;
  deletedByName: string;
  deletedAt: string;
  remainingDays: number | null;
  parentDependenciesCount: number;
  hasPassportConflict: boolean;
}

type PurgeModalState =
  | { mode: "SINGLE"; item: RecycleBinSummary }
  | { mode: "BULK"; ids: string[]; count: number }
  | { mode: "EMPTY"; count: number };

function sanitizeIsoDatesInText(raw: string | null | undefined, lang: "ar" | "en"): string {
  const input = String(raw || "").trim();
  if (!input) return "";
  return input.replace(
    /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?/g,
    (iso) => formatDateTime(iso, lang)
  );
}

export function RecycleBinView({
  onToast,
  onSubViewChange,
  currentUser,
}: {
  onToast: (tone: "success" | "error" | "info", msg: string) => void;
  onSubViewChange?: (label: string | null) => void;
  currentUser?: PublicUser | null;
}) {
  const { lang, t } = useI18n();
  const [items, setItems] = useState<RecycleBinSummary[]>([]);
  const [settings, setSettings] = useState<RecycleBinSettings>(DEFAULT_RECYCLE_BIN_SETTINGS);
  const [canRestore, setCanRestore] = useState(true);
  const [canPermanentDelete, setCanPermanentDelete] = useState(false);
  const [canEmptyBin, setCanEmptyBin] = useState(false);
  const [canManageSettings, setCanManageSettings] = useState(false);
  const [countryScope, setCountryScope] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const [filter, setFilter] = useState<RecycleTabKey>("ALL");
  const [search, setSearch] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [expandedMobileIds, setExpandedMobileIds] = useState<Set<string>>(new Set());

  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [bulkRestoring, setBulkRestoring] = useState(false);

  // Preview Modal state
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewData, setPreviewData] = useState<RecycleBinPreviewData | null>(null);

  // Cascade Restore Confirmation state
  const [cascadePrompt, setCascadePrompt] = useState<{
    item: RecycleBinSummary;
    missingParents: MissingParentItem[];
  } | null>(null);
  const [cascadeRestoring, setCascadeRestoring] = useState(false);

  // Password-verified Purge Modal state
  const [purgeState, setPurgeState] = useState<PurgeModalState | null>(null);
  const [purgePassword, setPurgePassword] = useState("");
  const [purging, setPurging] = useState(false);

  // Manager Settings Modal
  const [settingsOpen, setSettingsOpen] = useState(false);

  const load = async () => {
    try {
      const res = await apiRequest<{
        items: RecycleBinSummary[];
        settings: RecycleBinSettings;
        autoPurgedCount?: number;
        canRestore: boolean;
        canPermanentDelete: boolean;
        canEmptyBin: boolean;
        canManageSettings: boolean;
        countryScope: string | null;
      }>("/recycle-bin", { skipOfflineCache: true });
      setItems(res.items || []);
      if (res.settings) setSettings(res.settings);
      setCanRestore(Boolean(res.canRestore));
      setCanPermanentDelete(Boolean(res.canPermanentDelete));
      setCanEmptyBin(Boolean(res.canEmptyBin));
      setCanManageSettings(Boolean(res.canManageSettings));
      setCountryScope(res.countryScope || null);
      if (res.autoPurgedCount && res.autoPurgedCount > 0) {
        onToast(
          "info",
          t(
            `تم التنظيف التلقائي لعدد (${res.autoPurgedCount}) سجل تجاوزت مدة الاحتفاظ المحددة`,
            `Auto-purged (${res.autoPurgedCount}) expired records beyond retention window`
          )
        );
      }
      setSelectedIds((prev) => {
        const valid = new Set((res.items || []).map((i) => i.id));
        const next = new Set<string>();
        for (const id of prev) if (valid.has(id)) next.add(id);
        return next;
      });
    } catch (err) {
      onToast(
        "error",
        err instanceof Error ? err.message : t("تعذر تحميل سلة المهملات", "Failed to load recycle bin")
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  useAutoSync(() => void load(), ["all"]);

  useEffect(() => {
    if (!onSubViewChange) return;
    if (filter === "ALL") {
      onSubViewChange(null);
      return;
    }
    const map: Record<Exclude<RecycleTabKey, "ALL">, string> = {
      FINANCE: t("الحسابات والفواتير المحذوفة", "Deleted Finance Records"),
      CANDIDATE: t("المرشحون المحذوفون", "Deleted Candidates"),
      CUSTOMER: t("العملاء المحذوفون", "Deleted Customers"),
      REQUEST: t("طلبات الاستقدام المحذوفة", "Deleted Requests"),
      DOCUMENT: t("المرفقات والمستندات المحذوفة", "Deleted Documents"),
      CUSTOM_REPORT: t("التقارير المحذوفة", "Deleted Reports"),
      MANUAL_REMINDER: t("التذكيرات المحذوفة", "Deleted Reminders"),
      SUPPORT_TICKET: t("تذاكر الدعم المحذوفة", "Deleted Support Tickets"),
      DAILY_BACKUP: t("النسخ الاحتياطية المحذوفة", "Deleted Backups"),
    };
    onSubViewChange(map[filter]);
  }, [filter, lang]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      const cat = item.categoryTab || item.entityType;
      if (filter !== "ALL" && cat !== filter) return false;
      if (!q) return true;
      return (
        item.displayTitle.toLowerCase().includes(q) ||
        item.displaySubtitle.toLowerCase().includes(q) ||
        (item.deletionReason || "").toLowerCase().includes(q) ||
        item.deletedByName.toLowerCase().includes(q) ||
        item.entityId.toLowerCase().includes(q)
      );
    });
  }, [items, filter, search]);

  const countOf = (tab: Exclude<RecycleTabKey, "ALL">) =>
    items.filter((i) => (i.categoryTab || i.entityType) === tab).length;

  const allVisibleSelected =
    filtered.length > 0 && filtered.every((item) => selectedIds.has(item.id));

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAllVisible = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        for (const item of filtered) next.delete(item.id);
      } else {
        for (const item of filtered) next.add(item.id);
      }
      return next;
    });
  };

  const toggleMobileExpand = (id: string) => {
    setExpandedMobileIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const openPreview = async (item: RecycleBinSummary): Promise<RecycleBinPreviewData | null> => {
    setPreviewOpen(true);
    setPreviewLoading(true);
    setPreviewData(null);
    try {
      const res = await apiRequest<{ preview: RecycleBinPreviewData }>(`/recycle-bin/${item.id}/preview`);
      setPreviewData(res.preview);
      return res.preview;
    } catch (err) {
      setPreviewOpen(false);
      onToast(
        "error",
        err instanceof Error ? err.message : t("تعذر تحميل معاينة السجل", "Failed to load preview")
      );
      return null;
    } finally {
      setPreviewLoading(false);
    }
  };

  const executeRestore = async (item: RecycleBinSummary, cascadeParent: boolean) => {
    setRestoringId(item.id);
    try {
      const res = await apiRequest<{
        success: boolean;
        cascadeRestored?: Array<{ displayTitle: string }>;
        recalculatedSummaryAr?: string;
        recalculatedSummaryEn?: string;
      }>(`/recycle-bin/${item.id}/restore`, {
        method: "POST",
        body: { cascadeParent },
        skipOfflineQueue: true,
      });

      const baseMsg = t(
        `تمت استعادة (${item.displayTitle}) إلى قسمه الأصلي بنجاح`,
        `Restored (${item.displayTitle}) back to its original module`
      );
      const recalcMsg = lang === "ar" ? res.recalculatedSummaryAr : res.recalculatedSummaryEn;
      const cascadeNote =
        res.cascadeRestored && res.cascadeRestored.length > 0
          ? t(
              ` · مع استعادة ${res.cascadeRestored.length} سجل مرتبط`,
              ` · including ${res.cascadeRestored.length} linked parent(s)`
            )
          : "";
      onToast("success", `${baseMsg}${cascadeNote}${recalcMsg ? ` — ${recalcMsg}` : ""}`);
      setPreviewOpen(false);
      setCascadePrompt(null);
      setItems((prev) => prev.filter((x) => x.id !== item.id));
      await load();
    } catch (err) {
      if (err instanceof ApiError && err.code === "PARENT_IN_RECYCLE_BIN") {
        // Fetch exact parent dependency names via preview endpoint
        try {
          const prevRes = await apiRequest<{ preview: RecycleBinPreviewData }>(
            `/recycle-bin/${item.id}/preview`
          );
          setCascadePrompt({
            item,
            missingParents: prevRes.preview.parentDependencies || [],
          });
        } catch {
          onToast("error", err.message);
        }
        return;
      }
      onToast("error", err instanceof Error ? err.message : t("تعذر استعادة العنصر", "Restore failed"));
    } finally {
      setRestoringId(null);
    }
  };

  const handleRestoreClick = async (item: RecycleBinSummary) => {
    if (item.hasPassportConflict) {
      // Open preview so user clearly sees the blocking duplicate passport conflict
      await openPreview(item);
      return;
    }
    if (item.parentDependenciesCount > 0) {
      setRestoringId(item.id);
      try {
        const res = await apiRequest<{ preview: RecycleBinPreviewData }>(
          `/recycle-bin/${item.id}/preview`
        );
        if (res.preview.parentDependencies.length > 0) {
          setCascadePrompt({ item, missingParents: res.preview.parentDependencies });
          setRestoringId(null);
          return;
        }
      } catch {
        // Fallback to normal restore route which handles 409 safely
      }
      setRestoringId(null);
    }
    await executeRestore(item, false);
  };

  const handleBulkRestore = async () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    setBulkRestoring(true);
    try {
      const res = await apiRequest<{
        restoredIds: string[];
        skipped: Array<{ id: string; displayTitle: string; reason: string }>;
        cascadeRestoredCount: number;
      }>("/recycle-bin/bulk-restore", {
        method: "POST",
        body: { ids, cascadeParent: true },
        skipOfflineQueue: true,
      });

      if (res.restoredIds.length > 0) {
        onToast(
          "success",
          t(
            `تمت استعادة (${res.restoredIds.length}) سجل${
              res.cascadeRestoredCount > 0 ? ` مع (${res.cascadeRestoredCount}) سجل أب مرتبط` : ""
            } وإعادة احتساب المؤشرات المرتبطة.`,
            `Restored (${res.restoredIds.length}) record(s)${
              res.cascadeRestoredCount > 0 ? ` and (${res.cascadeRestoredCount}) linked parent(s)` : ""
            }.`
          )
        );
      }
      if (res.skipped.length > 0) {
        onToast(
          "info",
          t(
            `تعذر استعادة (${res.skipped.length}) سجل: ${res.skipped[0].displayTitle} — ${res.skipped[0].reason}`,
            `Skipped (${res.skipped.length}) record(s): ${res.skipped[0].displayTitle} — ${res.skipped[0].reason}`
          )
        );
      }
      setSelectedIds(new Set());
      await load();
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : t("تعذرت الاستعادة الجماعية", "Bulk restore failed"));
    } finally {
      setBulkRestoring(false);
    }
  };

  const requiresPasswordForModal = (state: PurgeModalState | null): boolean => {
    if (!state) return false;
    if (
      state.mode === "SINGLE" &&
      state.item.entityType === "MANUAL_REMINDER" &&
      !canPermanentDelete
    ) {
      return false;
    }
    return Boolean(settings.requirePasswordForPurge);
  };

  const handleConfirmPurge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!purgeState) return;
    const needPwd = requiresPasswordForModal(purgeState);
    if (needPwd && !purgePassword.trim()) {
      onToast("error", t("يرجى إدخال كلمة المرور الحالية للتأكيد", "Please enter current password"));
      return;
    }

    setPurging(true);
    try {
      if (purgeState.mode === "SINGLE") {
        await apiRequest(`/recycle-bin/${purgeState.item.id}`, {
          method: "DELETE",
          body: needPwd ? { currentPassword: purgePassword } : undefined,
          skipOfflineQueue: true,
        });
        onToast(
          "info",
          t(
            `تم الحذف النهائي للعنصر (${purgeState.item.displayTitle})`,
            `Permanently deleted (${purgeState.item.displayTitle})`
          )
        );
      } else if (purgeState.mode === "BULK") {
        const res = await apiRequest<{ purgedCount: number }>("/recycle-bin/bulk-purge", {
          method: "POST",
          body: {
            ids: purgeState.ids,
            ...(needPwd ? { currentPassword: purgePassword } : {}),
          },
          skipOfflineQueue: true,
        });
        onToast(
          "info",
          t(
            `تم الحذف النهائي لعدد (${res.purgedCount}) سجل محدد`,
            `Permanently purged (${res.purgedCount}) selected records`
          )
        );
        setSelectedIds(new Set());
      } else {
        const res = await apiRequest<{ purgedCount: number }>("/recycle-bin", {
          method: "DELETE",
          body: {
            confirmEmpty: true,
            ...(needPwd ? { currentPassword: purgePassword } : {}),
          },
          skipOfflineQueue: true,
        });
        onToast(
          "info",
          t(
            `تم إفراغ سلة المهملات بالكامل (${res.purgedCount} سجل)`,
            `Emptied Recycle Bin (${res.purgedCount} records removed)`
          )
        );
        setSelectedIds(new Set());
      }

      setPurgeState(null);
      setPurgePassword("");
      await load();
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : t("تعذر تنفيذ الحذف النهائي", "Purge failed"));
    } finally {
      setPurging(false);
    }
  };

  const renderRemainingLabel = (remainingDays: number | null) => {
    if (remainingDays === null) {
      return t("احتفاظ دائم", "Permanent");
    }
    if (remainingDays <= 3) {
      return t(`ينتهي خلال ${remainingDays} يوم`, `${remainingDays}d left`);
    }
    return t(`متبقي ${remainingDays} يوماً`, `${remainingDays}d remaining`);
  };

  const canPurgeItem = (item: RecycleBinSummary): boolean =>
    canPermanentDelete ||
    (item.entityType === "MANUAL_REMINDER" && item.deletedByUserId === currentUser?.id);

  return (
    <div>
      <PageHeader
        title={t("سلة المهملات والاستعادة", "Recycle Bin & Recovery")}
        subtitle={t(
          "تُحفظ السجلات المحذوفة بأمان هنا مع سبب الحذف والمعاينة الكاملة والاستعادة المترابطة وإعادة احتساب المؤشرات تلقائياً.",
          "Soft-deleted records are archived here with deletion reasons, masked inspection, cascade parent recovery, and automatic recalculation."
        )}
        actions={
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full sm:w-auto">
            {canManageSettings && (
              <button
                type="button"
                data-guide-id="rec-retention-settings"
                onClick={() => setSettingsOpen(true)}
                className={`${BTN_SECONDARY} w-full sm:w-auto last:odd:col-span-2 sm:last:odd:col-span-1`}
              >
                <Settings2 className="w-4 h-4 text-[#0F766E] shrink-0" />
                <span className="truncate">{t("إعدادات الاحتفاظ والأمان", "Retention & Security")}</span>
              </button>
            )}
            {canEmptyBin && items.length > 0 && (
              <button
                type="button"
                data-guide-id="rec-empty-bin"
                onClick={() => {
                  setPurgePassword("");
                  setPurgeState({ mode: "EMPTY", count: items.length });
                }}
                className={`${BTN_DANGER} w-full sm:w-auto last:odd:col-span-2 sm:last:odd:col-span-1`}
              >
                <Trash2 className="w-4 h-4 shrink-0" />
                <span className="truncate">{t("إفراغ السلة بالكامل", "Empty Recycle Bin")}</span>
              </button>
            )}
          </div>
        }
      />

      <div className="space-y-3 mb-5">
        <InlineAlert tone="info" title={t("حوكمة الحذف الآمن والاحتفاظ", "Soft-Delete & Retention Policy")}>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>
              {settings.retentionDays === 0
                ? t(
                    "الاحتفاظ التلقائي: احتفاظ دائم (لا يتم الحذف التلقائي إلا بأمر المالك أو المدير العام).",
                    "Retention policy: Permanent (manual purge by Owner/GM only)."
                  )
                : t(
                    `الاحتفاظ التلقائي: ${settings.retentionDays} يوماً قبل التنظيف التلقائي.`,
                    `Retention policy: ${settings.retentionDays} days before auto-purge.`
                  )}
            </span>
            <span>·</span>
            <span>
              {settings.requirePasswordForPurge
                ? t("الحذف النهائي محمي بتأكيد كلمة المرور.", "Permanent purge requires password verification.")
                : t("الحذف النهائي مفعّل للمالك والمدير العام.", "Permanent purge enabled for Owner & GM.")}
            </span>
          </div>
        </InlineAlert>

        {countryScope && (
          <InlineAlert tone="warn">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <Globe className="w-4 h-4 shrink-0" />
              {t(
                `النطاق الجغرافي المفعل لحسابك (${countryScope}): تُعرض وتُستعاد السجلات المطابقة لدولتك فقط.`,
                `Country-scoped access active (${countryScope}): only matching records are visible and restorable.`
              )}
            </span>
          </InlineAlert>
        )}
      </div>

      <div data-guide-id="rec-tabs">
        <TabStrip
          active={filter}
          onChange={(key) => setFilter(key as RecycleTabKey)}
          tabs={[
            { key: "ALL", label: t("الكل", "All"), count: items.length },
            { key: "FINANCE", label: t("الحسابات والفواتير", "Finance"), count: countOf("FINANCE") },
            { key: "CANDIDATE", label: t("المرشحون", "Candidates"), count: countOf("CANDIDATE") },
            { key: "CUSTOMER", label: t("العملاء", "Customers"), count: countOf("CUSTOMER") },
            { key: "REQUEST", label: t("طلبات الاستقدام", "Requests"), count: countOf("REQUEST") },
            { key: "DOCUMENT", label: t("المرفقات والمستندات", "Documents"), count: countOf("DOCUMENT") },
            { key: "CUSTOM_REPORT", label: t("التقارير", "Reports"), count: countOf("CUSTOM_REPORT") },
            { key: "MANUAL_REMINDER", label: t("التذكيرات", "Reminders"), count: countOf("MANUAL_REMINDER") },
            { key: "SUPPORT_TICKET", label: t("الدعم", "Support"), count: countOf("SUPPORT_TICKET") },
            { key: "DAILY_BACKUP", label: t("النسخ الاحتياطية", "Backups"), count: countOf("DAILY_BACKUP") },
          ]}
        />
      </div>

      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 mb-4">
        <div data-guide-id="rec-search-bar" className="relative flex-1 max-w-lg">
          <Search className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t(
              "بحث بالكود (INV / CND / REQ / CUS) أو الاسم أو سبب الحذف أو اسم الموظف...",
              "Search by code, title, deletion reason, or staff name..."
            )}
            className={`${INPUT_CLS} ps-9`}
          />
        </div>

        {selectedIds.size > 0 && (
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 bg-[#F0FDFA] border border-[#0F766E]/30 rounded-xl p-3 sm:px-3.5 sm:py-2 w-full lg:w-auto">
            <span className="col-span-2 sm:col-span-1 text-xs font-bold text-[#0F2933] tabular-nums">
              {t(`تم تحديد (${selectedIds.size}) سجل`, `(${selectedIds.size}) selected`)}
            </span>
            {canRestore && (
              <button
                type="button"
                disabled={bulkRestoring}
                onClick={() => void handleBulkRestore()}
                className={`${BTN_TEAL} w-full sm:w-auto`}
              >
                <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">
                  {bulkRestoring ? t("جارٍ الاستعادة...", "Restoring...") : t("استعادة المحدد", "Restore Selected")}
                </span>
              </button>
            )}
            {canPermanentDelete && (
              <button
                type="button"
                onClick={() => {
                  const ids = Array.from(selectedIds);
                  setPurgePassword("");
                  setPurgeState({ mode: "BULK", ids, count: ids.length });
                }}
                className={`${BTN_DANGER} w-full sm:w-auto`}
              >
                <Trash2 className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{t("حذف نهائي للمحدد", "Purge Selected")}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setSelectedIds(new Set())}
              className="col-span-2 sm:col-span-1 min-h-[36px] sm:min-h-0 text-xs font-semibold text-slate-500 hover:text-[#0F2933] px-2 cursor-pointer"
            >
              {t("إلغاء التحديد", "Clear")}
            </button>
          </div>
        )}
      </div>

      {loading ? (
        <div className="py-12 text-center text-sm text-slate-500">
          {t("جارٍ تحميل سلة المهملات...", "Loading recycle bin...")}
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          message={t(
            "سلة المهملات فارغة حالياً ضمن هذا التصنيف.",
            "The recycle bin is currently empty for this category."
          )}
        />
      ) : (
        <>
          {/* Desktop Data Grid */}
          <div className="hidden md:block bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                  <tr>
                    <th className="py-3 px-3 text-center w-10">
                      <input
                        type="checkbox"
                        checked={allVisibleSelected}
                        onChange={toggleSelectAllVisible}
                        aria-label={t("تحديد الكل", "Select all")}
                        className="w-4 h-4 accent-[#0F766E] rounded cursor-pointer"
                      />
                    </th>
                    <th className="text-start py-3 px-3 font-semibold">{t("القسم", "Module")}</th>
                    <th className="text-start py-3 px-3 font-semibold">
                      {t("السجل المحذوف وسبب الحذف", "Deleted Record & Reason")}
                    </th>
                    <th className="text-start py-3 px-3 font-semibold">{t("حُذف بواسطة", "Deleted By")}</th>
                    <th className="text-start py-3 px-3 font-semibold">{t("تاريخ الحذف", "Deleted At")}</th>
                    <th className="text-end py-3 px-4 font-semibold">{t("الإجراءات", "Actions")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filtered.map((item) => {
                    const checked = selectedIds.has(item.id);
                    const cleanSub = sanitizeIsoDatesInText(item.displaySubtitle, lang);
                    return (
                      <tr
                        key={item.id}
                        className={`transition-colors ${
                          checked ? "bg-[#F0FDFA]/60" : "hover:bg-slate-50/70"
                        }`}
                      >
                        <td className="py-3.5 px-3 text-center align-top">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleSelectOne(item.id)}
                            aria-label={item.displayTitle}
                            className="mt-1 w-4 h-4 accent-[#0F766E] rounded cursor-pointer"
                          />
                        </td>
                        <td className="py-3.5 px-3 align-top">
                          <StatusText status={item.entityType} />
                        </td>
                        <td className="py-3.5 px-3 align-top">
                          <div className="font-bold text-[#0F2933] leading-snug">{item.displayTitle}</div>
                          {cleanSub && (
                            <div className="text-xs text-slate-600 mt-0.5">{cleanSub}</div>
                          )}
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 mt-1">
                            <span>
                              {t("سبب الحذف:", "Reason:")}{" "}
                              <strong className="font-medium text-slate-700">
                                {item.deletionReason || t("غير محدد", "Unspecified")}
                              </strong>
                            </span>
                            <span>·</span>
                            <span
                              className={`inline-flex items-center gap-1 tabular-nums ${
                                item.remainingDays !== null && item.remainingDays <= 3
                                  ? "text-rose-700 font-semibold"
                                  : "text-slate-500"
                              }`}
                            >
                              <Clock className="w-3 h-3" />
                              {renderRemainingLabel(item.remainingDays)}
                            </span>
                            {item.parentDependenciesCount > 0 && (
                              <>
                                <span>·</span>
                                <span className="inline-flex items-center gap-1 text-amber-700 font-semibold">
                                  <GitMerge className="w-3 h-3" />
                                  {t("يتطلب استعادة سجل أب مرتبط", "Linked parent in bin")}
                                </span>
                              </>
                            )}
                            {item.hasPassportConflict && (
                              <>
                                <span>·</span>
                                <span className="inline-flex items-center gap-1 text-rose-700 font-semibold">
                                  <AlertTriangle className="w-3 h-3" />
                                  {t("تعارض جواز سفر نشط", "Passport conflict")}
                                </span>
                              </>
                            )}
                          </div>
                        </td>
                        <td className="py-3.5 px-3 text-xs text-slate-700 font-medium align-top whitespace-nowrap">
                          {item.deletedByName}
                        </td>
                        <td className="py-3.5 px-3 text-xs text-slate-500 align-top whitespace-nowrap">
                          <span dir="ltr" className="font-mono tabular-nums inline-block">
                            {formatDateTime(item.deletedAt, lang)}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 align-top">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => void openPreview(item)}
                              className={`${BTN_SECONDARY} !py-1.5 !px-2.5 !text-xs`}
                              title={t("معاينة البيانات المحذوفة", "Inspect record")}
                            >
                              <Eye className="w-3.5 h-3.5 text-[#0F766E]" />
                              <span>{t("معاينة", "Preview")}</span>
                            </button>
                            {canRestore && (
                              <button
                                type="button"
                                disabled={restoringId === item.id}
                                onClick={() => void handleRestoreClick(item)}
                                className={`${BTN_TEAL} !py-1.5 !px-3 !text-xs`}
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                                <span>
                                  {restoringId === item.id
                                    ? t("جارٍ...", "Wait...")
                                    : t("استعادة", "Restore")}
                                </span>
                              </button>
                            )}
                            {canPurgeItem(item) && (
                              <button
                                type="button"
                                onClick={() => {
                                  setPurgePassword("");
                                  setPurgeState({ mode: "SINGLE", item });
                                }}
                                className={`${BTN_SECONDARY} !py-1.5 !px-2.5 !text-xs !text-rose-700 hover:!bg-rose-50 !border-rose-200`}
                                title={t("حذف نهائي", "Delete Permanently")}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile Expandable Cards */}
          <div className="md:hidden space-y-2.5">
            <div className="flex items-center justify-between px-1 py-1 text-xs text-slate-600">
              <label className="inline-flex items-center gap-2 cursor-pointer font-semibold">
                <input
                  type="checkbox"
                  checked={allVisibleSelected}
                  onChange={toggleSelectAllVisible}
                  className="w-4 h-4 accent-[#0F766E] rounded cursor-pointer"
                />
                <span>{t("تحديد الكل الظاهر", "Select all visible")}</span>
              </label>
              <span className="tabular-nums text-slate-400">
                {t(`${filtered.length} سجل`, `${filtered.length} items`)}
              </span>
            </div>

            {filtered.map((item) => {
              const checked = selectedIds.has(item.id);
              const expanded = expandedMobileIds.has(item.id);
              const cleanSub = sanitizeIsoDatesInText(item.displaySubtitle, lang);
              return (
                <div
                  key={item.id}
                  className={`border rounded-xl p-3.5 bg-white transition-colors ${
                    checked ? "border-[#0F766E] bg-[#F0FDFA]/40" : "border-slate-200"
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleSelectOne(item.id)}
                      className="mt-1 w-4 h-4 accent-[#0F766E] rounded cursor-pointer shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <StatusText status={item.entityType} />
                        <span dir="ltr" className="text-[11px] font-mono tabular-nums text-slate-400">
                          {formatDateTime(item.deletedAt, lang)}
                        </span>
                      </div>
                      <div className="font-bold text-sm text-[#0F2933] mt-1">{item.displayTitle}</div>
                      {cleanSub && <div className="text-xs text-slate-600 mt-0.5">{cleanSub}</div>}
                    </div>
                    <button
                      type="button"
                      onClick={() => toggleMobileExpand(item.id)}
                      className="p-1 text-slate-400 hover:text-[#0F2933] cursor-pointer"
                      aria-label={t("تفاصيل", "Details")}
                    >
                      {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                    </button>
                  </div>

                  {expanded && (
                    <div className="mt-3 pt-3 border-t border-slate-100 space-y-2 text-xs text-slate-600">
                      <div>
                        <span className="text-slate-400">{t("سبب الحذف:", "Reason:")} </span>
                        <span className="font-medium text-[#0F2933]">
                          {item.deletionReason || t("غير محدد", "Unspecified")}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span>
                          {t("حُذف بواسطة:", "By:")} <strong className="text-[#0F2933]">{item.deletedByName}</strong>
                        </span>
                        <span className="tabular-nums">{renderRemainingLabel(item.remainingDays)}</span>
                      </div>
                      {item.parentDependenciesCount > 0 && (
                        <div className="text-amber-700 font-semibold">
                          {t("يتطلب استعادة سجل أب مرتبط في السلة", "Requires linked parent cascade restore")}
                        </div>
                      )}
                      {item.hasPassportConflict && (
                        <div className="text-rose-700 font-semibold">
                          {t("تعارض: جواز السفر مسجل لمرشح نشط حالياً", "Conflict: duplicate active passport")}
                        </div>
                      )}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-end gap-1.5 mt-3 pt-2.5 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() => void openPreview(item)}
                      className={`${BTN_SECONDARY} !py-1.5 !px-2.5 !text-xs`}
                    >
                      <Eye className="w-3.5 h-3.5 text-[#0F766E]" />
                      <span>{t("معاينة", "Preview")}</span>
                    </button>
                    {canRestore && (
                      <button
                        type="button"
                        disabled={restoringId === item.id}
                        onClick={() => void handleRestoreClick(item)}
                        className={`${BTN_TEAL} !py-1.5 !px-3 !text-xs`}
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>{t("استعادة", "Restore")}</span>
                      </button>
                    )}
                    {canPurgeItem(item) && (
                      <button
                        type="button"
                        onClick={() => {
                          setPurgePassword("");
                          setPurgeState({ mode: "SINGLE", item });
                        }}
                        className={`${BTN_SECONDARY} !py-1.5 !px-2.5 !text-xs !text-rose-700 !border-rose-200`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {!canPermanentDelete && items.length > 0 && (
        <div className="mt-4 flex items-center gap-2 text-xs text-slate-500">
          <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0" />
          <span>
            {t(
              "الحذف النهائي وإفراغ سلة المهملات وإدارة مدة الاحتفاظ صلاحيات محصورة لمالك المكتب أو المدير العام.",
              "Permanent purge, emptying the bin, and retention settings are restricted to the Office Owner or General Manager."
            )}
          </span>
        </div>
      )}

      {/* Record Inspection Preview Modal */}
      <RecycleBinPreviewModal
        open={previewOpen}
        onClose={() => setPreviewOpen(false)}
        preview={previewData}
        loading={previewLoading}
        canRestore={canRestore}
        restoring={Boolean(previewData && restoringId === previewData.id)}
        onRestore={(cascadeParent) => {
          if (!previewData) return;
          const match = items.find((i) => i.id === previewData.id);
          if (match) void executeRestore(match, cascadeParent);
        }}
      />

      {/* Smart Cascade Restore Modal (تنبيه السجل المرتبط) */}
      <Modal
        open={Boolean(cascadePrompt)}
        onClose={() => {
          if (!cascadeRestoring) setCascadePrompt(null);
        }}
        title={t("تنبيه السجل المرتبط", "Linked Parent Record Alert")}
        maxWidth="max-w-md"
      >
        {cascadePrompt && (
          <div className="space-y-4">
            <InlineAlert tone="warn">
              <div className="space-y-2">
                <p>
                  {t(
                    `السجل (${cascadePrompt.item.displayTitle}) مرتبط بسجل أب موجود حالياً في سلة المهملات ولا يمكن استعادته منفرداً قبل استعادة السجل المرتبط به:`,
                    `Record (${cascadePrompt.item.displayTitle}) belongs to deleted parent record(s) in the Recycle Bin:`
                  )}
                </p>
                <ul className="list-disc ps-5 text-xs font-bold space-y-1">
                  {cascadePrompt.missingParents.map((p) => (
                    <li key={p.recycleId}>{p.displayTitle}</li>
                  ))}
                </ul>
              </div>
            </InlineAlert>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={cascadeRestoring}
                onClick={() => setCascadePrompt(null)}
                className={BTN_SECONDARY}
              >
                {t("إلغاء", "Cancel")}
              </button>
              <button
                type="button"
                disabled={cascadeRestoring}
                onClick={async () => {
                  setCascadeRestoring(true);
                  await executeRestore(cascadePrompt.item, true);
                  setCascadeRestoring(false);
                }}
                className={BTN_TEAL}
              >
                <GitMerge className="w-4 h-4" />
                <span>
                  {cascadeRestoring
                    ? t("جارٍ الاستعادة المترابطة...", "Restoring...")
                    : t("استعادة السجل مع السجل المرتبط به", "Restore with Linked Parent")}
                </span>
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Password-Protected Permanent Purge Confirmation Modal */}
      <Modal
        open={Boolean(purgeState)}
        onClose={() => {
          if (!purging) {
            setPurgeState(null);
            setPurgePassword("");
          }
        }}
        title={
          purgeState?.mode === "EMPTY"
            ? t("تأكيد إفراغ سلة المهملات بالكامل", "Confirm Empty Recycle Bin")
            : purgeState?.mode === "BULK"
              ? t("تأكيد الحذف النهائي الجماعي", "Confirm Bulk Permanent Purge")
              : t("تأكيد الحذف النهائي", "Confirm Permanent Deletion")
        }
        maxWidth="max-w-md"
      >
        {purgeState && (
          <form onSubmit={handleConfirmPurge} className="space-y-4">
            <InlineAlert tone="danger">
              {purgeState.mode === "EMPTY"
                ? t(
                    `تحذير سيادي: سيتم مسح جميع السجلات المحفوظة في سلة المهملات نهائياً (${purgeState.count} سجل) ولا يمكن التراجع بعد التنفيذ.`,
                    `Sovereign warning: All (${purgeState.count}) records in the Recycle Bin will be permanently erased and cannot be recovered.`
                  )
                : purgeState.mode === "BULK"
                  ? t(
                      `هل أنت متأكد من الحذف النهائي لعدد (${purgeState.count}) سجل محدد؟ لا يمكن استرجاعها بعد التأكيد.`,
                      `Permanently erase (${purgeState.count}) selected records? This cannot be undone.`
                    )
                  : t(
                      `هل أنت متأكد من الحذف النهائي للعنصر (${purgeState.item.displayTitle})؟ لا يمكن التراجع عن هذا الإجراء بعد التنفيذ.`,
                      `Permanently erase (${purgeState.item.displayTitle})? This action cannot be undone.`
                    )}
            </InlineAlert>

            {requiresPasswordForModal(purgeState) && (
              <Field
                label={t("كلمة المرور الحالية للمصادقة", "Current Password Verification")}
                required
                hint={t(
                  "مطلوب طبقاً لسياسة أمان سلة المهملات لمنع الإتلاف العرضي.",
                  "Required by Recycle Bin security policy to prevent accidental erasure."
                )}
              >
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3" />
                  <input
                    type="password"
                    value={purgePassword}
                    onChange={(e) => setPurgePassword(e.target.value)}
                    placeholder="••••••••••"
                    className={`${INPUT_CLS} ps-9`}
                    autoFocus
                    required
                  />
                </div>
              </Field>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={purging}
                onClick={() => {
                  setPurgeState(null);
                  setPurgePassword("");
                }}
                className={BTN_SECONDARY}
              >
                {t("إلغاء", "Cancel")}
              </button>
              <button
                type="submit"
                disabled={purging || (requiresPasswordForModal(purgeState) && !purgePassword.trim())}
                className={BTN_DANGER}
              >
                <Trash2 className="w-4 h-4" />
                <span>
                  {purging
                    ? t("جارٍ الحذف النهائي...", "Purging...")
                    : purgeState.mode === "EMPTY"
                      ? t("إفراغ السلة نهائياً", "Empty Permanently")
                      : t("تأكيد الحذف النهائي", "Delete Permanently")}
                </span>
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Manager Retention & Security Policy Modal */}
      <RecycleBinSettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        initialSettings={settings}
        onToast={onToast}
        onSaved={(next, purged) => {
          setSettings(next);
          onToast(
            "success",
            purged > 0
              ? t(
                  `تم حفظ سياسة سلة المهملات وتنظيف (${purged}) سجل منتهي الصلاحية`,
                  `Saved Recycle Bin policy and auto-purged (${purged}) expired records`
                )
              : t("تم حفظ سياسة سلة المهملات والاحتفاظ التلقائي بنجاح", "Recycle Bin policy saved")
          );
          void load();
        }}
      />
    </div>
  );
}
