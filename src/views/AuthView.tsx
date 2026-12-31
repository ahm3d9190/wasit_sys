import React, { useEffect, useState } from "react";
import {
  ShieldCheck,
  KeyRound,
  UserCheck,
  Languages,
  ArrowRight,
  CheckCircle2,
  Home,
  Mail,
  MessageCircle,
  RefreshCw,
  AlertTriangle,
} from "lucide-react";
import { apiRequest, ApiError, setAuthTokens } from "../lib/api.ts";
import { localizeRole, useI18n } from "../i18n.tsx";
import { normalizePasswordInput } from "../shared/inputSanitizers.ts";
import { BTN_PRIMARY, BTN_SECONDARY, BTN_TEAL, Field, INPUT_CLS, InlineAlert } from "../components/ui.tsx";
import { WasitBrandLogo } from "../components/ui/WasitBrandLogo.tsx";
import { resolveBrandingContent } from "../components/settings/BrandingContentTab.tsx";
import { ForgotPasswordModal } from "../components/ForgotPasswordModal.tsx";
import { SmartOtpInput } from "../components/auth/SmartOtpInput.tsx";
import { PasswordResetViaChannelPanel } from "../components/auth/PasswordResetViaChannelPanel.tsx";
import type {
  AuthCapabilitiesSummary,
  AuthOtpChannel,
  AuthOtpChannelStatus,
  ModuleVisibilityMap,
  OfficeProfile,
  PublicUser,
  RuntimePolicyResponse,
} from "../shared/types.ts";

export interface DemoAccountSummary {
  email: string;
  fullName: string;
  roleLabel: string;
}

interface AuthenticatedPayload {
  user: PublicUser;
  sessionToken?: string;
  csrfToken: string;
  office: OfficeProfile;
  visibility: ModuleVisibilityMap;
  unreadNotifications?: number;
  runtimePolicy?: RuntimePolicyResponse;
}

interface OtpChallengeDeliveryStatus {
  delivered: boolean;
  status: "SENT" | "UNCONFIGURED" | "FAILED" | "DEFERRED";
  channel: AuthOtpChannel;
  maskedTarget: string | null;
  detailAr: string;
  detailEn: string;
}

interface LoginOtpChallengeState {
  challengeToken: string;
  otpSent: boolean;
  selectedChannel: AuthOtpChannel;
  availableChannels: AuthOtpChannelStatus[];
  expiresAt: string;
  ttlMinutes: number;
  resendCooldownSeconds: number;
  deliveryStatus: OtpChallengeDeliveryStatus;
}

interface AuthViewProps {
  mode: "login" | "forgot" | "reset" | "activate";
  token?: string;
  office: OfficeProfile | null;
  demoAccounts: DemoAccountSummary[];
  authCapabilities?: AuthCapabilitiesSummary | null;
  onShowWelcome?: () => void;
  onNavigateAuthMode: (mode: "login" | "forgot" | "reset" | "activate", token?: string) => void;
  onAuthenticated: (payload: AuthenticatedPayload) => void;
}

