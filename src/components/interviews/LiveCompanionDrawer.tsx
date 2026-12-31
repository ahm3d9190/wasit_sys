import React, { useState } from "react";
import {
  X,
  Video,
  VideoOff,
  CheckCircle2,
  MessageCircle,
  ExternalLink,
  Award,
  FileText,
  Clock,
  ShieldAlert,
} from "lucide-react";
import {
  buildClientInterviewReminder,
  buildDelegateInterviewReminder,
  buildWhatsAppLink,
  getCandidateLocalTimeHint,
  type EnrichedInterview,
  type InterviewMessageAudience,
} from "../../lib/interviewsSmartFilter.ts";
import { InterviewReminderComposerModal } from "./InterviewReminderComposerModal.tsx";
import { BTN_PRIMARY, BTN_SECONDARY, BTN_TEAL, StatusText, formatDateTime } from "../ui.tsx";
import { useI18n } from "../../i18n.tsx";

interface LiveCompanionDrawerProps {
  interview: EnrichedInterview | null;
  officeName: string;
  canRecordOutcome: boolean;
  onClose: () => void;
  onRecordOutcome: (iv: EnrichedInterview) => void;
  onStartCallLogged: (iv: EnrichedInterview) => void;
}

/**
 * Strictly safe React Markdown renderer (zero dangerouslySetInnerHTML).
 * Parses headings (# / ##), bullet lists (- ), and plain text lines.
 */
function SafeMarkdownView({ content }: { content: string }) {
  const lines = content.split("\n");
  return (
    <div className="space-y-1.5 text-xs leading-relaxed text-slate-700">
      {lines.map((line, idx) => {
        const trimmed = line.trim();
        if (!trimmed) return <div key={idx} className="h-1" />;
        if (trimmed.startsWith("# ")) {
          return (
            <h4 key={idx} className="text-sm font-bold text-[#17243A] border-b border-slate-200 pb-1">
              {trimmed.slice(2)}
            </h4>
          );
        }
        if (trimmed.startsWith("## ")) {
          return (
            <h5 key={idx} className="pt-1.5 text-xs font-bold text-[#167D83]">
              {trimmed.slice(3)}
            </h5>
          );
        }
        if (trimmed.startsWith("- ")) {
          const body = trimmed.slice(2);
          const colonIdx = body.indexOf(":");
          if (colonIdx > 0 && colonIdx < 36) {
            return (
              <div key={idx} className="flex items-start gap-1.5">
                <span className="text-slate-400">•</span>
                <div>
                  <span className="font-semibold text-slate-800">{body.slice(0, colonIdx + 1)}</span>{" "}
                  <span>{body.slice(colonIdx + 1).trim()}</span>
                </div>
              </div>
            );
          }
          return (
            <div key={idx} className="flex items-start gap-1.5">
              <span className="text-slate-400">•</span>
              <span>{body}</span>
            </div>
          );
        }
        return <p key={idx}>{trimmed}</p>;
      })}
    </div>
  );
}

