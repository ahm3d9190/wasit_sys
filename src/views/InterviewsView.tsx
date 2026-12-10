import React, { useState, useEffect, useCallback, useMemo } from "react";
import {
  CalendarPlus,
  Layers,
  Sliders,
  Search,
  X,
  RefreshCw,
  Shield,
  MessageCircle,
  FileSpreadsheet,
} from "lucide-react";
import { exportStyledExcel } from "../shared/excelEngine.ts";
import {
  DEFAULT_INTERVIEW_FEATURES,
  type InterviewAttemptStatus,
  type InterviewFeatureFlags,
  type OfficeProfile,
  type PublicUser,
} from "../shared/types.ts";
import { apiRequest, generateIdempotencyKey } from "../lib/api.ts";
import { syncBus } from "../lib/syncBus.ts";
import { useAutoSync } from "../hooks/useAutoSync.ts";
import { useTargetLandingHighlight } from "../hooks/useTargetLandingHighlight.ts";
import {
  filterInterviewsList,
  type EnrichedInterview,
  type EnrichedInterviewAttempt,
  type EnrichedOpenOffer,
  type InterviewKpiCounts,
  type InterviewPresetKey,
  type InterviewRbac,
  type InterviewsApiPayload,
} from "../lib/interviewsSmartFilter.ts";
import {
  BTN_PRIMARY,
  BTN_SECONDARY,
  BTN_TEAL,
  EmptyState,
  INPUT_CLS,
  InlineAlert,
  KpiCard,
  PageHeader,
} from "../components/ui.tsx";
import { InterviewCard } from "../components/interviews/InterviewCard.tsx";
import { LiveCompanionDrawer } from "../components/interviews/LiveCompanionDrawer.tsx";
import { ManagerFeaturesDrawer } from "../components/interviews/ManagerFeaturesDrawer.tsx";
import { WhatsAppOpsCenter } from "../components/whatsapp/WhatsAppOpsCenter.tsx";
import {
  BatchScheduleModal,
  CancelInterviewModal,
  RecordOutcomeModal,
  RescheduleInterviewModal,
  ScheduleInterviewModal,
} from "../components/interviews/InterviewModals.tsx";
import { useI18n, type SectionKey } from "../i18n.tsx";
import type { NavigationFilter } from "../lib/navFocus.ts";

interface InterviewsViewProps {
  currentUser: PublicUser;
  office?: OfficeProfile | null;
  onNavigate?: (section: SectionKey, filter?: NavigationFilter) => void;
  onUnreadChanged?: (count: number) => void;
  onToast: (tone: "success" | "error" | "info", message: string) => void;
  onSubViewChange?: (label: string | null) => void;
  navFilter?: NavigationFilter | null;
}

const DEFAULT_RBAC: InterviewRbac = {
  canView: true,
  canSchedule: false,
  canReschedule: false,
  canRecordOutcome: false,
  canCancel: false,
  canManageSettings: false,
  canManageRequests: false,
  hideClientPhones: false,
  countryScopedAccess: false,
  delegateCountry: null,
};

const DEFAULT_KPIS: InterviewKpiCounts = {
  today: 0,
  upcoming: 0,
  awaitingOutcome: 0,
  acceptedPendingBooking: 0,
};

const PRESET_DEFS: Array<{ key: InterviewPresetKey; ar: string; en: string }> = [
  { key: "ALL", ar: "الكل", en: "All" },
  { key: "TODAY", ar: "مقابلات اليوم", en: "Today" },
  { key: "AWAITING_OUTCOME", ar: "بانتظار تسجيل النتيجة", en: "Awaiting Outcome" },
  { key: "ACCEPTED", ar: "مقبول بعد المقابلة", en: "Accepted" },
  { key: "NO_SHOW_RETRY", ar: "لم يتم الرد (إعادة محاولة)", en: "No-Show (Retry)" },
  { key: "POSTPONED_CANCELLED", ar: "مؤجلة / ملغاة", en: "Postponed / Cancelled" },
];