export function AuthView({
  mode,
  token,
  office,
  demoAccounts,
  authCapabilities,
  onShowWelcome,
  onNavigateAuthMode,
  onAuthenticated,
}: AuthViewProps) {
  const { lang, toggleLang, t } = useI18n();
  const branding = resolveBrandingContent(office, lang);
  const officeTitle =
    lang === "en"
      ? office?.nameEn || branding.welcomeHeadingAccent || "Wasit Al-Taawon Recruitment"
      : office?.nameAr || branding.welcomeHeadingAccent || office?.nameEn || "وسيط التعاون للاستقدام";

  // Empty defaults — never prefill credentials on initial load
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [forgotModalOpen, setForgotModalOpen] = useState(false);

  // Manager / Owner 2FA OTP challenge state
  const [otpChallenge, setOtpChallenge] = useState<LoginOtpChallengeState | null>(null);
  const [otpCode, setOtpCode] = useState("");
  const [otpSubmitting, setOtpSubmitting] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);

  // Reset token validation state when opening /reset-password/:token via Magic Link
  const [tokenValidationState, setTokenValidationState] = useState<{
    checking: boolean;
    valid: boolean;
    reason?: "EXPIRED" | "USED" | "INVALID";
  }>({ checking: false, valid: true });

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  useEffect(() => {
    if (mode !== "reset" || !token) {
      setTokenValidationState({ checking: false, valid: true });
      return;
    }
    let cancelled = false;
    setTokenValidationState({ checking: true, valid: true });
    void apiRequest<{ valid: boolean; reason?: "EXPIRED" | "USED" | "INVALID" }>(
      `/auth/reset-password/validate?token=${encodeURIComponent(token)}`,
      { skipOfflineCache: true }
    )
      .then((res) => {
        if (!cancelled) {
          setTokenValidationState({ checking: false, valid: res.valid, reason: res.reason });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setTokenValidationState({ checking: false, valid: true });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [mode, token]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      type LoginApiResponse =
        | (AuthenticatedPayload & { requiresOtp?: false })
        | (LoginOtpChallengeState & { requiresOtp: true });

      const res = await apiRequest<LoginApiResponse>("/auth/login", {
        method: "POST",
        body: { email: email.trim(), password: normalizePasswordInput(password) },
        skipOfflineQueue: true,
      });

      if ("requiresOtp" in res && res.requiresOtp) {
        setOtpChallenge({
          challengeToken: res.challengeToken,
          otpSent: res.otpSent,
          selectedChannel: res.selectedChannel,
          availableChannels: res.availableChannels,
          expiresAt: res.expiresAt,
          ttlMinutes: res.ttlMinutes,
          resendCooldownSeconds: res.resendCooldownSeconds,
          deliveryStatus: res.deliveryStatus,
        });
        setOtpCode("");
        setResendCooldown(res.otpSent ? res.resendCooldownSeconds : 0);
        setError(null);
        return;
      }

      const authRes = res as AuthenticatedPayload;
      setAuthTokens(authRes.sessionToken || null, authRes.csrfToken);
      onAuthenticated(authRes);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("تعذر تسجيل الدخول", "Sign-in failed"));
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyLoginOtp = async (codeToVerify?: string) => {
    if (!otpChallenge) return;
    const code = (codeToVerify ?? otpCode).trim();
    if (code.length !== 6) {
      setError(t("يرجى إدخال رمز التحقق المكون من 6 أرقام", "Please enter the 6-digit verification code"));
      return;
    }
    setError(null);
    setOtpSubmitting(true);
    try {
      const res = await apiRequest<AuthenticatedPayload>("/auth/login/verify-otp", {
        method: "POST",
        body: {
          challengeToken: otpChallenge.challengeToken,
          code,
        },
        skipOfflineQueue: true,
      });
      setOtpChallenge(null);
      setOtpCode("");
      setAuthTokens(res.sessionToken || null, res.csrfToken);
      onAuthenticated(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("تعذر التحقق من الرمز", "OTP verification failed"));
    } finally {
      setOtpSubmitting(false);
    }
  };

  const handleSendOrResendOtp = async (targetChannel?: AuthOtpChannel) => {
    if (!otpChallenge) return;
    const channel = targetChannel || otpChallenge.selectedChannel;
    setError(null);
    setOtpSubmitting(true);
    try {
      const res = await apiRequest<{
        success: boolean;
        otpSent: boolean;
        selectedChannel: AuthOtpChannel;
        availableChannels: AuthOtpChannelStatus[];
        expiresAt: string;
        ttlMinutes: number;
        resendCooldownSeconds: number;
        deliveryStatus: OtpChallengeDeliveryStatus;
      }>("/auth/login/resend-otp", {
        method: "POST",
        body: {
          challengeToken: otpChallenge.challengeToken,
          channel,
        },
        skipOfflineQueue: true,
      });

      setOtpChallenge((prev) =>
        prev
          ? {
              ...prev,
              otpSent: res.otpSent,
              selectedChannel: res.selectedChannel,
              availableChannels: res.availableChannels,
              expiresAt: res.expiresAt,
              ttlMinutes: res.ttlMinutes,
              resendCooldownSeconds: res.resendCooldownSeconds,
              deliveryStatus: res.deliveryStatus,
            }
          : null
      );
      setOtpCode("");
      if (res.otpSent) {
        setResendCooldown(res.resendCooldownSeconds);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("تعذر إرسال رمز التحقق", "Could not send verification code"));
    } finally {
      setOtpSubmitting(false);
    }
  };

  const handleResetOrActivate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    if (newPassword !== confirmPassword) {
      setError(t("كلمتا المرور غير متطابقتين", "Passwords do not match"));
      return;
    }
    if (!token) {
      setError(t("رمز الرابط غير موجود", "Link token is missing"));
      return;
    }
    setLoading(true);
    try {
      if (mode === "activate") {
        const res = await apiRequest<{ success: boolean; email: string; fullName: string }>("/auth/activate", {
          method: "POST",
          body: { token, password: newPassword },
        });
        setSuccessMsg(
          t(
            `تم تفعيل حساب (${res.fullName}) بنجاح. يمكنك الآن تسجيل الدخول ببريدك ${res.email}.`,
            `Account (${res.fullName}) activated successfully. You may now sign in with ${res.email}.`
          )
        );
        setEmail(res.email);
        setPassword("");
      } else {
        await apiRequest<{ success: boolean }>("/auth/reset-password", {
          method: "POST",
          body: { token, newPassword },
        });
        setSuccessMsg(
          t(
            "تم تحديث كلمة المرور وإلغاء الجلسات السابقة بنجاح. يمكنك تسجيل الدخول الآن.",
            "Password updated and prior sessions revoked. You can now sign in."
          )
        );
        setPassword("");
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("تعذر إكمال العملية", "Operation failed"));
    } finally {
      setLoading(false);
    }
  };

  const selectedChannelStatus = otpChallenge?.availableChannels.find(
    (c) => c.channel === otpChallenge.selectedChannel
  );

  return (
    <div className="min-h-screen overflow-y-auto overflow-x-clip bg-[#F2F5F8] flex flex-col">
      {/* Clean Page Utility Strip (Welcome Screen & Language Switcher) */}
      <header className="w-full max-w-5xl mx-auto px-4 sm:px-6 lg:px-10 pt-4 sm:pt-6 flex items-center justify-between gap-2 shrink-0">
        {onShowWelcome ? (
          <button
            type="button"
            onClick={onShowWelcome}
            className="inline-flex items-center gap-1.5 min-h-[38px] text-xs font-semibold text-slate-700 hover:text-[#0F2933] bg-white hover:bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 shadow-xs cursor-pointer whitespace-nowrap transition-colors"
          >
            <Home className="w-3.5 h-3.5 text-[#167D83] shrink-0" />
            <span>{t("الشاشة الترحيبية", "Welcome")}</span>
          </button>
        ) : (
          <span />
        )}
        <button
          type="button"
          onClick={toggleLang}
          className="inline-flex items-center gap-1.5 min-h-[38px] text-xs font-semibold text-slate-700 hover:text-[#0F2933] bg-white hover:bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 shadow-xs cursor-pointer whitespace-nowrap transition-colors"
        >
          <Languages className="w-3.5 h-3.5 text-[#167D83] shrink-0" />
          <span>{lang === "ar" ? "English" : "العربية"}</span>
        </button>
      </header>

      {/* Centered Authentication / Activation Card */}
      <main className="flex-1 flex items-center justify-center py-6 px-4 sm:p-6 lg:p-10 min-w-0">
        <div className="w-full max-w-md min-w-0">
          <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-7 shadow-sm">
            {/* Official logo inside card header */}
            <div className="flex items-center justify-center pb-5 mb-5 border-b border-slate-100">
              <WasitBrandLogo
                size="md"
                variant="light"
                animated
                interactive
                title={officeTitle}
              />
            </div>

            {mode === "login" && !otpChallenge && (
              <>
                <div className="flex items-center gap-2.5 mb-1">
                  <ShieldCheck className="w-5 h-5 text-[#167D83] shrink-0" />
                  <h2 className="text-xl font-bold text-[#17243A] leading-snug">
                    {branding.loginTitle}
                  </h2>
                </div>
                <p className="text-xs text-slate-500 mb-6 leading-relaxed">
                  {branding.loginSubtitle}
                </p>

                {error && (
                  <div className="mb-4">
                    <InlineAlert tone="danger">{error}</InlineAlert>
                  </div>
                )}

                <form onSubmit={handleLogin} className="space-y-4" autoComplete="off">
                  <Field
                    label={t(
                      "البريد الإلكتروني أو اسم المستخدم أو الجوال",
                      "Email, Username, or Phone"
                    )}
                    required
                  >
                    <input
                      type="text"
                      name="wasit_identifier"
                      required
                      dir="auto"
                      autoComplete="off"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className={INPUT_CLS}
                      placeholder={t(
                        "name@company.sa أو اسم المستخدم أو 05xxxxxxxx",
                        "name@company.sa, username, or 05xxxxxxxx"
                      )}
                    />
                  </Field>
                  <Field label={t("كلمة المرور", "Password")} required>
                    <input
                      type="password"
                      name="wasit_password"
                      required
                      dir="auto"
                      autoComplete="new-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className={INPUT_CLS}
                      placeholder={t("أدخل كلمة المرور", "Enter your password")}
                    />
                  </Field>
                  <div className="flex items-center justify-between pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setError(null);
                        setSuccessMsg(null);
                        setForgotModalOpen(true);
                      }}
                      className="text-xs font-semibold text-[#167D83] hover:underline cursor-pointer"
                    >
                      {t("نسيت كلمة المرور؟", "Forgot password?")}
                    </button>
                  </div>
                  <button type="submit" disabled={loading} className={`${BTN_PRIMARY} w-full py-2.5`}>
                    {loading ? t("جارٍ التحقق...", "Signing in...") : branding.loginButtonLabel}
                  </button>
                  {branding.loginSecurityNote && (
                    <div className="flex items-center gap-2 rounded-lg border border-[#167D83]/20 bg-[#F0F8F8] px-3 py-2 text-[11px] font-medium text-[#167D83]">
                      <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                      <span className="leading-snug">{branding.loginSecurityNote}</span>
                    </div>
                  )}
                </form>

                {/* Seeded Role Switcher (only in explicit local dev demo mode) */}
                {demoAccounts.length > 0 && (
                  <div className="mt-6 pt-5 border-t border-slate-200">
                    <div className="flex items-center justify-between mb-2.5">
                      <span className="text-xs font-bold text-[#17243A]">
                        {t("حسابات الاختبار السريع (بيئة التطوير)", "Quick Test Accounts (Dev Only)")}
                      </span>
                    </div>
                    <div className="grid grid-cols-1 gap-1.5">
                      {demoAccounts.map((acc) => {
                        const selected = email.toLowerCase() === acc.email.toLowerCase();
                        return (
                          <button
                            key={acc.email}
                            type="button"
                            onClick={() => {
                              setEmail(acc.email);
                              setError(null);
                            }}
                            className={`flex items-center justify-between px-3 py-2 rounded-lg border text-xs transition-colors cursor-pointer ${
                              selected
                                ? "border-[#167D83] bg-[#F0F8F8] text-[#17243A]"
                                : "border-slate-200 hover:bg-slate-50 text-slate-700"
                            }`}
                          >
                            <span className="font-semibold truncate">{acc.fullName}</span>
                            <span className="text-[11px] text-slate-500 shrink-0 ms-2">
                              {localizeRole(acc.roleLabel, lang)} ·{" "}
                              <span className="font-mono">{acc.email}</span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </>
            )}

            {/* Manager / Owner 2FA OTP Step */}
            {mode === "login" && otpChallenge && (
              <div className="space-y-4">
                <div className="flex items-center gap-2.5 mb-1">
                  <ShieldCheck className="w-5 h-5 text-[#167D83] shrink-0" />
                  <h2 className="text-lg font-bold text-[#17243A] leading-snug">
                    {t("التحقق الثنائي لدخول الإدارة", "Manager 2FA Verification")}
                  </h2>
                </div>
                <p className="text-xs text-slate-500 leading-relaxed">
                  {t(
                    `حماية إضافية لحساب الإدارة — اختر قناة الاستلام وأدخل رمز التحقق المكون من 6 أرقام (صالح لمدة ${otpChallenge.ttlMinutes} دقائق).`,
                    `Additional security for management — choose your delivery channel and enter the 6-digit code (valid ${otpChallenge.ttlMinutes} min).`
                  )}
                </p>

                {error && <InlineAlert tone="danger">{error}</InlineAlert>}

                {/* Delivery Channel Switcher */}
                <div className="space-y-2">
                  <div className="text-xs font-bold text-[#17243A]">
                    {t("قناة إرسال رمز التحقق", "OTP Delivery Channel")}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {otpChallenge.availableChannels.map((ch) => {
                      const active = otpChallenge.selectedChannel === ch.channel;
                      const Icon = ch.channel === "EMAIL" ? Mail : MessageCircle;
                      return (
                        <button
                          key={ch.channel}
                          type="button"
                          disabled={otpSubmitting}
                          onClick={() => void handleSendOrResendOtp(ch.channel)}
                          className={`flex flex-col items-start gap-1 p-2.5 rounded-xl border text-start transition-all cursor-pointer ${
                            active
                              ? "border-[#167D83] bg-[#F0F8F8] ring-2 ring-[#167D83]/15"
                              : "border-slate-200 hover:bg-slate-50"
                          }`}
                        >
                          <div className="flex items-center gap-1.5 text-xs font-bold text-[#17243A]">
                            <Icon className={`w-3.5 h-3.5 ${active ? "text-[#167D83]" : "text-slate-400"}`} />
                            <span>
                              {ch.channel === "EMAIL" ? t("البريد الإلكتروني", "Email") : t("واتساب", "WhatsApp")}
                            </span>
                          </div>
                          <div className="text-[10px] font-mono text-slate-500 truncate w-full" dir="ltr">
                            {ch.maskedTarget || (ch.configured ? t("جاهز", "Ready") : t("غير مضبوط", "Unconfigured"))}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Delivery / Fallback Status Notice */}
                {otpChallenge.deliveryStatus.status === "SENT" ? (
                  <InlineAlert tone="success">
                    <span className="text-xs">
                      {lang === "ar"
                        ? `${otpChallenge.deliveryStatus.detailAr}${otpChallenge.deliveryStatus.maskedTarget ? ` (${otpChallenge.deliveryStatus.maskedTarget})` : ""}`
                        : `${otpChallenge.deliveryStatus.detailEn}${otpChallenge.deliveryStatus.maskedTarget ? ` (${otpChallenge.deliveryStatus.maskedTarget})` : ""}`}
                    </span>
                  </InlineAlert>
                ) : (
                  <InlineAlert tone="warn">
                    <span className="text-xs">
                      {lang === "ar"
                        ? otpChallenge.deliveryStatus.detailAr
                        : otpChallenge.deliveryStatus.detailEn}
                    </span>
                  </InlineAlert>
                )}

                {/* 6-Digit Smart OTP Input */}
                <div className="space-y-2.5 pt-1">
                  <label className="block text-center text-xs font-bold text-[#17243A]">
                    {t("أدخل أو ألصق رمز التحقق (6 أرقام)", "Enter or paste 6-digit verification code")}
                  </label>
                  <SmartOtpInput
                    value={otpCode}
                    onChange={(val) => {
                      setOtpCode(val);
                      if (error) setError(null);
                    }}
                    onComplete={(full) => {
                      if (otpChallenge.otpSent) {
                        void handleVerifyLoginOtp(full);
                      }
                    }}
                    disabled={otpSubmitting}
                    hasError={Boolean(error)}
                  />
                </div>

                <div className="space-y-2 pt-1">
                  <button
                    type="button"
                    disabled={otpSubmitting || otpCode.length !== 6 || !otpChallenge.otpSent}
                    onClick={() => void handleVerifyLoginOtp()}
                    className={`${BTN_PRIMARY} w-full py-2.5`}
                  >
                    {otpSubmitting ? t("جارٍ التحقق...", "Verifying...") : t("تأكيد الرمز والدخول", "Verify & Sign In")}
                  </button>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <button
                      type="button"
                      disabled={otpSubmitting || (resendCooldown > 0 && otpChallenge.otpSent)}
                      onClick={() => void handleSendOrResendOtp(otpChallenge.selectedChannel)}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#167D83] hover:underline disabled:opacity-50 disabled:no-underline cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>
                        {resendCooldown > 0 && otpChallenge.otpSent
                          ? t(`إعادة الإرسال بعد ${resendCooldown} ث`, `Resend in ${resendCooldown}s`)
                          : selectedChannelStatus?.configured
                            ? t("إعادة إرسال الرمز", "Resend Code")
                            : t("محاولة الإرسال الآن", "Retry Send")}
                      </span>
                    </button>

                    <button
                      type="button"
                      disabled={otpSubmitting}
                      onClick={() => {
                        setOtpChallenge(null);
                        setOtpCode("");
                        setError(null);
                      }}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-[#17243A] cursor-pointer"
                    >
                      <ArrowRight className="w-3.5 h-3.5" />
                      <span>{t("العودة لتسجيل الدخول", "Back to Sign In")}</span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {mode === "forgot" && (
              <div className="space-y-4">
                <div className="flex items-center gap-2.5 mb-1">
                  <KeyRound className="w-5 h-5 text-[#167D83]" />
                  <h2 className="text-xl font-bold text-[#17243A]">
                    {t("استعادة كلمة المرور", "Reset Password")}
                  </h2>
                </div>

                <PasswordResetViaChannelPanel
                  authCapabilities={authCapabilities}
                  onSuccessLoginRedirect={() => onNavigateAuthMode("login")}
                  onCancel={() => onNavigateAuthMode("login")}
                />

                <div className="pt-3 border-t border-slate-100 text-center">
                  <button
                    type="button"
                    onClick={() => setForgotModalOpen(true)}
                    className="text-xs font-semibold text-[#167D83] hover:underline cursor-pointer"
                  >
                    {t(
                      "أو الاستعادة عبر مفتاح الاسترداد الاحتياطي للمالك / طلب الإدارة",
                      "Or recover using Owner Backup Key / Management Request"
                    )}
                  </button>
                </div>
              </div>
            )}

            {(mode === "reset" || mode === "activate") && (
              <>
                <div className="flex items-center gap-2.5 mb-1">
                  <UserCheck className="w-5 h-5 text-[#167D83]" />
                  <h2 className="text-xl font-bold text-[#17243A]">
                    {mode === "activate"
                      ? t("تفعيل حساب الموظف الجديد", "Activate Employee Account")
                      : t("تعيين كلمة مرور جديدة", "Set New Password")}
                  </h2>
                </div>
                <p className="text-xs text-slate-500 mb-5">
                  {t(
                    "يجب أن تتكون كلمة المرور من 10 أحرف على الأقل وتتضمن حرفاً كبيراً وصغيراً ورقماً ورمزاً خاصاً.",
                    "Password must be at least 10 characters with uppercase, lowercase, number, and special character."
                  )}
                </p>

                {mode === "reset" && tokenValidationState.checking && (
                  <div className="mb-4 text-xs text-slate-500 text-center py-4">
                    {t("جارٍ التحقق من صلاحية رابط الاستعادة...", "Validating reset link...")}
                  </div>
                )}

                {mode === "reset" && !tokenValidationState.checking && !tokenValidationState.valid ? (
                  <div className="space-y-4">
                    <InlineAlert tone="danger">
                      <div className="flex items-start gap-2">
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>
                          {tokenValidationState.reason === "USED"
                            ? t("تم استخدام رابط الاستعادة هذا مسبقاً وهو صالح لمرة واحدة فقط.", "This single-use reset link has already been used.")
                            : tokenValidationState.reason === "EXPIRED"
                              ? t("انتهت صلاحية رابط الاستعادة (10 دقائق). يرجى طلب رابط جديد.", "This reset link has expired. Please request a new one.")
                              : t("رابط استعادة كلمة المرور غير صالح أو تالف.", "Invalid reset password link.")}
                        </span>
                      </div>
                    </InlineAlert>
                    <button
                      type="button"
                      onClick={() => onNavigateAuthMode("forgot")}
                      className={`${BTN_TEAL} w-full`}
                    >
                      {t("طلب رابط استعادة جديد", "Request New Recovery Link")}
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigateAuthMode("login")}
                      className={`${BTN_SECONDARY} w-full`}
                    >
                      {t("العودة لتسجيل الدخول", "Back to Sign In")}
                    </button>
                  </div>
                ) : (
                  <>
                    {error && (
                      <div className="mb-4">
                        <InlineAlert tone="danger">{error}</InlineAlert>
                      </div>
                    )}
                    {successMsg ? (
                      <div className="space-y-4">
                        <InlineAlert tone="success">
                          <div className="flex items-center gap-2">
                            <CheckCircle2 className="w-4 h-4 shrink-0" />
                            <span>{successMsg}</span>
                          </div>
                        </InlineAlert>
                        <button
                          type="button"
                          onClick={() => {
                            setSuccessMsg(null);
                            onNavigateAuthMode("login");
                          }}
                          className={`${BTN_PRIMARY} w-full`}
                        >
                          {t("الانتقال لتسجيل الدخول", "Proceed to Sign In")}
                        </button>
                      </div>
                    ) : (
                      <form onSubmit={handleResetOrActivate} className="space-y-4" autoComplete="off">
                        <Field label={t("كلمة المرور الجديدة", "New Password")} required>
                          <input
                            type="password"
                            required
                            minLength={10}
                            dir="ltr"
                            autoComplete="new-password"
                            value={newPassword}
                            onChange={(e) => setNewPassword(e.target.value)}
                            className={INPUT_CLS}
                            placeholder={t("10 أحرف فأكثر مع أحرف وأرقام ورموز", "10+ chars with letters, numbers & symbols")}
                          />
                        </Field>
                        <Field label={t("تأكيد كلمة المرور", "Confirm Password")} required>
                          <input
                            type="password"
                            required
                            minLength={10}
                            dir="ltr"
                            autoComplete="new-password"
                            value={confirmPassword}
                            onChange={(e) => setConfirmPassword(e.target.value)}
                            className={INPUT_CLS}
                            placeholder={t("أعد إدخال كلمة المرور الجديدة", "Re-enter new password")}
                          />
                        </Field>
                        <button type="submit" disabled={loading} className={`${BTN_TEAL} w-full py-2.5`}>
                          {loading
                            ? t("جارٍ الحفظ...", "Saving...")
                            : mode === "activate"
                              ? t("تفعيل الحساب الآن", "Activate Account")
                              : t("حفظ كلمة المرور الجديدة", "Update Password")}
                        </button>
                        <button
                          type="button"
                          onClick={() => onNavigateAuthMode("login")}
                          className={`${BTN_SECONDARY} w-full`}
                        >
                          {t("العودة لتسجيل الدخول", "Back to Sign In")}
                        </button>
                      </form>
                    )}
                  </>
                )}
              </>
            )}
          </div>
        </div>
      </main>

      <ForgotPasswordModal
        open={forgotModalOpen}
        authCapabilities={authCapabilities}
        onClose={() => setForgotModalOpen(false)}
        onOwnerPasswordResetSuccess={() => {
          setEmail("");
          setPassword("");
          setError(null);
        }}
      />
    </div>
  );
}
