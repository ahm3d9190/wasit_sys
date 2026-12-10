import React, { useState } from "react";
import {
  Bot,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  Coins,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  FileWarning,
  MoreHorizontal,
  Paperclip,
  StickyNote,
  UserCheck,
  XCircle,
} from "lucide-react";
import type { OpsChatThread } from "./types.ts";

interface ToolbarAction {
  key: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  onClick: () => void;
  tone?: "primary" | "secondary" | "amber";
}

interface WhatsAppContextualToolbarProps {
  activeChat: OpsChatThread;
  isAr: boolean;
  canViewFinance?: boolean;
  onPrefillMessage: (text: string) => void;
  onOpenCvPicker: () => void;
  onAttachFile: () => void;
  onOpenInternalNote: () => void;
  onOpenTaskModal: () => void;
  onOpenEntityProfile: () => void;
  onRequestAiSummary: () => void;
}

export function WhatsAppContextualToolbar({
  activeChat,
  isAr,
  canViewFinance = true,
  onPrefillMessage,
  onOpenCvPicker,
  onAttachFile,
  onOpenInternalNote,
  onOpenTaskModal,
  onOpenEntityProfile,
  onRequestAiSummary,
}: WhatsAppContextualToolbarProps) {
  const [moreOpen, setMoreOpen] = useState(false);

  const contactLabel = activeChat.clientName || activeChat.displayName || (isAr ? "العميل" : "Contact");
  const candLabel = activeChat.linkedCandidateName || (isAr ? "[اسم المرشح]" : "[Candidate]");
  const reqLabel = activeChat.linkedRequestCode || (isAr ? "[رقم الطلب]" : "[Request Code]");
  const isCandidate = activeChat.entityType === "candidate";

  const candidateActions: ToolbarAction[] = [
    {
      key: "send-cv",
      label: isAr ? "إرسال سيرة ذاتية PDF" : "Send CV PDF",
      icon: FileText,
      tone: "primary",
      onClick: onOpenCvPicker,
    },
    {
      key: "invite-interview",
      label: isAr ? "دعوة مقابلة" : "Interview Invite",
      icon: CalendarClock,
      onClick: () =>
        onPrefillMessage(
          `مرحباً ${contactLabel}،\nيسعدنا دعوتكم لمقابلة العمل بخصوص الطلب رقم ${reqLabel}.\nالموعد المقترح: [التاريخ] الساعة [الوقت].\nيرجى تأكيد الحضور.`
        ),
    },
    {
      key: "confirm-attendance",
      label: isAr ? "تأكيد الحضور" : "Confirm Attendance",
      icon: UserCheck,
      onClick: () =>
        onPrefillMessage(
          `مرحباً ${contactLabel}،\nنؤكد لكم موعد المقابلة المجدول للطلب ${reqLabel}. نتطلع لحضوركم في الموعد المحدد.`
        ),
    },
    {
      key: "reschedule-interview",
      label: isAr ? "إعادة جدولة" : "Reschedule",
      icon: CalendarClock,
      onClick: () =>
        onPrefillMessage(
          `مرحباً ${contactLabel}،\nنود التنسيق معكم لإعادة جدولة موعد المقابلة للطلب ${reqLabel}. ما هو الموعد المناسب لكم؟`
        ),
    },
    {
      key: "missing-docs-cand",
      label: isAr ? "طلب مستندات ناقصة" : "Missing Docs",
      icon: FileWarning,
      onClick: () =>
        onPrefillMessage(
          `مرحباً ${contactLabel}،\nلاستكمال ملفكم (${reqLabel}) يرجى تزويدنا بالمستندات الناقصة: [جواز السفر / الصورة / الفحص الطبي].`
        ),
    },
    {
      key: "status-accept",
      label: isAr ? "تحديث قبول" : "Acceptance Update",
      icon: CheckCircle2,
      onClick: () =>
        onPrefillMessage(
          `مبارك ${contactLabel}،\nتم قبولكم المبدئي في الطلب رقم ${reqLabel} وجارٍ استكمال الإجراءات النظامية.`
        ),
    },
    {
      key: "status-reject",
      label: isAr ? "إشعار اعتذار" : "Rejection Update",
      icon: XCircle,
      onClick: () =>
        onPrefillMessage(
          `مرحباً ${contactLabel}،\nنشكركم على اهتمامكم بخصوص الطلب ${reqLabel}. نعتذر لعدم التوافق في هذه المرحلة ونتمنى لكم التوفيق.`
        ),
    },
  ];

  const customerActions: ToolbarAction[] = [
    ...(canViewFinance
      ? [
          {
            key: "send-invoice",
            label: isAr ? "إرسال فاتورة PDF" : "Send Invoice PDF",
            icon: FileText,
            tone: "primary" as const,
            onClick: () =>
              onPrefillMessage(
                `مرحباً ${contactLabel}،\nمرفق لكم الفاتورة الخاصة بالطلب ${reqLabel}. يرجى الاطلاع وإفادتنا عند التحويل.`
              ),
          },
          {
            key: "send-statement",
            label: isAr ? "كشف حساب" : "Account Statement",
            icon: FileSpreadsheet,
            onClick: () =>
              onPrefillMessage(
                `مرحباً ${contactLabel}،\nنرفق لكم كشف الحساب المحدث لدى وسيط التعاون للاستقدام.`
              ),
          },
          {
            key: "send-balance",
            label: isAr ? "ملخص الرصيد المستحق" : "Balance Summary",
            icon: Coins,
            onClick: () =>
              onPrefillMessage(
                `مرحباً ${contactLabel}،\nنود تذكيركم بالرصيد المستحق على حسابكم بخصوص الطلب ${reqLabel}. نرجو التكرم بالسداد أو تزويدنا بموعد السداد المتوقع.`
              ),
          },
        ]
      : []),
    {
      key: "send-cv-client",
      label: isAr ? "إرسال سيرة مرشح" : "Send Candidate CV",
      icon: FileText,
      onClick: onOpenCvPicker,
    },
    {
      key: "req-details",
      label: isAr ? "تفاصيل الطلب" : "Request Details",
      icon: FileText,
      onClick: () =>
        onPrefillMessage(
          `مرحباً ${contactLabel}،\nتحديث بخصوص طلبكم رقم ${reqLabel} (المرشح: ${candLabel}): الطلب قيد المتابعة المستمرة.`
        ),
    },
    {
      key: "missing-docs-client",
      label: isAr ? "طلب مستندات ناقصة" : "Missing Docs",
      icon: FileWarning,
      onClick: () =>
        onPrefillMessage(
          `مرحباً ${contactLabel}،\nلاستكمال إجراءات طلبكم رقم ${reqLabel} يرجى تزويدنا بالمستندات الناقصة.`
        ),
    },
  ];

  const generalActions: ToolbarAction[] = [
    {
      key: "attach",
      label: isAr ? "إرفاق ملف" : "Attach File",
      icon: Paperclip,
      onClick: onAttachFile,
    },
    {
      key: "internal-note",
      label: isAr ? "ملاحظة داخلية" : "Internal Note",
      icon: StickyNote,
      tone: "amber",
      onClick: onOpenInternalNote,
    },
    {
      key: "followup-task",
      label: isAr ? "مهمة متابعة" : "Follow-up Task",
      icon: CheckCircle2,
      onClick: onOpenTaskModal,
    },
    {
      key: "ai-summary",
      label: isAr ? "ملخص مساعد وسيط" : "AI Summary",
      icon: Bot,
      onClick: onRequestAiSummary,
    },
    ...(activeChat.clientId
      ? [
          {
            key: "open-profile",
            label: isAr ? "فتح الملف" : "Open Profile",
            icon: ExternalLink,
            onClick: onOpenEntityProfile,
          },
        ]
      : []),
  ];

  const entityActions = isCandidate ? candidateActions : customerActions;
  const allActions = [...entityActions, ...generalActions];
  const primaryActions = allActions.slice(0, 4);
  const overflowActions = allActions.slice(4);

  return (
    <div className="relative flex items-center gap-1.5 border-b border-[#E2E8F0] bg-[#F8FAFC]/80 px-3.5 py-2 overflow-x-auto sm:overflow-visible sm:flex-wrap shrink-0">
      {primaryActions.map((act) => {
        const Icon = act.icon;
        const cls =
          act.tone === "primary"
            ? "bg-[#0F766E] text-white hover:bg-[#0D655E] border-transparent shadow-xs"
            : act.tone === "amber"
              ? "bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100"
              : "bg-white text-[#0F2933] border-[#E2E8F0] hover:bg-teal-50/70 hover:border-teal-200";
        return (
          <button
            key={act.key}
            type="button"
            onClick={act.onClick}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-bold transition whitespace-nowrap shrink-0 cursor-pointer ${cls}`}
          >
            <Icon className="w-3.5 h-3.5 shrink-0" />
            <span>{act.label}</span>
          </button>
        );
      })}

      {overflowActions.length > 0 && (
        <div className="relative shrink-0">
          <button
            type="button"
            onClick={() => setMoreOpen((v) => !v)}
            className="inline-flex items-center gap-1 rounded-xl border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-[11px] font-bold text-[#0F2933] hover:bg-teal-50/70 whitespace-nowrap cursor-pointer"
          >
            <MoreHorizontal className="w-3.5 h-3.5" />
            <span>{isAr ? "إجراءات أخرى" : "More"}</span>
            <ChevronDown className="w-3 h-3" />
          </button>

          {moreOpen && (
            <div className="absolute end-0 sm:start-0 sm:end-auto top-full z-30 mt-1.5 w-56 rounded-xl border border-[#E2E8F0] bg-white p-1.5 shadow-xl">
              {overflowActions.map((act) => {
                const Icon = act.icon;
                return (
                  <button
                    key={act.key}
                    type="button"
                    onClick={() => {
                      setMoreOpen(false);
                      act.onClick();
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-start text-xs font-semibold text-[#0F2933] hover:bg-teal-50"
                  >
                    <Icon className="w-3.5 h-3.5 text-[#0F766E] shrink-0" />
                    <span>{act.label}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

