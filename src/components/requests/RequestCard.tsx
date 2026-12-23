import React, { useEffect, useRef, useState } from "react";
import {
  Archive,
  Building2,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  MessageCircle,
  Paperclip,
  Pencil,
  Pin,
  PlaneTakeoff,
  Printer,
  SlidersHorizontal,
  Trash2,
  User,
  UserCheck,
  UserCog,
  UserPlus,
} from "lucide-react";
import { EntityActivityLogPanel } from "../logs/EntityActivityLogPanel.tsx";
import { EntityJumpLink } from "../ui/EntityJumpLink.tsx";
import {
  QUANTITY_LABELS,
  localizeNationality,
  localizeProcedureRaw,
  localizeProfession,
  localizeStatus,
  useI18n,
  type SectionKey,
} from "../../i18n.tsx";
import type { NavigationFilter } from "../../lib/navFocus.ts";
import { StatusText, formatDateTime } from "../ui.tsx";
import {
  getServiceDeliveryLabel,
  isBeautyOrSalonProfession,
} from "../../shared/candidateIntakeCatalog.ts";
import type { ProtectedDocument, RequestLineItem } from "../../shared/types.ts";
import {
  computeRequestTotals,
  getRequestSlaStatus,
  type EnrichedRequest,
} from "../../lib/requestSmartFilter.ts";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function RequestCard({
  request,
  documents,
  canManage,
  hideClientPhones,
  hideFinancialAmounts,
  isHighlighted,
  onNavigate,
  onAdjustQuantity,
  onNominateCandidate,
  onEditRequest,
  onOpenAttachments,
  onPrintRequest,
  onOpenWhatsApp,
  onOpenArchive,
  onDeleteRequest,
  onDownloadDoc,
  onQuickViewCandidate,
  onAddProfession,
  open: controlledOpen,
  pinned: controlledPinned,
  onToggleExpand,
  onTogglePin,
  canViewSectionLogs = false,
}: {
  request: EnrichedRequest;
  documents: ProtectedDocument[];
  canManage: boolean;
  hideClientPhones: boolean;
  hideFinancialAmounts: boolean;
  isHighlighted: boolean;
  onNavigate?: (section: SectionKey, filter?: NavigationFilter) => void;
  onAdjustQuantity: (req: EnrichedRequest, li: RequestLineItem) => void;
  onNominateCandidate: (req: EnrichedRequest, li: RequestLineItem) => void;
  onEditRequest: (req: EnrichedRequest) => void;
  onOpenAttachments: (req: EnrichedRequest) => void;
  onPrintRequest: (req: EnrichedRequest) => void;
  onOpenWhatsApp: (req: EnrichedRequest) => void;
  onOpenArchive: (req: EnrichedRequest) => void;
  onDeleteRequest: (req: EnrichedRequest) => void;
  onDownloadDoc: (doc: ProtectedDocument) => void;
  onQuickViewCandidate?: (candidateId: string, candidateCode?: string) => void;
  onAddProfession?: (req: EnrichedRequest) => void;
  open?: boolean;
  pinned?: boolean;
  onToggleExpand?: () => void;
  onTogglePin?: () => void;
  canViewSectionLogs?: boolean;
}) {
  const { lang, t } = useI18n();
  const [localOpen, setLocalOpen] = useState(isHighlighted);
  const [localPinned, setLocalPinned] = useState(isHighlighted);
  const [stagesExpanded, setStagesExpanded] = useState(false);
  const [showRequestLog, setShowRequestLog] = useState(false);

  const open = controlledOpen !== undefined ? controlledOpen : localOpen;
  const pinned = controlledPinned !== undefined ? controlledPinned : localPinned;

  useEffect(() => {
    if (isHighlighted) {
      setLocalOpen(true);
      setLocalPinned(true);
    }
  }, [isHighlighted]);

  const isExpanded = open || pinned || isHighlighted;
  const totals = computeRequestTotals(request);
  const sla = getRequestSlaStatus(request);
  const stageRows = request.stageRows || [];
  const archivedCount = request.archivedRevisions?.length || 0;

  const qLabel = (k: keyof typeof QUANTITY_LABELS) =>
    lang === "ar" ? QUANTITY_LABELS[k].ar : QUANTITY_LABELS[k].en;
  const qTip = (k: keyof typeof QUANTITY_LABELS) =>
    lang === "ar" ? QUANTITY_LABELS[k].tipAr : QUANTITY_LABELS[k].tipEn;

  const handleToggleOpen = () => {
    if (onToggleExpand) {
      onToggleExpand();
    } else if (!pinned) {
      setLocalOpen((prev) => !prev);
    }
  };

  const handleTogglePin = () => {
    if (onTogglePin) {
      onTogglePin();
    } else {
      setLocalPinned((prev) => {
        const next = !prev;
        if (next) setLocalOpen(true);
        return next;
      });
    }
  };

  const phoneHidden = hideClientPhones || Boolean(request.customerPhoneMasked);
  const professionSummary = request.lineItems
    .slice(0, 2)
    .map((li) => `${localizeProfession(li.profession, lang)} (${localizeNationality(li.nationality, lang)})`)
    .join(" · ");
  const extraLinesCount = Math.max(0, request.lineItems.length - 2);

  return (
    <article
      data-highlight-target={isHighlighted ? "true" : undefined}
      className={`bg-white border rounded-xl overflow-hidden transition-[border-color,box-shadow] duration-200 ${
        isHighlighted
          ? "border-[#167D83] ring-2 ring-[#167D83]/25"
          : isExpanded
            ? "border-[#167D83]/50 shadow-sm"
            : "border-slate-200 hover:border-slate-300"
      }`}
    >
      {/* COMPACT DEFAULT HEADER & SUMMARY STRIP */}
      <div
        role="button"
        tabIndex={0}
        aria-expanded={isExpanded}
        onClick={handleToggleOpen}
        onDoubleClick={handleTogglePin}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            handleToggleOpen();
          }
        }}
        className="px-4 py-3 sm:px-5 cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#167D83]"
      >
        {/* Row 1: Identity, Status, Matching Indicator & Quick Action Icons */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0 flex-1">
            {/* Request Code (strict LTR + tabular-nums) */}
            <span
              dir="ltr"
              className="inline-block font-mono text-xs sm:text-sm font-bold text-[#17243A] tabular-nums whitespace-nowrap"
            >
              {request.code}
            </span>

            <span className="text-slate-300 hidden sm:inline" aria-hidden="true">·</span>

            {/* Client Name + Individual/Company Type Marker */}
            <EntityJumpLink
              entityType="client"
              entityId={request.customerId}
              label={request.customerName}
              className="font-bold text-sm text-[#17243A] truncate max-w-[230px] sm:max-w-[280px]"
            />
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 whitespace-nowrap">
              {request.customerType === "COMPANY" ? (
                <Building2 className="w-3 h-3 text-[#167D83]" />
              ) : (
                <User className="w-3 h-3 text-slate-400" />
              )}
              <span>{request.customerType === "COMPANY" ? t("شركة", "Company") : t("فرد", "Individual")}</span>
            </span>

            <span className="text-slate-300 hidden md:inline" aria-hidden="true">·</span>

            {/* Assigned Staff */}
            <span className="text-xs text-slate-500 whitespace-nowrap">
              {t("المسؤول:", "Staff:")}{" "}
              <strong className="font-semibold text-slate-700">
                {request.officerName || request.assignedUserName}
              </strong>
            </span>

            <span className="text-slate-300" aria-hidden="true">·</span>

            {/* Status */}
            <StatusText status={request.status} />

            {/* SLA Overdue Indicator */}
            {sla.isOverdue && (
              <>
                <span className="text-slate-300" aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 whitespace-nowrap tabular-nums">
                  <Clock className="w-3 h-3" />
                  <span>{t(`متأخر (${sla.ageDays} يوم)`, `Overdue (${sla.ageDays}d)`)}</span>
                </span>
              </>
            )}

            {/* Approved Matching Candidates Indicator */}
            {totals.ruq > 0 && request.status !== "CANCELLED" && request.availableMatchCount > 0 && (
              <>
                <span className="text-slate-300" aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#167D83] whitespace-nowrap tabular-nums">
                  <UserCheck className="w-3.5 h-3.5" />
                  <span>
                    {t(
                      `متوفر ${request.availableMatchCount} مرشحة مطابقة`,
                      `${request.availableMatchCount} approved match(es)`
                    )}
                  </span>
                </span>
              </>
            )}
          </div>

          {/* Compact Quick Action Icons */}
          <div
            className="flex flex-wrap items-center gap-1 shrink-0"
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => onPrintRequest(request)}
              data-tooltip={t("طباعة أمر عمل الطلب", "Print Request Work Order")}
              aria-label={t("طباعة أمر عمل الطلب", "Print Request Work Order")}
              className="w-10 h-10 sm:w-8 sm:h-8 rounded-lg inline-flex items-center justify-center text-slate-600 hover:text-[#17243A] hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <Printer className="w-4 h-4" />
            </button>
            {!phoneHidden && (
              <button
                type="button"
                onClick={() => onOpenWhatsApp(request)}
                data-tooltip={t("واتساب العميل (تحديث الحالة)", "Client WhatsApp Update")}
                aria-label={t("واتساب العميل", "Client WhatsApp")}
                className="w-10 h-10 sm:w-8 sm:h-8 rounded-lg inline-flex items-center justify-center text-emerald-700 hover:bg-emerald-50 transition-colors cursor-pointer"
              >
                <MessageCircle className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => onOpenAttachments(request)}
              data-tooltip={t(`مستندات الطلب (${documents.length})`, `Request Attachments (${documents.length})`)}
              aria-label={t("مستندات الطلب", "Request Attachments")}
              className="h-10 sm:h-8 px-2.5 sm:px-2 rounded-lg inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-[#17243A] hover:bg-slate-100 transition-colors cursor-pointer tabular-nums"
            >
              <Paperclip className="w-3.5 h-3.5" />
              <span>{documents.length}</span>
            </button>
            {canManage && (
              <button
                type="button"
                onClick={() => onEditRequest(request)}
                data-tooltip={t("تعديل الطلب والبنود / تغيير المسؤول", "Edit Request & Items / Reassign Staff")}
                aria-label={t("تعديل الطلب والبنود", "Edit Request & Items")}
                className="h-10 sm:h-8 px-2.5 sm:px-2 rounded-lg inline-flex items-center gap-1 text-xs font-semibold text-slate-700 hover:text-[#167D83] hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{t("تعديل", "Edit")}</span>
              </button>
            )}
            {canManage && (
              <button
                type="button"
                onClick={() => onDeleteRequest(request)}
                data-tooltip={t("نقل الطلب إلى سلة المهملات", "Move to Recycle Bin")}
                aria-label={t("حذف الطلب", "Delete Request")}
                className="w-10 h-10 sm:w-8 sm:h-8 rounded-lg inline-flex items-center justify-center text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
            {/* Unified Pin / Expand Toggle */}
            <button
              type="button"
              onClick={() => {
                if (pinned) {
                  handleTogglePin();
                } else {
                  handleToggleOpen();
                }
              }}
              title={
                pinned
                  ? t("إلغاء تثبيت البطاقة", "Unpin card")
                  : t("عرض/إخفاء التفاصيل — انقر مرتين للتثبيت", "Show/hide details — double-click to pin")
              }
              aria-label={pinned ? t("إلغاء تثبيت البطاقة", "Unpin card") : t("عرض/إخفاء التفاصيل", "Show/hide details")}
              className={`w-10 h-10 sm:w-8 sm:h-8 rounded-lg inline-flex items-center justify-center border transition-colors cursor-pointer shrink-0 ${
                pinned
                  ? "border-teal-700 bg-teal-700 text-white hover:bg-teal-800"
                  : "border-slate-200 bg-slate-50 text-slate-600 hover:border-teal-600/40 hover:text-teal-700 hover:bg-teal-50/60"
              }`}
            >
              {pinned ? (
                <Pin className="w-3.5 h-3.5" />
              ) : isExpanded ? (
                <ChevronUp className="w-4 h-4" />
              ) : (
                <ChevronDown className="w-4 h-4" />
              )}
            </button>
          </div>
        </div>

        {/* Row 2: Slim Concise Totals Strip + Line Items Preview */}
        <div className="mt-2.5 pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs">
          {/* Concise Totals Summary Strip (الفعلي · المحجوز · قيد الإجراء · المسلّم · المتبقي) */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 tabular-nums">
            <span className="text-slate-500" title={qTip("erq")}>
              {qLabel("erq")}:{" "}
              <strong dir="ltr" className="inline-block font-mono font-bold text-[#17243A]">
                {totals.erq}
              </strong>
            </span>
            <span className="text-slate-500" title={qTip("aaq")}>
              {qLabel("aaq")}:{" "}
              <strong dir="ltr" className="inline-block font-mono font-bold text-[#167D83]">
                {totals.aaq}
              </strong>
            </span>
            <span className="text-slate-500" title={qTip("ipq")}>
              {qLabel("ipq")}:{" "}
              <strong dir="ltr" className="inline-block font-mono font-semibold text-amber-700">
                {totals.ipq}
              </strong>
            </span>
            <span className="text-slate-500" title={qTip("dhq")}>
              {qLabel("dhq")}:{" "}
              <strong dir="ltr" className="inline-block font-mono font-bold text-emerald-700">
                {totals.dhq}
              </strong>
            </span>
            <span className="text-slate-500" title={qTip("ruq")}>
              {qLabel("ruq")}:{" "}
              <strong
                dir="ltr"
                className={`inline-block font-mono font-bold ${
                  totals.ruq > 0 ? "text-rose-700" : "text-slate-400"
                }`}
              >
                {totals.ruq}
              </strong>
            </span>
          </div>

          {/* Line items brief & timestamp */}
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 min-w-0">
            <span className="truncate max-w-[260px] sm:max-w-[340px] text-slate-600 font-medium">
              {professionSummary}
              {extraLinesCount > 0 ? ` +${extraLinesCount}` : ""}
            </span>
            {request.location && (
              <>
                <span className="text-slate-300">·</span>
                <span>{request.location}</span>
              </>
            )}
            <span className="text-slate-300 hidden sm:inline">·</span>
            <span dir="ltr" className="hidden sm:inline-block font-mono tabular-nums text-slate-400">
              {request.jobOrderDate || formatDateTime(request.createdAt, lang)}
            </span>
          </div>
        </div>
      </div>

      {/* EXPANDED DETAILS (Revealed smoothly on desktop hover or click/tap pin) */}
      <div
        className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out ${
          isExpanded ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0 pointer-events-none"
        }`}
      >
        <div className="overflow-hidden">
          <div className="border-t border-slate-200/80">
            {/* Expanded Secondary Metadata & Notes */}
            <div className="px-5 py-2.5 bg-slate-50/70 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-600">
                {request.customerCode && (
                  <span>
                    {t("رمز العميل:", "Client Code:")}{" "}
                    <span dir="ltr" className="inline-block font-mono font-semibold text-[#17243A] tabular-nums">
                      {request.customerCode}
                    </span>
                  </span>
                )}
                <span>
                  {t("الجوال:", "Phone:")}{" "}
                  <span dir="ltr" className="inline-block font-mono tabular-nums text-[#17243A]">
                    {phoneHidden ? t("محجوب وفق الصلاحيات", "Masked") : request.customerPhone || "—"}
                  </span>
                </span>
                <span>
                  {t("تاريخ الإنشاء:", "Created:")}{" "}
                  <span dir="ltr" className="inline-block font-mono tabular-nums">
                    {formatDateTime(request.createdAt, lang)}
                  </span>
                </span>
                {archivedCount > 0 && (
                  <button
                    type="button"
                    onClick={() => onOpenArchive(request)}
                    className="inline-flex items-center gap-1 text-amber-700 hover:underline font-semibold cursor-pointer"
                  >
                    <Archive className="w-3.5 h-3.5" />
                    <span>{t(`أرشيف النسخ السابقة (${archivedCount})`, `Archived Revisions (${archivedCount})`)}</span>
                  </button>
                )}
              </div>

              <div className="flex items-center gap-3">
                {stageRows.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setStagesExpanded((prev) => !prev)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#167D83] hover:underline cursor-pointer whitespace-nowrap"
                  >
                    {stagesExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                    <span>
                      {t(`سجل مراحل المرشحات والتأشيرات (${stageRows.length})`, `Stage Rows (${stageRows.length})`)}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onNavigate?.("customers", { highlight: request.customerCode || request.customerId })}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-[#167D83] cursor-pointer whitespace-nowrap"
                >
                  <span>{t("ملف العميل", "Client File")}</span>
                  <ExternalLink className="w-3 h-3" />
                </button>
              </div>
            </div>

            {request.notes && (
              <div className="px-5 py-2.5 text-xs text-slate-700 bg-amber-50/40 border-b border-slate-100">
                <strong className="text-[#17243A]">{t("ملاحظات الطلب:", "Request Notes:")}</strong>{" "}
                {request.notes}
              </div>
            )}

            {/* Full Multi-Line Items Breakdown Table (Desktop — compact & space-efficient) */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="text-start font-semibold px-3 py-2">
                      {t("البند (المهنة / الجنسية / الشروط)", "Line Item (Role / Nationality / Conditions)")}
                    </th>
                    <th className="text-center font-semibold px-2 py-2 whitespace-nowrap" title={qTip("orq")}>
                      {qLabel("orq")}
                    </th>
                    <th className="text-center font-semibold px-2 py-2 whitespace-nowrap" title={qTip("cq")}>
                      {qLabel("cq")}
                    </th>
                    <th className="text-center font-semibold px-2 py-2 whitespace-nowrap" title={qTip("erq")}>
                      {qLabel("erq")}
                    </th>
                    <th className="text-center font-semibold px-2 py-2 whitespace-nowrap" title={qTip("aaq")}>
                      {qLabel("aaq")}
                    </th>
                    <th className="text-center font-semibold px-2 py-2 whitespace-nowrap" title={qTip("ipq")}>
                      {qLabel("ipq")}
                    </th>
                    <th className="text-center font-semibold px-2 py-2 whitespace-nowrap" title={qTip("dhq")}>
                      {qLabel("dhq")}
                    </th>
                    <th className="text-center font-semibold px-2 py-2 whitespace-nowrap" title={qTip("ruq")}>
                      {qLabel("ruq")}
                    </th>
                    {canManage && (
                      <th className="text-end font-semibold px-3 py-2 whitespace-nowrap">
                        {t("إجراءات البند", "Line Actions")}
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {request.lineItems.map((li) => {
                    const q = li.quantities;
                    const lineMatches = request.lineItemMatchCounts?.[li.id] || 0;
                    const linkedCandidates = request.linkedCandidatesByLineItem?.[li.id] || [];

                    return (
                      <React.Fragment key={li.id}>
                        <tr className="hover:bg-slate-50/60">
                          <td className="px-3 py-2.5">
                            <div className="font-bold text-[#17243A] flex flex-wrap items-center gap-1.5">
                              <span>{localizeProfession(li.profession, lang)} — {localizeNationality(li.nationality, lang)}</span>
                              {isBeautyOrSalonProfession(li.profession) && li.serviceDeliveryType && (
                                <span className="inline-flex items-center rounded-md border border-teal-200 bg-teal-50 px-1.5 py-0.5 text-[10px] font-bold text-teal-800">
                                  {getServiceDeliveryLabel(li.serviceDeliveryType, lang)}
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              {li.religion || t("أي ديانة", "Any religion")}
                              {li.gender && li.gender !== "ANY"
                                ? ` · ${li.gender === "FEMALE" ? t("أنثى", "Female") : t("ذكر", "Male")}`
                                : ""}
                              {li.minAge || li.maxAge
                                ? ` · ${t("العمر:", "Age:")} ${li.minAge ?? "—"}-${li.maxAge ?? "—"}`
                                : ""}
                              {li.minExperienceYears != null && li.minExperienceYears > 0
                                ? ` · ${t(`خبرة ${li.minExperienceYears}+ سنة`, `${li.minExperienceYears}+ yrs exp`)}`
                                : ""}
                              {!hideFinancialAmounts && li.maxSalarySar
                                ? ` · ${t("الراتب الأقصى:", "Max salary:")} ${li.maxSalarySar} ${t("ر.س", "SAR")}`
                                : ""}
                              {li.requireGccExperience ? ` · ${t("يشترط خبرة خليجية", "GCC Exp Required")}` : ""}
                              {li.notes ? ` · ${li.notes}` : ""}
                            </div>
                          </td>
                          <td dir="ltr" className="px-2 py-2.5 text-center font-mono font-semibold text-[#17243A] tabular-nums">
                            {q.orq}
                          </td>
                          <td dir="ltr" className="px-2 py-2.5 text-center font-mono text-slate-500 tabular-nums">
                            {q.cq}
                          </td>
                          <td dir="ltr" className="px-2 py-2.5 text-center font-mono font-bold text-[#17243A] tabular-nums">
                            {q.erq}
                          </td>
                          <td dir="ltr" className="px-2 py-2.5 text-center font-mono font-bold text-[#167D83] tabular-nums">
                            {q.aaq}
                          </td>
                          <td dir="ltr" className="px-2 py-2.5 text-center font-mono font-semibold text-amber-700 tabular-nums">
                            {q.ipq}
                          </td>
                          <td dir="ltr" className="px-2 py-2.5 text-center font-mono font-bold text-emerald-700 tabular-nums">
                            {q.dhq}
                          </td>
                          <td
                            dir="ltr"
                            className={`px-2 py-2.5 text-center font-mono font-bold tabular-nums ${
                              q.ruq > 0 ? "text-rose-700" : "text-slate-400"
                            }`}
                          >
                            {q.ruq}
                          </td>
                          {canManage && (
                            <td className="px-3 py-2.5 text-end">
                              <div className="flex flex-wrap items-center justify-end gap-1.5">
                                {q.ruq > 0 && request.status !== "CANCELLED" && (
                                  <button
                                    type="button"
                                    onClick={() => onNominateCandidate(request, li)}
                                    className="inline-flex items-center gap-1 rounded-md bg-[#167D83] hover:bg-[#12686D] text-white px-2 py-1 text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap"
                                  >
                                    <UserPlus className="w-3.5 h-3.5" />
                                    <span>
                                      {lineMatches > 0
                                        ? t(`ترشيح مرشح معتمد (${lineMatches})`, `Nominate (${lineMatches})`)
                                        : t("ترشيح مرشح معتمد", "Nominate Approved")}
                                    </span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => onEditRequest(request)}
                                  title={t("تعديل البند والطلب", "Edit Line Item")}
                                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white hover:border-[#167D83]/50 hover:text-[#167D83] text-[#17243A] px-2 py-1 text-[11px] font-semibold cursor-pointer whitespace-nowrap"
                                >
                                  <Pencil className="w-3 h-3" />
                                  <span>{t("تعديل", "Edit")}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onAdjustQuantity(request, li)}
                                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#17243A] hover:text-[#167D83] hover:underline cursor-pointer whitespace-nowrap px-1"
                                >
                                  <SlidersHorizontal className="w-3.5 h-3.5" />
                                  <span>{t("زيادة / تخفيض", "Adjust")}</span>
                                </button>
                              </div>
                            </td>
                          )}
                        </tr>

                        {/* Live Linked Candidates & External Procedures Sub-Row */}
                        {linkedCandidates.length > 0 && (
                          <tr className="bg-slate-50/50">
                            <td colSpan={canManage ? 9 : 8} className="px-5 py-2.5">
                              <div className="text-[11px] font-bold text-slate-600 mb-1.5 flex items-center gap-1.5">
                                <PlaneTakeoff className="w-3.5 h-3.5 text-[#167D83]" />
                                <span>
                                  {t(
                                    `المرشحون المرتبطون وحالة الإجراءات الخارجية (${linkedCandidates.length}):`,
                                    `Assigned Candidates & Live External Procedures (${linkedCandidates.length}):`
                                  )}
                                </span>
                              </div>
                              <div className="divide-y divide-slate-200/70 border border-slate-200/80 rounded-lg bg-white">
                                {linkedCandidates.map((lc) => (
                                  <div
                                    key={lc.candidateId}
                                    className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]"
                                  >
                                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                                      <EntityJumpLink
                                        entityType="candidate"
                                        entityId={lc.candidateId}
                                        label={lc.candidateCode}
                                        className="font-mono font-bold text-[#17243A] tabular-nums"
                                      />
                                      <span className="font-bold text-[#17243A]">{lc.candidateName}</span>
                                      <span className="text-slate-300">·</span>
                                      <StatusText status={lc.candidateStatus} />
                                      {lc.procedureStage ? (
                                        <>
                                          <span className="text-slate-300">·</span>
                                          <span className="font-semibold text-[#167D83]">
                                            {t("الإجراء الخارجي:", "Procedure:")}{" "}
                                            {localizeStatus(lc.procedureStage, lang)}
                                          </span>
                                        </>
                                      ) : lc.offerStatus ? (
                                        <>
                                          <span className="text-slate-300">·</span>
                                          <span className="text-slate-600">
                                            {t("عرض:", "Offer:")} {localizeStatus(lc.offerStatus, lang)}
                                          </span>
                                        </>
                                      ) : null}
                                      {lc.visaNumber && (
                                        <>
                                          <span className="text-slate-300">·</span>
                                          <span className="text-slate-500">
                                            {t("تأشيرة:", "Visa:")}{" "}
                                            <span dir="ltr" className="inline-block font-mono text-[#17243A] tabular-nums">
                                              {lc.visaNumber}
                                            </span>
                                          </span>
                                        </>
                                      )}
                                    </div>

                                    <div className="flex items-center gap-2.5 shrink-0">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          onQuickViewCandidate
                                            ? onQuickViewCandidate(lc.candidateId, lc.candidateCode)
                                            : onNavigate?.("candidates", {
                                                highlight: lc.candidateCode || lc.candidateId,
                                                labelAr: `المرشح: ${lc.candidateName}`,
                                                labelEn: `Candidate: ${lc.candidateName}`,
                                              })
                                        }
                                        className="inline-flex items-center gap-1 font-semibold text-[#17243A] hover:text-[#167D83] hover:underline cursor-pointer whitespace-nowrap"
                                      >
                                        <span>{t("ملف المرشح", "Inspect Candidate")}</span>
                                        <ExternalLink className="w-3 h-3" />
                                      </button>
                                      {lc.procedureId && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            onNavigate?.("procedures", {
                                              highlight: lc.procedureCode || lc.procedureId || undefined,
                                              labelAr: `الإجراء الخارجي: ${lc.procedureCode || lc.candidateName}`,
                                              labelEn: `Procedure: ${lc.procedureCode || lc.candidateName}`,
                                            })
                                          }
                                          className="inline-flex items-center gap-1 font-semibold text-[#167D83] hover:underline cursor-pointer whitespace-nowrap"
                                        >
                                          <span>{t("متابعة الإجراء", "Open Procedure")}</span>
                                          <ExternalLink className="w-3 h-3" />
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile / Narrow-Screen Stacked Responsive Item Cards */}
            <div className="md:hidden divide-y divide-slate-200">
              {request.lineItems.map((li) => {
                const q = li.quantities;
                const lineMatches = request.lineItemMatchCounts?.[li.id] || 0;
                const linkedCandidates = request.linkedCandidatesByLineItem?.[li.id] || [];
                return (
                  <div key={li.id} className="p-3 space-y-2.5 bg-white">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-xs font-bold text-[#17243A]">
                          {localizeProfession(li.profession, lang)} — {localizeNationality(li.nationality, lang)}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {li.religion || t("أي ديانة", "Any religion")}
                          {li.gender && li.gender !== "ANY"
                            ? ` · ${li.gender === "FEMALE" ? t("أنثى", "Female") : t("ذكر", "Male")}`
                            : ""}
                          {li.minAge || li.maxAge
                            ? ` · ${t("العمر:", "Age:")} ${li.minAge ?? "—"}-${li.maxAge ?? "—"}`
                            : ""}
                          {!hideFinancialAmounts && li.maxSalarySar
                            ? ` · ${li.maxSalarySar} ${t("ر.س", "SAR")}`
                            : ""}
                          {li.requireGccExperience ? ` · ${t("خبرة خليجية", "GCC Exp")}` : ""}
                        </div>
                        {li.notes && <div className="text-[11px] text-slate-600 mt-0.5">{li.notes}</div>}
                      </div>
                    </div>

                    <div className="grid grid-cols-4 gap-1.5 text-center text-[10px]">
                      <div className="rounded bg-slate-50 p-1.5">
                        <div className="text-slate-500">{qLabel("orq")}</div>
                        <div className="font-mono font-bold text-[#17243A] tabular-nums">{q.orq}</div>
                      </div>
                      <div className="rounded bg-slate-50 p-1.5">
                        <div className="text-slate-500">{qLabel("erq")}</div>
                        <div className="font-mono font-bold text-[#17243A] tabular-nums">{q.erq}</div>
                      </div>
                      <div className="rounded bg-teal-50 p-1.5">
                        <div className="text-[#167D83]">{qLabel("aaq")}</div>
                        <div className="font-mono font-bold text-[#167D83] tabular-nums">{q.aaq}</div>
                      </div>
                      <div className={`rounded p-1.5 ${q.ruq > 0 ? "bg-rose-50" : "bg-slate-50"}`}>
                        <div className="text-slate-500">{qLabel("ruq")}</div>
                        <div className={`font-mono font-bold tabular-nums ${q.ruq > 0 ? "text-rose-700" : "text-slate-400"}`}>
                          {q.ruq}
                        </div>
                      </div>
                    </div>

                    {canManage && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        {q.ruq > 0 && request.status !== "CANCELLED" && (
                          <button
                            type="button"
                            onClick={() => onNominateCandidate(request, li)}
                            className="inline-flex items-center gap-1 rounded-md bg-[#167D83] text-white px-2.5 py-1 text-[11px] font-semibold"
                          >
                            <UserPlus className="w-3.5 h-3.5" />
                            <span>
                              {lineMatches > 0
                                ? t(`ترشيح (${lineMatches})`, `Nominate (${lineMatches})`)
                                : t("ترشيح مرشح معتمد", "Nominate")}
                            </span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onEditRequest(request)}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#17243A]"
                        >
                          <Pencil className="w-3 h-3" />
                          <span>{t("تعديل", "Edit")}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onAdjustQuantity(request, li)}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#17243A]"
                        >
                          <SlidersHorizontal className="w-3 h-3" />
                          <span>{t("زيادة / تخفيض", "Adjust")}</span>
                        </button>
                      </div>
                    )}

                    {linkedCandidates.length > 0 && (
                      <div className="space-y-1.5 pt-1 border-t border-slate-100">
                        {linkedCandidates.map((lc) => (
                          <div
                            key={lc.candidateId}
                            className="flex flex-wrap items-center justify-between gap-1.5 text-[11px] bg-slate-50 rounded-lg px-2.5 py-1.5"
                          >
                            <div className="min-w-0">
                              <span dir="ltr" className="font-mono font-bold text-[#17243A] me-1.5">
                                {lc.candidateCode}
                              </span>
                              <span className="font-bold text-[#17243A]">{lc.candidateName}</span>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                onQuickViewCandidate
                                  ? onQuickViewCandidate(lc.candidateId, lc.candidateCode)
                                  : onNavigate?.("candidates", { highlight: lc.candidateCode || lc.candidateId })
                              }
                              className="inline-flex items-center gap-1 font-semibold text-[#167D83]"
                            >
                              <span>{t("ملف المرشح", "Profile")}</span>
                              <ExternalLink className="w-3 h-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* 14-Column Recruitment Stages Table (Preserved when imported from Stages Sheet) */}
            {stageRows.length > 0 && stagesExpanded && (
              <div className="border-t border-slate-200 bg-slate-50/40">
                <div className="px-5 py-2.5 text-xs font-bold text-[#17243A] border-b border-slate-200/80 flex items-center justify-between">
                  <span>{t("جدول مراحل الاستقدام والمرشحات والتأشيرات", "Recruitment Stages, Candidates & Visas")}</span>
                  <span className="text-[11px] font-normal text-slate-500">
                    {t("مرتبط تلقائياً بأقسام المرشحين والإجراءات الخارجية", "Synced with Candidates & External Procedures")}
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-[11px]">
                    <thead className="bg-slate-100/70 text-slate-600 border-b border-slate-200">
                      <tr>
                        <th className="text-start px-3 py-2">{t("اسم المرشحة", "Candidate")}</th>
                        <th className="text-start px-2.5 py-2">{t("رقم المرشحة", "Cand. No")}</th>
                        <th className="text-start px-2.5 py-2">{t("التخصص", "Specialization")}</th>
                        <th className="text-start px-2.5 py-2">{t("الجنسية", "Nationality")}</th>
                        <th className="text-start px-2.5 py-2">{t("الإجراء", "Procedure")}</th>
                        <th className="text-start px-2.5 py-2">{t("التاريخ", "Date")}</th>
                        <th className="text-start px-2.5 py-2">{t("نوع التأشيرة", "Visa Type")}</th>
                        <th className="text-start px-2.5 py-2">{t("رقم التأشيرة", "Visa No")}</th>
                        <th className="text-start px-2.5 py-2">{t("الوصول / الحالة", "Deployment / Status")}</th>
                        <th className="text-start px-3 py-2">{t("ملاحظات", "Notes")}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/70 bg-white">
                      {stageRows.map((sr) => (
                        <tr key={sr.id} className={sr.isBackout ? "bg-rose-50/40" : "hover:bg-slate-50/60"}>
                          <td className="px-3 py-2 font-semibold text-[#17243A]">
                            {sr.candidateName ? (
                              sr.candidateName
                            ) : (
                              <span className="text-amber-700 font-normal">
                                {t("مقعد شاغر (بانتظار مرشحة)", "Vacant Slot")}
                              </span>
                            )}
                          </td>
                          <td dir="ltr" className="px-2.5 py-2 font-mono text-slate-600 tabular-nums">
                            {sr.candidateNumber || "—"}
                          </td>
                          <td className="px-2.5 py-2 text-slate-700">
                            {localizeProfession(sr.specialization, lang) || "—"}
                          </td>
                          <td className="px-2.5 py-2 text-slate-700">
                            {localizeNationality(sr.nationality, lang) || "—"}
                          </td>
                          <td className="px-2.5 py-2 font-semibold text-[#167D83]">
                            {localizeProcedureRaw(sr.procedures, lang) || "—"}
                          </td>
                          <td dir="ltr" className="px-2.5 py-2 font-mono text-slate-600 tabular-nums">
                            {sr.procedureDate || "—"}
                          </td>
                          <td className="px-2.5 py-2 text-slate-600">
                            {localizeProfession(sr.visaType, lang) || "—"}
                          </td>
                          <td dir="ltr" className="px-2.5 py-2 font-mono text-slate-700 tabular-nums">
                            {sr.visaNo || "—"}
                          </td>
                          <td className="px-2.5 py-2 text-slate-600">
                            {sr.isBackout
                              ? t("انسحاب (مقعد مفتوح للاستبدال)", "Backout (Open)")
                              : [sr.deployment, sr.stageStatus].filter(Boolean).join(" · ") || "—"}
                          </td>
                          <td className={`px-3 py-2 ${sr.isBackout ? "text-rose-700 font-semibold" : "text-slate-600"}`}>
                            {sr.notes || "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Protected Request Documents Footer Strip */}
            <div className="px-5 py-3 bg-slate-50/60 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5 text-xs">
                <button
                  type="button"
                  onClick={() => onOpenAttachments(request)}
                  className="inline-flex items-center gap-1.5 font-semibold text-[#17243A] hover:text-[#167D83] cursor-pointer whitespace-nowrap"
                >
                  <Paperclip className="w-3.5 h-3.5 text-[#167D83]" />
                  <span>{t(`مستندات الطلب (${documents.length})`, `Request Documents (${documents.length})`)}</span>
                </button>
                {documents.slice(0, 3).map((doc) => {
                  const isExcel = /\.(xlsx|xls|csv)$/i.test(doc.fileName);
                  return (
                    <button
                      key={doc.id}
                      type="button"
                      onClick={() => onDownloadDoc(doc)}
                      className="inline-flex items-center gap-1.5 text-xs text-[#17243A] hover:text-[#167D83] border border-slate-200 bg-white rounded-md px-2.5 py-1 transition-colors cursor-pointer"
                    >
                      {isExcel ? (
                        <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                      ) : (
                        <FileText className="w-3.5 h-3.5 text-rose-700 shrink-0" />
                      )}
                      <span className="max-w-[160px] truncate font-medium">{doc.fileName}</span>
                      <span dir="ltr" className="text-[10px] font-mono text-slate-400 tabular-nums">
                        {formatBytes(doc.sizeBytes)}
                      </span>
                    </button>
                  );
                })}
                {documents.length > 3 && (
                  <button
                    type="button"
                    onClick={() => onOpenAttachments(request)}
                    className="text-xs font-semibold text-[#167D83] hover:underline cursor-pointer"
                  >
                    +{documents.length - 3} {t("المزيد", "more")}
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => onPrintRequest(request)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#17243A] hover:text-[#167D83] cursor-pointer whitespace-nowrap"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>{t("طباعة الطلب", "Print Request")}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenAttachments(request)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#167D83] hover:underline cursor-pointer whitespace-nowrap"
                >
                  <Paperclip className="w-3.5 h-3.5" />
                  <span>{t("إدارة المستندات", "Manage Documents")}</span>
                </button>
                {canManage && onAddProfession && (
                  <button
                    type="button"
                    onClick={() => onAddProfession(request)}
                    className="inline-flex items-center gap-1 text-xs font-bold text-white bg-[#167D83] hover:bg-[#12666b] px-2.5 py-1 rounded-lg cursor-pointer whitespace-nowrap"
                  >
                    <span>+ {t("إضافة مهنة / مرشح جديد", "Add Profession / Candidate")}</span>
                  </button>
                )}
                {canViewSectionLogs && (
                  <button
                    type="button"
                    onClick={() => setShowRequestLog((prev) => !prev)}
                    className="inline-flex items-center gap-1 text-xs font-bold text-[#167D83] hover:underline cursor-pointer whitespace-nowrap"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>{t("سجل حركة الطلب", "Request Activity Log")}</span>
                  </button>
                )}
              </div>
            </div>
            {canViewSectionLogs && showRequestLog && (
              <div className="px-5 py-3 border-t border-slate-200 bg-slate-50/50">
                <EntityActivityLogPanel
                  entityType="client"
                  entityId={request.customerId}
                  entityName={`${request.customerName} (${request.code})`}
                  taskRefId={request.id}
                  entityCode={request.code}
                  mode="section"
                  defaultModule="requests"
                />
              </div>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}
