import React, { useMemo, useState } from "react";
import {
  Phone,
  MessageCircle,
  PlaneLanding,
  ShieldAlert,
  Users,
  ArrowUpLeft,
  ArrowUpRight,
  CheckCircle2,
  Stethoscope,
  ReceiptText,
} from "lucide-react";
import { localizeProfession, useI18n, type SectionKey } from "../i18n.tsx";
import { openWhatsAppStationChat, type NavigationFilter } from "../lib/navFocus.ts";
import { StatusText, formatDateTime, formatSar } from "./ui.tsx";

export type QuickContactTemplateKind =
  | "INTERVIEW_REMINDER"
  | "HANDOVER_NOTICE"
  | "MEDICAL_FOLLOWUP"
  | "FINANCIAL_REMINDER"
  | "REQUEST_FOLLOWUP";

export interface TodayTomorrowArrivalItem {
  id: string;
  code: string;
  requestCode: string | null;
  candidateName: string;
  profession: string;
  customerName: string;
  customerPhone: string | null;
  flightNumber: string | null;
  arrivalDate: string;
  dateYmd: string;
  dayBucket: "TODAY" | "TOMORROW";
  stage: string;
  arrivalProofVerified: boolean;
}

export interface TodayTomorrowArrivalsData {
  todayDate: string;
  tomorrowDate: string;
  todayCount: number;
  tomorrowCount: number;
  items: TodayTomorrowArrivalItem[];
}

export interface TeamActivityMember {
  userId: string;
  fullName: string;
  roleLabelAr: string;
  roleLabelEn: string;
  cvsReviewedOrPresented: number;
  interviewsHandled: number;
  requestsAndProcedures: number;
  totalActionsToday: number;
  totalActionsWeek: number;
  lastActiveAt: string | null;
}

export interface TeamActivitySnapshotData {
  canViewFullTeam: boolean;
  summary: {
    activeStaffCount: number;
    totalActionsToday: number;
    totalActionsWeek: number;
    cvsWeek: number;
    interviewsWeek: number;
    requestsProceduresWeek: number;
  };
  members: TeamActivityMember[];
}

export interface FinancialMedicalHoldItem {
  id: string;
  holdType: "FINANCIAL_DUE" | "MEDICAL_HOLD";
  recordCode: string;
  linkedCode: string | null;
  titleAr: string;
  titleEn: string;
  reasonAr: string;
  reasonEn: string;
  amountSar: number | null;
  isOverdue: boolean;
  status: string;
  section: "finance" | "procedures" | "candidates" | "requests";
  targetId: string;
  filterStage?: string;
  customerName: string | null;
  candidateName: string | null;
  customerPhone: string | null;
}

export interface FinancialMedicalHoldsData {
  summary: {
    totalHeldFiles: number;
    financialHoldCount: number;
    medicalHoldCount: number;
    totalUnpaidSar: number | null;
  };
  items: FinancialMedicalHoldItem[];
}

export function normalizePhoneForLinks(rawPhone?: string | null): {
  waDigits: string;
  telHref: string;
  displayPhone: string;
} | null {
  if (!rawPhone) return null;
  const trimmed = rawPhone.trim();
  const digitsOnly = trimmed.replace(/\D/g, "");
  if (digitsOnly.length < 7) return null;

  let waDigits = digitsOnly;
  if (waDigits.startsWith("00")) {
    waDigits = waDigits.slice(2);
  } else if (waDigits.startsWith("05") && waDigits.length === 10) {
    waDigits = `966${waDigits.slice(1)}`;
  } else if (waDigits.startsWith("5") && waDigits.length === 9) {
    waDigits = `966${waDigits}`;
  } else if (waDigits.startsWith("0") && waDigits.length === 10) {
    waDigits = `966${waDigits.slice(1)}`;
  }

  const telHref = `tel:+${waDigits}`;
  const displayPhone = trimmed.startsWith("+") ? trimmed : `+${waDigits}`;
  return { waDigits, telHref, displayPhone };
}

