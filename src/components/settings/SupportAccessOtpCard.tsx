import React, { useEffect, useState } from "react";
import { Check, Clock, Copy, KeyRound, ShieldCheck, XCircle } from "lucide-react";
import { apiRequest } from "../../lib/api.ts";
import { useI18n } from "../../i18n";

interface ActiveSupportSessionItem {
  sessionId: string;
  grantedByName: string;
  createdAt: string;
  expiresAt: string;
}

interface SupportAccessOtpCardProps {
  onFeedback: (msg: string, tone?: "success" | "error") => void;
}

/**
 * Consent-Based Temporary Support Access Card
 * Visible ONLY inside Settings -> Security for Office Owner, General Manager, or Supervisor.
 * Generates a single-use 6-digit OTP expiring in 15 minutes and lets the manager revoke active support sessions anytime.
 */
export function SupportAccessOtpCard({ onFeedback }: SupportAccessOtpCardProps) {
  const { t } = useI18n();
  const [loading, setLoading] = useState(false);
  const [generatedCode, setGeneratedCode] = useState<string | null>(null);
  const [codeExpiresAt, setCodeExpiresAt] = useState<string | null>(null);
  const [activeSessions, setActiveSessions] = useState<ActiveSupportSessionItem[]>([]);
  const [hasActiveOtp, setHasActiveOtp] = useState(false);
  const [copied, setCopied] = useState(false);

  const loadStatus = async () => {
    try {
      const res = await apiRequest<{
        hasActiveOtp: boolean;
        activeOtpExpiresAt: string | null;
        activeSessions: ActiveSupportSessionItem[];
      }>("/account/support-access/status", { skipOfflineCache: true });
      setHasActiveOtp(res.hasActiveOtp);
      if (res.activeOtpExpiresAt && !codeExpiresAt) {
        setCodeExpiresAt(res.activeOtpExpiresAt);
      }
      setActiveSessions(res.activeSessions || []);
    } catch {
      // Silently ignore if unauthorized
    }
  };

  useEffect(() => {
    void loadStatus();
  }, []);

  const handleGenerate = async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ code: string; expiresAt: string; message: string }>(
        "/account/support-access/generate-otp",
        { method: "POST" }
      );
      setGeneratedCode(res.code);
      setCodeExpiresAt(res.expiresAt);
      setHasActiveOtp(true);
      onFeedback(res.message, "success");
      await loadStatus();
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : t("تعذر إصدار الرمز.", "Failed to generate code."), "error");
    } finally {
      setLoading(false);
    }
  };

  const handleRevoke = async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ message: string }>("/account/support-access/revoke", { method: "POST" });
      setGeneratedCode(null);
      setCodeExpiresAt(null);
      setHasActiveOtp(false);
      setActiveSessions([]);
      onFeedback(res.message, "success");
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : t("تعذر إلغاء الجلسة.", "Failed to revoke session."), "error");
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = () => {
    if (!generatedCode) return;
    void navigator.clipboard?.writeText(generatedCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-lg bg-[#167D83]/10 text-[#167D83] flex items-center justify-center shrink-0">
            <KeyRound className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-[#17243A]">
              {t("منح رمز دعم فني مؤقت (15 دقيقة)", "Grant Temporary Support Code (15 Min)")}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
              {t(
                "أصدر رمزاً مؤقتاً من 6 أرقام لمرة واحدة لمنح فريق الدعم الفني دخولاً موثّقاً ومحدود المدة (15 دقيقة) لمعالجة أي مشكلة، مع إمكانية الإلغاء الفوري في أي لحظة.",
                "Issue a single-use 6-digit code valid for 15 minutes to grant authorized temporary technical support access, revocable anytime."
              )}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={loading}
            onClick={() => void handleGenerate()}
            className="px-3.5 py-2 rounded-lg bg-[#167D83] hover:bg-[#12686D] disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <ShieldCheck className="w-4 h-4" />
            <span>{t("إصدار رمز مؤقت", "Generate Code")}</span>
          </button>
          {(activeSessions.length > 0 || hasActiveOtp) && (
            <button
              type="button"
              disabled={loading}
              onClick={() => void handleRevoke()}
              className="px-3.5 py-2 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <XCircle className="w-4 h-4" />
              <span>{t("إلغاء فوري", "Revoke All")}</span>
            </button>
          )}
        </div>
      </div>

      {generatedCode && (
        <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-[11px] font-semibold text-slate-500">
              {t("رمز الدعم الفني المؤقت (يُستخدم لمرة واحدة فقط)", "Temporary Support OTP (Single-Use)")}
            </div>
            <div dir="ltr" className="text-2xl font-mono font-bold tracking-[0.35em] text-[#17243A] mt-1 tabular-nums">
              {generatedCode}
            </div>
            {codeExpiresAt && (
              <div className="text-[11px] text-slate-500 mt-1 flex items-center gap-1">
                <Clock className="w-3.5 h-3.5" />
                <span>{t("ينتهي الساعة:", "Expires at:")}</span>
                <span dir="ltr" className="font-mono tabular-nums">
                  {new Date(codeExpiresAt).toLocaleTimeString("en-GB")}
                </span>
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={handleCopy}
            className="px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-[#17243A] flex items-center gap-1.5 cursor-pointer"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? t("تم النسخ", "Copied") : t("نسخ الرمز", "Copy Code")}</span>
          </button>
        </div>
      )}

      {activeSessions.length > 0 && (
        <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="font-bold">
              {t("توجد جلسة دعم فني نشطة حالياً", "Active temporary support session")}
            </span>{" "}
            — {t("تنتهي الساعة", "expires at")}{" "}
            <span dir="ltr" className="font-mono font-semibold tabular-nums">
              {new Date(activeSessions[0].expiresAt).toLocaleTimeString("en-GB")}
            </span>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={() => void handleRevoke()}
            className="px-3 py-1 rounded-md bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-semibold cursor-pointer"
          >
            {t("إنهاء الجلسة الآن", "End Session Now")}
          </button>
        </div>
      )}
    </div>
  );
}