export function InterviewsView({
  currentUser,
  office,
  onNavigate,
  onUnreadChanged,
  onToast,
  onSubViewChange,
  navFilter,
}: InterviewsViewProps) {
  const { lang } = useI18n();
  const isAr = lang === "ar";

  const [interviews, setInterviews] = useState<EnrichedInterview[]>([]);
  const [openOffers, setOpenOffers] = useState<EnrichedOpenOffer[]>([]);
  const [features, setFeatures] = useState<InterviewFeatureFlags>(DEFAULT_INTERVIEW_FEATURES);
  const [rbac, setRbac] = useState<InterviewRbac>(DEFAULT_RBAC);
  const [kpiCounts, setKpiCounts] = useState<InterviewKpiCounts>(DEFAULT_KPIS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Search & Smart Filters
  const [activePreset, setActivePreset] = useState<InterviewPresetKey>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [highlightCode, setHighlightCode] = useState<string | null>(null);
  const { containerRef: ivResultsRef, glowActive: ivGlowActive } = useTargetLandingHighlight(navFilter);
  const [viewMode, setViewMode] = useState<"schedule" | "whatsapp">(() =>
    navFilter?.tab === "whatsapp" || navFilter?.phone || navFilter?.chatId ? "whatsapp" : "schedule"
  );
  const [stationTarget, setStationTarget] = useState<{
    chatId?: string;
    phone?: string;
    clientId?: string;
    entityType?: "client" | "candidate";
    entityCode?: string;
    contactName?: string;
    prefillText?: string;
  }>(() => ({
    chatId: navFilter?.chatId,
    phone: navFilter?.phone,
    clientId: navFilter?.clientId,
    entityType: navFilter?.entityType,
    entityCode: navFilter?.entityCode,
    contactName: navFilter?.contactName,
    prefillText: navFilter?.tab === "whatsapp" ? navFilter?.q : undefined,
  }));

  useEffect(() => {
    if (navFilter?.tab === "whatsapp" || navFilter?.phone || navFilter?.chatId) {
      setViewMode("whatsapp");
      setStationTarget({
        chatId: navFilter?.chatId,
        phone: navFilter?.phone,
        clientId: navFilter?.clientId,
        entityType: navFilter?.entityType,
        entityCode: navFilter?.entityCode,
        contactName: navFilter?.contactName,
        prefillText: navFilter?.q,
      });
    }
  }, [navFilter?.tab, navFilter?.chatId, navFilter?.phone, navFilter?.clientId, navFilter?.entityType, navFilter?.entityCode, navFilter?.contactName, navFilter?.q]);

  // Modals & Drawers
  const [managerDrawerOpen, setManagerDrawerOpen] = useState(false);
  const [scheduleModalOpen, setScheduleModalOpen] = useState(false);
  const [batchModalOpen, setBatchModalOpen] = useState(false);
  const [companionInterviewId, setCompanionInterviewId] = useState<string | null>(null);
  const [rescheduleTarget, setRescheduleTarget] = useState<EnrichedInterview | null>(null);
  const [outcomeTarget, setOutcomeTarget] = useState<{
    interview: EnrichedInterview;
    attempt: EnrichedInterviewAttempt | null;
  } | null>(null);
  const [cancelTarget, setCancelTarget] = useState<EnrichedInterview | null>(null);

  const officeName = office
    ? isAr
      ? office.nameAr
      : office.nameEn || office.nameAr
    : isAr
      ? "وسيط التعاون للاستقدام"
      : "Wasit Al-Taoun Recruitment";

  const refreshUnreadCount = useCallback(async () => {
    if (!onUnreadChanged) return;
    try {
      const data = await apiRequest<{ notifications: Array<{ isRead: boolean }> }>("/notifications");
      onUnreadChanged((data.notifications || []).filter((n) => !n.isRead).length);
    } catch {
      // Ignore silent badge sync error
    }
  }, [onUnreadChanged]);

  const loadData = useCallback(async () => {
    setError(null);
    try {
      const data = await apiRequest<InterviewsApiPayload>("/interviews");
      setInterviews(data.interviews || []);
      setOpenOffers(data.openOffers || []);
      setFeatures(data.features || DEFAULT_INTERVIEW_FEATURES);
      setRbac(data.rbac || DEFAULT_RBAC);
      setKpiCounts(data.kpiCounts || DEFAULT_KPIS);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : isAr
            ? "تعذر تحميل بيانات قسم المقابلات"
            : "Failed to load interviews"
      );
    } finally {
      setLoading(false);
    }
  }, [isAr]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useAutoSync(() => void loadData(), ["interviews", "matching", "candidates", "requests"]);

  // Apply external navigation highlight / preset filter (e.g. from Smart Notifications)
  useEffect(() => {
    if (!navFilter) return;
    if (navFilter.highlight) {
      setHighlightCode(navFilter.highlight);
      setSearchQuery(navFilter.highlight);
      setActivePreset("ALL");
    }
    if (navFilter.status) {
      const validKeys: InterviewPresetKey[] = [
        "ALL",
        "TODAY",
        "AWAITING_OUTCOME",
        "ACCEPTED",
        "NO_SHOW_RETRY",
        "POSTPONED_CANCELLED",
      ];
      if (validKeys.includes(navFilter.status as InterviewPresetKey)) {
        setActivePreset(navFilter.status as InterviewPresetKey);
      }
    }
  }, [navFilter]);

  useEffect(() => {
    if (!onSubViewChange) return;
    const presetObj = PRESET_DEFS.find((p) => p.key === activePreset);
    if (activePreset === "ALL") {
      onSubViewChange(null);
    } else if (presetObj) {
      onSubViewChange(isAr ? presetObj.ar : presetObj.en);
    }
  }, [activePreset, isAr, onSubViewChange]);

  const { items: filteredInterviews, parsed: parsedQuery } = useMemo(
    () => filterInterviewsList(interviews, activePreset, searchQuery),
    [interviews, activePreset, searchQuery]
  );

  const companionInterview = useMemo(
    () => interviews.find((iv) => iv.id === companionInterviewId) || null,
    [interviews, companionInterviewId]
  );

  // Handlers
  const handleSaveFeatures = async (next: InterviewFeatureFlags) => {
    const res = await apiRequest<{ features: InterviewFeatureFlags }>("/interviews/settings", {
      method: "PATCH",
      body: next,
    });
    setFeatures(res.features);
    onToast(
      "success",
      isAr
        ? "تم حفظ إعدادات ميزات قسم المقابلات وتوثيقها في سجل التدقيق"
        : "Interview feature settings saved & logged in Audit Log"
    );
    await loadData();
  };

  const handleStartCallLogged = async (iv: EnrichedInterview) => {
    try {
      await apiRequest(`/interviews/${iv.id}/start`, { method: "POST" });
      onToast("info", isAr ? "تم توثيق وقت بدء المكالمة" : "Interview start time logged");
      await loadData();
    } catch {
      // Do not interrupt user opening call link
    }
  };

  const handleQuickReschedule = async (
    iv: EnrichedInterview,
    mode: "PLUS_1H" | "TOMORROW_SAME" | "AWAIT_CLIENT"
  ): Promise<{ newScheduledAt: string; reason: string } | null> => {
    const latest = iv.attempts[0];
    const baseMs = latest?.scheduledAt ? new Date(latest.scheduledAt).getTime() : Date.now();
    const refMs = Number.isFinite(baseMs) ? Math.max(baseMs, Date.now()) : Date.now();
    let targetMs = refMs + 3600_000;
    let reason = isAr ? "تأجيل سريع +1 ساعة" : "Quick reschedule +1 hour";
    let requestedBy: "CUSTOMER" | "OFFICE" = "OFFICE";

    if (mode === "TOMORROW_SAME") {
      const d = new Date(Number.isFinite(baseMs) ? baseMs : Date.now());
      d.setDate(d.getDate() + 1);
      targetMs = d.getTime();
      reason = isAr ? "إعادة جدولة سريعة — غداً في نفس الموعد" : "Quick reschedule — tomorrow same time";
    } else if (mode === "AWAIT_CLIENT") {
      targetMs = Date.now() + 24 * 3600_000;
      reason = isAr ? "تأجيل مؤقت بانتظار تأكيد العميل للموعد المناسب" : "Postponed awaiting client reply";
      requestedBy = "CUSTOMER";
    }

    const newScheduledAt = new Date(targetMs).toISOString();
    try {
      await apiRequest(`/interviews/${iv.id}/reschedule`, {
        method: "POST",
        body: {
          newScheduledAt,
          reason,
          requestedBy,
          isQuickShortcut: true,
          forceIgnoreConflicts: true,
        },
      });
      onToast("success", isAr ? "تمت إعادة الجدولة السريعة بنجاح" : "Quick reschedule applied");
      await loadData();
      return { newScheduledAt, reason };
    } catch (err) {
      onToast(
        "error",
        err instanceof Error ? err.message : isAr ? "تعذرت إعادة الجدولة السريعة" : "Quick reschedule failed"
      );
      return null;
    }
  };

  const handleDirectAtomicBook = async (iv: EnrichedInterview) => {
    try {
      await apiRequest(`/offers/${iv.offerId}/accept`, {
        method: "POST",
        idempotencyKey: generateIdempotencyKey(),
        body: {},
      });
      onToast(
        "success",
        isAr
          ? `تم اعتماد القبول وتنفيذ الحجز الذري بنجاح للعرض ${iv.offerCode}`
          : `Atomic reservation approved for offer ${iv.offerCode}`
      );
      await loadData();
      await refreshUnreadCount();
    } catch (err) {
      onToast(
        "error",
        err instanceof Error ? err.message : isAr ? "تعذر اعتماد الحجز الذري" : "Atomic booking failed"
      );
    }
  };

  const handleSaveOutcome = async (params: {
    interview: EnrichedInterview;
    attemptId?: string;
    outcome: InterviewAttemptStatus;
    notes: string;
    rejectingParty?: "CUSTOMER" | "CANDIDATE" | "OFFICE";
    alsoAtomicReserve: boolean;
  }) => {
    await apiRequest(`/interviews/${params.interview.id}/outcome`, {
      method: "POST",
      body: {
        attemptId: params.attemptId,
        outcome: params.outcome,
        notes: params.notes,
        rejectingParty: params.rejectingParty,
      },
    });

    if (params.alsoAtomicReserve && params.outcome === "COMPLETED_ACCEPTED") {
      await apiRequest(`/offers/${params.interview.offerId}/accept`, {
        method: "POST",
        idempotencyKey: generateIdempotencyKey(),
        body: {},
      });
      onToast(
        "success",
        isAr
          ? `تم حفظ النتيجة وتنفيذ الحجز الذري للعرض ${params.interview.offerCode} بنجاح`
          : `Outcome saved & atomic reservation completed for ${params.interview.offerCode}`
      );
    } else if (params.outcome === "COMPLETED_ACCEPTED") {
      onToast(
        "success",
        isAr
          ? "تم تسجيل الموافقة الشفهية وإرسال إشعار فوري لمدير الطلبات لاعتماد الحجز الذري"
          : "Verbal approval logged & Request Manager notified for atomic booking"
      );
    } else if (params.outcome === "NO_SHOW") {
      onToast(
        "info",
        isAr
          ? "تم تسجيل عدم الرد وجدولة تذكير إعادة المحاولة بعد ساعتين دون إلغاء العرض"
          : "No-Show logged with 2-hour retry reminder; offer remains open"
      );
    } else {
      onToast("success", isAr ? "تم تحديث نتيجة المقابلة بنجاح" : "Interview outcome saved");
    }

    syncBus.emit({ scope: "all", endpoint: "/interviews/outcome" });
    await loadData();
    await refreshUnreadCount();
  };

  const handleNominateReplacement = (iv: EnrichedInterview) => {
    if (onNavigate) {
      onNavigate("matching", {
        tab: "match",
        requestId: iv.requestId,
        lineItemId: iv.lineItemId,
      });
    } else {
      onToast(
        "info",
        isAr
          ? "انتقل إلى قسم المطابقة والعروض لترشيح بديل لنفس الطلب"
          : "Navigate to Matching & Offers to nominate a replacement"
      );
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title={isAr ? "المقابلات وتنسيق واتساب" : "Interviews & WhatsApp Coordination"}
        subtitle={
          isAr
            ? "إدارة مواعيد المقابلات، كشف التعارضات، الجدولة المتتالية، المرافقة الفورية، ومزامنة القبول والحجز الذري"
            : "Schedule interviews, detect conflicts, run sequential batch sessions, live companion view, and atomic booking sync"
        }
        actions={
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full sm:w-auto">
            <button
              type="button"
              onClick={() =>
                void exportStyledExcel({
                  filename: "wasit-interviews",
                  sheetName: "المقابلات",
                  title: "جدول المقابلات — وسيط التعاون",
                  columns: [
                    { key: "code", header: "المرجع", width: 16, accessor: (r) => String(r.requestCode || r.id || "") },
                    { key: "customerName", header: "العميل", width: 22 },
                    { key: "candidateName", header: "المرشح", width: 22 },
                    { key: "candidateProfession", header: "المهنة", width: 18 },
                    { key: "candidateNationality", header: "الجنسية", width: 16 },
                    { key: "latestStatus", header: "الحالة", width: 16, accessor: (r) => String((r.latestAttempt as Record<string, unknown> | undefined)?.status || "") },
                    { key: "scheduledAt", header: "الموعد", width: 20, accessor: (r) => String((r.latestAttempt as Record<string, unknown> | undefined)?.scheduledAt || "") },
                  ],
                  rows: filteredInterviews as unknown as Record<string, unknown>[],
                }).then(() => onToast("success", isAr ? "تم تصدير المقابلات إلى Excel (.xlsx)" : "Interviews exported to Excel"))
              }
              className={`${BTN_SECONDARY} w-full sm:w-auto last:odd:col-span-2 sm:last:odd:col-span-1`}
            >
              <FileSpreadsheet className="h-4 w-4 text-teal-700 shrink-0" />
              <span className="truncate">{isAr ? "تصدير Excel" : "Export Excel"}</span>
            </button>
            {rbac.canManageSettings && (
              <button
                type="button"
                onClick={() => setManagerDrawerOpen(true)}
                className={`${BTN_SECONDARY} w-full sm:w-auto last:odd:col-span-2 sm:last:odd:col-span-1`}
              >
                <Sliders className="h-4 w-4 text-[#C9A227] shrink-0" />
                <span className="truncate">{isAr ? "إعدادات الميزات والخدمات" : "Manager Controls"}</span>
              </button>
            )}
            {rbac.canSchedule && features.batchSchedulingEnabled && (
              <button
                type="button"
                data-guide-id="int-batch-schedule"
                onClick={() => setBatchModalOpen(true)}
                className={`${BTN_TEAL} w-full sm:w-auto last:odd:col-span-2 sm:last:odd:col-span-1`}
              >
                <Layers className="h-4 w-4 shrink-0" />
                <span className="truncate">{isAr ? "جدولة متتالية (2–3)" : "Batch Schedule"}</span>
              </button>
            )}
            {rbac.canSchedule && (
              <button
                type="button"
                data-guide-id="int-schedule-new"
                onClick={() => setScheduleModalOpen(true)}
                className={`${BTN_PRIMARY} w-full sm:w-auto last:odd:col-span-2 sm:last:odd:col-span-1`}
              >
                <CalendarPlus className="h-4 w-4 shrink-0" />
                <span className="truncate">{isAr ? "جدولة مقابلة جديدة" : "Schedule Interview"}</span>
              </button>
            )}
          </div>
        }
      />

      {/* Country-Scope / Masking Governance Notice if active */}
      {(rbac.countryScopedAccess || rbac.hideClientPhones) && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs text-slate-700">
          <Shield className="h-4 w-4 text-[#0F766E] shrink-0" />
          {rbac.countryScopedAccess && rbac.delegateCountry && (
            <span>
              {isAr ? "نطاق الدولة المفعّل:" : "Active Country Scope:"}{" "}
              <strong className="text-[#0F2933]">{rbac.delegateCountry}</strong>
            </span>
          )}
          {rbac.hideClientPhones && (
            <span>
              {isAr
                ? "· أرقام هواتف العملاء محجوبة وفق إعدادات صلاحية حسابك."
                : "· Client phone numbers are masked per your RBAC profile."}
            </span>
          )}
        </div>
      )}

      {/* Top View Switcher: جدول المقابلات vs محطة واتساب والإرسال الفوري */}
      <div data-guide-id="int-view-switcher" className="grid grid-cols-2 sm:inline-flex items-center gap-1.5 bg-white border border-slate-200 rounded-xl p-1.5 w-full sm:w-auto">
        <button
          type="button"
          onClick={() => setViewMode("schedule")}
          className={`min-h-[40px] sm:min-h-0 inline-flex items-center justify-center gap-2 px-3 sm:px-3.5 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
            viewMode === "schedule"
              ? "bg-teal-700 text-white shadow-sm"
              : "text-slate-600 hover:bg-teal-50"
          }`}
        >
          <CalendarPlus className="w-4 h-4 shrink-0" />
          <span className="truncate">{isAr ? "جدول المقابلات" : "Interviews Schedule"}</span>
        </button>
        <button
          type="button"
          onClick={() => setViewMode("whatsapp")}
          className={`min-h-[40px] sm:min-h-0 inline-flex items-center justify-center gap-2 px-3 sm:px-3.5 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
            viewMode === "whatsapp"
              ? "bg-[#0F766E] text-white"
              : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <MessageCircle className="w-4 h-4 shrink-0" />
          <span className="truncate">{isAr ? "مركز عمليات واتساب" : "WhatsApp Operations Center"}</span>
        </button>
      </div>

      {viewMode === "whatsapp" ? (
        <WhatsAppOpsCenter
          initialChatId={stationTarget.chatId}
          initialPhone={stationTarget.phone}
          initialClientId={stationTarget.clientId}
          entityType={stationTarget.entityType}
          entityCode={stationTarget.entityCode}
          contactName={stationTarget.contactName}
          prefillText={stationTarget.prefillText}
          canViewSectionLogs={
            currentUser.isOfficeOwner || currentUser.permissions.includes("logs:section:view")
          }
          canViewFinance={
            currentUser.isOfficeOwner || currentUser.permissions.includes("finance:view")
          }
          currentUserId={currentUser.id}
          onToast={onToast}
        />
      ) : (
        <>

      {error && <InlineAlert tone="danger">{error}</InlineAlert>}

      {/* Compact KPI Summary Strip */}
      <div data-guide-id="int-kpi-strip" className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
        <KpiCard
          label={isAr ? "مقابلات اليوم" : "Today's Interviews"}
          value={kpiCounts.today}
          accent="teal"
          meta={isAr ? "مجدولة لليوم" : "Scheduled today"}
          onClick={() => setActivePreset("TODAY")}
        />
        <KpiCard
          label={isAr ? "مجدولة قادمة" : "Upcoming Scheduled"}
          value={kpiCounts.upcoming}
          accent="navy"
          meta={isAr ? "مواعيد مؤكدة قادمة" : "Confirmed upcoming"}
          onClick={() => setActivePreset("ALL")}
        />
        <KpiCard
          label={isAr ? "بانتظار تسجيل النتيجة" : "Awaiting Outcome"}
          value={kpiCounts.awaitingOutcome}
          accent="gold"
          meta={isAr ? "مضى موعدها أو بانتظار قرار" : "Past slot or pending"}
          onClick={() => setActivePreset("AWAITING_OUTCOME")}
        />
        <KpiCard
          label={isAr ? "مقبولة بانتظار الحجز الذري" : "Accepted (Pending Booking)"}
          value={kpiCounts.acceptedPendingBooking}
          accent="emerald"
          meta={isAr ? "موافقة شفهية جاهزة للاعتماد" : "Verbal approval ready"}
          onClick={() => setActivePreset("ACCEPTED")}
        />
      </div>

      {/* Instant Search & Smart Filter Bar */}
      <div data-guide-id="int-search-bar" className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                if (highlightCode) setHighlightCode(null);
              }}
              placeholder={
                isAr
                  ? "بحث فوري أو ذكي: OFF-... / REQ-... / اسم المرشحة أو العميل / «مقابلات اليوم» / «بانتظار تسجيل النتيجة»..."
                  : "Instant or smart search: OFF-... / REQ-... / Candidate / Client / 'Today' / 'Awaiting Outcome'..."
              }
              className={`${INPUT_CLS} ps-9 pe-9`}
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  setHighlightCode(null);
                }}
                className="absolute end-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                aria-label={isAr ? "مسح البحث" : "Clear search"}
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => void loadData()}
            className={`${BTN_SECONDARY} whitespace-nowrap shrink-0`}
          >
            <RefreshCw className="h-4 w-4" />
            {isAr ? "تحديث" : "Refresh"}
          </button>
        </div>

        {/* Preset Filter Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-1.5">
            {PRESET_DEFS.map((p) => {
              const active =
                (parsedQuery.presetOverride || activePreset) === p.key;
              return (
                <button
                  key={p.key}
                  type="button"
                  onClick={() => setActivePreset(p.key)}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    active
                      ? "border-teal-700 bg-teal-700 text-white shadow-sm"
                      : "border-slate-200 bg-white text-slate-700 hover:border-teal-200 hover:bg-teal-50"
                  }`}
                >
                  {isAr ? p.ar : p.en}
                </button>
              );
            })}
          </div>

          <div className="text-xs text-slate-500 tabular-nums">
            {isAr
              ? `عرض ${filteredInterviews.length} من أصل ${interviews.length} مقابلة`
              : `Showing ${filteredInterviews.length} of ${interviews.length} interviews`}
          </div>
        </div>
      </div>

      {/* Compact Expandable Cards List */}
      {loading ? (
        <div className="space-y-2.5">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className="h-24 rounded-xl border border-slate-200 bg-white animate-pulse"
            />
          ))}
        </div>
      ) : filteredInterviews.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8">
          <EmptyState
            message={
              interviews.length === 0
                ? isAr
                  ? "لا توجد مقابلات WhatsApp مجدولة حالياً. ابدأ بجدولة أول مقابلة من العروض المفتوحة."
                  : "No WhatsApp interviews scheduled yet. Schedule your first interview from open offers."
                : isAr
                  ? "لا توجد مقابلات مطابقة لخيارات البحث والفلتر الحالية."
                  : "No interviews match the current search and filter criteria."
            }
          />
          {interviews.length === 0 && rbac.canSchedule && (
            <div className="mt-3 flex justify-center">
              <button
                type="button"
                onClick={() => setScheduleModalOpen(true)}
                className={BTN_PRIMARY}
              >
                <CalendarPlus className="h-4 w-4" />
                {isAr ? "جدولة أول مقابلة الآن" : "Schedule First Interview"}
              </button>
            </div>
          )}
        </div>
      ) : (
        <div
          ref={ivResultsRef}
          data-wasit-results-container="true"
          className={`space-y-2.5 scroll-mt-20 rounded-xl ${ivGlowActive ? "wasit-target-highlight" : ""}`}
        >
          {filteredInterviews.map((iv) => (
            <div key={iv.id} data-focus-target={`interview:${iv.id}`} data-entity-id={iv.id} data-wasit-entity-id={iv.offerCode} data-wasit-entity-code={iv.id} className="rounded-xl">
            <InterviewCard
              key={iv.id}
              interview={iv}
              features={features}
              rbac={rbac}
              officeName={officeName}
              highlighted={Boolean(highlightCode && iv.offerCode === highlightCode)}
              onOpenCompanion={(target) => setCompanionInterviewId(target.id)}
              onOpenOutcome={(target, attempt) =>
                setOutcomeTarget({ interview: target, attempt: attempt || null })
              }
              onOpenReschedule={(target) => setRescheduleTarget(target)}
              onOpenCancel={(target) => setCancelTarget(target)}
              onQuickReschedule={handleQuickReschedule}
              onStartCallLogged={handleStartCallLogged}
              onDirectAtomicBook={handleDirectAtomicBook}
              onNominateReplacement={handleNominateReplacement}
              canViewSectionLogs={
                currentUser.isOfficeOwner || currentUser.permissions.includes("logs:section:view")
              }
              onOpenWhatsAppChat={(target) => {
                setStationTarget({
                  phone: target.customerPhoneRaw || target.customerPhone || "",
                  clientId: target.customerId,
                });
                setViewMode("whatsapp");
              }}
            />
            </div>
          ))}
        </div>
      )}
        </>
      )}

      {/* Manager Feature Controls Drawer (Owner / Office Manager / interviews:settings:manage) */}
      <ManagerFeaturesDrawer
        open={managerDrawerOpen}
        onClose={() => setManagerDrawerOpen(false)}
        features={features}
        onSave={handleSaveFeatures}
      />

      {/* Live Interview Companion Side Drawer */}
      <LiveCompanionDrawer
        interview={features.liveCompanionEnabled ? companionInterview : null}
        officeName={officeName}
        canRecordOutcome={rbac.canRecordOutcome}
        onClose={() => setCompanionInterviewId(null)}
        onRecordOutcome={(iv) => setOutcomeTarget({ interview: iv, attempt: null })}
        onStartCallLogged={handleStartCallLogged}
      />

      {/* Schedule Single Interview Modal */}
      <ScheduleInterviewModal
        open={scheduleModalOpen}
        onClose={() => setScheduleModalOpen(false)}
        openOffers={openOffers}
        features={features}
        rbac={rbac}
        onSuccess={async () => {
          await loadData();
          await refreshUnreadCount();
        }}
        onToast={onToast}
      />

      {/* Sequential Batch Schedule Modal */}
      <BatchScheduleModal
        open={batchModalOpen}
        onClose={() => setBatchModalOpen(false)}
        openOffers={openOffers}
        officeName={officeName}
        rbac={rbac}
        onSuccess={async () => {
          await loadData();
          await refreshUnreadCount();
        }}
        onToast={onToast}
      />

      {/* Reschedule Interview Modal */}
      <RescheduleInterviewModal
        interview={rescheduleTarget}
        features={features}
        officeName={officeName}
        onClose={() => setRescheduleTarget(null)}
        onSuccess={async () => {
          syncBus.emit({ scope: "all", endpoint: "/interviews/reschedule" });
          await loadData();
          await refreshUnreadCount();
        }}
        onToast={onToast}
      />

      {/* Record / Edit Outcome Modal */}
      <RecordOutcomeModal
        interview={outcomeTarget?.interview || null}
        attempt={outcomeTarget?.attempt || null}
        features={features}
        rbac={rbac}
        onClose={() => setOutcomeTarget(null)}
        onSaveOutcome={handleSaveOutcome}
        onNominateReplacement={handleNominateReplacement}
        onSwitchToReschedule={(iv) => {
          setOutcomeTarget(null);
          setRescheduleTarget(iv);
        }}
      />

      {/* Cancel Interview Modal */}
      <CancelInterviewModal
        interview={cancelTarget}
        onClose={() => setCancelTarget(null)}
        onSuccess={async () => {
          await loadData();
          await refreshUnreadCount();
        }}
        onToast={onToast}
      />
    </div>
  );
}