export function LiveCompanionDrawer({
  interview,
  officeName,
  canRecordOutcome,
  onClose,
  onRecordOutcome,
  onStartCallLogged,
}: LiveCompanionDrawerProps) {
  const { lang } = useI18n();
  const isAr = lang === "ar";
  const [composerAudience, setComposerAudience] = useState<InterviewMessageAudience | null>(null);

  if (!interview) return null;

  const latest = interview.attempts[0];
  const tzHint = getCandidateLocalTimeHint(latest?.scheduledAt, interview.candidateNationality, lang);
  const clientWaHref = buildWhatsAppLink(
    interview.customerPhoneRaw,
    buildClientInterviewReminder(interview, officeName, lang)
  );
  const delegateWaHref = buildWhatsAppLink(
    latest?.delegateWhatsappPhone || null,
    buildDelegateInterviewReminder(interview, officeName, lang)
  );
  const meetingUrl = latest?.meetingUrl || null;
  const canEditOutcome = canRecordOutcome && interview.offerStatus !== "ACCEPTED_BY_CUSTOMER";

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-[#17243A]/40">
      <div className="flex h-full w-full max-w-xl flex-col bg-white border-s border-slate-200 shadow-2xl">
        {/* Top Navy Header */}
        <div className="relative flex items-center border-b border-slate-200 bg-[#17243A] px-5 py-4 pe-14 text-white shrink-0">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 text-xs text-slate-300">
              <span dir="ltr" className="font-mono tabular-nums font-semibold text-[#D69A36]">
                {interview.offerCode}
              </span>
              <span>·</span>
              <span dir="ltr" className="font-mono tabular-nums">
                {interview.requestCode}
              </span>
              <span>·</span>
              <span>{isAr ? "بطاقة المرافقة السريعة" : "Live Interview Companion"}</span>
            </div>
            <h3 className="mt-0.5 truncate text-base font-bold">
              {interview.candidateName}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="absolute top-3 end-3 rounded-md p-1.5 text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
            aria-label={isAr ? "إغلاق" : "Close"}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Sticky Quick Call & Outcome Controls */}
        <div className="border-b border-slate-200 bg-slate-50 px-5 py-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {meetingUrl ? (
              <a
                href={meetingUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => onStartCallLogged(interview)}
                className={`${BTN_TEAL} text-xs py-1.5 px-3`}
              >
                <ExternalLink className="h-3.5 w-3.5" />
                {isAr ? "فتح رابط المكالمة" : "Open Call Link"}
              </a>
            ) : clientWaHref ? (
              <button
                type="button"
                onClick={() => {
                  onStartCallLogged(interview);
                  setComposerAudience("CLIENT");
                }}
                className={`${BTN_TEAL} text-xs py-1.5 px-3 cursor-pointer`}
              >
                <MessageCircle className="h-3.5 w-3.5" />
                {isAr ? "تذكير / واتساب العميل" : "Client WhatsApp"}
              </button>
            ) : null}

            {delegateWaHref && (
              <button
                type="button"
                onClick={() => setComposerAudience("DELEGATE")}
                className={`${BTN_SECONDARY} text-xs py-1.5 px-2.5 cursor-pointer`}
              >
                <MessageCircle className="h-3.5 w-3.5 text-[#167D83]" />
                {isAr ? "تذكير المندوب / المرشحة" : "Delegate WA"}
              </button>
            )}
          </div>

          {canEditOutcome && (
            <button
              type="button"
              onClick={() => onRecordOutcome(interview)}
              className={`${BTN_PRIMARY} text-xs py-1.5 px-3`}
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              {isAr ? "تسجيل النتيجة" : "Record Outcome"}
            </button>
          )}
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {/* Privacy Assurance Notice */}
          <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
            <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-[#167D83]" />
            <span>
              {isAr
                ? "عرض آمن أثناء المقابلة: رقم الجواز ومصدر السيرة الذاتية محجوبان تلقائياً."
                : "Safe interview view: passport number and CV source are automatically hidden."}
            </span>
          </div>

          {/* Schedule & Client Overview */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-white p-3.5 text-xs">
            <div>
              <div className="text-slate-500">{isAr ? "العميل" : "Client"}</div>
              <div className="mt-0.5 font-semibold text-[#17243A]">{interview.customerName}</div>
              <div className="mt-0.5 font-mono tabular-nums text-slate-600" dir="ltr">
                {interview.customerPhone || "-"}
              </div>
            </div>
            <div>
              <div className="text-slate-500">{isAr ? "الموعد الحالي والحالة" : "Current Slot & Status"}</div>
              <div className="mt-0.5 font-mono tabular-nums font-semibold text-[#17243A]" dir="ltr">
                {latest ? formatDateTime(latest.scheduledAt) : "-"}
              </div>
              <div className="mt-1">
                {latest && <StatusText status={latest.status} />}
              </div>
            </div>
            {tzHint && (
              <div className="sm:col-span-2 flex items-center gap-2 border-t border-slate-100 pt-2 text-[11px] text-slate-600">
                <Clock className="h-3.5 w-3.5 text-[#D69A36] shrink-0" />
                <span>
                  {isAr ? "الرياض:" : "Riyadh:"}{" "}
                  <strong dir="ltr" className="font-mono tabular-nums text-[#17243A]">{tzHint.riyadhTime}</strong>
                  {" · "}
                  {tzHint.candidateCity}:{" "}
                  <strong dir="ltr" className="font-mono tabular-nums text-[#167D83]">{tzHint.candidateTime}</strong>
                </span>
              </div>
            )}
          </div>

          {/* Candidate Highlights Strip (Flat 1px dividers, no pills) */}
          <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-slate-200 rounded-lg border border-slate-200 bg-white text-center">
            <div className="p-2.5">
              <div className="text-[11px] text-slate-500">{isAr ? "الفيديو التعريفي" : "Intro Video"}</div>
              <div className="mt-1 flex items-center justify-center gap-1 text-xs font-semibold">
                {interview.candidateHasVideo ? (
                  <>
                    <Video className="h-3.5 w-3.5 text-emerald-600" />
                    <span className="text-emerald-700">{isAr ? "متوفر" : "Available"}</span>
                  </>
                ) : (
                  <>
                    <VideoOff className="h-3.5 w-3.5 text-slate-400" />
                    <span className="text-slate-500">{isAr ? "غير مرفق" : "None"}</span>
                  </>
                )}
              </div>
            </div>
            <div className="p-2.5">
              <div className="text-[11px] text-slate-500">{isAr ? "التقييم الداخلي" : "Internal Score"}</div>
              <div className="mt-1 flex items-center justify-center gap-1 text-xs font-bold font-mono tabular-nums text-[#17243A]" dir="ltr">
                <Award className="h-3.5 w-3.5 text-[#D69A36]" />
                {interview.candidateInternalScore !== null ? `${interview.candidateInternalScore}/100` : "—"}
              </div>
            </div>
            <div className="p-2.5">
              <div className="text-[11px] text-slate-500">{isAr ? "الخبرة" : "Experience"}</div>
              <div className="mt-1 text-xs font-semibold text-[#17243A] tabular-nums">
                {interview.candidateExperienceYears} {isAr ? "سنوات" : "yrs"}
                {interview.candidateGccExperience ? (isAr ? " · خليج" : " · GCC") : ""}
              </div>
            </div>
            <div className="p-2.5">
              <div className="text-[11px] text-slate-500">{isAr ? "الحالة الطبية" : "Medical"}</div>
              <div className="mt-1 text-xs font-semibold">
                <StatusText status={interview.candidateMedicalStatus} />
              </div>
            </div>
          </div>

          {/* Skills Summary */}
          {interview.candidateSkills.length > 0 && (
            <div className="rounded-lg border border-slate-200 bg-white p-3.5">
              <div className="text-xs font-bold text-[#17243A] mb-1.5">
                {isAr ? "المهارات المسجّلة" : "Verified Skills"}
              </div>
              <div className="text-xs text-slate-700 leading-relaxed">
                {interview.candidateSkills.join("  ·  ")}
              </div>
            </div>
          )}

          {/* Safe Structured Markdown CV */}
          <div className="rounded-lg border border-slate-200 bg-white p-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2 mb-3">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#17243A]">
                <FileText className="h-4 w-4 text-[#167D83]" />
                <span>{isAr ? "ملخص السيرة الذاتية المنظّم (Markdown)" : "Structured Candidate CV (Markdown)"}</span>
              </div>
              <span dir="ltr" className="text-[11px] font-mono tabular-nums text-slate-500">
                {interview.candidateCode}
              </span>
            </div>
            <SafeMarkdownView content={interview.candidateSafeMarkdown} />
          </div>

          {/* Safe Documents (excluding Passports) */}
          {interview.candidateSafeDocuments.length > 0 && (
            <div className="rounded-lg border border-slate-200 bg-white p-3.5">
              <div className="text-xs font-bold text-[#17243A] mb-2">
                {isAr ? "المرفقات المتاحة للمرشحة (بدون الجواز)" : "Available Candidate Files (Excl. Passport)"}
              </div>
              <div className="divide-y divide-slate-100">
                {interview.candidateSafeDocuments.map((doc) => (
                  <div key={doc.id} className="flex items-center justify-between py-1.5 text-xs">
                    <span className="truncate text-slate-700">{doc.fileName}</span>
                    <a
                      href={`/api/v1/documents/${doc.id}/download`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="shrink-0 text-[#167D83] hover:underline font-medium ms-2"
                    >
                      {isAr ? "فتح" : "Open"}
                    </a>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      <InterviewReminderComposerModal
        open={Boolean(composerAudience)}
        interview={interview}
        officeName={officeName}
        initialAudience={composerAudience || "CLIENT"}
        onClose={() => setComposerAudience(null)}
      />
    </div>
  );
}
