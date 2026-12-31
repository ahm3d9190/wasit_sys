import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ExternalLink,
  Globe,
  RefreshCw,
  Search,
  Settings2,
  ShieldCheck,
  User,
  X,
  FileSpreadsheet,
  Upload,
} from "lucide-react";
import { exportStyledExcel } from "../shared/excelEngine";
import { PROCEDURE_EXCEL_COLUMNS } from "../shared/excelSchemas";
import { ExcelImportModal } from "../components/shared/ExcelImportModal";
import {
  DEFAULT_EXTERNAL_PROCEDURE_SETTINGS,
  type ExternalProcedureSettings,
  type ExternalProcedureStage,
  type OfficeProfile,
  type ProcedureCancellationReason,
  type ProtectedDocument,
  type PublicUser,
} from "../shared/types";
import { apiRequest, ApiError, fileToBase64, isOfflineQueuedError } from "../lib/api";
import { useAutoSync } from "../hooks/useAutoSync.ts";
import { useTargetLandingHighlight } from "../hooks/useTargetLandingHighlight.ts";
import { matchesHighlight, type NavigationFilter } from "../lib/navFocus";
import { useI18n, type SectionKey } from "../i18n";
import { BTN_SECONDARY, BTN_TEAL, EmptyState, InlineAlert, KpiCard, Modal, PageHeader } from "../components/ui";
import { CandidateFullProfileModal } from "../components/candidates/CandidateWorkspaceExtras.tsx";
import { EntityActivityLogPanel } from "../components/EntityActivityLogPanel.tsx";
import {
  filterProceduresList,
  type ClientRescuePayload,
  type EnrichedProcedure,
  type ProcedureDelegateOption,
  type ProcedureKpiCounts,
  type ProcedurePresetKey,
  type ProcedureRbac,
  type ProceduresApiPayload,
} from "../lib/proceduresSmartFilter";
import { ManagerSettingsDrawer } from "../components/procedures/ManagerSettingsDrawer";
import { ProcedureCard } from "../components/procedures/ProcedureCard";
import { MusanedVerifyModal } from "../components/procedures/MusanedVerifyModal";
import {
  AttachmentsManagerModal,
  ClientRescueModal,
  FollowUpPingModal,
  FullRecordEditModal,
  OfficialHandoverGateModal,
  StageUpdateModal,
  TimelineNoteEditModal,
} from "../components/procedures/ProcedureModals";

interface ProceduresViewProps {
  currentUser: PublicUser;
  office?: OfficeProfile | null;
  onNavigate?: (section: SectionKey, filter?: NavigationFilter) => void;
  onUnreadChanged?: (count: number) => void;
  onToast: (tone: "success" | "error" | "info", msg: string) => void;
  onSubViewChange?: (label: string | null) => void;
  navFilter?: NavigationFilter | null;
}

const DEFAULT_RBAC: ProcedureRbac = {
  canView: true,
  canUpdateStage: false,
  canSendPing: false,
  canCompleteHandover: false,
  canCancel: false,
  canEditRecords: false,
  canManageAttachments: false,
  canManageTemplates: false,
  canManageSettings: false,
  hideClientPhones: false,
  hideFinancialAmounts: false,
  countryScopedAccess: false,
  delegateCountry: null,
};

const DEFAULT_KPI: ProcedureKpiCounts = {
  active: 0,
  overdueSla: 0,
  unresponsive: 0,
  awaitingHandover: 0,
  handedOver: 0,
};

