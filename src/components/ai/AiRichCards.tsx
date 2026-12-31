import React, { useState } from "react";
import {
  ArrowUpLeft,
  ArrowUpRight,
  Check,
  Clock,
  Copy,
  FileText,
  Scale,
  ShieldCheck,
  Users,
  Wallet,
} from "lucide-react";
import type { AiRichCard } from "../../shared/aiTypes.ts";
import { useI18n, type SectionKey } from "../../i18n.tsx";
import { StatusText, formatDate, formatSar } from "../ui.tsx";

interface AiRichCardsProps {
  cards: AiRichCard[];
  onJumpToSection: (section: SectionKey) => void;
  onToast?: (tone: "success" | "error" | "info", message: string) => void;
  canSendToReports?: boolean;
  maskFinancials?: boolean;
  onSendToReports?: (title: string, body: string) => void;
}

export function AiRichCards({
  cards,
  onJumpToSection,
  onToast,
  canSendToReports = false,
  maskFinancials = false,
  onSendToReports,
}: AiRichCardsProps) {
  const { lang, isRtl, t } = useI18n();
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const JumpIcon = isRtl ? ArrowUpLeft : ArrowUpRight;

  const handleCopyDraft = async (idx: number, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedIdx(idx);
      onToast?.("success", t("تم نسخ المسودة بنجاح", "Draft copied to clipboard"));
      setTimeout(() => setCopiedIdx((prev) => (prev === idx ? null : prev)), 2200);
    } catch {
      onToast?.("error", t("تعذر النسخ التلقائي — يرجى التحديد والنسخ يدوياً", "Unable to copy automatically"));
    }
  };

  return (
    <div className="space-y-3 mt-2.5">
      {cards.map((card, idx) => {
        if (card.type === "CANDIDATE_LIST") {
          return (
            <div
              key={`card-${idx}`}
              className="bg-white border border-slate-200/90 rounded-xl overflow-hidden shadow-xs"
            >
              <div className="px-3.5 py-2.5 bg-[#F2F5F8] border-b border-slate-200/80 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-[#17243A]">
                    <Users className="w-3.5 h-3.5 text-[#167D83] shrink-0" />
                    <span className="truncate">{lang === "ar" ? card.titleAr : card.titleEn}</span>
                  </div>
                  {(card.subtitleAr || card.subtitleEn) && (
                    <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                      {lang === "ar" ? card.subtitleAr : card.subtitleEn}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => onJumpToSection("candidates")}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#167D83] hover:text-[#12666B] shrink-0 cursor-pointer"
                >
                  <span>{t("فتح القسم", "Open")}</span>
                  <JumpIcon className="w-3 h-3" />
                </button>
              </div>
              <div className="divide-y divide-slate-100">
                {card.items.map((cand) => (
                  <div key={cand.id} className="p-3 hover:bg-slate-50/70 transition-colors">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-bold text-[#17243A]">{cand.fullName}</span>
                          <span className="text-[10px] font-mono text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded" dir="ltr">
                            {cand.code}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-600 mt-1">
                          {cand.profession} · {cand.nationality} · {cand.age} {t("سنة", "yrs")} ·{" "}
                          {cand.experienceYears} {t("سنوات خبرة", "yrs exp")}
                          {cand.gccExperience ? ` · ${t("خبرة خليجية", "GCC Exp")}` : ""}
                        </div>
                      </div>
                      {typeof cand.matchScore === "number" && (
                        <div className="text-end shrink-0">
                          <div className="text-sm font-bold font-mono text-[#167D83] tabular-nums">
                            {cand.matchScore}%
                          </div>
                          <div className="text-[10px] text-slate-400">{t("تطابق", "Match")}</div>
                        </div>
                      )}
                    </div>
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <div className="flex items-center gap-3">
                        <StatusText status={cand.status} />
                        <span className="font-mono text-slate-600 tabular-nums">
                          {formatSar(cand.expectedSalarySar, lang)}
                        </span>
                        <span className="font-mono text-slate-400" dir="ltr" title={t("جواز مقنّع أمنياً", "Masked Passport")}>
                          {cand.passportMasked}
                        </span>
                      </div>
                      {cand.internalInterviewScore !== null && (
                        <span className="text-[11px] font-mono text-slate-500">
                          {t("المقابلة:", "Score:")} {cand.internalInterviewScore}/100
                        </span>
                      )}
                    </div>
                    {cand.matchReasonsAr && cand.matchReasonsAr.length > 0 && (
                      <div className="mt-1.5 text-[11px] text-emerald-700 leading-relaxed">
                        ✓ {(lang === "ar" ? cand.matchReasonsAr : cand.matchReasonsEn || cand.matchReasonsAr).slice(0, 3).join(" · ")}
                      </div>
                    )}
                    {cand.mismatchReasonsAr && cand.mismatchReasonsAr.length > 0 && (
                      <div className="mt-0.5 text-[11px] text-amber-700 leading-relaxed">
                        ! {(lang === "ar" ? cand.mismatchReasonsAr : cand.mismatchReasonsEn || cand.mismatchReasonsAr).slice(0, 2).join(" · ")}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          );
        }

        if (card.type === "CANDIDATE_COMPARE") {
          return (
            <div
              key={`card-${idx}`}
              className="bg-white border border-slate-200/90 rounded-xl overflow-hidden shadow-xs"
            >
              <div className="px-3.5 py-2.5 bg-[#F2F5F8] border-b border-slate-200/80 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#17243A]">
                  <Scale className="w-3.5 h-3.5 text-[#167D83]" />
                  <span>{lang === "ar" ? card.titleAr : card.titleEn}</span>
                </div>
                <button
                  type="button"
                  onClick={() => onJumpToSection("candidates")}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#167D83] hover:text-[#12666B] cursor-pointer"
                >
                  <span>{t("المرشحون", "Candidates")}</span>
                  <JumpIcon className="w-3 h-3" />
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-start">
                  <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="py-2 px-2.5 text-start font-semibold">{t("المرشح", "Candidate")}</th>
                      <th className="py-2 px-2.5 text-start font-semibold">{t("الجنسية/المهنة", "Nat / Role")}</th>
                      <th className="py-2 px-2.5 text-start font-semibold">{t("العمر/الخبرة", "Age / Exp")}</th>
                      <th className="py-2 px-2.5 text-start font-semibold">{t("الراتب", "Salary")}</th>
                      <th className="py-2 px-2.5 text-start font-semibold">{t("التقييم", "Score")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {card.items.map((c) => (
                      <tr key={c.id} className="hover:bg-slate-50/70">
                        <td className="py-2 px-2.5">
                          <div className="font-bold text-[#17243A]">{c.fullName}</div>
                          <div className="font-mono text-[10px] text-slate-400" dir="ltr">{c.code}</div>
                        </td>
                        <td className="py-2 px-2.5 text-slate-700">
                          <div>{c.nationality}</div>
                          <div className="text-[11px] text-slate-500">{c.profession}</div>
                        </td>
                        <td className="py-2 px-2.5 text-slate-700 tabular-nums">
                          {c.age} / {c.experienceYears} {t("س", "y")}
                          {c.gccExperience && (
                            <div className="text-[10px] text-[#167D83] font-semibold">
                              {t("خبرة خليجية", "GCC")}
                            </div>
                          )}
                        </td>
                        <td className="py-2 px-2.5 font-mono text-[#17243A] tabular-nums">
                          {formatSar(c.expectedSalarySar, lang)}
                        </td>
                        <td className="py-2 px-2.5 font-mono font-bold text-[#167D83] tabular-nums">
                          {c.internalInterviewScore !== null ? `${c.internalInterviewScore}/100` : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          );
        }

        if (card.type === "REQUEST_SUMMARY") {
          return (
            <div
              key={`card-${idx}`}
              className="bg-white border border-slate-200/90 rounded-xl overflow-hidden shadow-xs"
            >
              <div className="px-3.5 py-2.5 bg-[#F2F5F8] border-b border-slate-200/80 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#17243A]">
                  <FileText className="w-3.5 h-3.5 text-[#167D83]" />
                  <span>{lang === "ar" ? card.titleAr : card.titleEn}</span>
                </div>
                <button
                  type="button"
                  onClick={() => onJumpToSection("requests")}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#167D83] hover:text-[#12666B] cursor-pointer"
                >
                  <span>{t("فتح الطلبات", "Requests")}</span>
                  <JumpIcon className="w-3 h-3" />
                </button>
              </div>
              <div className="divide-y divide-slate-100">
                {card.items.map((r) => (
                  <div key={r.id} className="p-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-mono text-xs font-bold text-[#17243A]" dir="ltr">
                          {r.code}
                        </span>
                        <span className="text-xs text-slate-700 truncate">{r.customerName}</span>
                      </div>
                      <StatusText status={r.status} />
                    </div>
                    <div className="text-[11px] text-slate-500 mt-1 truncate">{r.professionsSummary}</div>
                    <div className="mt-2 grid grid-cols-4 gap-1.5 text-center bg-slate-50 rounded-lg p-1.5 border border-slate-100">
                      <div>
                        <div className="text-[10px] text-slate-400">ERQ</div>
                        <div className="text-xs font-bold font-mono text-[#17243A]">{r.erq}</div>
                      </div>
                      <div>
                        <div className="text-[10px] text-slate-400">AAQ</div>
                        <div className="text-xs font-bold font-mono text-[#167D83]">{r.aaq}</div>
                      </div>
                      <div>
                        <div className="text-[10px] text-slate-400">DHQ</div>
                        <div className="text-xs font-bold font-mono text-emerald-700">{r.dhq}</div>
                      </div>
                      <div>
                        <div className="text-[10px] text-slate-400">RUQ</div>
                        <div className={`text-xs font-bold font-mono ${r.ruq > 0 ? "text-amber-700" : "text-slate-500"}`}>
                          {r.ruq}
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          );
        }

        if (card.type === "PROCEDURE_DELAYS") {
          return (
            <div
              key={`card-${idx}`}
              className="bg-white border border-slate-200/90 rounded-xl overflow-hidden shadow-xs"
            >
              <div className="px-3.5 py-2.5 bg-[#F2F5F8] border-b border-slate-200/80 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#17243A]">
                  <Clock className="w-3.5 h-3.5 text-[#167D83]" />
                  <span>{lang === "ar" ? card.titleAr : card.titleEn}</span>
                </div>
                <button
                  type="button"
                  onClick={() => onJumpToSection("procedures")}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#167D83] hover:text-[#12666B] cursor-pointer"
                >
                  <span>{t("الإجراءات الخارجية", "Procedures")}</span>
                  <JumpIcon className="w-3 h-3" />
                </button>
              </div>
              <div className="divide-y divide-slate-100">
                {card.items.map((p) => (
                  <div key={p.id} className="p-3 flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-bold text-[#17243A]" dir="ltr">
                          {p.code}
                        </span>
                        <span className="text-xs font-semibold text-slate-800 truncate">
                          {p.candidateName}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                        {t("العميل:", "Client:")} {p.customerName}
                        {p.visaNumber ? ` · ${t("تأشيرة:", "Visa:")} ${p.visaNumber}` : ""}
                      </div>
                      <div className="mt-1.5">
                        <StatusText status={p.stage} />
                      </div>
                    </div>
                    <div className="text-end shrink-0">
                      <div
                        className={`text-xs font-mono font-bold tabular-nums ${
                          p.isDelayed ? "text-rose-700" : "text-slate-600"
                        }`}
                      >
                        {p.hoursSinceUpdate}h
                      </div>
                      {p.isDelayed && (
                        <div className="text-[10px] font-semibold text-rose-600">
                          {t("متأخر", "Delayed")}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          );
        }

        if (card.type === "FINANCE_SNAPSHOT") {
          if (maskFinancials) return null;
          const f = card.data;
          return (
            <div
              key={`card-${idx}`}
              className="bg-white border border-slate-200/90 rounded-xl overflow-hidden shadow-xs"
            >
              <div className="px-3.5 py-2.5 bg-[#F2F5F8] border-b border-slate-200/80 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#17243A]">
                  <Wallet className="w-3.5 h-3.5 text-[#167D83]" />
                  <span>{lang === "ar" ? card.titleAr : card.titleEn}</span>
                </div>
                <button
                  type="button"
                  onClick={() => onJumpToSection("finance")}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#167D83] hover:text-[#12666B] cursor-pointer"
                >
                  <span>{t("الحسابات", "Finance")}</span>
                  <JumpIcon className="w-3 h-3" />
                </button>
              </div>
              <div className="p-3 space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <div className="bg-slate-50 border border-slate-100 rounded-lg p-2.5">
                    <div className="text-[10px] text-slate-500">{t("إجمالي المفوتر", "Total Invoiced")}</div>
                    <div className="text-sm font-bold font-mono text-[#17243A] mt-0.5 tabular-nums">
                      {formatSar(f.totalInvoicedSar, lang)}
                    </div>
                  </div>
                  <div className="bg-emerald-50/70 border border-emerald-200/60 rounded-lg p-2.5">
                    <div className="text-[10px] text-emerald-700">{t("إجمالي المحصّل", "Total Collected")}</div>
                    <div className="text-sm font-bold font-mono text-emerald-800 mt-0.5 tabular-nums">
                      {formatSar(f.totalCollectedSar, lang)}
                    </div>
                  </div>
                  <div className="bg-amber-50/70 border border-amber-200/60 rounded-lg p-2.5">
                    <div className="text-[10px] text-amber-800">{t("المتبقي غير المحصّل", "Outstanding")}</div>
                    <div className="text-sm font-bold font-mono text-amber-900 mt-0.5 tabular-nums">
                      {formatSar(f.totalOutstandingSar, lang)}
                    </div>
                  </div>
                  <div className="bg-[#F0F8F8] border border-[#167D83]/20 rounded-lg p-2.5">
                    <div className="text-[10px] text-[#167D83]">{t("صافي الفائض التشغيلي", "Net Surplus")}</div>
                    <div className="text-sm font-bold font-mono text-[#17243A] mt-0.5 tabular-nums">
                      {formatSar(f.netSurplusSar, lang)}
                    </div>
                  </div>
                </div>
                {f.overdueInvoices.length > 0 && (
                  <div className="border-t border-slate-100 pt-2">
                    <div className="text-[11px] font-bold text-[#17243A] mb-1.5">
                      {t("الفواتير غير المسددة بالكامل", "Unpaid Invoices")} ({f.unpaidInvoicesCount})
                    </div>
                    <div className="space-y-1.5">
                      {f.overdueInvoices.map((inv) => (
                        <div
                          key={inv.code}
                          className="flex items-center justify-between text-[11px] bg-slate-50 px-2.5 py-1.5 rounded-lg"
                        >
                          <div className="min-w-0">
                            <span className="font-mono font-bold text-[#17243A]" dir="ltr">
                              {inv.code}
                            </span>
                            <span className="text-slate-600 ms-2">{inv.customerName}</span>
                          </div>
                          <div className="text-end shrink-0">
                            <span className="font-mono font-bold text-amber-800">
                              {formatSar(inv.remainingSar, lang)}
                            </span>
                            <span className="text-[10px] text-slate-400 ms-1.5">
                              {formatDate(inv.dueDate, lang)}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          );
        }

        if (card.type === "MESSAGE_DRAFT") {
          const d = card.data;
          const isCopied = copiedIdx === idx;
          return (
            <div
              key={`card-${idx}`}
              className="bg-white border border-[#167D83]/35 rounded-xl overflow-hidden shadow-xs"
            >
              <div className="px-3.5 py-2.5 bg-[#F0F8F8] border-b border-[#167D83]/20 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-[#17243A] truncate">
                    {lang === "ar" ? card.titleAr : card.titleEn}
                  </div>
                  <div className="text-[11px] text-slate-600 truncate">
                    {t("المستلم:", "Recipient:")} {d.recipientName}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopyDraft(idx, d.body)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#167D83] hover:bg-[#12666B] text-white text-[11px] font-semibold transition-colors cursor-pointer shrink-0"
                >
                  {isCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{isCopied ? t("تم النسخ", "Copied") : t("نسخ المسودة", "Copy Draft")}</span>
                </button>
              </div>
              <div className="p-3">
                <pre className="whitespace-pre-wrap font-sans text-xs text-slate-800 leading-relaxed bg-slate-50 border border-slate-200/70 rounded-lg p-3">
                  {d.body}
                </pre>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-[11px] text-emerald-700">
                    <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {t(
                        "مسودة للمراجعة والنسخ اليدوي فقط — تم فحصها لمنع أرقام الجوازات والآيبان ولا تُرسل تلقائياً.",
                        "Manual review & copy only — scrubbed for passport/IBAN safety and never auto-sent."
                      )}
                    </span>
                  </div>
                  {canSendToReports && onSendToReports && (
                    <button
                      type="button"
                      onClick={() =>
                        onSendToReports(
                          lang === "ar" ? card.titleAr : card.titleEn,
                          d.body
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-[11px] font-semibold shadow-sm transition-all duration-150 cursor-pointer shrink-0"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>
                        {t("إرسال إلى محرر التقارير الرسمية", "Send to Official Reports Editor")}
                      </span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        }

        if (card.type === "KPI_METRICS") {
          return (
            <div
              key={`card-${idx}`}
              className="bg-white border border-slate-200/90 rounded-xl p-3 shadow-xs"
            >
              <div className="text-xs font-bold text-[#17243A] mb-2">
                {lang === "ar" ? card.titleAr : card.titleEn}
              </div>
              <div className="grid grid-cols-2 gap-2">
                {card.items.map((item, k) => (
                  <div key={k} className="bg-slate-50 border border-slate-100 rounded-lg p-2">
                    <div className="text-[10px] text-slate-500">
                      {lang === "ar" ? item.labelAr : item.labelEn}
                    </div>
                    <div className="text-sm font-bold font-mono text-[#17243A] mt-0.5 tabular-nums">
                      {item.value}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          );
        }

        return null;
      })}
    </div>
  );
}