export function buildQuickContactWhatsAppMessage(
  template: QuickContactTemplateKind,
  ctx: {
    officeName?: string;
    customerName?: string | null;
    candidateName?: string | null;
    recordCode?: string | null;
    flightNumber?: string | null;
    scheduledText?: string | null;
  }
): string {
  const office = ctx.officeName || "مكتب وسيط التعاون للاستقدام";
  const clientPart = ctx.customerName ? `الأستاذ/ة ${ctx.customerName}، ` : "";
  const candPart = ctx.candidateName ? ` (${ctx.candidateName})` : "";
  const codePart = ctx.recordCode ? ` رقم ${ctx.recordCode}` : "";

  switch (template) {
    case "INTERVIEW_REMINDER":
      return `السلام عليكم ${clientPart}تحية طيبة من ${office}. نود تذكيركم بموعد مقابلة WhatsApp للمرشح${candPart} (مرجع${codePart})${ctx.scheduledText ? ` بتاريخ ${ctx.scheduledText}` : ""}. نرجو تأكيد جاهزيتكم في الموعد المحدد.`;
    case "HANDOVER_NOTICE":
      return `السلام عليكم ${clientPart}تحية طيبة من ${office}. نفيدكم بوصول/موعد وصول العامل${candPart}${ctx.flightNumber ? ` على الرحلة ${ctx.flightNumber}` : ""} (ملف${codePart})، نرجو التنسيق معنا لإتمام الاستلام وتوقيع محضر التسليم الرسمي.`;
    case "MEDICAL_FOLLOWUP":
      return `السلام عليكم ${clientPart}تحية طيبة من ${office}. نود إبلاغكم بتحديث حالة الفحص الطبي للملف${codePart}${candPart} والتنسيق معكم بشأن الإجراء التالي.`;
    case "FINANCIAL_REMINDER":
      return `السلام عليكم ${clientPart}تحية طيبة من ${office}. نود التذكير بوجود دفعة مستحقة على الفاتورة/الطلب${codePart} لاستكمال إجراءات الاستقدام دون تأخير.`;
    case "REQUEST_FOLLOWUP":
    default:
      return `السلام عليكم ${clientPart}تحية طيبة من ${office}. نتواصل معكم لمتابعة مستجدات طلب الاستقدام${codePart} والإجابة عن أي استفسار لديكم.`;
  }
}

export function QuickContactButtons({
  phone,
  template,
  officeName,
  customerName,
  candidateName,
  recordCode,
  flightNumber,
  scheduledText,
  compact = false,
  showPhoneNumber = false,
}: {
  phone?: string | null;
  template: QuickContactTemplateKind;
  officeName?: string;
  customerName?: string | null;
  candidateName?: string | null;
  recordCode?: string | null;
  flightNumber?: string | null;
  scheduledText?: string | null;
  compact?: boolean;
  showPhoneNumber?: boolean;
}) {
  const { t } = useI18n();
  const normalized = normalizePhoneForLinks(phone);
  if (!normalized) return null;

  const message = buildQuickContactWhatsAppMessage(template, {
    officeName,
    customerName,
    candidateName,
    recordCode,
    flightNumber,
    scheduledText,
  });
  const waHref = `https://wa.me/${normalized.waDigits}?text=${encodeURIComponent(message)}`;

  const stopProp = (e: React.MouseEvent) => {
    e.stopPropagation();
  };

  return (
    <div
      onClick={stopProp}
      className="inline-flex flex-wrap items-center gap-1.5 shrink-0"
    >
      {showPhoneNumber && (
        <span
          dir="ltr"
          className="text-[11px] font-mono tabular-nums text-slate-600 select-all"
        >
          {normalized.displayPhone}
        </span>
      )}
      <button
        type="button"
        onClick={(e) => {
          stopProp(e);
          openWhatsAppStationChat({
            phone: normalized.waDigits,
            name: customerName || candidateName,
            entityType: candidateName && !customerName ? "candidate" : "client",
            prefillText: message,
          });
        }}
        data-tooltip={`${t("واتساب سريع", "Quick WhatsApp")} (${normalized.displayPhone})`}
        aria-label={`${t("تواصل واتساب", "WhatsApp")} ${normalized.displayPhone}`}
        className={`inline-flex items-center justify-center gap-1 min-h-[36px] sm:min-h-0 rounded-md border border-emerald-600/30 bg-emerald-50/80 hover:bg-emerald-600 text-emerald-800 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
          compact ? "px-2.5 sm:px-2 py-1 text-[11px] font-semibold" : "px-2.5 py-1.5 text-xs font-semibold"
        }`}
      >
        <MessageCircle className="w-3.5 h-3.5 shrink-0" />
        <span>{t("واتساب", "WhatsApp")}</span>
      </button>
      <a
        href={normalized.telHref}
        onClick={stopProp}
        title={`${t("اتصال هاتفي مباشر", "Direct Phone Call")} (${normalized.displayPhone})`}
        aria-label={`${t("اتصال", "Call")} ${normalized.displayPhone}`}
        className={`inline-flex items-center justify-center gap-1 min-h-[36px] sm:min-h-0 rounded-xl border border-teal-200/80 bg-teal-50/80 hover:bg-teal-700 text-teal-800 hover:text-white transition-all duration-150 whitespace-nowrap shrink-0 ${
          compact ? "px-2.5 sm:px-2 py-1 text-[11px] font-semibold" : "px-2.5 py-1.5 text-xs font-semibold"
        }`}
      >
        <Phone className="w-3.5 h-3.5 shrink-0" />
        <span>{t("اتصال", "Call")}</span>
      </a>
    </div>
  );
}

