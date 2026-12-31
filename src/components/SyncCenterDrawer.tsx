import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  CloudOff,
  FileEdit,
  History,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Trash2,
  Wifi,
  WifiOff,
  X,
  ArrowUpRight,
} from "lucide-react";
import { apiRequest } from "../lib/api.ts";
import { formatFinanceDateTime } from "../lib/financeSmartFilter.ts";
import { syncManager, useSyncState } from "../lib/syncManager.ts";
import { useI18n, type SectionKey } from "../i18n.tsx";
import { formatDateTime } from "./ui.tsx";
import type { OfflineQueueItem } from "../lib/offlineDb.ts";
import type { EntityActivityLogRecord } from "../shared/types.ts";

interface SyncCenterDrawerProps {
  open: boolean;
  onClose: () => void;
  onNavigate: (section: SectionKey) => void;
  onToast: (tone: "success" | "error" | "info", msg: string) => void;
}

const VALID_SECTIONS = new Set<SectionKey>([
  "dashboard",
  "office",
  "candidates",
  "customers",
  "requests",
  "matching",
  "interviews",
  "procedures",
  "finance",
  "reports",
  "settings",
  "recycleBin",
  "support",
  "notifications",
]);

export function SyncCenterDrawer({
  open,
  onClose,
  onNavigate,
  onToast,
}: SyncCenterDrawerProps) {
  const { lang, t } = useI18n();
  const sync = useSyncState();
  const [activeTab, setActiveTab] = useState<"queue" | "drafts" | "sync_log">("queue");
  const [busyItemId, setBusyItemId] = useState<string | null>(null);
  const [syncLogs, setSyncLogs] = useState<EntityActivityLogRecord[]>([]);
  const [syncLogAllowed, setSyncLogAllowed] = useState(true);
  const [syncLogLoading, setSyncLogLoading] = useState(false);

  useEffect(() => {
    if (!open || activeTab !== "sync_log") return;
    setSyncLogLoading(true);
    apiRequest<{ logs: EntityActivityLogRecord[] }>("/audit-logs/entity?module=sync&importance=all")
      .then((res) => {
        setSyncLogs(res.logs || []);
        setSyncLogAllowed(true);
      })
      .catch(() => {
        setSyncLogAllowed(false);
      })
      .finally(() => setSyncLogLoading(false));
  }, [open, activeTab, sync.lastSyncedAt]);

  if (!open) return null;

  const handleManualSync = async () => {
    if (sync.isOffline) {
      const ok = await syncManager.checkConnectivityAndSync(true);
      if (!ok) {
        onToast(
          "error",
          t(
            "تعذر الاتصال بالخادم حالياً — العمليات المعلّقة محفوظة بأمان في جهازك",
            "Server is still unreachable — pending actions remain safely saved locally"
          )
        );
      }
      return;
    }
    await syncManager.syncNow({ silentIfEmpty: false });
  };

  const handleRetryItem = async (item: OfflineQueueItem, forceOverwrite = false) => {
    setBusyItemId(item.id);
    try {
      await syncManager.retryItem(item.id, { forceOverwrite });
    } finally {
      setBusyItemId(null);
    }
  };

  const handleDiscardItem = async (item: OfflineQueueItem) => {
    setBusyItemId(item.id);
    try {
      await syncManager.discardItem(item.id);
      onToast(
        "info",
        t("تمت إزالة العملية من قائمة المزامنة", "Action removed from sync queue")
      );
    } finally {
      setBusyItemId(null);
    }
  };

  const handleDiscardDraft = async (formId: string) => {
    await syncManager.discardDraft(formId);
    onToast("info", t("تم حذف المسودة المحلية", "Local draft discarded"));
  };

  const statusMeta = (status: OfflineQueueItem["status"]) => {
    if (status === "SYNCING") {
      return {
        label: t("جارٍ المزامنة...", "Syncing..."),
        cls: "bg-sky-50 text-sky-800 border-sky-200",
        icon: RefreshCw,
        spin: true,
      };
    }
    if (status === "CONFLICT") {
      return {
        label: t("تعارض بيانات (409)", "Data Conflict (409)"),
        cls: "bg-amber-50 text-amber-900 border-amber-300",
        icon: AlertTriangle,
        spin: false,
      };
    }
    if (status === "REJECTED") {
      return {
        label: t("مرفوض — صلاحية / تحقق", "Rejected — Auth / Validation"),
        cls: "bg-rose-50 text-rose-800 border-rose-200",
        icon: ShieldAlert,
        spin: false,
      };
    }
    if (status === "DEAD_LETTER") {
      return {
        label: t("متعثر — تجاوز الحد الأقصى للمحاولات", "Dead Letter — Max Retries Exceeded"),
        cls: "bg-rose-100 text-rose-900 border-rose-300",
        icon: ShieldAlert,
        spin: false,
      };
    }
    return {
      label: t("بانتظار المزامنة", "Pending Sync"),
      cls: "bg-slate-100 text-slate-700 border-slate-200",
      icon: Clock,
      spin: false,
    };
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0F2033]/50 flex justify-end print:hidden no-print"
      onClick={onClose}
    >
      <aside
        className="w-full max-w-lg bg-white h-full shadow-2xl flex flex-col border-s border-slate-200 wasit-drawer-enter"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={t("مركز المزامنة والعمل دون اتصال", "Offline & Sync Center")}
      >
        {/* Header */}
        <div className="relative px-5 py-4 pe-14 border-b border-slate-200 flex items-center gap-3 bg-gradient-to-l from-[#0f2933] to-[#17243A] text-white shrink-0">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <div
              className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                sync.isOffline ? "bg-amber-500/20 text-amber-300" : "bg-[#167D83]/30 text-teal-200"
              }`}
            >
              {sync.isOffline ? <WifiOff className="w-5 h-5" /> : <Wifi className="w-5 h-5" />}
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold truncate">
                {t("مركز المزامنة والعمل دون اتصال", "Offline & Sync Center")}
              </h2>
              <p className="text-[11px] text-slate-300 truncate mt-0.5">
                {sync.isOffline
                  ? t("غير متصل — يتم حفظ التغييرات محلياً بترتيب زمني", "Offline — changes are queued locally in order")
                  : sync.isSyncing && sync.pendingCount > 0
                    ? t("جارٍ مزامنة العمليات المعلّقة مع الخادم...", "Replaying queued actions to the server...")
                    : sync.pendingCount > 0
                      ? t(`متصل بالخادم · توجد ${sync.pendingCount} عملية معلّقة بانتظار المزامنة`, `Connected — ${sync.pendingCount} pending action(s) queued`)
                      : t("متصل بالخادم — جميع الطلبات محمية بمفاتيح منع التكرار", "Connected — all replays enforce RBAC & idempotency")}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="absolute top-3 end-3 p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
            aria-label={t("إغلاق", "Close")}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Status Summary & Action Strip */}
        <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 space-y-3">
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="bg-white rounded-lg border border-slate-200 p-2">
              <div className="text-base font-bold font-mono text-[#17243A] tabular-nums">
                {sync.pendingCount}
              </div>
              <div className="text-[11px] text-slate-500">{t("بانتظار الإرسال", "Pending")}</div>
            </div>
            <div className="bg-white rounded-lg border border-amber-200 p-2">
              <div className="text-base font-bold font-mono text-amber-700 tabular-nums">
                {sync.conflictCount}
              </div>
              <div className="text-[11px] text-amber-700">{t("تعارضات", "Conflicts")}</div>
            </div>
            <div className="bg-white rounded-lg border border-rose-200 p-2">
              <div className="text-base font-bold font-mono text-rose-700 tabular-nums">
                {sync.rejectedCount + sync.deadLetterCount}
              </div>
              <div className="text-[11px] text-rose-700">{t("مرفوضة / متعثرة", "Rejected / Failed")}</div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-[11px] text-slate-500">
              {sync.lastSyncedAt ? (
                <>
                  {t("آخر مزامنة:", "Last synced:")}{" "}
                  <span className="font-mono text-slate-700">
                    {formatDateTime(sync.lastSyncedAt, lang)}
                  </span>
                </>
              ) : (
                t("يتم الحفظ تلقائياً في IndexedDB المحلي", "Persisted safely in local IndexedDB")
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {sync.conflictCount + sync.rejectedCount + sync.deadLetterCount > 0 && (
                <>
                  <button
                    type="button"
                    disabled={sync.isSyncing || sync.isOffline}
                    onClick={() => void syncManager.retryAllFailed()}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-[#17243A] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>{t("إعادة الفاشل", "Retry Failed")}</span>
                  </button>
                  <button
                    type="button"
                    disabled={sync.isSyncing}
                    onClick={async () => {
                      const count = await syncManager.discardAllFailed();
                      if (count > 0) {
                        onToast(
                          "info",
                          t(`تم مسح ${count} عملية متعثرة من قائمة المزامنة`, `Cleared ${count} failed item(s) from sync queue`)
                        );
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-xs font-semibold text-rose-700 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{t("مسح الفاشل", "Clear Failed")}</span>
                  </button>
                </>
              )}
              <button
                type="button"
                disabled={sync.isSyncing}
                onClick={() => void handleManualSync()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 active:scale-[0.98] text-white text-xs font-bold shadow-sm transition-all duration-150 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${sync.isSyncing && sync.pendingCount > 0 ? "animate-spin" : ""}`} />
                <span>
                  {sync.isSyncing && sync.pendingCount > 0
                    ? t("جارٍ المزامنة...", "Syncing...")
                    : t("مزامنة الآن", "Sync Now")}
                </span>
              </button>
            </div>
          </div>
        </div>

        {/* Sub-tabs */}
        <div className="px-5 pt-3 border-b border-slate-200 flex items-center gap-2 bg-white">
          <button
            type="button"
            onClick={() => setActiveTab("queue")}
            className={`px-3 py-2 text-xs font-bold border-b-2 transition-colors cursor-pointer ${
              activeTab === "queue"
                ? "border-[#167D83] text-[#167D83]"
                : "border-transparent text-slate-500 hover:text-[#17243A]"
            }`}
          >
            {t("قائمة العمليات المعلّقة", "Sync Queue")} ({sync.queue.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("drafts")}
            className={`px-3 py-2 text-xs font-bold border-b-2 transition-colors cursor-pointer ${
              activeTab === "drafts"
                ? "border-[#167D83] text-[#167D83]"
                : "border-transparent text-slate-500 hover:text-[#17243A]"
            }`}
          >
            {t("المسودات المحفوظة محلياً", "Saved Drafts")} ({sync.drafts.length})
          </button>
          {syncLogAllowed && (
            <button
              type="button"
              onClick={() => setActiveTab("sync_log")}
              className={`inline-flex items-center gap-1 px-3 py-2 text-xs font-bold border-b-2 transition-colors cursor-pointer ${
                activeTab === "sync_log"
                  ? "border-[#167D83] text-[#167D83]"
                  : "border-transparent text-slate-500 hover:text-[#17243A]"
              }`}
            >
              <History className="w-3.5 h-3.5" />
              <span>{t("سجل المزامنة", "Sync Log")}</span>
            </button>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-3 bg-[#F8FAFC]">
          {activeTab === "sync_log" ? (
            syncLogLoading ? (
              <div className="p-8 text-center text-xs text-slate-500">{t("جاري تحميل سجل المزامنة...", "Loading sync log...")}</div>
            ) : syncLogs.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-xs text-slate-500">
                {t("لا توجد عمليات مزامنة مسجلة بعد.", "No sync history recorded yet.")}
              </div>
            ) : (
              syncLogs.map((l) => (
                <div key={l.id} className="bg-white border border-slate-200 rounded-xl p-3 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-[#17243A]">{l.summaryAr}</span>
                    <span className="font-mono text-[11px] text-slate-500" dir="ltr">
                      {formatFinanceDateTime(l.createdAt)}
                    </span>
                  </div>
                  {l.notes && <div className="text-[11px] text-slate-600">{l.notes}</div>}
                  <div className="text-[10px] text-slate-500">
                    {t("بواسطة:", "By:")} <strong>{l.actorName}</strong>
                  </div>
                </div>
              ))
            )
          ) : activeTab === "queue" ? (
            sync.queue.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-xl p-8 text-center">
                <CheckCircle2 className="w-10 h-10 text-emerald-600 mx-auto mb-2.5" />
                <div className="text-sm font-bold text-[#17243A]">
                  {t("لا توجد عمليات معلّقة", "No Pending Actions")}
                </div>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                  {t(
                    "جميع التعديلات متزامنة مع الخادم. عند انقطاع الإنترنت، ستُحفظ عمليات الإنشاء والتحديث هنا تلقائياً بترتيبها الزمني.",
                    "All changes are synced with the server. If your internet drops, new creates and updates will queue here automatically in FIFO order."
                  )}
                </p>
              </div>
            ) : (
              sync.queue.map((item, idx) => {
                const meta = statusMeta(item.status);
                const StatusIcon = meta.icon;
                const isBusy = busyItemId === item.id || item.status === "SYNCING";
                const canJump = VALID_SECTIONS.has(item.section as SectionKey);

                return (
                  <div
                    key={item.id}
                    className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-xs space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                            #{idx + 1}
                          </span>
                          <span className="text-xs font-bold text-[#17243A] truncate">
                            {lang === "ar" ? item.labelAr : item.labelEn}
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500">
                          <span className="tabular-nums" dir="ltr">
                            {formatFinanceDateTime(item.clientTimestamp)}
                          </span>
                          <span>·</span>
                          <span>
                            {t("بواسطة:", "By:")} <strong className="text-slate-700">{item.actorName || t("المستخدم الحالي", "Current User")}</strong>
                          </span>
                        </div>
                      </div>

                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-bold shrink-0 ${meta.cls}`}
                      >
                        <StatusIcon className={`w-3 h-3 ${meta.spin ? "animate-spin" : ""}`} />
                        <span>{meta.label}</span>
                      </span>
                    </div>

                    {item.attempts > 0 && (
                      <div className="text-[10px] text-slate-400">
                        {t(`عدد محاولات المزامنة: ${item.attempts}`, `Sync attempts: ${item.attempts}`)}
                      </div>
                    )}

                    {item.lastError && (
                      <div
                        className={`text-xs rounded-lg px-3 py-2 border leading-relaxed ${
                          item.status === "CONFLICT"
                            ? "bg-amber-50 border-amber-200 text-amber-900"
                            : "bg-rose-50 border-rose-200 text-rose-900"
                        }`}
                      >
                        <div className="font-bold text-[11px] mb-0.5">
                          {item.lastStatusCode === 403
                            ? t("رفض صلاحيات الخادم (RBAC / RLS):", "Server Permission Rejected (RBAC / RLS):")
                            : item.status === "CONFLICT"
                              ? t("تعارض تزامن مع الخادم:", "Server Concurrency Conflict:")
                              : t("سبب التعثر:", "Failure Details:")}
                        </div>
                        <div>{item.lastError}</div>
                      </div>
                    )}

                    <div className="pt-1 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100">
                      <div className="flex flex-wrap items-center gap-1.5 min-h-[28px]">
                        {item.status === "CONFLICT" && (
                          <button
                            type="button"
                            disabled={isBusy || sync.isOffline}
                            onClick={() => void handleRetryItem(item, true)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>{t("إعادة التطبيق قسراً", "Force Reapply")}</span>
                          </button>
                        )}
                        {(item.status === "REJECTED" || item.status === "PENDING" || item.status === "DEAD_LETTER") && (
                          <button
                            type="button"
                            disabled={isBusy || sync.isOffline}
                            onClick={() => void handleRetryItem(item, false)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#167D83] hover:bg-[#12666B] text-white text-[11px] font-bold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            <RefreshCw className={`w-3 h-3 ${isBusy ? "animate-spin" : ""}`} />
                            <span>{t("إعادة المحاولة", "Retry")}</span>
                          </button>
                        )}
                        {canJump && (
                          <button
                            type="button"
                            onClick={() => {
                              onNavigate(item.section as SectionKey);
                              onClose();
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 hover:bg-slate-50 text-[11px] font-semibold text-slate-700 cursor-pointer"
                          >
                            <span>{t("فتح القسم", "Open Section")}</span>
                            <ArrowUpRight className="w-3 h-3" />
                          </button>
                        )}
                      </div>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleDiscardItem(item)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold text-rose-600 hover:bg-rose-50 cursor-pointer disabled:opacity-50"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>{t("تجاهل وحذف", "Discard")}</span>
                      </button>
                    </div>
                  </div>
                );
              })
            )
          ) : sync.drafts.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center">
              <FileEdit className="w-10 h-10 text-slate-400 mx-auto mb-2.5" />
              <div className="text-sm font-bold text-[#17243A]">
                {t("لا توجد مسودات نماذج مفتوحة", "No Saved Local Drafts")}
              </div>
              <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                {t(
                  "أثناء تعبئة النماذج الرئيسية (العملاء، الإجراءات، التذكيرات، المصروفات)، يتم حفظ مسوداتك محلياً تلقائياً لحمايتها عند تحديث الصفحة أو انقطاع الشبكة.",
                  "While filling key ERP forms (customers, procedures, reminders, expenses), drafts are saved locally in IndexedDB so reloads never lose work."
                )}
              </p>
            </div>
          ) : (
            sync.drafts.map((draft) => (
              <div
                key={draft.draftKey}
                className="bg-white border border-slate-200 rounded-xl p-3.5 flex items-center justify-between gap-3 shadow-xs"
              >
                <div className="min-w-0">
                  <div className="text-xs font-bold text-[#17243A] truncate">
                    {lang === "ar" ? draft.labelAr : draft.labelEn}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                    {t("آخر حفظ:", "Saved:")} {formatDateTime(draft.updatedAt, lang)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleDiscardDraft(draft.formId)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 text-rose-600 hover:bg-rose-50 text-[11px] font-semibold cursor-pointer shrink-0"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>{t("حذف المسودة", "Delete")}</span>
                </button>
              </div>
            ))
          )}
        </div>

        {/* Footer Safeguard Note */}
        <div className="px-5 py-3 bg-white border-t border-slate-200 flex items-center gap-2 text-[11px] text-slate-500">
          <CloudOff className="w-4 h-4 text-[#167D83] shrink-0" />
          <span>
            {t(
              "كل عملية متزامنة تُتحقق من جلسة الدخول وصلاحيات RBAC ومفتاح منع التكرار على الخادم قبل الاعتماد.",
              "Every replayed action is verified against your active session, RBAC permissions, and server idempotency keys."
            )}
          </span>
        </div>
      </aside>
    </div>
  );
}
