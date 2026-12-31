import React, { useEffect, useState } from "react";
import {
  Briefcase,
  Building2,
  CheckCircle2,
  ExternalLink,
  MessageCircle,
  MessageSquarePlus,
  Pencil,
  Phone,
  Plus,
  Printer,
  ShieldAlert,
  Sparkles,
  User,
  Users,
  Video,
  Wallet,
} from "lucide-react";
import { localizeStatus, useI18n } from "../../i18n.tsx";
import { openWhatsAppStationChat } from "../../lib/navFocus.ts";
import { EntityActivityLogPanel } from "../logs/EntityActivityLogPanel.tsx";
import {
  BTN_PRIMARY,
  BTN_SECONDARY,
  BTN_TEAL,
  INPUT_CLS,
  InlineAlert,
  Modal,
  formatDateTime,
  formatSar,
} from "../ui.tsx";
import {
  buildSafeWhatsAppUrl,
  buildWhatsAppCandidateProposalMessage,
  getOperationalStatusBadgeMeta,
  type ClientOfficeBranding,
  type CustomersRbacFlags,
  type EnrichedCustomer,
  type SuggestedApprovedCandidate,
} from "../../lib/customersSmartFilter.ts";

export type Client360TabKey = "profile" | "requests" | "finance" | "interactions";