export function ProceduresView({
  currentUser,
  office,
  onNavigate,
  onUnreadChanged,
  onToast,
  onSubViewChange,
  navFilter,
}: ProceduresViewProps) {
  const { lang } = useI18n();
  const [procedures, setProcedures] = useState<EnrichedProcedure[]>([]);
  const [activeExpandedId, setActiveExpandedId] = useState<string | null>(null);
  const [pinnedIds, setPinnedIds] = useState<Set<string>>(() => new Set());
  const handleToggleCardExpand = (id: string) => {
    if (pinnedIds.has(id)) return;
    setActiveExpandedId((prev) => (prev === id ? null : id));
  };
  const handleToggleCardPin = (id: string) => {
    setPinnedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
        setActiveExpandedId((cur) => (cur === id ? null : cur));
      } else {
        next.add(id);
      }
      return next;
    });
  };
  const [settings, setSettings] = useState<ExternalProcedureSettings>(
    DEFAULT_EXTERNAL_PROCEDURE_SETTINGS
  );
  const [rbac, setRbac] = useState<ProcedureRbac>(DEFAULT_RBAC);
  const [delegates, setDelegates] = useState<ProcedureDelegateOption[]>([]);
  const [kpiCounts, setKpiCounts] = useState<ProcedureKpiCounts>(DEFAULT_KPI);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  // Search & Smart Filter state
  const [preset, setPreset] = useState<ProcedurePresetKey>("ALL");
  const { containerRef: procResultsRef, glowActive: procGlowActive } = useTargetLandingHighlight(navFilter);

  // Quick-View Profile Modals & Musaned Verification State
  const [quickCandidate, setQuickCandidate] = useState<{ candidate: any; documents: ProtectedDocument[] } | null>(null);
  const [quickClientProc, setQuickClientProc] = useState<EnrichedProcedure | null>(null);
  const [quickEmployee, setQuickEmployee] = useState<{
    id: string;
    fullName: string;
    email: string;
    phone: string | null;
    status: string;
    roles: string[];
    delegateCountry: string | null;
    activeProceduresCount: number;
    completedCount: number;
    totalProceduresCount: number;
  } | null>(null);
  const [musanedModal, setMusanedModal] = useState<EnrichedProcedure | null>(null);
  const [searchQuery, setSearchQuery] = useState("");

  // Modal & Drawer targets
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [showExcelImport, setShowExcelImport] = useState(false);
  const [stageTarget, setStageTarget] = useState<EnrichedProcedure | null>(null);
  const [handoverTarget, setHandoverTarget] = useState<EnrichedProcedure | null>(null);
  const [pingTarget, setPingTarget] = useState<EnrichedProcedure | null>(null);
  const [editRecordTarget, setEditRecordTarget] = useState<EnrichedProcedure | null>(null);
  const [attachmentsTargetId, setAttachmentsTargetId] = useState<string | null>(null);
  const [rescuePayload, setRescuePayload] = useState<ClientRescuePayload | null>(null);
  const [timelineEditTarget, setTimelineEditTarget] = useState<{
    procedure: EnrichedProcedure;
    entryIndex: number;
    note: string;
  } | null>(null);

  const officeName =
    lang === "ar"
      ? office?.nameAr || "وسيط التعاون للاستقدام"
      : office?.nameEn || "Wasit Al-Taoun Recruitment";

  const refreshUnreadNotifications = useCallback(async () => {
    if (!onUnreadChanged) return;
    try {
      const data = await apiRequest<{ unreadCount: number }>("/notifications");
      if (typeof data.unreadCount === "number") {
        onUnreadChanged(data.unreadCount);
      }
    } catch {
      // non-blocking
    }
  }, [onUnreadChanged]);

  const loadProcedures = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const data = await apiRequest<ProceduresApiPayload>("/procedures");
      setProcedures(data.procedures || []);
      if (data.settings) setSettings(data.settings);
      if (data.rbac) setRbac(data.rbac);
      if (data.delegates) setDelegates(data.delegates);
      if (data.kpiCounts) setKpiCounts(data.kpiCounts);
      void refreshUnreadNotifications();
    } catch (err) {
      onToast(
        "error",
        err instanceof Error
          ? err.message
          : lang === "ar"
            ? "تعذر تحميل الإجراءات الخارجية"
            : "Failed to load external procedures"
      );
    } finally {
      setLoading(false);
    }
  }, [lang, onToast, refreshUnreadNotifications]);

  useEffect(() => {
    void loadProcedures();
  }, [loadProcedures]);

  useAutoSync(() => void loadProcedures(true), ["procedures", "interviews", "candidates", "finance"]);

  // Apply deep-link navFilter from Smart Notifications / Requests / Matching
  useEffect(() => {
    if (!navFilter) return;
    if (navFilter.highlight) {
      setSearchQuery(navFilter.highlight);
      setPreset("ALL");
    }
  }, [navFilter]);

  useEffect(() => {
    if (!navFilter?.highlight || procedures.length === 0) return;
    const match = procedures.find((p) =>
      matchesHighlight([p.id, p.code, p.requestCode, p.candidateName], navFilter.highlight)
    );
    if (match) setActiveExpandedId(match.id);
  }, [navFilter?.highlight, procedures]);

  useEffect(() => {
    if (!onSubViewChange) return;
    const labels: Record<ProcedurePresetKey, string | null> = {
      ALL: null,
      ACTIVE: lang === "ar" ? "نشط قيد المتابعة" : "Active",
      OVERDUE_SLA: lang === "ar" ? "متأخر عن المدة (SLA)" : "Overdue SLA",
      UNRESPONSIVE: lang === "ar" ? "المندوب لا يرد" : "Unresponsive",
      AWAITING_HANDOVER: lang === "ar" ? "بانتظار محضر التسليم" : "Awaiting Handover",
      HANDED_OVER: lang === "ar" ? "تم التسليم" : "Handed Over",
      CANCELLED_OTHER_AGENCY: lang === "ar" ? "ملغاة / مكتب آخر" : "Cancelled / Other Agency",
    };
    onSubViewChange(labels[preset]);
    return () => onSubViewChange(null);
  }, [preset, lang, onSubViewChange]);

  const attachmentsTarget = useMemo(
    () => (attachmentsTargetId ? procedures.find((p) => p.id === attachmentsTargetId) || null : null),
    [attachmentsTargetId, procedures]
  );

  const filteredProcedures = useMemo(() => {
    if (navFilter?.highlight) {
      const highlighted = procedures.filter((p) =>
        matchesHighlight([p.id, p.code, p.requestCode, p.candidateName], navFilter.highlight)
      );
      if (highlighted.length > 0) return highlighted;
    }
    return filterProceduresList(procedures, preset, searchQuery);
  }, [procedures, preset, searchQuery, navFilter?.highlight]);

  const handleSaveSettings = async (payload: Partial<ExternalProcedureSettings>) => {
    setBusy(true);
    try {
      const res = await apiRequest<{ settings: ExternalProcedureSettings }>(
        "/procedures/settings",
        {
          method: "PATCH",
          body: payload,
        }
      );
      setSettings(res.settings);
      setSettingsOpen(false);
      onToast(
        "success",
        lang === "ar"
          ? "تم حفظ إعدادات المتابعة والقوالب وتوثيقها في سجل التدقيق"
          : "Settings & templates saved and logged in Audit Log"
      );
      await loadProcedures();
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : "Failed to save settings");
    } finally {
      setBusy(false);
    }
  };

  const handleStageUpdateSubmit = async (payload: {
    stage: ExternalProcedureStage;
    note: string;
    musanedContractNo?: string;
    musanedRequestNo?: string;
    visaNumber?: string;
    flightNumber?: string;
    arrivalDate?: string;
    arrivalProofVerified?: boolean;
    medicalFeeSar?: number;
    cancellationReason?: ProcedureCancellationReason;
    proofFileName?: string;
    proofFileBase64?: string;
    proofLabel?: string;
    skipPreviousStages?: boolean;
    skipReason?: string;
  }) => {
    if (!stageTarget) return;
    const movedProc = stageTarget;
    setBusy(true);
    try {
      const res = await apiRequest<{
        procedure: EnrichedProcedure;
        rescueInfo?: ClientRescuePayload | null;
      }>(`/procedures/${stageTarget.id}/stage`, {
        method: "PATCH",
        body: {
          ...payload,
          expectedUpdatedAt: stageTarget.updatedAt,
        },
        offlineLabel: {
          ar: `تحديث مرحلة الإجراء ${stageTarget.code}`,
          en: `Update stage ${stageTarget.code}`,
        },
      });
      setStageTarget(null);
      onToast(
        "success",
        payload.stage === "FILE_CANCELLED"
          ? lang === "ar"
            ? "تم إلغاء الملف وتحرير المقعد على طلب العميل ذرياً"
            : "File cancelled and request seat released atomically"
          : lang === "ar"
            ? "تم تحديث مرحلة الإجراء الخارجي بنجاح"
            : "External procedure stage updated"
      );
      await loadProcedures();

      // Auto-trigger background Musaned check when entering Stage 1 or Stage 3
      if (payload.stage === "GOV_AUTH_PENDING" || payload.stage === "VISA_ISSUED") {
        void apiRequest(`/external-procedures/${movedProc.id}/verify-musaned`, {
          method: "POST",
          body: {},
        })
          .then(() => loadProcedures())
          .catch(() => {});
      }

      if (res.rescueInfo && settings.features.clientRescueFlowEnabled) {
        setRescuePayload(res.rescueInfo);
      }
    } catch (err) {
      if (isOfflineQueuedError(err)) {
        setStageTarget(null);
        onToast(
          "info",
          lang === "ar"
            ? "تم حفظ تحديث المرحلة في قائمة المزامنة دون اتصال وسيُرسل تلقائياً عند عودة الشبكة."
            : "Stage update queued offline and will sync automatically."
        );
      } else {
        onToast(
          "error",
          err instanceof ApiError || err instanceof Error ? err.message : "Stage update failed"
        );
      }
    } finally {
      setBusy(false);
    }
  };

  const handleHandoverComplete = async (payload: {
    recipientName: string;
    recipientNationalId: string;
    arrivalProofVerified: true;
    signedMinutesConfirmed: true;
    recipientIdVerified: true;
    handoverFileName: string;
    handoverFileBase64: string;
  }) => {
    if (!handoverTarget) return;
    setBusy(true);
    try {
      await apiRequest(`/procedures/${handoverTarget.id}/complete-handover`, {
        method: "POST",
        body: payload,
        idempotencyKey: `handover-${handoverTarget.id}-${Date.now()}`,
      });
      setHandoverTarget(null);
      onToast(
        "success",
        lang === "ar"
          ? "تم إتمام التسليم الرسمي بنجاح وزيادة عداد «المسلّم» واعتماد التوظيف (HIRED)"
          : "Official handover completed — worker marked HIRED and Delivered incremented"
      );
      await loadProcedures();
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : "Handover failed");
    } finally {
      setBusy(false);
    }
  };

  const handleQuickViewCandidate = async (proc: EnrichedProcedure) => {
    try {
      const res = await apiRequest<{ candidates: any[]; documents: ProtectedDocument[] }>("/candidates");
      const found = res.candidates.find((c) => c.id === proc.candidateId);
      if (!found) {
        onNavigate?.("candidates", { highlight: proc.candidateId });
        return;
      }
      setQuickCandidate({
        candidate: found,
        documents: (res.documents || []).filter((d) => d.entityId === found.id),
      });
    } catch {
      onNavigate?.("candidates", { highlight: proc.candidateId });
    }
  };

  const handleQuickViewEmployee = async (proc: EnrichedProcedure) => {
    if (!proc.representativeUserId) return;
    try {
      const res = await apiRequest<{ employee: NonNullable<typeof quickEmployee> }>(
        `/employees/${proc.representativeUserId}/quick-profile`
      );
      setQuickEmployee(res.employee);
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : "تعذر تحميل ملف الموظف");
    }
  };

  const handleLogPing = async (proc: EnrichedProcedure, message: string) => {
    setBusy(true);
    try {
      await apiRequest(`/procedures/${proc.id}/ping`, {
        method: "POST",
        body: { message },
      });
      onToast(
        "success",
        lang === "ar"
          ? "تم تسجيل تذكير المتابعة وإشعار المندوب داخل النظام"
          : "Follow-up ping logged and delegate notified"
      );
      await loadProcedures();
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : "Ping failed");
    } finally {
      setBusy(false);
    }
  };

  const handleFullRecordEdit = async (
    procId: string,
    payload: {
      musanedContractNo: string | null;
      visaNumber: string | null;
      flightNumber: string | null;
      arrivalDate: string | null;
      representativeUserId: string;
      candidateWhatsappPhone: string | null;
      delegateWhatsappPhone: string | null;
      stage?: ExternalProcedureStage;
      editReason: string;
    }
  ) => {
    setBusy(true);
    try {
      await apiRequest(`/procedures/${procId}/record`, {
        method: "PATCH",
        body: payload,
      });
      setEditRecordTarget(null);
      onToast(
        "success",
        lang === "ar"
          ? "تم حفظ التعديل الشامل وتوثيق القيم قبل/بعد في سجل التدقيق"
          : "Record updated and before/after logged in Audit Log"
      );
      await loadProcedures();
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : "Record edit failed");
    } finally {
      setBusy(false);
    }
  };

  const handleSaveTimelineNote = async (procId: string, entryIndex: number, note: string) => {
    setBusy(true);
    try {
      await apiRequest(`/procedures/${procId}/timeline/${entryIndex}`, {
        method: "PATCH",
        body: { note },
      });
      setTimelineEditTarget(null);
      onToast(
        "success",
        lang === "ar" ? "تم تعديل الملاحظة وتوثيقها في سجل التدقيق" : "Timeline note updated"
      );
      await loadProcedures();
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : "Failed to edit timeline note");
    } finally {
      setBusy(false);
    }
  };

  const handleUploadAttachment = async (procId: string, file: File, category: string) => {
    setBusy(true);
    try {
      const fileBase64 = await fileToBase64(file);
      await apiRequest(`/procedures/${procId}/attachments`, {
        method: "POST",
        body: {
          fileName: file.name,
          fileBase64,
          category,
        },
      });
      onToast(
        "success",
        lang === "ar" ? `تم رفع المرفق (${file.name}) بنجاح` : `Uploaded ${file.name}`
      );
      await loadProcedures();
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : "Upload failed");
    } finally {
      setBusy(false);
    }
  };

  const handleRenameOrReplaceAttachment = async (
    procId: string,
    docId: string,
    payload: { fileName?: string; category?: string; file?: File | null }
  ) => {
    setBusy(true);
    try {
      const body: Record<string, unknown> = {};
      if (payload.fileName) body.fileName = payload.fileName;
      if (payload.category) body.category = payload.category;
      if (payload.file) {
        body.fileBase64 = await fileToBase64(payload.file);
        if (!payload.fileName) body.fileName = payload.file.name;
      }
      await apiRequest(`/procedures/${procId}/attachments/${docId}`, {
        method: "PATCH",
        body,
      });
      onToast(
        "success",
        lang === "ar" ? "تم تحديث المرفق وتوثيقه في سجل التدقيق" : "Attachment updated"
      );
      await loadProcedures();
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : "Attachment update failed");
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteAttachment = async (procId: string, docId: string) => {
    setBusy(true);
    try {
      await apiRequest(`/procedures/${procId}/attachments/${docId}`, {
        method: "DELETE",
      });
      onToast(
        "success",
        lang === "ar" ? "تم حذف المرفق وتوثيق العملية في سجل التدقيق" : "Attachment deleted"
      );
      await loadProcedures();
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : "Attachment delete failed");
    } finally {
      setBusy(false);
    }
  };

  const handleJumpToMatching = (requestId: string, lineItemId: string) => {
    setRescuePayload(null);
    if (onNavigate) {
      onNavigate("matching", {
        tab: "match",
        requestId,
        lineItemId,
      });
    } else {
      onToast(
        "info",
        lang === "ar"
          ? "انتقل إلى قسم المطابقة والعروض لترشيح بديل معتمد لهذا الطلب."
          : "Navigate to Matching & Offers to nominate a replacement."
      );
    }
  };

  const openRescueModalForProcedure = (proc: EnrichedProcedure) => {
    setRescuePayload({
      requestId: proc.requestId,
      lineItemId: proc.lineItemId,
      requestCode: proc.requestCode,
      customerName: proc.customerName,
      customerPhoneRaw: proc.customerPhoneRaw,
      candidateName: proc.candidateName,
      procedureCode: proc.code,
      cancellationReason: proc.cancellationReason || "OTHER",
    });
  };

  const SMART_PRESETS: Array<{ key: ProcedurePresetKey; labelAr: string; labelEn: string }> = [
    { key: "ALL", labelAr: "الكل", labelEn: "All" },
    { key: "ACTIVE", labelAr: "نشط قيد المتابعة", labelEn: "Active" },
    { key: "OVERDUE_SLA", labelAr: "متأخرة عن المدة (SLA)", labelEn: "Overdue SLA" },
    { key: "UNRESPONSIVE", labelAr: "المندوب لا يرد", labelEn: "Unresponsive" },
    { key: "AWAITING_HANDOVER", labelAr: "وصل – بانتظار محضر التسليم", labelEn: "Awaiting Handover" },
    { key: "HANDED_OVER", labelAr: "تم التسليم", labelEn: "Handed Over" },
    { key: "CANCELLED_OTHER_AGENCY", labelAr: "سافرت / ملغاة", labelEn: "Cancelled / Other Agency" },
  ];

  const canOpenSettingsDrawer = rbac.canManageSettings || rbac.canManageTemplates;

  return (
    <div className="space-y-5">
      <PageHeader
        title={
          lang === "ar"
            ? "الإجراءات الخارجية وبوابة التسليم الرسمي"
            : "External Procedures & Official Handover Gate"
        }
        subtitle={
          lang === "ar"
            ? "متابعة المراحل الست (مساند، الفحص الطبي، التأشيرة، التذكرة، المغادرة، والوصول)، رادار التأخير SLA، التذكير الذكي للمندوبين، وإنقاذ طلبات العملاء."
            : "6-stage external pipeline tracker, SLA radar, smart delegate follow-ups, client rescue flow, and strict Official Handover Gate."
        }
        actions={
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full sm:w-auto">
            <button
              type="button"
              data-guide-id="proc-export-excel"
              onClick={() =>
                void exportStyledExcel({
                  filename: "wasit-procedures",
                  sheetName: "الإجراءات الخارجية",
                  title: "متابعة الإجراءات الخارجية — وسيط التعاون",
                  columns: PROCEDURE_EXCEL_COLUMNS,
                  rows: filteredProcedures as unknown as Record<string, unknown>[],
                }).then(() => onToast("success", lang === "ar" ? "تم تصدير الإجراءات إلى Excel (.xlsx)" : "Procedures exported to Excel"))
              }
              className={`${BTN_SECONDARY} w-full sm:w-auto last:odd:col-span-2 sm:last:odd:col-span-1`}
            >
              <FileSpreadsheet className="h-4 w-4 text-teal-700 shrink-0" />
              <span className="truncate">{lang === "ar" ? "تصدير Excel" : "Export Excel"}</span>
            </button>
            <button
              type="button"
              data-guide-id="proc-import-excel"
              onClick={() => setShowExcelImport(true)}
              className={`${BTN_SECONDARY} w-full sm:w-auto last:odd:col-span-2 sm:last:odd:col-span-1`}
            >
              <Upload className="h-4 w-4 text-teal-700 shrink-0" />
              <span className="truncate">{lang === "ar" ? "تحديث جماعي Excel" : "Bulk Import Excel"}</span>
            </button>
            {canOpenSettingsDrawer && (
              <button
                type="button"
                data-guide-id="proc-settings"
                onClick={() => setSettingsOpen(true)}
                className="w-full sm:w-auto last:odd:col-span-2 sm:last:odd:col-span-1 inline-flex items-center justify-center gap-2 min-h-[40px] sm:min-h-[36px] rounded-xl border border-teal-700 bg-teal-700 px-3 sm:px-3.5 py-1.5 text-xs sm:text-sm font-bold text-white hover:bg-teal-800 active:bg-teal-900 shadow-sm transition-all duration-150 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Settings2 className="h-4 w-4 text-[#C9A227] shrink-0" />
                <span className="truncate">{lang === "ar" ? "إعدادات المتابعة والقوالب" : "Follow-up Controls & Templates"}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void loadProcedures()}
              disabled={loading}
              className={`${BTN_SECONDARY} w-full sm:w-auto last:odd:col-span-2 sm:last:odd:col-span-1`}
            >
              <RefreshCw className={`h-4 w-4 shrink-0 ${loading ? "animate-spin" : ""}`} />
              <span>{lang === "ar" ? "تحديث" : "Refresh"}</span>
            </button>
          </div>
        }
      />

      {/* Governance & Country-Scope Notice */}
      <div className="space-y-2.5">
        <InlineAlert
          tone="warn"
          title={
            lang === "ar"
              ? "قاعدة بوابة التسليم الرسمي الصارمة"
              : "Strict Official Handover Gate Policy"
          }
        >
          {lang === "ar"
            ? "وصول العامل إلى المطار وحده لا يغيّر حالة المرشح إلى «تم التوظيف» ولا يزيد عداد «المسلّم». يتم اعتماد التسليم فقط بعد التحقق من إثبات الوصول + رفع محضر التسليم الموقّع + مطابقة هوية المستلم."
            : "Airport arrival alone does NOT mark a candidate as HIRED or increment Delivered. Handover completes strictly after verifying arrival proof + signed handover minutes upload + recipient ID match."}
        </InlineAlert>

        {(rbac.countryScopedAccess || rbac.hideClientPhones) && (
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs text-slate-700">
            {rbac.countryScopedAccess && rbac.delegateCountry && (
              <span className="inline-flex items-center gap-1.5 font-semibold text-[#0F2933]">
                <Globe className="h-3.5 w-3.5 text-[#0F766E]" />
                {lang === "ar"
                  ? `عرض مقيّد بنطاق الدولة المعتمد لحسابك (${rbac.delegateCountry})`
                  : `Country-scoped view active (${rbac.delegateCountry})`}
              </span>
            )}
            {rbac.hideClientPhones && (
              <span className="inline-flex items-center gap-1.5 font-semibold text-amber-800">
                <ShieldCheck className="h-3.5 w-3.5 text-amber-600" />
                {lang === "ar"
                  ? "أرقام هواتف العملاء والمرشحات محجوبة وفق صلاحية حسابك"
                  : "Client & candidate phones are masked per RBAC"}
              </span>
            )}
          </div>
        )}
      </div>

      {/* Top Interactive KPI Summary Strip (5 counters) */}
      <div data-guide-id="proc-kpi-strip" className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 sm:gap-3 [&>*:last-child]:col-span-2 sm:[&>*:last-child]:col-span-1">
        <KpiCard
          label={lang === "ar" ? "نشط قيد المتابعة" : "Active In-Progress"}
          value={kpiCounts.active}
          accent="navy"
          meta={lang === "ar" ? "اضغط للتصفية" : "Click to filter"}
          onClick={() => setPreset(preset === "ACTIVE" ? "ALL" : "ACTIVE")}
        />
        <KpiCard
          label={lang === "ar" ? "متأخر عن المدة (SLA)" : "Overdue SLA"}
          value={kpiCounts.overdueSla}
          accent="danger"
          meta={
            settings.features.slaRadarEnabled
              ? lang === "ar"
                ? "تجاوز مدة المرحلة"
                : "Exceeded stage SLA"
              : lang === "ar"
                ? "رادار SLA معطّل"
                : "SLA radar paused"
          }
          onClick={() => setPreset(preset === "OVERDUE_SLA" ? "ALL" : "OVERDUE_SLA")}
        />
        <KpiCard
          label={lang === "ar" ? "المندوب لا يرد" : "Delegate Unresponsive"}
          value={kpiCounts.unresponsive}
          accent="danger"
          meta={lang === "ar" ? "تذكيران + 24 ساعة" : "2+ pings & >24h"}
          onClick={() => setPreset(preset === "UNRESPONSIVE" ? "ALL" : "UNRESPONSIVE")}
        />
        <KpiCard
          label={lang === "ar" ? "وصل – بانتظار محضر التسليم" : "Arrived – Pending Handover"}
          value={kpiCounts.awaitingHandover}
          accent="gold"
          meta={lang === "ar" ? "جاهز لبوابة التسليم" : "Ready for Official Gate"}
          onClick={() =>
            setPreset(preset === "AWAITING_HANDOVER" ? "ALL" : "AWAITING_HANDOVER")
          }
        />
        <KpiCard
          label={lang === "ar" ? "تم التسليم" : "Handed Over (HIRED)"}
          value={kpiCounts.handedOver}
          accent="emerald"
          meta={lang === "ar" ? "موثّق بمحضر رسمي" : "Officially verified"}
          onClick={() => setPreset(preset === "HANDED_OVER" ? "ALL" : "HANDED_OVER")}
        />
      </div>

      {/* Instant Search + Smart Filter Preset Bar */}
      <div data-guide-id="proc-search-bar" className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3">
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 -translate-y-1/2 start-3 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                lang === "ar"
                  ? "بحث فوري أو ذكي: EXT-... · REQ-... · MSN-... · VSA-... · اسم المرشحة / العميل / المندوب · أو «متأخرة عن المدة» / «المندوب لا يرد»..."
                  : "Search EXT-..., REQ-..., MSN-..., VSA-..., candidate, client, delegate, or 'overdue' / 'unresponsive'..."
              }
              className="w-full rounded-lg border border-slate-300 bg-white ps-9 pe-8 py-2 text-xs text-[#0F2933] placeholder:text-slate-400 focus:border-[#0F766E] focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label={lang === "ar" ? "مسح البحث" : "Clear search"}
                className="absolute top-1/2 -translate-y-1/2 end-2.5 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <div className="flex items-center justify-between sm:justify-end gap-2 text-xs text-slate-500 shrink-0 tabular-nums">
            <span>
              {lang === "ar"
                ? `عرض ${filteredProcedures.length} من ${procedures.length} ملف`
                : `Showing ${filteredProcedures.length} of ${procedures.length}`}
            </span>
          </div>
        </div>

        {/* Clean segmented preset tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0 sm:flex-wrap border-t border-slate-100 pt-2.5">
          {SMART_PRESETS.map((item) => {
            const active = preset === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setPreset(item.key)}
                className={`min-h-[38px] rounded-xl px-3 py-1.5 text-xs font-semibold transition-all duration-150 cursor-pointer whitespace-nowrap shrink-0 ${
                  active
                    ? "bg-teal-700 text-white shadow-sm"
                    : "bg-white text-slate-700 border border-slate-200 hover:bg-teal-50 hover:border-teal-200"
                }`}
              >
                {lang === "ar" ? item.labelAr : item.labelEn}
              </button>
            );
          })}
        </div>
      </div>

      {/* Procedures List */}
      {loading && procedures.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
          {lang === "ar" ? "جارٍ تحميل الإجراءات الخارجية..." : "Loading external procedures..."}
        </div>
      ) : filteredProcedures.length === 0 ? (
        <EmptyState
          message={
            lang === "ar"
              ? "لا توجد ملفات إجراءات خارجية مطابقة للتصفية الحالية. جرّب مسح نص البحث أو اختيار تبويب «الكل»."
              : "No matching external procedures. Clear the search query or switch back to 'All'."
          }
        />
      ) : (
        <div
          ref={procResultsRef}
          data-wasit-results-container="true"
          className={`space-y-3 scroll-mt-20 rounded-xl ${procGlowActive ? "wasit-target-highlight" : ""}`}
        >
          {filteredProcedures.map((proc) => (
            <div key={proc.id} data-focus-target={`procedure:${proc.id}`} data-entity-id={proc.id} data-wasit-entity-id={proc.code} data-wasit-entity-code={proc.id} className="rounded-xl">
            <ProcedureCard
              key={proc.id}
              procedure={proc}
              open={activeExpandedId === proc.id}
              pinned={pinnedIds.has(proc.id)}
              canViewSectionLogs={
                currentUser.isOfficeOwner || currentUser.permissions.includes("logs:section:view")
              }
              onToggleExpand={() => handleToggleCardExpand(proc.id)}
              onTogglePin={() => handleToggleCardPin(proc.id)}
              settings={settings}
              rbac={rbac}
              officeName={officeName}
              highlighted={Boolean(
                navFilter?.highlight &&
                  matchesHighlight([proc.code, proc.requestCode, proc.candidateName], navFilter.highlight)
              )}
              onOpenStageUpdate={(p) => setStageTarget(p)}
              onOpenHandoverGate={(p) => setHandoverTarget(p)}
              onOpenPingModal={(p) => setPingTarget(p)}
              onOpenFullEdit={(p) => setEditRecordTarget(p)}
              onOpenAttachments={(p) => setAttachmentsTargetId(p.id)}
              onOpenRescueModal={(p) => openRescueModalForProcedure(p)}
              onJumpToMatchingRescue={(p) => handleJumpToMatching(p.requestId, p.lineItemId)}
              onEditTimelineNote={(p, entryIndex, currentNote) =>
                setTimelineEditTarget({ procedure: p, entryIndex, note: currentNote })
              }
              onQuickViewCandidate={(p) => void handleQuickViewCandidate(p)}
              onQuickViewClient={(p) => setQuickClientProc(p)}
              onQuickViewEmployee={(p) => void handleQuickViewEmployee(p)}
              onVerifyMusaned={rbac.canVerifyMusaned ? (p) => setMusanedModal(p) : undefined}
              onRefreshProcedures={() => void loadProcedures()}
              onToast={onToast}
            />
            </div>
          ))}
        </div>
      )}

      {/* Manager & Supervisor Settings & Templates Drawer */}
      <ManagerSettingsDrawer
        open={settingsOpen}
        settings={settings}
        canManageSettings={rbac.canManageSettings}
        canManageTemplates={rbac.canManageTemplates}
        saving={busy}
        onClose={() => setSettingsOpen(false)}
        onSave={handleSaveSettings}
      />

      {/* Stage Update Modal */}
      <StageUpdateModal
        procedure={stageTarget}
        settings={settings}
        rbac={rbac}
        busy={busy}
        onClose={() => setStageTarget(null)}
        onSubmit={handleStageUpdateSubmit}
      />

      {/* Official Handover Gate Modal */}
      <OfficialHandoverGateModal
        procedure={handoverTarget}
        busy={busy}
        onClose={() => setHandoverTarget(null)}
        onSubmit={handleHandoverComplete}
      />

      {/* Follow-Up Ping Modal */}
      <FollowUpPingModal
        procedure={pingTarget}
        settings={settings}
        officeName={officeName}
        busy={busy}
        onClose={() => setPingTarget(null)}
        onLogPing={handleLogPing}
      />

      {/* Client Rescue Modal */}
      <ClientRescueModal
        rescue={rescuePayload}
        settings={settings}
        officeName={officeName}
        hideClientPhones={rbac.hideClientPhones}
        onClose={() => setRescuePayload(null)}
        onJumpToMatching={handleJumpToMatching}
      />

      {/* Full Record Edit Modal (Manager / Supervisor) */}
      <FullRecordEditModal
        procedure={editRecordTarget}
        delegates={delegates}
        busy={busy}
        onClose={() => setEditRecordTarget(null)}
        onSubmit={handleFullRecordEdit}
      />

      {/* Attachments Manager Modal */}
      <AttachmentsManagerModal
        procedure={attachmentsTarget}
        rbac={rbac}
        stageProofEnabled={settings.features.stageProofAttachmentsEnabled}
        busy={busy}
        onClose={() => setAttachmentsTargetId(null)}
        onUpload={handleUploadAttachment}
        onRenameOrReplace={handleRenameOrReplaceAttachment}
        onDelete={handleDeleteAttachment}
        onToast={onToast}
      />

      {/* Inline Timeline Note Edit Modal */}
      <TimelineNoteEditModal
        target={timelineEditTarget}
        busy={busy}
        onClose={() => setTimelineEditTarget(null)}
        onSave={handleSaveTimelineNote}
      />

      {/* Quick-View Candidate Full Profile */}
      <CandidateFullProfileModal
        candidate={quickCandidate?.candidate || null}
        documents={quickCandidate?.documents || []}
        currentUser={currentUser}
        onClose={() => setQuickCandidate(null)}
        onRefresh={() => void loadProcedures()}
        onToast={onToast}
        canManage={rbac.canEditRecords}
        t={(ar, en) => (lang === "ar" ? ar : en)}
      />

      {/* Quick-View Client Profile & RBAC Activity Log */}
      <Modal
        open={Boolean(quickClientProc)}
        onClose={() => setQuickClientProc(null)}
        title={quickClientProc ? `${lang === "ar" ? "ملف العميل:" : "Client:"} ${quickClientProc.customerName}` : ""}
        subtitle={quickClientProc ? `${quickClientProc.requestCode} · ${quickClientProc.code}` : ""}
        maxWidth="max-w-2xl"
      >
        {quickClientProc && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-slate-50 border border-slate-200 rounded-xl p-3">
              <div>
                <span className="text-slate-500">{lang === "ar" ? "اسم العميل:" : "Client:"}</span>{" "}
                <strong className="text-[#0F2933]">{quickClientProc.customerName}</strong>
              </div>
              <div>
                <span className="text-slate-500">{lang === "ar" ? "رقم الطلب:" : "Request:"}</span>{" "}
                <strong dir="ltr" className="font-mono text-[#0F766E]">{quickClientProc.requestCode}</strong>
              </div>
            </div>
            <EntityActivityLogPanel
              entityType="client"
              entityId={quickClientProc.customerId}
              currentUser={currentUser}
            />
            <div className="flex justify-end gap-2">
              {onNavigate && (
                <button
                  type="button"
                  onClick={() => {
                    const cid = quickClientProc.customerId;
                    setQuickClientProc(null);
                    onNavigate("customers", { highlight: cid });
                  }}
                  className={BTN_TEAL}
                >
                  <ExternalLink className="w-4 h-4" />
                  <span>{lang === "ar" ? "فتح في صفحة العملاء" : "Open in Clients"}</span>
                </button>
              )}
              <button type="button" onClick={() => setQuickClientProc(null)} className={BTN_SECONDARY}>
                {lang === "ar" ? "إغلاق" : "Close"}
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Quick-View Employee / External Agent Profile & RBAC Activity Log */}
      <Modal
        open={Boolean(quickEmployee)}
        onClose={() => setQuickEmployee(null)}
        title={quickEmployee ? `${lang === "ar" ? "ملف المندوب / الموظف:" : "Agent:"} ${quickEmployee.fullName}` : ""}
        maxWidth="max-w-2xl"
      >
        {quickEmployee && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-slate-50 border border-slate-200 rounded-xl p-3">
              <div className="flex items-center gap-1.5">
                <User className="w-3.5 h-3.5 text-[#0F766E]" />
                <span className="text-slate-500">{lang === "ar" ? "الدور:" : "Role:"}</span>
                <strong className="text-[#0F2933]">{quickEmployee.roles.join("، ")}</strong>
              </div>
              <div>
                <span className="text-slate-500">{lang === "ar" ? "الدولة المخصصة:" : "Country:"}</span>{" "}
                <strong className="text-[#0F2933]">{quickEmployee.delegateCountry || "—"}</strong>
              </div>
              <div>
                <span className="text-slate-500">{lang === "ar" ? "إجراءات نشطة:" : "Active:"}</span>{" "}
                <strong className="font-mono text-[#0F766E]">{quickEmployee.activeProceduresCount}</strong>
              </div>
              <div>
                <span className="text-slate-500">{lang === "ar" ? "إجراءات مكتملة:" : "Completed:"}</span>{" "}
                <strong className="font-mono text-emerald-700">{quickEmployee.completedCount}</strong>
              </div>
            </div>
            <EntityActivityLogPanel
              entityType="employee"
              entityId={quickEmployee.id}
              currentUser={currentUser}
            />
            <div className="flex justify-end">
              <button type="button" onClick={() => setQuickEmployee(null)} className={BTN_SECONDARY}>
                {lang === "ar" ? "إغلاق" : "Close"}
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Smart Musaned Verification Modal (Office Staff Only) */}
      <MusanedVerifyModal
        procedure={musanedModal}
        onClose={() => setMusanedModal(null)}
        onSaved={loadProcedures}
        onToast={onToast}
      />

      <ExcelImportModal
        open={showExcelImport}
        onClose={() => setShowExcelImport(false)}
        title={lang === "ar" ? "تحديث جماعي للإجراءات الخارجية من Excel" : "Bulk Update Procedures from Excel"}
        templateFilename="wasit-procedures-template"
        sheetName="الإجراءات الخارجية"
        columns={PROCEDURE_EXCEL_COLUMNS}
        onToast={onToast}
        onCommit={async (validRows) => {
          const res = await apiRequest<{ importedCount: number; message: string }>(
            "/excel/import/procedures",
            { method: "POST", body: JSON.stringify({ rows: validRows }) }
          );
          await loadProcedures(true);
          return res;
        }}
      />

      {/* Keep currentUser referenced cleanly for strict unused-prop checks */}
      <span className="hidden" data-actor={currentUser.id} />
    </div>
  );
}
