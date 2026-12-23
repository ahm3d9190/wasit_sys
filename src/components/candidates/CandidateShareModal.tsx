import React, { useState } from "react";
import { Check, Copy, ExternalLink, MessageCircle, ShieldCheck } from "lucide-react";
import { BTN_SECONDARY, Modal } from "../ui";
import {
  buildClientSafeCandidateShareText,
  buildSafeWhatsAppShareLink,
  type EnrichedCandidate,
  type OfficeBrandingSummary,
} from "../../lib/candidatesSmartFilter";

interface CandidateShareModalProps {
  open: boolean;
  candidate: EnrichedCandidate | null;
  office: OfficeBrandingSummary | null;
  hideFinancialAmounts: boolean;
  lang: "ar" | "en";
  portfolioCount?: number;
  onClose: () => void;
}

export function CandidateShareModal({
  open,
  candidate,
  office,
  hideFinancialAmounts,
  lang,
  portfolioCount = 0,
  onClose,
}: CandidateShareModalProps) {
  const t = (ar: string, en: string) => (lang === "ar" ? ar : en);
  const [copied, setCopied] = useState(false);

  if (!candidate) return null;

  const shareText = buildClientSafeCandidateShareText({
    candidate,
    officeName: lang === "ar" ? office?.nameAr : office?.nameEn,
    lang,
    hideFinancialAmounts,
    portfolioCount,
  });
  const waHref = buildSafeWhatsAppShareLink(shareText);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(shareText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failures in restricted frames
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t("بطاقة عرض آمنة للعميل", "Client-Safe Candidate Share Card")}
      subtitle={candidate.fullName}
      maxWidth="max-w-xl"
    >
      <div className="space-y-4">
        <div className="flex items-start gap-2.5 bg-emerald-50 border border-emerald-200 rounded-xl px-3.5 py-2.5 text-xs text-emerald-900">
          <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
          <span>
            {t(
              "تم حجب رقم جواز السفر وبيانات التواصل والمصدر والرموز الداخلية تلقائياً لحماية خصوصية المرشح والمكتب قبل المشاركة مع العميل.",
              "Passport number, contact details, external source, and internal codes are automatically omitted for safe client sharing."
            )}
          </span>
        </div>

        <pre className="whitespace-pre-wrap break-words font-sans text-xs sm:text-sm bg-slate-50 border border-slate-200 rounded-xl p-4 text-[#17243A] leading-relaxed">
          {shareText}
        </pre>

        <div className="flex flex-wrap items-center justify-end gap-2">
          <button type="button" onClick={onClose} className={BTN_SECONDARY}>
            {t("إغلاق", "Close")}
          </button>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold shadow-sm transition-all duration-150"
          >
            {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
            <span>{copied ? t("تم النسخ بنجاح", "Copied") : t("نسخ الملخص", "Copy Summary")}</span>
          </button>
          <a
            href={waHref}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
          >
            <MessageCircle className="w-4 h-4" />
            <span>{t("مشاركة عبر واتساب", "Share via WhatsApp")}</span>
            <ExternalLink className="w-3.5 h-3.5 opacity-80" />
          </a>
        </div>
      </div>
    </Modal>
  );
}
