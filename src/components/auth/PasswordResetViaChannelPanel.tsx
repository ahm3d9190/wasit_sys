import React, { useMemo, useState } from "react";
import {
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Link2,
  Mail,
  MessageCircle,
  RefreshCw,
} from "lucide-react";
import { apiRequest, ApiError } from "../../lib/api.ts";
import { useI18n } from "../../i18n.tsx";
import type { AuthCapabilitiesSummary, AuthOtpChannel } from "../../shared/types.ts";
import { evaluatePasswordStrength } from "../../shared/passwordStrength.ts";
import { BTN_PRIMARY, BTN_SECONDARY, BTN_TEAL, Field, INPUT_CLS, InlineAlert } from "../ui.tsx";
import { SmartOtpInput } from "./SmartOtpInput.tsx";

interface PasswordResetViaChannelPanelProps {
  authCapabilities?: AuthCapabilitiesSummary | null;
  onSuccessLoginRedirect?: () => void;
  onCancel?: () => void;
}

export function PasswordResetViaChannelPanel({
  authCapabilities,
  onSuccessLoginRedirect,
  onCancel,
}: PasswordResetViaChannelPanelProps) {
  const { lang, t } = useI18n();
  const [step, setStep] = useState<"request" | "verify" | "reset" | "done">("request");
  const [identifier, setIdentifier] = useState("");
  const [channel, setChannel] = useState<AuthOtpChannel>(
    authCapabilities?.defaultOtpChannel === "WHATSAPP" && authCapabilities?.whatsappConfigured
      ? "WHATSAPP"
      : "EMAIL"
  );
  const [otpCode, setOtpCode] = useState("");
  const [verifiedResetToken, setVerifiedResetToken] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPwd, setShowPwd] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [unconfiguredNotice, setUnconfiguredNotice] = useState<string | null>(null);

  const strength = useMemo(() => evaluatePasswordStrength(newPassword), [newPassword]);

  const handleRequestRecovery = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMsg(null);
    setUnconfiguredNotice(null);

    if (identifier.trim().length < 2) {
      setError(t("يرجى إدخال البريد الإلكتروني أو اسم المستخدم أو رقم الجوال", "Enter your email, username, or mobile number"));
      return;
    }

    setLoading(true);
    try {
      const res = await apiRequest<{
        success: boolean;
        channel: AuthOtpChannel;
        channelUnconfigured?: boolean;
        ttlMinutes?: number;
        message: string;
      }>("/auth/password-recovery/request", {
        method: "POST",
        body: { identifier: identifier.trim(), channel },
        skipOfflineQueue: true,
      });

      if (res.channelUnconfigured) {
        setUnconfiguredNotice(res.message);
        return;
      }

      setInfoMsg(res.message);
      setOtpCode("");
      setStep("verify");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("تعذر إرسال طلب الاستعادة", "Recovery request failed"));
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (codeToSubmit?: string) => {
    const code = (codeToSubmit ?? otpCode).trim();
    if (code.length !== 6) {
      setError(t("يرجى إدخال الرمز المكون من 6 أرقام كاملاً", "Please enter the full 6-digit code"));
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const res = await apiRequest<{
        success: boolean;
        resetToken: string;
        expiresAt: string;
      }>("/auth/password-recovery/verify-otp", {
        method: "POST",
        body: {
          identifier: identifier.trim(),
          code,
        },
        skipOfflineQueue: true,
      });
      setVerifiedResetToken(res.resetToken);
      setNewPassword("");
      setConfirmPassword("");
      setStep("reset");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("رمز التحقق غير صحيح أو منتهي الصلاحية", "Invalid or expired code"));
    } finally {
      setLoading(false);
    }
  };

  const handleCompleteReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (newPassword !== confirmPassword) {
      setError(t("كلمتا المرور غير متطابقتين", "Passwords do not match"));
      return;
    }
    setLoading(true);
    try {
      await apiRequest<{ success: boolean }>("/auth/reset-password", {
        method: "POST",
        body: {
          token: verifiedResetToken,
          newPassword,
        },
        skipOfflineQueue: true,
      });
      setStep("done");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("تعذر تحديث كلمة المرور", "Could not update password"));
    } finally {
      setLoading(false);
    }
  };

  const emailReady = authCapabilities ? authCapabilities.emailConfigured : true;
  const whatsappReady = authCapabilities ? authCapabilities.whatsappConfigured : true;

  if (step === "done") {
    return (
      <div className="space-y-4">
        <InlineAlert tone="success">
          <div className="flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              {t(
                "تم تعيين كلمة المرور الجديدة بنجاح وإلغاء جميع الجلسات السابقة. يمكنك الآن تسجيل الدخول.",
                "Password updated successfully and prior sessions revoked. You can now sign in."
              )}
            </span>
          </div>
        </InlineAlert>
        {onSuccessLoginRedirect && (
          <button type="button" onClick={onSuccessLoginRedirect} className={`${BTN_PRIMARY} w-full`}>
            {t("الانتقال لتسجيل الدخول", "Proceed to Sign In")}
          </button>
        )}
      </div>
    );
  }

  if (step === "reset") {
    return (
      <form onSubmit={handleCompleteReset} className="space-y-4" autoComplete="off">
        <div className="flex items-center gap-2 text-xs font-bold text-[#167D83] bg-[#F0F8F8] border border-[#167D83]/20 rounded-xl px-3 py-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{t("تم التحقق بنجاح — أدخل كلمة المرور الجديدة الآن", "Verified — enter your new password now")}</span>
        </div>

        {error && <InlineAlert tone="danger">{error}</InlineAlert>}

        <Field label={t("كلمة المرور الجديدة", "New Password")} required>
          <div className="relative">
            <input
              type={showPwd ? "text" : "password"}
              required
              minLength={10}
              dir="ltr"
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className={`${INPUT_CLS} pe-10`}
              placeholder={t("10 أحرف فأكثر (أحرف وأرقام ورموز)", "10+ chars with letters, numbers & symbols")}
            />
            <button
              type="button"
              onClick={() => setShowPwd((v) => !v)}
              className="absolute top-1/2 -translate-y-1/2 end-2.5 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              {showPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
          <div className="mt-1.5 flex items-center justify-between text-[11px]">
            <span className="text-slate-500">{t("قوة كلمة المرور:", "Strength:")}</span>
            <span className={`font-bold ${strength.textClass}`}>
              {lang === "ar" ? strength.labelAr : strength.labelEn}
            </span>
          </div>
          <div className="grid grid-cols-5 gap-1 mt-1">
            {[1, 2, 3, 4, 5].map((i) => (
              <div
                key={i}
                className={`h-1 rounded-full ${strength.score >= i ? strength.barClass : "bg-slate-200"}`}
              />
            ))}
          </div>
        </Field>

        <Field label={t("تأكيد كلمة المرور الجديدة", "Confirm New Password")} required>
          <input
            type={showPwd ? "text" : "password"}
            required
            minLength={10}
            dir="ltr"
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            className={INPUT_CLS}
            placeholder={t("أعد كتابة كلمة المرور الجديدة", "Re-enter new password")}
          />
        </Field>

        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          {onCancel && (
            <button type="button" onClick={onCancel} className={BTN_SECONDARY}>
              {t("إلغاء", "Cancel")}
            </button>
          )}
          <button type="submit" disabled={loading} className={BTN_TEAL}>
            <KeyRound className="w-4 h-4" />
            <span>{loading ? t("جارٍ الحفظ...", "Saving...") : t("تعيين كلمة المرور", "Update Password")}</span>
          </button>
        </div>
      </form>
    );
  }

  if (step === "verify") {
    return (
      <div className="space-y-4">
        {infoMsg && <InlineAlert tone="success">{infoMsg}</InlineAlert>}

        <div className="rounded-xl border border-[#167D83]/25 bg-[#F0F8F8] p-3 text-xs text-slate-700 space-y-1.5">
          <div className="flex items-center gap-1.5 font-bold text-[#0F2933]">
            <Link2 className="w-3.5 h-3.5 text-[#167D83] shrink-0" />
            <span>{t("طريقتان سريعتان دون عناء:", "Two effortless recovery options:")}</span>
          </div>
          <p className="leading-relaxed text-[11px] text-slate-600">
            {t(
              "1) اضغط مباشرة على الرابط المرسل إليك لفتح شاشة تعيين كلمة المرور فوراً، أو 2) انسخ وألصق رمز التحقق المكون من 6 أرقام في الخانات التالية (يتوزع ويُرسل تلقائياً).",
              "1) Click the direct Magic Link in your message to open the reset page immediately, OR 2) paste the 6-digit OTP code below (auto-fills & verifies)."
            )}
          </p>
        </div>

        {error && <InlineAlert tone="danger">{error}</InlineAlert>}

        <div className="space-y-2.5">
          <label className="block text-center text-xs font-bold text-[#17243A]">
            {t("أدخل أو ألصق رمز الاستعادة (6 أرقام)", "Enter or paste 6-digit recovery code")}
          </label>
          <SmartOtpInput
            value={otpCode}
            onChange={(val) => {
              setOtpCode(val);
              if (error) setError(null);
            }}
            onComplete={(fullCode) => {
              void handleVerifyOtp(fullCode);
            }}
            disabled={loading}
            hasError={Boolean(error)}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
          <button
            type="button"
            disabled={loading}
            onClick={() => {
              setStep("request");
              setError(null);
              setOtpCode("");
            }}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#167D83] hover:underline cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>{t("إعادة الإرسال أو تبديل القناة", "Resend or switch channel")}</span>
          </button>

          <button
            type="button"
            disabled={loading || otpCode.length !== 6}
            onClick={() => void handleVerifyOtp()}
            className={BTN_PRIMARY}
          >
            {loading ? t("جارٍ التحقق...", "Verifying...") : t("تحقق من الرمز", "Verify Code")}
          </button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={handleRequestRecovery} className="space-y-4" autoComplete="off">
      <p className="text-xs text-slate-600 leading-relaxed">
        {t(
          "اختر قناة الاستلام المناسبة ليصلك رابط مباشر بضغطة واحدة (Magic Link) بالإضافة إلى رمز تحقق من 6 أرقام صالحين لمدة 10 دقائق.",
          "Choose your delivery channel to receive both a one-click Magic Link and a 6-digit verification code (valid for 10 minutes)."
        )}
      </p>

      {error && <InlineAlert tone="danger">{error}</InlineAlert>}
      {unconfiguredNotice && <InlineAlert tone="warn">{unconfiguredNotice}</InlineAlert>}

      <Field label={t("البريد الإلكتروني أو اسم المستخدم أو الجوال", "Email, Username, or Phone")} required>
        <input
          type="text"
          required
          dir="auto"
          autoComplete="off"
          value={identifier}
          onChange={(e) => setIdentifier(e.target.value)}
          className={INPUT_CLS}
          placeholder={t("أدخل بريدك أو معرفك المسجّل", "Enter your registered email or identifier")}
        />
      </Field>

      <div className="space-y-2">
        <div className="text-xs font-bold text-[#17243A]">
          {t("قناة إرسال الرابط والرمز", "Delivery Channel")}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => {
              setChannel("EMAIL");
              setUnconfiguredNotice(null);
            }}
            className={`flex items-start gap-2.5 p-3 rounded-xl border text-start transition-all cursor-pointer ${
              channel === "EMAIL"
                ? "border-[#167D83] bg-[#F0F8F8] ring-2 ring-[#167D83]/15"
                : "border-slate-200 hover:bg-slate-50"
            }`}
          >
            <Mail className={`w-4 h-4 mt-0.5 shrink-0 ${channel === "EMAIL" ? "text-[#167D83]" : "text-slate-400"}`} />
            <div className="min-w-0">
              <div className="text-xs font-bold text-[#17243A]">{t("البريد الإلكتروني", "Email")}</div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                {emailReady
                  ? t("رابط مباشر + رمز 6 أرقام", "Magic link + 6-digit OTP")
                  : t("غير مهيأ حالياً على الخادم", "Not configured on server")}
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              setChannel("WHATSAPP");
              setUnconfiguredNotice(null);
            }}
            className={`flex items-start gap-2.5 p-3 rounded-xl border text-start transition-all cursor-pointer ${
              channel === "WHATSAPP"
                ? "border-[#167D83] bg-[#F0F8F8] ring-2 ring-[#167D83]/15"
                : "border-slate-200 hover:bg-slate-50"
            }`}
          >
            <MessageCircle
              className={`w-4 h-4 mt-0.5 shrink-0 ${channel === "WHATSAPP" ? "text-[#167D83]" : "text-slate-400"}`}
            />
            <div className="min-w-0">
              <div className="text-xs font-bold text-[#17243A]">{t("واتساب", "WhatsApp")}</div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                {whatsappReady
                  ? t("رسالة فورية بالرابط والرمز", "Instant link + OTP via WhatsApp")
                  : t("بوابة واتساب غير مضبوطة بعد", "WhatsApp gateway not set yet")}
              </div>
            </div>
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
        {onCancel && (
          <button type="button" onClick={onCancel} className={BTN_SECONDARY}>
            <ArrowRight className="w-4 h-4" />
            <span>{t("رجوع", "Back")}</span>
          </button>
        )}
        <button type="submit" disabled={loading} className={`${BTN_TEAL} w-full sm:w-auto`}>
          <span>{loading ? t("جارٍ الإرسال...", "Sending...") : t("إرسال رابط التعيين والرمز", "Send Link & Code")}</span>
        </button>
      </div>
    </form>
  );
}
