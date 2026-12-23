import React, { useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import type { AiActionProposal } from "../../shared/aiTypes.ts";
import { apiRequest, ApiError, generateIdempotencyKey } from "../../lib/api.ts";
import { useI18n } from "../../i18n.tsx";

interface AiApprovalCardProps {
  proposal: AiActionProposal;
  onUpdated: (updated: AiActionProposal) => void;
  onToast?: (tone: "success" | "error" | "info", message: string) => void;
}

export function AiApprovalCard({ proposal, onUpdated, onToast }: AiApprovalCardProps) {
  const { lang, isRtl, t } = useI18n();
  const [reason, setReason] = useState("");
  const [confirmedCode, setConfirmedCode] = useState("");
  const [submitting, setSubmitting] = useState<"approve" | "reject" | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [idemKey] = useState(() => generateIdempotencyKey());

  const isL4 = proposal.approvalLevel === "L4";
  const isExpired =
    proposal.status === "EXPIRED" ||
    (proposal.status === "PENDING" && new Date(proposal.expiresAt) <= new Date());
  const isPending = proposal.status === "PENDING" && !isExpired;
  const DiffArrow = isRtl ? ArrowLeft : ArrowRight;

  const handleApprove = async () => {
    setLocalError(null);
    if (isL4 && proposal.reasonRequired && reason.trim().length < 4) {
      setLocalError(
        t(
          "يرجى كتابة مبرر واضح (4 أحرف على الأقل) قبل اعتماد العملية الحساسة.",
          "Please provide a clear justification (at least 4 characters) before approving."
        )
      );
      return;
    }
    if (
      isL4 &&
      proposal.confirmationCodeRequired &&
      confirmedCode.trim().toUpperCase() !== proposal.targetCode.trim().toUpperCase()
    ) {
      setLocalError(
        t(
          `يرجى كتابة كود السجل للتأكيد الثانوي: ${proposal.targetCode}`,
          `Please type the exact record code to confirm: ${proposal.targetCode}`
        )
      );
      return;
    }

    setSubmitting("approve");
    try {
      const res = await apiRequest<{ proposal: AiActionProposal }>(
        `/ai/proposals/${proposal.id}/approve`,
        {
          method: "POST",
          idempotencyKey: idemKey,
          body: {
            reason: reason.trim() || undefined,
            confirmedCode: confirmedCode.trim() || undefined,
          },
        }
      );
      onUpdated(res.proposal);
      onToast?.(
        "success",
        lang === "ar"
          ? res.proposal.executionResult?.messageAr || "تم اعتماد وتنفيذ العملية بنجاح"
          : res.proposal.executionResult?.messageEn || "Action approved and executed"
      );
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : t("تعذر تنفيذ الاعتماد حالياً", "Unable to execute approval");
      setLocalError(msg);
      onToast?.("error", msg);
    } finally {
      setSubmitting(null);
    }
  };

  const handleReject = async () => {
    setLocalError(null);
    setSubmitting("reject");
    try {
      const res = await apiRequest<{ proposal: AiActionProposal }>(
        `/ai/proposals/${proposal.id}/reject`,
        {
          method: "POST",
          body: { reason: reason.trim() || undefined },
        }
      );
      onUpdated(res.proposal);
      onToast?.("info", t("تم إلغاء المقترح دون إجراء أي تعديل", "Proposal cancelled with no changes"));
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.message : t("تعذر إلغاء المقترح", "Failed to cancel proposal");
      setLocalError(msg);
    } finally {
      setSubmitting(null);
    }
  };

  const borderTone =
    proposal.status === "EXECUTED"
      ? "border-emerald-300 bg-emerald-50/40"
      : proposal.status === "REJECTED" || isExpired || proposal.status === "FAILED"
        ? "border-slate-200 bg-slate-50/80"
        : isL4
          ? "border-amber-400 bg-amber-50/40"
          : "border-[#167D83]/45 bg-white";

  return (
    <div className={`mt-2.5 rounded-xl border-2 overflow-hidden shadow-xs ${borderTone}`}>
      {/* Header */}
      <div
        className={`px-3.5 py-2.5 border-b flex items-center justify-between gap-2 ${
          isL4
            ? "bg-amber-50 border-amber-200/80"
            : proposal.status === "EXECUTED"
              ? "bg-emerald-50 border-emerald-200/80"
              : "bg-[#F0F8F8] border-[#167D83]/20"
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          {isL4 ? (
            <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0" />
          ) : (
            <ShieldCheck className="w-4 h-4 text-[#167D83] shrink-0" />
          )}
          <div className="min-w-0">
            <div className="text-xs font-bold text-[#17243A] truncate">
              {lang === "ar" ? proposal.titleAr : proposal.titleEn}
            </div>
            <div className="text-[11px] text-slate-600 truncate">
              {lang === "ar" ? proposal.summaryAr : proposal.summaryEn}
            </div>
          </div>
        </div>
        <span
          className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded shrink-0 ${
            isL4 ? "bg-amber-200/80 text-amber-950" : "bg-[#17243A] text-white"
          }`}
        >
          {proposal.approvalLevel}
        </span>
      </div>

      {/* Before / After Diff Preview */}
      <div className="p-3 space-y-2.5">
        <div className="bg-white border border-slate-200/80 rounded-lg divide-y divide-slate-100">
          {proposal.diff.map((row, idx) => (
            <div key={idx} className="px-3 py-2 text-xs flex flex-wrap items-center justify-between gap-2">
              <span className="text-slate-500 font-semibold">
                {lang === "ar" ? row.fieldAr : row.fieldEn}
              </span>
              <div className="flex items-center gap-2 font-medium">
                <span className="text-slate-400 line-through">{row.before}</span>
                <DiffArrow className="w-3.5 h-3.5 text-[#167D83] shrink-0" />
                <span className="text-[#17243A] font-bold">{row.after}</span>
              </div>
            </div>
          ))}
        </div>

        {/* L4 Mandatory Justification + Secondary Code Confirmation */}
        {isPending && isL4 && (
          <div className="space-y-2 pt-1">
            <div className="text-[11px] font-semibold text-amber-900 flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>
                {t(
                  "عملية حساسة (Level 4): تتطلب توثيق المبرر وتأكيد كود السجل قبل التنفيذ.",
                  "Sensitive Operation (Level 4): Requires justification and record code confirmation."
                )}
              </span>
            </div>
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={t("اكتب سبب ومبرر تنفيذ هذه العملية...", "Enter mandatory justification reason...")}
              className="w-full text-xs bg-white border border-amber-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-amber-400/40"
            />
            {proposal.confirmationCodeRequired && (
              <input
                type="text"
                dir="ltr"
                value={confirmedCode}
                onChange={(e) => setConfirmedCode(e.target.value)}
                placeholder={t(
                  `للتأكيد اكتب الكود: ${proposal.targetCode}`,
                  `Type ${proposal.targetCode} to confirm`
                )}
                className="w-full text-xs font-mono bg-white border border-amber-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-amber-400/40"
              />
            )}
          </div>
        )}

        {localError && (
          <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
            {localError}
          </div>
        )}

        {/* Action Buttons or Final Verified State */}
        {isPending ? (
          <div className="flex items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-2 flex-1">
              <button
                type="button"
                disabled={submitting !== null}
                onClick={() => void handleApprove()}
                className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold text-white transition-colors cursor-pointer disabled:opacity-60 ${
                  isL4
                    ? "bg-amber-700 hover:bg-amber-800"
                    : "bg-[#167D83] hover:bg-[#12666B]"
                }`}
              >
                {submitting === "approve" ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                )}
                <span>{t("اعتماد وتنفيذ", "Approve & Execute")}</span>
              </button>
              <button
                type="button"
                disabled={submitting !== null}
                onClick={() => void handleReject()}
                className="px-3 py-2 rounded-lg text-xs font-semibold border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer disabled:opacity-60"
              >
                {submitting === "reject" ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  t("إلغاء", "Cancel")
                )}
              </button>
            </div>
          </div>
        ) : proposal.status === "EXECUTED" && proposal.executionResult ? (
          <div className="flex items-start gap-2 text-xs text-emerald-800 bg-emerald-100/70 border border-emerald-200 rounded-lg px-3 py-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <div className="font-bold">
                {lang === "ar"
                  ? proposal.executionResult.messageAr
                  : proposal.executionResult.messageEn}
              </div>
              {proposal.executionResult.auditSequenceNumber && (
                <div className="text-[11px] font-mono text-emerald-700 mt-0.5">
                  {t("موثَّق في سجل التدقيق رقم", "Verified in Audit Log")} #
                  {proposal.executionResult.auditSequenceNumber}
                </div>
              )}
            </div>
          </div>
        ) : proposal.status === "REJECTED" ? (
          <div className="flex items-center gap-2 text-xs text-slate-600 bg-slate-100 rounded-lg px-3 py-2">
            <XCircle className="w-4 h-4 text-slate-400 shrink-0" />
            <span>{t("تم إلغاء هذا المقترح — لم يجرِ أي تعديل على بيانات النظام.", "Proposal cancelled — no changes were made.")}</span>
          </div>
        ) : (
          <div className="flex items-center gap-2 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
            <Clock className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              {t(
                "انتهت صلاحية هذا المقترح أو تغيّرت حالة السجل — يرجى إعادة الطلب للمراجعة.",
                "This proposal expired or the record changed — please request a fresh preview."
              )}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
