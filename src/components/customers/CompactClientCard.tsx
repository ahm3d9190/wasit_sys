import React, { useState } from "react";
import {
  Briefcase,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eye,
  MessageCircle,
  Pencil,
  Phone,
  Pin,
  Plus,
  Printer,
  Sparkles,
  Trash2,
  User,
  Users,
  Video,
} from "lucide-react";
import { localizeStatus, useI18n } from "../../i18n.tsx";
import { openWhatsAppStationChat } from "../../lib/navFocus.ts";
import { formatShortLatinDateTime } from "../../shared/candidateIntakeCatalog.ts";
import { formatSar } from "../ui.tsx";
import {
  buildSafeWhatsAppUrl,
  buildWhatsAppCandidateProposalMessage,
  getOperationalStatusBadgeMeta,
  type ClientOfficeBranding,
  type CustomersRbacFlags,
  type EnrichedCustomer,
  type SuggestedApprovedCandidate,
} from "../../lib/customersSmartFilter.ts";
import type { Client360TabKey } from "./Client360Modal.tsx";

export function CompactClientCard({
  customer,
  isHighlighted,
  rbac,
  office,
  canManage,
  canCreateRequest,
  nominatingKey,
  onOpen360,
  onEdit,
  onDelete,
  onPrint,
  onOpenQuickRequest,
  onSelectFamilyMember,
  onDirectWhatsAppWarn,
  onNominateWhatsApp,
  onOpenWhatsAppChat,
  open: controlledOpen,
  pinned: controlledPinned,
  onToggleExpand,
  onTogglePin,
}: {
  customer: EnrichedCustomer;
  isHighlighted: boolean;
  rbac: CustomersRbacFlags;
  office: ClientOfficeBranding | null;
  canManage: boolean;
  canCreateRequest: boolean;
  nominatingKey: string | null;
  onOpen360: (customer: EnrichedCustomer, tab?: Client360TabKey) => void;
  onEdit: (customer: EnrichedCustomer) => void;
  onDelete: (customer: EnrichedCustomer) => void;
  onPrint: (customer: EnrichedCustomer) => void;
  onOpenQuickRequest: (customer: EnrichedCustomer) => void;
  onSelectFamilyMember: (memberId: string) => void;
  onDirectWhatsAppWarn: (customer: EnrichedCustomer) => void;
  onNominateWhatsApp: (customer: EnrichedCustomer, cand: SuggestedApprovedCandidate) => void;
  onOpenWhatsAppChat?: (customer: EnrichedCustomer) => void;
  open?: boolean;
  pinned?: boolean;
  onToggleExpand?: () => void;
  onTogglePin?: () => void;
}) {
  const { lang, t } = useI18n();
  const [localOpen, setLocalOpen] = useState(false);
  const [localPinned, setLocalPinned] = useState(false);

  const open = controlledOpen !== undefined ? controlledOpen : localOpen;
  const pinned = controlledPinned !== undefined ? controlledPinned : localPinned;
  const isExpanded = open || pinned || isHighlighted;
  const statusMeta = getOperationalStatusBadgeMeta(customer.primaryStatus, lang);
  const financeHidden = rbac.hideFinancialAmounts || Boolean(customer.financialsMasked);
  const phoneHidden = rbac.hideClientPhones || Boolean(customer.phoneMasked);

  const directWaUrl = buildSafeWhatsAppUrl({
    whatsappPhoneDigits: customer.whatsappPhoneDigits,
    hideClientPhones: phoneHidden,
  });

  const pipelineEntries = customer.pipelineEntries || [];
  const suggestedCandidates = customer.suggestedCandidates || [];
  const linkedFamily = customer.linkedFamilyMembers || [];
  const topPipeline = pipelineEntries[0] || null;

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

  return (
    <div
      data-highlight-target={isHighlighted ? "true" : undefined}
      className={`rounded-xl border transition-all duration-200 bg-white overflow-hidden min-w-0 ${
        isHighlighted
          ? "border-[#167D83] bg-[#F0F8F8]/50 ring-1 ring-[#167D83]/40 shadow-sm"
          : isExpanded
            ? "border-[#167D83]/50 shadow-md"
            : "border-slate-200/90 hover:border-[#167D83]/45 shadow-2xs"
      }`}
    >
      {/* Compact Slim Default Row (Click to Open/Close, Double-Click to Pin) */}
      <div
        role="button"
        tabIndex={0}
        onClick={handleToggleOpen}
        onDoubleClick={handleTogglePin}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            handleToggleOpen();
          }
        }}
        aria-expanded={isExpanded}
        className="px-3.5 py-2.5 sm:px-4 sm:py-3 flex flex-col md:flex-row md:items-center justify-between gap-2.5 cursor-pointer select-none"
      >
        {/* Left/Start Identity + Status Badges */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 min-w-0 flex-1">
          <div className="flex items-center gap-2 min-w-0">
            <div
              className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                customer.customerType === "COMPANY"
                  ? "bg-[#167D83]/12 text-[#167D83]"
                  : "bg-[#17243A]/8 text-[#17243A]"
              }`}
            >
              {customer.customerType === "COMPANY" ? (
                <Building2 className="w-4 h-4" />
              ) : (
                <User className="w-4 h-4" />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-sm font-bold text-[#17243A] truncate max-w-[220px] sm:max-w-[300px]">
                  {customer.companyName || customer.fullName}
                </span>
                <span className="text-[11px] font-mono text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded" dir="ltr">
                  {customer.code}
                </span>
              </div>
              <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-1.5 mt-0.5">
                <span>
                  {customer.customerType === "COMPANY"
                    ? `${t("شركة", "Company")} (${customer.fullName})`
                    : t("فرد", "Individual")}
                </span>
                <span>·</span>
                <span>{customer.city}</span>
                {customer.requestsCount > 0 && (
                  <>
                    <span>·</span>
                    <span className="tabular-nums font-semibold text-[#17243A]">
                      {customer.requestsCount} {t("طلبات", "req")}
                    </span>
                  </>
                )}
                {customer.createdAt && (
                  <>
                    <span>·</span>
                    <span className="font-mono text-[10.5px] text-slate-400 tabular-nums" dir="ltr" title={t("تاريخ الإضافة", "Added Date")}>
                      {t("أضيف:", "Added:")} {formatShortLatinDateTime(customer.createdAt, true)}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Pipeline / Nomination Status Badge */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-bold ${statusMeta.cls}`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${statusMeta.dotCls}`} />
              <span>{statusMeta.label}</span>
            </span>

            {/* Nominated Candidate Brief OR Ready Approved Suggestions Indicator */}
            {topPipeline ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpen360(customer, "requests");
                }}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-[11px] text-[#17243A] hover:border-[#167D83] transition-colors cursor-pointer"
                title={t("عرض تفاصيل الترشيح والمعاملة", "View nomination & pipeline details")}
              >
                <span className="font-semibold truncate max-w-[130px]">{topPipeline.candidateName}</span>
                <span className="font-mono text-slate-500 text-[10px]" dir="ltr">
                  {topPipeline.candidateCode}
                </span>
              </button>
            ) : suggestedCandidates.length > 0 ? (
              <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#F0F8F8] border border-[#167D83]/30 text-[#167D83] text-[11px] font-bold tabular-nums">
                <Sparkles className="w-3 h-3 text-[#D69A36]" />
                <span>
                  {t(
                    `${suggestedCandidates.length} مرشحة معتمدة مطابقة`,
                    `${suggestedCandidates.length} matched`
                  )}
                </span>
              </span>
            ) : null}

            {/* Shared Family Phone Badge */}
            {customer.isSharedFamilyPhone && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpen360(customer, "profile");
                }}
                title={t("عرض أفراد العائلة المشتركين بنفس رقم الجوال", "View linked family accounts")}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#FFFBEB] border border-[#D69A36]/45 text-[#9A6312] text-[11px] font-bold hover:bg-[#FEF3C7] transition-colors cursor-pointer"
              >
                <Users className="w-3 h-3" />
                <span>{t("حساب عائلي مشترك", "Shared Family")}</span>
              </button>
            )}
          </div>
        </div>

        {/* Right/End Compact Quick-Action Icons */}
        <div
          className="flex items-center justify-end gap-1 shrink-0 pt-1 md:pt-0 border-t md:border-t-0 border-slate-100"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Step 4: Quick Direct WhatsApp Icon */}
          {directWaUrl ? (
            <button
              type="button"
              onClick={() => {
                if (!customer.consentNotifications) onDirectWhatsAppWarn(customer);
                if (onOpenWhatsAppChat) {
                  onOpenWhatsAppChat(customer);
                } else {
                  window.open(directWaUrl, "_blank", "noopener,noreferrer");
                }
              }}
              data-tooltip={
                customer.consentNotifications
                  ? t("واتساب سريع مع العميل", "Quick WhatsApp Chat")
                  : t("واتساب سريع (تنبيه: العميل لم يفعّل موافقة واتساب)", "Quick WhatsApp (Warning: no consent)")
              }
              aria-label={t("واتساب سريع", "Quick WhatsApp")}
              className={`w-8 h-8 rounded-lg inline-flex items-center justify-center border transition-colors cursor-pointer ${
                customer.consentNotifications
                  ? "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-600 hover:text-white"
                  : "border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-500 hover:text-white"
              }`}
            >
              <MessageCircle className="w-4 h-4" />
            </button>
          ) : (
            <span
              title={t("الدخول للواتساب محجوب وفق صلاحيات إخفاء أرقام العملاء", "WhatsApp restricted by RBAC phone masking")}
              className="w-8 h-8 rounded-lg inline-flex items-center justify-center border border-slate-200 bg-slate-50 text-slate-300 cursor-not-allowed"
            >
              <MessageCircle className="w-4 h-4" />
            </span>
          )}

          {/* Step 3: Quick Print Icon */}
          <button
            type="button"
            onClick={() => onPrint(customer)}
            title={t("طباعة بيانات العميل والملخص الرسمي", "Print Client Profile Sheet")}
            aria-label={t("طباعة بيانات العميل", "Print client profile")}
            className="w-8 h-8 rounded-lg inline-flex items-center justify-center border border-slate-200 bg-white text-[#17243A] hover:border-[#167D83] hover:text-[#167D83] transition-colors cursor-pointer"
          >
            <Printer className="w-4 h-4" />
          </button>

          {/* Quick + Request Icon */}
          {canCreateRequest && (
            <button
              type="button"
              onClick={() => onOpenQuickRequest(customer)}
              title={t("إنشاء طلب استقدام سريع للعميل", "Quick Recruitment Request")}
              aria-label={t("طلب استقدام جديد", "New recruitment request")}
              className="w-8 h-8 rounded-lg inline-flex items-center justify-center border border-[#167D83]/35 bg-[#F0F8F8] text-[#167D83] hover:bg-[#167D83] hover:text-white transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
            </button>
          )}

          {/* Direct Edit Icon */}
          {canManage && (
            <button
              type="button"
              onClick={() => onEdit(customer)}
              title={t("تعديل بيانات العميل", "Edit Client")}
              aria-label={t("تعديل بيانات العميل", "Edit client")}
              className="w-8 h-8 rounded-lg inline-flex items-center justify-center border border-slate-200 bg-white text-[#B47A18] hover:border-[#D69A36] hover:bg-[#FFFDF5] transition-colors cursor-pointer"
            >
              <Pencil className="w-3.5 h-3.5" />
            </button>
          )}

          {/* Open 360 View Icon */}
          <button
            type="button"
            onClick={() => onOpen360(customer, "profile")}
            title={t("عرض الملف الشامل 360° والتفاعلات", "Open Client 360° & Interactions")}
            aria-label={t("عرض ملف 360", "Open 360 profile")}
            className="w-8 h-8 rounded-xl inline-flex items-center justify-center border border-teal-200/80 bg-teal-50/80 text-teal-800 hover:bg-teal-700 hover:text-white transition-all duration-150 cursor-pointer"
          >
            <Eye className="w-4 h-4" />
          </button>

          {/* Delete Icon (strictly guarded by canManage) */}
          {canManage && (
            <button
              type="button"
              onClick={() => onDelete(customer)}
              title={t("نقل إلى سلة المهملات", "Move to Recycle Bin")}
              aria-label={t("حذف العميل", "Delete client")}
              className="w-8 h-8 rounded-lg inline-flex items-center justify-center border border-rose-200/80 bg-rose-50/60 text-rose-700 hover:bg-rose-600 hover:text-white transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}

          {/* Pin / Expand Toggle */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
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
            className={`w-8 h-8 rounded-lg inline-flex items-center justify-center border transition-colors cursor-pointer shrink-0 ${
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

      {/* Smooth Expandable Details Container (CSS Grid Row Transition) */}
      <div
        className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out ${
          isExpanded ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
        }`}
      >
        <div className="overflow-hidden">
          <div className="px-3.5 pb-3.5 pt-2.5 sm:px-4 sm:pb-4 border-t border-slate-100 bg-slate-50/40 space-y-3.5">
            {/* Detailed 4-Column Metadata Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
              {/* Legal Identifier */}
              <div className="p-2.5 rounded-lg bg-white border border-slate-200/80 min-w-0">
                <div className="text-[11px] text-slate-500">
                  {customer.customerType === "COMPANY"
                    ? t("السجل التجاري والمفوّض", "CR & Signatory")
                    : t("رقم الهوية / الإقامة", "National ID / Iqama")}
                </div>
                <div className="font-mono font-bold text-[#17243A] mt-0.5 tabular-nums truncate" dir="ltr">
                  {customer.customerType === "COMPANY"
                    ? customer.crNumber || "—"
                    : customer.nationalIdOrIqama || "—"}
                </div>
                {customer.customerType === "COMPANY" && (
                  <div className="text-[11px] text-slate-500 truncate mt-0.5">
                    {customer.fullName}
                  </div>
                )}
              </div>

              {/* Phone & Shared Family */}
              <div className="p-2.5 rounded-lg bg-white border border-slate-200/80 min-w-0">
                <div className="text-[11px] text-slate-500 flex items-center justify-between gap-1">
                  <span className="inline-flex items-center gap-1">
                    <Phone className="w-3 h-3 text-[#167D83]" />
                    {t("الجوال والمدينة", "Phone & City")}
                  </span>
                  <span
                    className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                      customer.consentNotifications
                        ? "bg-emerald-50 text-emerald-700"
                        : "bg-amber-50 text-amber-800"
                    }`}
                  >
                    {customer.consentNotifications
                      ? t("موافق واتساب", "WA OK")
                      : t("بدون موافقة WA", "No WA")}
                  </span>
                </div>
                <div className="font-mono font-bold text-[#17243A] mt-0.5 tabular-nums" dir="ltr">
                  {customer.phone}
                </div>
                {linkedFamily.length > 0 && (
                  <div className="flex flex-wrap gap-1 mt-1.5">
                    {linkedFamily.slice(0, 3).map((fm) => (
                      <button
                        key={fm.id}
                        type="button"
                        onClick={() => onSelectFamilyMember(fm.id)}
                        className="px-1.5 py-0.5 rounded bg-[#FFFBEB] border border-[#D69A36]/40 text-[10px] font-semibold text-[#9A6312] hover:bg-[#FEF3C7] cursor-pointer"
                      >
                        {fm.fullName}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Requests & Offers */}
              <div className="p-2.5 rounded-lg bg-white border border-slate-200/80 min-w-0">
                <div className="text-[11px] text-slate-500 flex items-center gap-1">
                  <Briefcase className="w-3 h-3 text-[#167D83]" />
                  <span>{t("الطلبات والعروض", "Requests & Offers")}</span>
                </div>
                <div className="font-mono font-bold text-[#17243A] mt-0.5 tabular-nums">
                  {customer.requestsCount} {t("طلبات", "req")} · {customer.offersCount} {t("عروض", "off")}
                </div>
                {(customer.activeRequestedProfessions?.length || 0) > 0 && (
                  <div className="text-[11px] text-slate-500 truncate mt-0.5">
                    {customer.activeRequestedProfessions!.join("، ")}
                    {(customer.activeRequestedNationalities?.length || 0) > 0
                      ? ` (${customer.activeRequestedNationalities!.join("، ")})`
                      : ""}
                  </div>
                )}
              </div>

              {/* Financials */}
              <div className="p-2.5 rounded-lg bg-white border border-slate-200/80 min-w-0">
                <div className="text-[11px] text-slate-500">{t("الملخص المالي (ر.س)", "Financials (SAR)")}</div>
                {financeHidden ? (
                  <div className="font-mono font-bold text-slate-400 mt-0.5">••••••</div>
                ) : (
                  <>
                    <div className="font-mono font-bold text-emerald-700 mt-0.5 tabular-nums" dir="ltr">
                      {formatSar(customer.totalPaidSar, lang)}
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono tabular-nums flex flex-wrap items-center gap-1.5 mt-0.5" dir="ltr">
                      <span>{t("مفوتر:", "Inv:")} {formatSar(customer.totalInvoicedSar, lang)}</span>
                      {((customer as unknown as { totalBillableExpensesSar?: number }).totalBillableExpensesSar || 0) > 0 && (
                        <span className="text-amber-700 font-semibold">
                          · {t("محمّل:", "Chg:")}{" "}
                          {formatSar((customer as unknown as { totalBillableExpensesSar?: number }).totalBillableExpensesSar || 0, lang)}
                        </span>
                      )}
                      {(customer.outstandingBalanceSar || 0) > 0 && (
                        <span className="text-rose-700 font-semibold">
                          · {t("متبقي:", "Due:")} {formatSar(customer.outstandingBalanceSar || 0, lang)}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpen360(customer, "finance");
                      }}
                      className="mt-1 inline-flex items-center gap-1 text-[10px] font-bold text-[#167D83] hover:underline cursor-pointer"
                    >
                      {t("الملف المحاسبي", "Accounting File")}
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Active Nominations / Pipeline Entries */}
            {pipelineEntries.length > 0 && (
              <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-[#17243A]">
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#167D83]" />
                    <span>{t("الترشيحات والمعاملات الجارية", "Active Nominations & Pipeline")}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpen360(customer, "requests")}
                    className="text-[11px] font-bold text-[#167D83] hover:underline cursor-pointer"
                  >
                    {t("عرض التفاصيل الكاملة", "View Full Details")}
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {pipelineEntries.slice(0, 4).map((item) => (
                    <div
                      key={`${item.type}-${item.id}`}
                      className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-slate-50 border border-slate-200/80 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-[#17243A] truncate">
                          {item.candidateName}{" "}
                          <span className="font-mono text-[11px] text-slate-500" dir="ltr">
                            ({item.candidateCode})
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">
                          {item.candidateProfession} · {item.candidateNationality} ·{" "}
                          <span className="font-mono" dir="ltr">{item.requestCode}</span>
                        </div>
                      </div>
                      <span className="px-2 py-0.5 rounded-md bg-white border border-[#167D83]/30 text-[#167D83] text-[10px] font-bold shrink-0">
                        {localizeStatus(item.stage || item.status, lang)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Suggested Approved Candidates Panel (Strict Approved & Available Gate) */}
            {suggestedCandidates.length > 0 && (
              <div className="rounded-xl border border-[#167D83]/35 bg-[#F0F8F8]/70 p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-[#17243A]">
                    <Sparkles className="w-3.5 h-3.5 text-[#D69A36]" />
                    <span>
                      {t(
                        `اقتراحات المرشحات المعتمدات المطابقات (${suggestedCandidates.length})`,
                        `Suggested Approved Matching Candidates (${suggestedCandidates.length})`
                      )}
                    </span>
                  </div>
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-white border border-[#167D83]/25 text-[#167D83]">
                    {t("مرشحات معتمدات ومتاحات فقط", "Approved & Available Only")}
                  </span>
                </div>

                <div className="space-y-2">
                  {suggestedCandidates.slice(0, 3).map((cand) => {
                    const msg = buildWhatsAppCandidateProposalMessage({
                      customer,
                      candidate: cand,
                      officeNameAr: office?.nameAr,
                      officeNameEn: office?.nameEn,
                      hideFinancialAmounts: financeHidden,
                      lang,
                    });
                    const waHref = buildSafeWhatsAppUrl({
                      whatsappPhoneDigits: customer.whatsappPhoneDigits,
                      hideClientPhones: phoneHidden,
                      message: msg,
                    });
                    const isSending = nominatingKey === `${customer.id}:${cand.candidateId}`;

                    return (
                      <div
                        key={`${cand.lineItemId}-${cand.candidateId}`}
                        className="rounded-lg border border-slate-200 bg-white p-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-xs font-bold text-[#17243A]">{cand.fullName}</span>
                            <span className="text-[11px] font-mono text-slate-500" dir="ltr">
                              {cand.candidateCode}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-bold tabular-nums">
                              {t(`تطابق ${cand.matchScore}%`, `${cand.matchScore}% Match`)}
                            </span>
                            <span className="text-[10px] font-mono text-slate-500" dir="ltr">
                              {cand.requestCode}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-600">
                            <span>{cand.profession} · {cand.nationality}</span>
                            <span>· {cand.age} {t("سنة", "yrs")}</span>
                            <span>
                              · {cand.experienceYears} {t("سنوات خبرة", "yrs")}
                              {cand.gccExperience ? t(" (خليجية)", " (GCC)") : ""}
                            </span>
                            {cand.hasVideo && (
                              <span className="inline-flex items-center gap-0.5 text-[#167D83] font-semibold">
                                <Video className="w-3 h-3" />
                                {t("فيديو", "Video")}
                              </span>
                            )}
                            {!financeHidden && cand.expectedSalarySar && (
                              <span className="font-mono tabular-nums text-[#17243A]" dir="ltr">
                                {formatSar(cand.expectedSalarySar, lang)}
                              </span>
                            )}
                          </div>
                          {cand.matchReasonsAr.length > 0 && (
                            <div className="text-[11px] text-[#167D83] font-medium truncate">
                              {(lang === "ar" ? cand.matchReasonsAr : cand.matchReasonsEn)
                                .slice(0, 2)
                                .join(" · ")}
                            </div>
                          )}
                        </div>

                        <div className="shrink-0">
                          {waHref ? (
                            <button
                              type="button"
                              onClick={() => {
                                onNominateWhatsApp(customer, cand);
                                openWhatsAppStationChat({
                                  phone: customer.whatsappPhoneDigits || customer.phone,
                                  name: customer.companyName || customer.fullName,
                                  entityType: "client",
                                  entityId: customer.id,
                                  entityCode: customer.code,
                                  prefillText: msg,
                                });
                              }}
                              className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 transition-colors w-full sm:w-auto cursor-pointer"
                            >
                              <MessageCircle className="w-3.5 h-3.5" />
                              <span>
                                {isSending
                                  ? t("جاري تسجيل الترشيح...", "Recording...")
                                  : t("إرسال الترشيح واتساب", "Send via WhatsApp")}
                              </span>
                            </button>
                          ) : (
                            <span
                              title={t("رقم الجوال محجوب وفق صلاحيات RBAC", "Phone masked by RBAC")}
                              className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 text-slate-400 text-xs font-semibold cursor-not-allowed w-full sm:w-auto"
                            >
                              <MessageCircle className="w-3.5 h-3.5" />
                              <span>{t("واتساب مقيد", "Masked")}</span>
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {suggestedCandidates.length > 3 && (
                  <button
                    type="button"
                    onClick={() => onOpen360(customer, "requests")}
                    className="text-xs font-bold text-[#167D83] hover:underline cursor-pointer"
                  >
                    {t(
                      `عرض جميع الاقتراحات (${suggestedCandidates.length}) في ملف العميل 360°`,
                      `View all ${suggestedCandidates.length} suggestions in Client 360°`
                    )}
                  </button>
                )}
              </div>
            )}

            {/* Expanded Action Buttons Footer */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => onOpen360(customer, "profile")}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 active:bg-teal-900 text-white text-xs font-bold shadow-sm transition-all duration-150 active:scale-[0.98] cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5 text-[#D69A36]" />
                  <span>{t("عرض الملف والتفاعلات (360°)", "Open 360° & Interactions")}</span>
                </button>

                {canCreateRequest && (
                  <button
                    type="button"
                    onClick={() => onOpenQuickRequest(customer)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#167D83] text-white text-xs font-bold hover:bg-[#12676C] transition-colors cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{t("+ طلب استقدام", "+ New Request")}</span>
                  </button>
                )}

                {canManage && (
                  <button
                    type="button"
                    onClick={() => onEdit(customer)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-[#17243A] text-xs font-semibold hover:border-[#D69A36] transition-colors cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5 text-[#D69A36]" />
                    <span>{t("تعديل", "Edit")}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => onPrint(customer)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-[#17243A] text-xs font-semibold hover:border-[#167D83] transition-colors cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5 text-[#167D83]" />
                  <span>{t("طباعة", "Print")}</span>
                </button>
              </div>

              {canManage && (
                <button
                  type="button"
                  onClick={() => onDelete(customer)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700 hover:underline cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{t("حذف", "Delete")}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
