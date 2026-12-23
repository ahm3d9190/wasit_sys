import React, { useState } from "react";
import { Check, Copy, Edit3, FileText, ShieldCheck } from "lucide-react";
import { BTN_PRIMARY, BTN_SECONDARY, Modal } from "../ui";
import type { EnrichedCandidate } from "../../lib/candidatesSmartFilter";

interface CandidateMarkdownModalProps {
  open: boolean;
  candidate: EnrichedCandidate | null;
  lang: "ar" | "en";
  canManage: boolean;
  onClose: () => void;
  onEdit: (candidate: EnrichedCandidate) => void;
}

/**
 * Safely renders inline **bold** segments without using dangerouslySetInnerHTML.
 */
function renderInlineBold(text: string): React.ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={idx} className="font-bold text-[#17243A]">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

export function CandidateMarkdownModal({
  open,
  candidate,
  lang,
  canManage,
  onClose,
  onEdit,
}: CandidateMarkdownModalProps) {
  const t = (ar: string, en: string) => (lang === "ar" ? ar : en);
  const [copied, setCopied] = useState(false);

  const markdown = candidate?.cvMarkdown || "";
  const lines = markdown.split("\n");

  const handleCopy = async () => {
    if (!markdown) return;
    try {
      await navigator.clipboard.writeText(markdown);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failures in restricted frames
    }
  };

  return (
    <Modal
      open={open && Boolean(candidate)}
      onClose={onClose}
      title={t("معاينة السيرة الذاتية المفرّغة (Markdown)", "Parsed CV Preview (Markdown)")}
      subtitle={
        candidate
          ? `${candidate.fullName} · ${candidate.code}${candidate.cvFileName ? ` · ${candidate.cvFileName}` : ""}`
          : ""
      }
      maxWidth="max-w-3xl"
    >
      {candidate && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5">
            <div className="flex items-center gap-2 text-xs text-slate-600">
              <ShieldCheck className="w-4 h-4 text-[#167D83] shrink-0" />
              <span>
                {t(
                  "عرض منسّق وآمن لمحتوى السيرة الذاتية المفرّغ بصيغة Markdown مع حماية أرقام الجوازات.",
                  "Structured, safe Markdown rendering of the parsed CV with passport protection."
                )}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? t("تم النسخ", "Copied") : t("نسخ Markdown", "Copy Markdown")}</span>
              </button>
              {canManage && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onEdit(candidate);
                  }}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#167D83] hover:bg-[#12676C] text-white text-xs font-semibold"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>{t("تعديل السيرة", "Edit CV")}</span>
                </button>
              )}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-5 max-h-[60vh] overflow-y-auto space-y-2 leading-relaxed text-sm text-slate-700">
            {lines.length === 0 || !markdown.trim() ? (
              <div className="text-center py-8 text-slate-400 text-xs flex flex-col items-center gap-2">
                <FileText className="w-7 h-7 opacity-40" />
                <span>{t("لا يوجد نص سيرة ذاتية مفرّغ بعد.", "No parsed CV Markdown available yet.")}</span>
              </div>
            ) : (
              lines.map((rawLine, idx) => {
                const line = rawLine.trim();
                if (!line) return <div key={idx} className="h-1.5" />;

                if (line.startsWith("# ")) {
                  return (
                    <h2
                      key={idx}
                      className="text-lg font-extrabold text-[#17243A] border-b border-slate-200 pb-2 mb-2"
                    >
                      {line.slice(2)}
                    </h2>
                  );
                }
                if (line.startsWith("## ")) {
                  return (
                    <h3
                      key={idx}
                      className="text-sm font-extrabold text-[#167D83] pt-3 pb-1 flex items-center gap-2 border-b border-teal-100"
                    >
                      <span className="w-1.5 h-4 rounded-full bg-[#D69A36] inline-block shrink-0" />
                      <span>{line.slice(3)}</span>
                    </h3>
                  );
                }
                if (line.startsWith("### ")) {
                  return (
                    <h4 key={idx} className="text-xs font-bold text-[#17243A] pt-2">
                      {line.slice(4)}
                    </h4>
                  );
                }
                if (line.startsWith("> ")) {
                  return (
                    <div
                      key={idx}
                      className="border-s-4 border-[#D69A36] bg-amber-50/70 rounded-e-lg px-3 py-2 text-xs font-medium text-amber-900 mt-2"
                    >
                      {renderInlineBold(line.slice(2))}
                    </div>
                  );
                }
                if (line.startsWith("- ") || line.startsWith("* ")) {
                  return (
                    <div key={idx} className="flex items-start gap-2 text-xs sm:text-sm ps-1">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#167D83] mt-2 shrink-0" />
                      <span className="break-words min-w-0 flex-1">{renderInlineBold(line.slice(2))}</span>
                    </div>
                  );
                }
                return (
                  <p key={idx} className="text-xs sm:text-sm text-slate-700 break-words">
                    {renderInlineBold(line)}
                  </p>
                );
              })
            )}
          </div>

          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} className={BTN_SECONDARY}>
              {t("إغلاق", "Close")}
            </button>
            {canManage && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onEdit(candidate);
                }}
                className={BTN_PRIMARY}
              >
                <Edit3 className="w-4 h-4" />
                <span>{t("تحرير البيانات والنص", "Edit Details & Markdown")}</span>
              </button>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}