export function TodayTomorrowArrivalsStrip({
  data,
  officeName,
  onNavigate,
}: {
  data?: TodayTomorrowArrivalsData;
  officeName: string;
  onNavigate: (section: SectionKey, filter?: NavigationFilter) => void;
}) {
  const { lang, isRtl, t } = useI18n();
  const ArrowIcon = isRtl ? ArrowUpLeft : ArrowUpRight;

  if (!data) return null;

  return (
    <section
      aria-label={t("شريط وصولات واستلامات اليوم والغد", "Today & Tomorrow Arrivals Strip")}
      className="bg-white border border-slate-200 rounded-xl p-5 mb-6"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3.5 border-b border-slate-200/80">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <PlaneLanding className="w-4 h-4 text-[#0F766E] shrink-0" />
            <h2 className="text-sm font-bold text-[#0F2933]">
              {t("شريط وصولات واستلامات اليوم والغد", "Today & Tomorrow Arrivals & Handovers")}
            </h2>
          </div>
          <p className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span>{t("اليوم:", "Today:")}</span>
            <span dir="ltr" className="font-mono tabular-nums text-slate-700 font-semibold">
              {data.todayDate}
            </span>
            <span aria-hidden="true">·</span>
            <span>{t("غداً:", "Tomorrow:")}</span>
            <span dir="ltr" className="font-mono tabular-nums text-slate-700 font-semibold">
              {data.tomorrowDate}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs shrink-0">
          <span className="text-slate-600 tabular-nums">
            {t("اليوم", "Today")}:{" "}
            <strong className="font-mono text-[#0F2933]">{data.todayCount}</strong>
          </span>
          <span className="text-slate-300" aria-hidden="true">
            ·
          </span>
          <span className="text-slate-600 tabular-nums">
            {t("غداً", "Tomorrow")}:{" "}
            <strong className="font-mono text-[#0F766E]">{data.tomorrowCount}</strong>
          </span>
          <button
            type="button"
            onClick={() => onNavigate("procedures", { stage: "ACTIVE" })}
            className="text-xs font-semibold text-[#0F766E] hover:underline inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <span>{t("جدول الإجراءات", "Procedures Schedule")}</span>
            <ArrowIcon className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {data.items.length === 0 ? (
        <div className="pt-4 text-xs text-slate-500 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <span>
            {t(
              "لا توجد وصولات مطار أو استلامات مجدولة لليوم أو الغد حالياً.",
              "No airport arrivals or client handovers are scheduled for today or tomorrow."
            )}
          </span>
          <button
            type="button"
            onClick={() => onNavigate("procedures")}
            className="text-xs font-semibold text-[#0F2933] hover:text-[#0F766E] cursor-pointer whitespace-nowrap self-start sm:self-auto"
          >
            {t("مراجعة الرحلات القادمة", "Review Upcoming Flights")}
          </button>
        </div>
      ) : (
        <div className="divide-y divide-slate-100 mt-1">
          {data.items.map((item) => {
            const isToday = item.dayBucket === "TODAY";
            const openProcedure = () =>
              onNavigate("procedures", {
                highlight: item.code,
                stage: item.stage,
                labelAr: `وصول/استلام: ${item.candidateName} (${item.code})`,
                labelEn: `Arrival/Handover: ${item.candidateName} (${item.code})`,
              });

            return (
              <div
                key={item.id}
                role="button"
                tabIndex={0}
                onClick={openProcedure}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    openProcedure();
                  }
                }}
                className="py-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3 hover:bg-[#F8FAFC] -mx-2 px-2 rounded-lg transition-colors cursor-pointer"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                    <span
                      className={`font-bold ${
                        isToday ? "text-[#C9A227]" : "text-[#0F766E]"
                      }`}
                    >
                      {isToday ? t("اليوم", "Today") : t("غداً", "Tomorrow")}
                    </span>
                    <span className="text-slate-300" aria-hidden="true">
                      ·
                    </span>
                    <span className="font-bold text-[#0F2933]">{item.candidateName}</span>
                    {item.profession && (
                      <>
                        <span className="text-slate-300" aria-hidden="true">
                          ·
                        </span>
                        <span className="text-slate-600">
                          {localizeProfession(item.profession, lang)}
                        </span>
                      </>
                    )}
                    <span className="text-slate-300" aria-hidden="true">
                      ·
                    </span>
                    <span
                      dir="ltr"
                      className="font-mono text-[11px] font-semibold text-slate-600 tabular-nums"
                    >
                      {item.code}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500">
                    <span>
                      {t("العميل:", "Client:")}{" "}
                      <strong className="font-medium text-slate-700">{item.customerName}</strong>
                    </span>
                    {item.flightNumber && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>
                          {t("الرحلة:", "Flight:")}{" "}
                          <span
                            dir="ltr"
                            className="inline-block font-mono font-semibold text-[#0F2933] tabular-nums"
                          >
                            {item.flightNumber}
                          </span>
                        </span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span dir="ltr" className="inline-block font-mono tabular-nums">
                      {formatDateTime(item.arrivalDate, lang)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <StatusText status={item.stage} />
                    {item.arrivalProofVerified && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          <span>{t("إثبات الوصول موثق", "Arrival Proof Verified")}</span>
                        </span>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between lg:justify-end gap-2.5 shrink-0">
                  <QuickContactButtons
                    phone={item.customerPhone}
                    template="HANDOVER_NOTICE"
                    officeName={officeName}
                    customerName={item.customerName}
                    candidateName={item.candidateName}
                    recordCode={item.code}
                    flightNumber={item.flightNumber}
                    compact
                    showPhoneNumber
                  />
                  <span className="text-xs font-semibold text-[#0F766E] inline-flex items-center gap-0.5 whitespace-nowrap">
                    <span>{t("تجهيز المحضر", "Handover File")}</span>
                    <ArrowIcon className="w-3.5 h-3.5" />
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

export function FinancialMedicalHoldCard({
  data,
  officeName,
  onNavigate,
}: {
  data?: FinancialMedicalHoldsData;
  officeName: string;
  onNavigate: (section: SectionKey, filter?: NavigationFilter) => void;
}) {
  const { lang, isRtl, t } = useI18n();
  const [filter, setFilter] = useState<"ALL" | "FINANCIAL_DUE" | "MEDICAL_HOLD">("ALL");
  const ArrowIcon = isRtl ? ArrowUpLeft : ArrowUpRight;

  const filteredItems = useMemo(() => {
    if (!data) return [];
    if (filter === "ALL") return data.items;
    return data.items.filter((x) => x.holdType === filter);
  }, [data, filter]);

  if (!data) return null;
  const { summary } = data;

  return (
    <section
      aria-label={t(
        "مؤشر الذمم المالية والفحوصات الطبية المعلقة",
        "Financial Dues & Medical Exam Holds"
      )}
      className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between"
    >
      <div>
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-3.5 border-b border-slate-200/80">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-[#C9A227] shrink-0" />
              <h2 className="text-sm font-bold text-[#0F2933]">
                {t(
                  "مؤشر الذمم المالية والفحوصات الطبية المعلقة",
                  "Financial Dues & Medical Holds"
                )}
              </h2>
            </div>
            <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
              {t(
                "يميز التوقفات الداخلية (دفعات عملاء غير مسددة أو فحوصات/حسميات طبية) عن تأخيرات الوكالات الخارجية.",
                "Separates internal financial dues and medical checks/deductions from external agency delays."
              )}
            </p>
          </div>

          <div className="inline-flex items-center p-1 bg-slate-100 border border-slate-200/70 rounded-lg shrink-0 self-start">
            {(
              [
                { key: "ALL", ar: "الكل", en: "All", count: summary.totalHeldFiles },
                {
                  key: "FINANCIAL_DUE",
                  ar: "ذمم مالية",
                  en: "Financial",
                  count: summary.financialHoldCount,
                },
                {
                  key: "MEDICAL_HOLD",
                  ar: "فحوصات طبية",
                  en: "Medical",
                  count: summary.medicalHoldCount,
                },
              ] as const
            ).map((tab) => {
              const active = filter === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setFilter(tab.key)}
                  className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? "bg-teal-700 text-white shadow-sm"
                      : "text-slate-600 hover:text-teal-800"
                  }`}
                >
                  <span>{lang === "ar" ? tab.ar : tab.en}</span>
                  <span
                    className={`ms-1 font-mono tabular-nums ${
                      active ? "text-slate-300" : "text-slate-400"
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Summary Strip */}
        <div className="grid grid-cols-3 gap-2.5 py-3 border-b border-slate-100 text-xs">
          <div>
            <div className="text-slate-500 text-[11px]">
              {t("ذمم مالية معلقة", "Financial Holds")}
            </div>
            <div className="text-base font-bold font-mono tabular-nums text-[#C9A227] mt-0.5">
              {summary.financialHoldCount}
            </div>
          </div>
          <div>
            <div className="text-slate-500 text-[11px]">
              {t("فحوصات طبية معلقة", "Medical Holds")}
            </div>
            <div className="text-base font-bold font-mono tabular-nums text-rose-700 mt-0.5">
              {summary.medicalHoldCount}
            </div>
          </div>
          <div>
            <div className="text-slate-500 text-[11px]">
              {summary.totalUnpaidSar !== null
                ? t("الذمم غير المحصّلة", "Unpaid Dues")
                : t("إجمالي الملفات المعلقة", "Total Held Files")}
            </div>
            <div className="text-base font-bold font-mono tabular-nums text-[#0F2933] mt-0.5">
              {summary.totalUnpaidSar !== null
                ? formatSar(summary.totalUnpaidSar, lang)
                : summary.totalHeldFiles}
            </div>
          </div>
        </div>

        {filteredItems.length === 0 ? (
          <div className="py-6 text-center text-xs text-slate-500">
            {t(
              "لا توجد ملفات معلقة ضمن هذا التصنيف حالياً.",
              "No held files match this category right now."
            )}
          </div>
        ) : (
          <div className="divide-y divide-slate-100 mt-1">
            {filteredItems.map((item) => {
              const isFin = item.holdType === "FINANCIAL_DUE";
              const openHold = () =>
                onNavigate(item.section, {
                  highlight: item.recordCode,
                  stage: item.filterStage,
                  labelAr: `${item.titleAr} (${item.recordCode})`,
                  labelEn: `${item.titleEn} (${item.recordCode})`,
                });

              return (
                <div
                  key={item.id}
                  role="button"
                  tabIndex={0}
                  onClick={openHold}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      openHold();
                    }
                  }}
                  className="py-3 flex flex-col gap-2 hover:bg-[#F8FAFC] -mx-2 px-2 rounded-lg transition-colors cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                        {isFin ? (
                          <ReceiptText className="w-3.5 h-3.5 text-[#C9A227] shrink-0" />
                        ) : (
                          <Stethoscope className="w-3.5 h-3.5 text-rose-700 shrink-0" />
                        )}
                        <span className="font-bold text-[#0F2933]">
                          {lang === "ar" ? item.titleAr : item.titleEn}
                        </span>
                        <span className="text-slate-300" aria-hidden="true">
                          ·
                        </span>
                        <span
                          dir="ltr"
                          className="font-mono text-[11px] font-semibold text-slate-600 tabular-nums"
                        >
                          {item.recordCode}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                        {lang === "ar" ? item.reasonAr : item.reasonEn}
                      </p>
                    </div>

                    <div className="text-end shrink-0">
                      {item.amountSar !== null && (
                        <div className="text-xs font-bold font-mono tabular-nums text-[#0F2933] whitespace-nowrap">
                          {formatSar(item.amountSar, lang)}
                        </div>
                      )}
                      <div
                        className={`text-[11px] font-semibold mt-0.5 whitespace-nowrap ${
                          item.isOverdue
                            ? "text-rose-700"
                            : isFin
                              ? "text-[#C9A227]"
                              : "text-[#0F766E]"
                        }`}
                      >
                        {item.isOverdue
                          ? t("عاجل / متأخر", "Urgent / Overdue")
                          : isFin
                            ? t("تحصيل مالي", "Billing Hold")
                            : t("بانتظار الفحص", "Medical Pending")}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <QuickContactButtons
                      phone={item.customerPhone}
                      template={isFin ? "FINANCIAL_REMINDER" : "MEDICAL_FOLLOWUP"}
                      officeName={officeName}
                      customerName={item.customerName}
                      candidateName={item.candidateName}
                      recordCode={item.linkedCode || item.recordCode}
                      compact
                      showPhoneNumber
                    />
                    <span className="text-[11px] font-semibold text-[#0F766E] inline-flex items-center gap-0.5 whitespace-nowrap ms-auto">
                      <span>{t("فتح الملف", "Open File")}</span>
                      <ArrowIcon className="w-3 h-3" />
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}

export function TeamActivityCard({
  data,
}: {
  data?: TeamActivitySnapshotData;
}) {
  const { lang, t } = useI18n();
  if (!data) return null;

  const { summary, members, canViewFullTeam } = data;

  return (
    <section
      aria-label={t("بطاقة أداء الموظفين والمشرفين", "Team Activity Snapshot")}
      className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between"
    >
      <div>
        <div className="flex flex-wrap items-start justify-between gap-2 pb-3.5 border-b border-slate-200/80">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-[#0F766E] shrink-0" />
              <h2 className="text-sm font-bold text-[#0F2933]">
                {canViewFullTeam
                  ? t("أداء الموظفين والمشرفين (اليوم / الأسبوع)", "Team Activity Snapshot (Day / Week)")
                  : t("ملخص نشاطي التشغيلي (اليوم / الأسبوع)", "My Operational Activity (Day / Week)")}
              </h2>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              {t(
                "ملخص فوري لمراجعات السير الذاتية، المقابلات، وتحديثات الطلبات والإجراءات من السجل التشغيلي.",
                "Live summary of CVs presented, interviews coordinated, and request/procedure actions."
              )}
            </p>
          </div>
          <div className="text-xs text-slate-600 tabular-nums shrink-0">
            <span>{t("اليوم:", "Today:")} </span>
            <strong className="font-mono text-[#0F2933]">{summary.totalActionsToday}</strong>
            <span className="mx-1.5 text-slate-300" aria-hidden="true">
              ·
            </span>
            <span>{t("الأسبوع:", "Week:")} </span>
            <strong className="font-mono text-[#0F766E]">{summary.totalActionsWeek}</strong>
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-3 gap-2.5 py-3 border-b border-slate-100 text-xs">
          <div>
            <div className="text-slate-500 text-[11px]">
              {t("سير ذاتية / عروض", "CVs & Offers")}
            </div>
            <div className="text-base font-bold font-mono tabular-nums text-[#0F766E] mt-0.5">
              {summary.cvsWeek}
            </div>
          </div>
          <div>
            <div className="text-slate-500 text-[11px]">{t("مقابلات", "Interviews")}</div>
            <div className="text-base font-bold font-mono tabular-nums text-[#C9A227] mt-0.5">
              {summary.interviewsWeek}
            </div>
          </div>
          <div>
            <div className="text-slate-500 text-[11px]">
              {t("طلبات وإجراءات", "Requests & Procs")}
            </div>
            <div className="text-base font-bold font-mono tabular-nums text-[#0F2933] mt-0.5">
              {summary.requestsProceduresWeek}
            </div>
          </div>
        </div>

        {members.length === 0 ? (
          <div className="py-6 text-center text-xs text-slate-500">
            {t(
              "لا توجد إجراءات مسجلة خلال الأيام السبعة الماضية.",
              "No recorded staff actions during the past 7 days."
            )}
          </div>
        ) : (
          <div className="overflow-x-auto mt-1">
            <table className="w-full text-xs">
              <thead className="text-[11px] text-slate-500 border-b border-slate-100">
                <tr>
                  <th className="text-start font-semibold py-2 pe-2 whitespace-nowrap">
                    {t("الموظف / المشرف", "Staff / Supervisor")}
                  </th>
                  <th className="text-center font-semibold py-2 px-1.5 whitespace-nowrap">
                    {t("عروض", "CVs")}
                  </th>
                  <th className="text-center font-semibold py-2 px-1.5 whitespace-nowrap">
                    {t("مقابلات", "Intv")}
                  </th>
                  <th className="text-center font-semibold py-2 px-1.5 whitespace-nowrap">
                    {t("إجراءات", "Procs")}
                  </th>
                  <th className="text-end font-semibold py-2 ps-2 whitespace-nowrap">
                    {t("اليوم / الأسبوع", "Day / Wk")}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {members.map((m) => (
                  <tr key={m.userId} className="hover:bg-[#F8FAFC] transition-colors">
                    <td className="py-2.5 pe-2 min-w-[140px]">
                      <div className="font-semibold text-[#0F2933] truncate max-w-[190px]">
                        {m.fullName}
                      </div>
                      <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-x-1.5">
                        <span>{lang === "ar" ? m.roleLabelAr : m.roleLabelEn}</span>
                        {m.lastActiveAt && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span dir="ltr" className="font-mono tabular-nums text-[10px]">
                              {formatDateTime(m.lastActiveAt, lang)}
                            </span>
                          </>
                        )}
                      </div>
                    </td>
                    <td className="py-2.5 px-1.5 text-center font-mono tabular-nums text-slate-700">
                      {m.cvsReviewedOrPresented}
                    </td>
                    <td className="py-2.5 px-1.5 text-center font-mono tabular-nums text-slate-700">
                      {m.interviewsHandled}
                    </td>
                    <td className="py-2.5 px-1.5 text-center font-mono tabular-nums text-slate-700">
                      {m.requestsAndProcedures}
                    </td>
                    <td className="py-2.5 ps-2 text-end whitespace-nowrap">
                      <span dir="ltr" className="inline-block font-mono tabular-nums">
                        <strong className="text-[#0F2933]">{m.totalActionsToday}</strong>
                        <span className="text-slate-400"> / </span>
                        <span className="text-[#0F766E] font-semibold">
                          {m.totalActionsWeek}
                        </span>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