export function Client360Modal({
  open,
  customer,
  initialTab = "profile",
  rbac,
  office,
  canManage,
  canCreateRequest,
  onClose,
  onSelectFamilyMember,
  onEdit,
  onPrint,
  onOpenQuickRequest,
  onDirectWhatsAppWarn,
  onNominateWhatsApp,
  onAddInteraction,
  nominatingKey,
  currentUser,
}: {
  open: boolean;
  customer: EnrichedCustomer | null;
  initialTab?: Client360TabKey;
  rbac: CustomersRbacFlags;
  office: ClientOfficeBranding | null;
  canManage: boolean;
  canCreateRequest: boolean;
  onClose: () => void;
  onSelectFamilyMember: (memberId: string) => void;
  onEdit: (customer: EnrichedCustomer) => void;
  onPrint: (customer: EnrichedCustomer) => void;
  onOpenQuickRequest: (customer: EnrichedCustomer) => void;
  onDirectWhatsAppWarn: (customer: EnrichedCustomer) => void;
  onNominateWhatsApp: (customer: EnrichedCustomer, cand: SuggestedApprovedCandidate) => void;
  onAddInteraction: (customerId: string, channel: string, note: string) => Promise<boolean>;
  nominatingKey: string | null;
  currentUser?: import("../../shared/types.ts").PublicUser | null;
}) {
  const { lang, t } = useI18n();
  const [activeTab, setActiveTab] = useState<Client360TabKey>(initialTab);
  const [interactionChannel, setInteractionChannel] = useState("WhatsApp");
  const [interactionNote, setInteractionNote] = useState("");
  const [savingNote, setSavingNote] = useState(false);

  useEffect(() => {
    if (open) {
      setActiveTab(initialTab);
      setInteractionNote("");
    }
  }, [open, customer?.id, initialTab]);

  if (!customer) return null;

  const statusMeta = getOperationalStatusBadgeMeta(customer.primaryStatus, lang);
  const directWaUrl = buildSafeWhatsAppUrl({
    whatsappPhoneDigits: customer.whatsappPhoneDigits,
    hideClientPhones: rbac.hideClientPhones || Boolean(customer.phoneMasked),
  });
  const familyMembers = customer.linkedFamilyMembers || [];
  const requestsList = customer.requestsSummary || [];
  const pipelineEntries = customer.pipelineEntries || [];
  const suggestedList = customer.suggestedCandidates || [];
  const invoicesList = customer.invoicesSummary || [];
  const financeHidden = rbac.hideFinancialAmounts || Boolean(customer.financialsMasked);

  const handleSubmitInteraction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!interactionNote.trim()) return;
    setSavingNote(true);
    try {
      const ok = await onAddInteraction(customer.id, interactionChannel, interactionNote.trim());
      if (ok) setInteractionNote("");
    } finally {
      setSavingNote(false);
    }
  };

  const tabs: Array<{ key: Client360TabKey; labelAr: string; labelEn: string; count?: number }> = [
    {
      key: "profile",
      labelAr: "البيانات الأساسية وأفراد العائلة",
      labelEn: "Profile & Family",
      count: familyMembers.length > 0 ? familyMembers.length + 1 : undefined,
    },
    {
      key: "requests",
      labelAr: "الطلبات والترشيحات",
      labelEn: "Requests & Nominations",
      count: requestsList.length,
    },
    {
      key: "finance",
      labelAr: "المالية والفواتير",
      labelEn: "Finance & Invoices",
      count: financeHidden ? undefined : invoicesList.length,
    },
    {
      key: "interactions",
      labelAr: "سجل التفاعلات والمكالمات",
      labelEn: "Interactions & Calls",
      count: customer.interactions.length,
    },
  ];

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={customer.companyName || customer.fullName}
      subtitle={`${customer.code} · ${customer.city} · ${customer.phone}`}
      maxWidth="max-w-3xl"
    >
      <div className="space-y-4">
        {/* Top Action Strip & Pipeline Status */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-bold ${statusMeta.cls}`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${statusMeta.dotCls}`} />
              <span>{statusMeta.label}</span>
            </span>
            {customer.isSharedFamilyPhone && (
              <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#FFFBEB] border border-[#D69A36]/40 text-[#9A6312] text-xs font-semibold">
                <Users className="w-3.5 h-3.5" />
                <span>
                  {t(
                    `حساب عائلي مشترك (${customer.sharedFamilyCount || familyMembers.length + 1})`,
                    `Shared Family (${customer.sharedFamilyCount || familyMembers.length + 1})`
                  )}
                </span>
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {directWaUrl ? (
              <button
                type="button"
                onClick={() => {
                  if (!customer.consentNotifications) onDirectWhatsAppWarn(customer);
                  openWhatsAppStationChat({
                    phone: customer.whatsappPhoneDigits || customer.phone,
                    name: customer.companyName || customer.fullName,
                    entityType: "client",
                    entityId: customer.id,
                    entityCode: customer.code,
                  });
                  onClose();
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 transition-colors cursor-pointer"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                <span>{t("واتساب سريع", "WhatsApp")}</span>
              </button>
            ) : (
              <span
                title={t("محجوب وفق صلاحيات إخفاء أرقام العملاء", "Restricted by RBAC phone masking")}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-100 text-slate-400 text-xs font-semibold cursor-not-allowed"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                <span>{t("واتساب مقيد", "WhatsApp Masked")}</span>
              </span>
            )}

            <button
              type="button"
              onClick={() => onPrint(customer)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-[#17243A] text-xs font-semibold hover:bg-slate-50 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5 text-[#167D83]" />
              <span>{t("طباعة الملف", "Print Sheet")}</span>
            </button>

            {canCreateRequest && (
              <button
                type="button"
                onClick={() => onOpenQuickRequest(customer)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#167D83] text-white text-xs font-bold hover:bg-[#12676C] cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{t("طلب استقدام", "New Request")}</span>
              </button>
            )}

            {canManage && (
              <button
                type="button"
                onClick={() => onEdit(customer)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-[#17243A] text-xs font-semibold hover:bg-slate-50 cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5 text-[#D69A36]" />
                <span>{t("تعديل", "Edit")}</span>
              </button>
            )}
          </div>
        </div>

        {/* 4-Tab Navigation */}
        <div className="flex flex-wrap gap-1.5 bg-slate-100/80 p-1 rounded-xl">
          {tabs.map((tab) => {
            const active = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveTab(tab.key)}
                className={`flex-1 min-w-[130px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  active
                    ? "bg-[#17243A] text-white shadow-xs"
                    : "text-slate-600 hover:text-[#17243A] hover:bg-white/70"
                }`}
              >
                <span className="truncate">{lang === "ar" ? tab.labelAr : tab.labelEn}</span>
                {typeof tab.count === "number" && (
                  <span
                    className={`px-1.5 py-0.5 rounded-md text-[10px] tabular-nums ${
                      active ? "bg-white/15 text-[#D69A36]" : "bg-slate-200 text-slate-700"
                    }`}
                  >
                    {tab.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* TAB 1: Profile & Linked Family Members */}
        {activeTab === "profile" && (
          <div className="space-y-4">
            {!customer.consentNotifications && (
              <InlineAlert tone="warn">
                {t(
                  "العميل لم يمنح موافقة استلام رسائل واتساب والرسائل النصية التشغيلية — يُنصح بالتأكيد قبل المراسلة.",
                  "Customer has not opted into operational WhatsApp/SMS notifications."
                )}
              </InlineAlert>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-xl border border-slate-200 bg-slate-50/60 space-y-1">
                <div className="text-slate-500">{t("نوع العميل والاسم", "Client Type & Name")}</div>
                <div className="font-bold text-[#17243A] flex items-center gap-1.5">
                  {customer.customerType === "COMPANY" ? (
                    <Building2 className="w-4 h-4 text-[#167D83] shrink-0" />
                  ) : (
                    <User className="w-4 h-4 text-slate-500 shrink-0" />
                  )}
                  <span>{customer.companyName || customer.fullName}</span>
                </div>
                {customer.customerType === "COMPANY" && (
                  <div className="text-slate-600">
                    {t("المفوض / المسؤول:", "Authorized Contact:")} <strong>{customer.fullName}</strong>
                  </div>
                )}
              </div>

              <div className="p-3 rounded-xl border border-slate-200 bg-slate-50/60 space-y-1">
                <div className="text-slate-500">
                  {customer.customerType === "COMPANY"
                    ? t("رقم السجل التجاري", "Commercial Registration (CR)")
                    : t("رقم الهوية الوطنية / الإقامة", "National ID / Iqama")}
                </div>
                <div className="font-mono font-bold text-[#17243A] tabular-nums" dir="ltr">
                  {customer.customerType === "COMPANY"
                    ? customer.crNumber || "—"
                    : customer.nationalIdOrIqama || "—"}
                </div>
                <div className="text-slate-500">
                  {t("كود الملف:", "Client Code:")}{" "}
                  <span className="font-mono text-[#17243A]" dir="ltr">{customer.code}</span>
                </div>
              </div>

              <div className="p-3 rounded-xl border border-slate-200 bg-slate-50/60 space-y-1">
                <div className="text-slate-500 flex items-center gap-1">
                  <Phone className="w-3.5 h-3.5 text-[#167D83]" />
                  <span>{t("رقم الجوال والتواصل", "Phone & Contact")}</span>
                </div>
                <div className="font-mono font-bold text-[#17243A] tabular-nums" dir="ltr">
                  {customer.phone}
                </div>
                {customer.email && (
                  <div className="font-mono text-slate-600 truncate" dir="ltr">
                    {customer.email}
                  </div>
                )}
              </div>

              <div className="p-3 rounded-xl border border-slate-200 bg-slate-50/60 space-y-1">
                <div className="text-slate-500">{t("المدينة والعنوان", "City & Address")}</div>
                <div className="font-bold text-[#17243A]">{customer.city}</div>
                <div className="text-slate-600">{customer.address || t("غير محدد", "Not specified")}</div>
              </div>
            </div>

            {/* Linked Family Members sharing same phone */}
            <div className="rounded-xl border border-slate-200 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#17243A]">
                  <Users className="w-4 h-4 text-[#D69A36]" />
                  <span>{t("أفراد العائلة المرتبطون بنفس رقم الجوال", "Family Accounts Sharing This Phone")}</span>
                </div>
                <span className="text-[11px] font-semibold text-slate-500 tabular-nums">
                  {familyMembers.length} {t("حسابات مرتبطة", "linked")}
                </span>
              </div>

              {familyMembers.length === 0 ? (
                <div className="text-xs text-slate-500">
                  {t(
                    "لا توجد حسابات عائلية أخرى مشتركة بنفس رقم الجوال حالياً.",
                    "No other family accounts currently share this phone number."
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {familyMembers.map((fm) => (
                    <button
                      key={fm.id}
                      type="button"
                      onClick={() => onSelectFamilyMember(fm.id)}
                      className="flex items-center justify-between gap-2 p-2.5 rounded-lg border border-[#D69A36]/35 bg-[#FFFDF6] hover:bg-[#FEF8E8] text-start transition-colors cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[#17243A] truncate">{fm.fullName}</div>
                        <div className="text-[11px] text-slate-500">
                          <span className="font-mono" dir="ltr">{fm.code}</span> · {fm.city}
                        </div>
                      </div>
                      <ExternalLink className="w-3.5 h-3.5 text-[#167D83] shrink-0" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 2: Requests, Nominations & Approved Suggested Candidates */}
        {activeTab === "requests" && (
          <div className="space-y-4">
            {/* Suggested Approved Candidates */}
            {suggestedList.length > 0 && (
              <div className="rounded-xl border border-[#167D83]/35 bg-[#F0F8F8]/60 p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-[#17243A]">
                    <Sparkles className="w-4 h-4 text-[#D69A36]" />
                    <span>
                      {t(
                        `اقتراحات المرشحات المعتمدات والمتاحات للمطابقة (${suggestedList.length})`,
                        `Approved & Available Matching Candidates (${suggestedList.length})`
                      )}
                    </span>
                  </div>
                  <span className="text-[11px] font-semibold text-[#167D83]">
                    {t("معتمد ومتاح فقط · بدون بيانات سرية", "Approved & Available Only")}
                  </span>
                </div>

                <div className="space-y-2">
                  {suggestedList.map((cand) => {
                    const proposalMsg = buildWhatsAppCandidateProposalMessage({
                      customer,
                      candidate: cand,
                      officeNameAr: office?.nameAr,
                      officeNameEn: office?.nameEn,
                      hideFinancialAmounts: financeHidden,
                      lang,
                    });
                    const waHref = buildSafeWhatsAppUrl({
                      whatsappPhoneDigits: customer.whatsappPhoneDigits,
                      hideClientPhones: rbac.hideClientPhones || Boolean(customer.phoneMasked),
                      message: proposalMsg,
                    });
                    const isSending = nominatingKey === `${customer.id}:${cand.candidateId}`;

                    return (
                      <div
                        key={`${cand.lineItemId}-${cand.candidateId}`}
                        className="rounded-xl border border-slate-200 bg-white p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-xs font-bold text-[#17243A]">{cand.fullName}</span>
                            <span className="text-[11px] font-mono text-slate-500" dir="ltr">
                              {cand.candidateCode}
                            </span>
                            <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-bold tabular-nums">
                              {t(`تطابق ${cand.matchScore}%`, `${cand.matchScore}% Match`)}
                            </span>
                            <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[11px] font-mono" dir="ltr">
                              {cand.requestCode}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600">
                            <span>{cand.profession} · {cand.nationality}</span>
                            <span>· {cand.age} {t("سنة", "yrs")}</span>
                            <span>
                              · {cand.experienceYears} {t("سنوات خبرة", "yrs exp")}
                              {cand.gccExperience ? t(" (خليجية)", " (GCC)") : ""}
                            </span>
                            {cand.hasVideo && (
                              <span className="inline-flex items-center gap-1 text-[#167D83] font-semibold">
                                <Video className="w-3 h-3" />
                                {t("فيديو متاح", "Video")}
                              </span>
                            )}
                            {!financeHidden && cand.expectedSalarySar && (
                              <span className="font-mono tabular-nums text-[#17243A]" dir="ltr">
                                {formatSar(cand.expectedSalarySar, lang)}
                              </span>
                            )}
                          </div>
                          {cand.matchReasonsAr.length > 0 && (
                            <div className="text-[11px] text-[#167D83] font-medium">
                              {(lang === "ar" ? cand.matchReasonsAr : cand.matchReasonsEn)
                                .slice(0, 2)
                                .join(" · ")}
                            </div>
                          )}
                        </div>

                        <div className="shrink-0">
                          {waHref ? (
                            <a
                              href={waHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={() => onNominateWhatsApp(customer, cand)}
                              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 transition-colors w-full sm:w-auto"
                            >
                              <MessageCircle className="w-3.5 h-3.5" />
                              <span>
                                {isSending
                                  ? t("جاري تسجيل الترشيح...", "Recording...")
                                  : t("إرسال الترشيح واتساب", "Send via WhatsApp")}
                              </span>
                            </a>
                          ) : (
                            <button
                              type="button"
                              disabled
                              title={t("رقم جوال العميل محجوب وفق صلاحياتك", "Client phone masked by RBAC")}
                              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-slate-100 text-slate-400 text-xs font-semibold cursor-not-allowed w-full sm:w-auto"
                            >
                              <MessageCircle className="w-3.5 h-3.5" />
                              <span>{t("واتساب مقيد", "WhatsApp Restricted")}</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Active Nominations / Reservations / External Procedures */}
            <div className="space-y-2">
              <div className="text-xs font-bold text-[#17243A] flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-[#167D83]" />
                <span>
                  {t(
                    `الترشيحات والحجوزات والمعاملات الخارجية (${pipelineEntries.length})`,
                    `Nominations, Reservations & External Procedures (${pipelineEntries.length})`
                  )}
                </span>
              </div>
              {pipelineEntries.length === 0 ? (
                <div className="text-xs text-slate-500 p-3 rounded-xl border border-dashed border-slate-200">
                  {t("لم يتم تسجيل ترشيحات أو إجراءات خارجية لهذا العميل بعد.", "No nominations or external procedures yet.")}
                </div>
              ) : (
                <div className="space-y-2">
                  {pipelineEntries.map((item) => (
                    <div
                      key={`${item.type}-${item.id}`}
                      className="p-3 rounded-xl border border-slate-200 bg-white flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-[#17243A] flex flex-wrap items-center gap-1.5">
                          <span>{item.candidateName}</span>
                          <span className="font-mono text-[11px] text-slate-500" dir="ltr">
                            ({item.candidateCode})
                          </span>
                          <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-mono text-[11px]" dir="ltr">
                            {item.code}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {item.candidateProfession} · {item.candidateNationality} · {t("الطلب:", "Req:")}{" "}
                          <span className="font-mono" dir="ltr">{item.requestCode}</span>
                        </div>
                      </div>
                      <span className="px-2.5 py-1 rounded-lg bg-[#F0F8F8] border border-[#167D83]/30 text-[#17243A] text-[11px] font-bold">
                        {localizeStatus(item.stage || item.status, lang)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Client Recruitment Requests */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-bold text-[#17243A] flex items-center gap-1.5">
                  <Briefcase className="w-4 h-4 text-[#17243A]" />
                  <span>{t(`طلبات الاستقدام (${requestsList.length})`, `Recruitment Requests (${requestsList.length})`)}</span>
                </div>
                {canCreateRequest && (
                  <button
                    type="button"
                    onClick={() => onOpenQuickRequest(customer)}
                    className="text-xs font-bold text-[#167D83] hover:underline cursor-pointer"
                  >
                    {t("+ إنشاء طلب جديد", "+ Create New Request")}
                  </button>
                )}
              </div>

              {requestsList.length === 0 ? (
                <div className="text-xs text-slate-500 p-3 rounded-xl border border-dashed border-slate-200">
                  {t("لا توجد طلبات استقدام مسجلة لهذا العميل.", "No recruitment requests recorded yet.")}
                </div>
              ) : (
                <div className="space-y-2">
                  {requestsList.map((r) => (
                    <div key={r.id} className="p-3 rounded-xl border border-slate-200 bg-slate-50/60 space-y-2 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold text-[#17243A]" dir="ltr">{r.code}</span>
                          <span className="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-[11px] font-semibold">
                            {localizeStatus(r.status, lang)}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 text-[11px] font-mono tabular-nums text-slate-600">
                          <span>{t("الفعلي:", "ERQ:")} <strong>{r.erq}</strong></span>
                          <span>· {t("قيد الإجراء:", "IPQ:")} <strong>{r.ipq}</strong></span>
                          <span>· {t("المسلّم:", "DHQ:")} <strong className="text-emerald-700">{r.dhq}</strong></span>
                          <span>· {t("المتبقي:", "RUQ:")} <strong className="text-[#D69A36]">{r.ruq}</strong></span>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {r.lineItems.map((li) => (
                          <span
                            key={li.id}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white border border-slate-200 text-[11px] text-[#17243A]"
                          >
                            <strong>{li.profession}</strong>
                            <span>· {li.nationality}</span>
                            <span className="font-mono tabular-nums text-slate-500">({li.erq})</span>
                            {li.requireGccExperience && (
                              <span className="text-[#167D83] font-semibold">· {t("خبرة خليجية", "GCC")}</span>
                            )}
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 3: Finance & Invoices */}
        {activeTab === "finance" && (
          <div className="space-y-4">
            {financeHidden ? (
              <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 flex items-center gap-3 text-xs text-amber-900">
                <ShieldAlert className="w-5 h-5 text-amber-600 shrink-0" />
                <div>
                  <div className="font-bold">
                    {t("البيانات المالية محجوبة وفق صلاحيات حسابك", "Financial Amounts Masked by RBAC")}
                  </div>
                  <div className="mt-0.5 text-amber-800">
                    {t(
                      "تم تفعيل خيار إخفاء الأرقام المالية على حسابك من إدارة المكتب حفاظاً على خصوصية البيانات المالية.",
                      "Financial figures and invoice balances are masked for your account."
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div className="border border-slate-200 rounded-xl p-3 bg-slate-50/70">
                    <div className="text-slate-500">{t("إجمالي الفواتير", "Total Invoiced")}</div>
                    <div className="text-lg font-bold tabular-nums text-[#17243A] mt-0.5" dir="ltr">
                      {formatSar(customer.totalInvoicedSar, lang)}
                    </div>
                  </div>
                  <div className="border border-slate-200 rounded-xl p-3 bg-emerald-50/40">
                    <div className="text-slate-500">{t("المحصّل", "Collected")}</div>
                    <div className="text-lg font-bold tabular-nums text-emerald-700 mt-0.5" dir="ltr">
                      {formatSar(customer.totalPaidSar, lang)}
                    </div>
                  </div>
                  <div className="border border-slate-200 rounded-xl p-3 bg-rose-50/40">
                    <div className="text-slate-500">{t("المستحق المتبقي", "Outstanding Balance")}</div>
                    <div
                      className={`text-lg font-bold tabular-nums mt-0.5 ${
                        (customer.outstandingBalanceSar || 0) > 0 ? "text-rose-700" : "text-slate-600"
                      }`}
                      dir="ltr"
                    >
                      {formatSar(customer.outstandingBalanceSar || 0, lang)}
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="text-xs font-bold text-[#17243A] flex items-center gap-1.5">
                    <Wallet className="w-4 h-4 text-[#167D83]" />
                    <span>{t(`الفواتير المسجلة (${invoicesList.length})`, `Invoices (${invoicesList.length})`)}</span>
                  </div>
                  {invoicesList.length === 0 ? (
                    <div className="text-xs text-slate-500 p-3 rounded-xl border border-dashed border-slate-200">
                      {t("لا توجد فواتير مصدرة لهذا العميل بعد.", "No invoices issued for this client yet.")}
                    </div>
                  ) : (
                    <div className="overflow-x-auto border border-slate-200 rounded-xl">
                      <table className="w-full text-xs">
                        <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                          <tr>
                            <th className="text-start px-3 py-2">{t("الفاتورة", "Invoice")}</th>
                            <th className="text-start px-3 py-2">{t("الطلب", "Request")}</th>
                            <th className="text-start px-3 py-2">{t("الإجمالي", "Total")}</th>
                            <th className="text-start px-3 py-2">{t("المدفوع", "Paid")}</th>
                            <th className="text-start px-3 py-2">{t("المتبقي", "Remaining")}</th>
                            <th className="text-start px-3 py-2">{t("الحالة", "Status")}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {invoicesList.map((inv) => (
                            <tr key={inv.id}>
                              <td className="px-3 py-2 font-mono font-semibold text-[#17243A]" dir="ltr">{inv.code}</td>
                              <td className="px-3 py-2 font-mono text-slate-600" dir="ltr">{inv.requestCode}</td>
                              <td className="px-3 py-2 font-mono tabular-nums" dir="ltr">{formatSar(inv.totalAmountSar, lang)}</td>
                              <td className="px-3 py-2 font-mono tabular-nums text-emerald-700" dir="ltr">{formatSar(inv.paidAmountSar, lang)}</td>
                              <td className="px-3 py-2 font-mono tabular-nums text-rose-700 font-semibold" dir="ltr">{formatSar(inv.remainingSar, lang)}</td>
                              <td className="px-3 py-2">{localizeStatus(inv.status, lang)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        )}

        {/* TAB 4: Interactions & Call Log */}
        {activeTab === "interactions" && (
          <div className="space-y-4">
            {canManage && (
              <form onSubmit={handleSubmitInteraction} className="space-y-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200">
                <div className="text-xs font-bold text-[#17243A]">
                  {t("توثيق تفاعل أو مكالمة جديدة", "Log New Interaction or Call")}
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <select
                    className={`${INPUT_CLS} sm:w-36 shrink-0 bg-white`}
                    value={interactionChannel}
                    onChange={(e) => setInteractionChannel(e.target.value)}
                  >
                    <option value="WhatsApp">{t("واتساب", "WhatsApp")}</option>
                    <option value="Phone">{t("اتصال هاتفي", "Phone Call")}</option>
                    <option value="Office">{t("زيارة المكتب", "Office Visit")}</option>
                  </select>
                  <input
                    required
                    className={`${INPUT_CLS} bg-white`}
                    placeholder={t("ملخص الاتصال أو التفاعل مع العميل...", "Summary of call or interaction...")}
                    value={interactionNote}
                    onChange={(e) => setInteractionNote(e.target.value)}
                  />
                  <button type="submit" disabled={savingNote} className={`${BTN_PRIMARY} shrink-0`}>
                    <MessageSquarePlus className="w-4 h-4" />
                    <span>{savingNote ? t("جاري الحفظ...", "Saving...") : t("حفظ", "Log")}</span>
                  </button>
                </div>
              </form>
            )}

            <div className="space-y-2">
              <div className="text-xs font-bold text-[#17243A]">
                {t(`سجل التفاعلات (${customer.interactions.length})`, `Interaction Timeline (${customer.interactions.length})`)}
              </div>
              {customer.interactions.length === 0 ? (
                <div className="text-xs text-slate-500 p-3 rounded-xl border border-dashed border-slate-200">
                  {t("لا توجد تفاعلات مسجلة بعد.", "No interactions logged yet.")}
                </div>
              ) : (
                <div className="space-y-2">
                  {customer.interactions.map((it) => (
                    <div key={it.id} className="border border-slate-200 rounded-xl p-3 text-xs bg-white">
                      <div className="flex items-center justify-between text-slate-500 mb-1 gap-2">
                        <span className="font-semibold text-[#167D83]">{localizeStatus(it.channel, lang)}</span>
                        <span className="tabular-nums font-mono" dir="ltr">{formatDateTime(it.createdAt, lang)}</span>
                      </div>
                      <div className="text-[#17243A] leading-relaxed">{it.note}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <EntityActivityLogPanel
              entityType="client"
              entityId={customer.id}
              entityName={`${customer.companyName || customer.fullName} (${customer.code})`}
              mode="360"
              canAddNote={canManage}
            />
          </div>
        )}
      </div>
    </Modal>
  );
}
