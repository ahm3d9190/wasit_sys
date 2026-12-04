import React, { useState } from "react";
import { ShieldCheck, KeyRound, UserCheck, Languages, ArrowRight, CheckCircle2 } from "lucide-react";
import { apiRequest, ApiError, setAuthTokens } from "../lib/api.ts";
import { localizeRole, useI18n } from "../i18n.tsx";
import { normalizePasswordInput } from "../shared/inputSanitizers.ts";
import { BTN_PRIMARY, BTN_SECONDARY, BTN_TEAL, Field, INPUT_CLS, InlineAlert } from "../components/ui.tsx";
import { WasitBrandLogo } from "../components/ui/WasitBrandLogo.tsx";
import { resolveBrandingContent } from "../components/settings/BrandingContentTab.tsx";
import { ForgotPasswordModal } from "../components/ForgotPasswordModal.tsx";
import type { ModuleVisibilityMap, OfficeProfile, PublicUser, RuntimePolicyResponse } from "../shared/types.ts";

export interface DemoAccountSummary {
  email: string;
  fullName: string;
  roleLabel: string;
}

interface AuthViewProps {
  mode: "login" | "forgot" | "reset" | "activate";
  token?: string;
  office: OfficeProfile | null;
  demoAccounts: DemoAccountSummary[];
  onShowWelcome?: () => void;
  onNavigateAuthMode: (mode: "login" | "forgot" | "reset" | "activate", token?: string) => void;
  onAuthenticated: (payload: {
    user: PublicUser;
    sessionToken?: string;
    csrfToken: string;
    office: OfficeProfile;
    visibility: ModuleVisibilityMap;
    unreadNotifications?: number;
    runtimePolicy?: RuntimePolicyResponse;
  }) => void;
}

export function AuthView({
  mode,
  token,
  office,
  demoAccounts,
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
  const [email, setEmail] = useState("owner@wasit.sa");
  const [password, setPassword] = useState("Wasit@2026!");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [sandboxResetLink, setSandboxResetLink] = useState<string | null>(null);
  const [forgotModalOpen, setForgotModalOpen] = useState(false);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiRequest<{
        user: PublicUser;
        sessionToken?: string;
        csrfToken: string;
        office: OfficeProfile;
        visibility: ModuleVisibilityMap;
        unreadNotifications?: number;
        runtimePolicy?: RuntimePolicyResponse;
      }>("/auth/login", {
        method: "POST",
        body: { email: email.trim(), password: normalizePasswordInput(password) },
        skipOfflineQueue: true,
      });
      setAuthTokens(res.sessionToken || null, res.csrfToken);
      onAuthenticated(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("تعذر تسجيل الدخول", "Sign-in failed"));
    } finally {
      setLoading(false);
    }
  };

  const handleForgot = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    setSandboxResetLink(null);
    setLoading(true);
    try {
      const res = await apiRequest<{
        success: boolean;
        message: string;
        sandboxOutboxResetLink: string | null;
      }>("/auth/forgot-password", {
        method: "POST",
        body: { email },
      });
      setSuccessMsg(res.message);
      if (res.sandboxOutboxResetLink) {
        setSandboxResetLink(res.sandboxOutboxResetLink);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("تعذر إرسال الطلب", "Request failed"));
    } finally {
      setLoading(false);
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
        setPassword(newPassword);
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
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("تعذر إكمال العملية", "Operation failed"));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen overflow-y-auto overflow-x-clip bg-[#F2F5F8] flex flex-col lg:flex-row">
      {/* Institutional Brand Panel */}
      <aside className="lg:w-[44%] bg-[#0F2033] text-white px-6 py-8 sm:p-8 lg:p-12 flex flex-col justify-between relative overflow-hidden shrink-0">
        <div
          className="absolute inset-0 opacity-[0.07] pointer-events-none"
          style={{
            backgroundImage:
              "radial-gradient(circle at 20% 20%, #167D83 0%, transparent 55%), radial-gradient(circle at 80% 80%, #D69A36 0%, transparent 50%)",
          }}
        />
        <div className="relative z-10">
          <div className="flex items-center justify-between gap-4">
            <WasitBrandLogo
              size="lg"
              variant="dark"
              animated
              interactive
              title={officeTitle}
            />
            <div className="flex items-center gap-2">
              {onShowWelcome && (
                <button
                  type="button"
                  onClick={onShowWelcome}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-300 hover:text-white border border-white/15 rounded-lg px-3 py-1.5 cursor-pointer whitespace-nowrap"
                >
                  <span>{t("الشاشة الترحيبية", "Welcome")}</span>
                </button>
              )}
              <button
                type="button"
                onClick={toggleLang}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-200 hover:text-white border border-white/15 rounded-lg px-3 py-1.5 cursor-pointer whitespace-nowrap"
              >
                <Languages className="w-3.5 h-3.5" />
                <span>{lang === "ar" ? "English" : "العربية"}</span>
              </button>
            </div>
          </div>

          <div className="mt-12">
            <div className="text-xs text-[#D69A36] font-semibold">
              {t("النظام التشغيلي المعتمد", "Official Recruitment Operations Platform")}
            </div>
            <h1 className="text-3xl lg:text-4xl font-bold mt-2 leading-tight">
              {officeTitle}
            </h1>
            <p className="text-slate-300 text-sm mt-4 leading-relaxed max-w-md">
              {t(
                "منظومة وسيط التعاون لإدارة طلبات الاستقدام والمرشحات والمطابقة والإجراءات الخارجية والعمليات المالية والتقارير الرسمية وفق أعلى ضوابط الحوكمة.",
                "Integrated platform for recruitment orders, candidate matching, external procedures, SAR operational finance, and official letterhead reports."
              )}
            </p>
          </div>

          <div className="mt-10 pt-6 border-t border-white/10 grid grid-cols-2 gap-4 text-xs">
            <div>
              <div className="text-slate-400">{t("السجل التجاري", "Commercial Registration")}</div>
              <div className="font-mono font-semibold text-white mt-0.5 tabular-nums">
                {office?.crNumber || "7034477831"}
              </div>
            </div>
            <div>
              <div className="text-slate-400">{t("ترخيص مساند / الموارد البشرية", "Musaned / HRSD License")}</div>
              <div className="font-mono font-semibold text-white mt-0.5 tabular-nums">
                {office?.licenseNumber || "LIC-JED-44102"}
              </div>
            </div>
          </div>
        </div>

        <div className="relative z-10 mt-10 pt-6 border-t border-white/10 flex items-center justify-between gap-4">
          <div className="text-[11px] text-slate-400">
            {lang === "ar"
              ? office?.addressAr || "المملكة العربية السعودية — مدينة جدة، ثلوث بني شهر، حي النزهة"
              : office?.addressEn || "Kingdom of Saudi Arabia — Jeddah City, Thalut Bani Shahr, Al-Nuzha district"}
          </div>
        </div>
      </aside>

      {/* Authentication / Activation Form Column */}
      <main className="flex-1 flex items-center justify-center py-8 px-4 sm:p-6 lg:p-12 min-w-0">
        <div className="w-full max-w-md min-w-0">
          <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-7 shadow-sm">
            {/* Light-background official logo inside card header */}
            <div className="flex items-center justify-center pb-5 mb-5 border-b border-slate-100">
              <WasitBrandLogo
                size="md"
                variant="light"
                animated
                interactive
                title={officeTitle}
              />
            </div>

            {mode === "login" && (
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

                <form onSubmit={handleLogin} className="space-y-4">
                  <Field
                    label={t(
                      "البريد الإلكتروني أو اسم المستخدم أو الجوال",
                      "Email, Username, or Phone"
                    )}
                    required
                  >
                    <input
                      type="text"
                      required
                      dir="auto"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className={INPUT_CLS}
                      placeholder={t("name@wasit.sa أو اسم المستخدم أو 05xxxxxxxx", "name@wasit.sa, username, or 05xxxxxxxx")}
                    />
                  </Field>
                  <Field label={t("كلمة المرور", "Password")} required>
                    <input
                      type="password"
                      required
                      dir="auto"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className={INPUT_CLS}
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

                {/* Seeded Role Switcher for Testing All 7 Roles */}
                {demoAccounts.length > 0 && (
                  <div className="mt-6 pt-5 border-t border-slate-200">
                    <div className="flex items-center justify-between mb-2.5">
                      <span className="text-xs font-bold text-[#17243A]">
                        {t("حسابات الاختبار السريع (الأدوار الـ 7)", "Quick Test Accounts (All 7 Roles)")}
                      </span>
                      <span className="text-[11px] font-mono text-slate-500">Wasit@2026!</span>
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
                              setPassword("Wasit@2026!");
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

            {mode === "forgot" && (
              <>
                <div className="flex items-center gap-2.5 mb-1">
                  <KeyRound className="w-5 h-5 text-[#167D83]" />
                  <h2 className="text-xl font-bold text-[#17243A]">
                    {t("استعادة كلمة المرور", "Reset Password")}
                  </h2>
                </div>
                <p className="text-xs text-slate-500 mb-5">
                  {t(
                    "أدخل بريدك الإلكتروني لإنشاء رابط استعادة صالح لمدة 60 دقيقة (محمي ضد كشف الحسابات).",
                    "Enter your email to generate a 60-minute reset link (protected against account enumeration)."
                  )}
                </p>

                {error && (
                  <div className="mb-4">
                    <InlineAlert tone="danger">{error}</InlineAlert>
                  </div>
                )}
                {successMsg && (
                  <div className="mb-4 space-y-2">
                    <InlineAlert tone="success">{successMsg}</InlineAlert>
                    {sandboxResetLink && (
                      <div className="border border-[#167D83]/30 bg-[#F0F8F8] rounded-lg p-3 text-xs">
                        <div className="font-bold text-[#17243A] mb-1">
                          {t("رابط الاستعادة (بيئة التشغيل المحلية):", "Reset Link (Local Sandbox):")}
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const tok = sandboxResetLink.split("/").pop() || "";
                            setSuccessMsg(null);
                            onNavigateAuthMode("reset", tok);
                          }}
                          className="text-[#167D83] font-mono underline break-all text-start cursor-pointer"
                        >
                          {sandboxResetLink}
                        </button>
                      </div>
                    )}
                  </div>
                )}

                <form onSubmit={handleForgot} className="space-y-4">
                  <Field label={t("البريد الإلكتروني", "Email Address")} required>
                    <input
                      type="email"
                      required
                      dir="ltr"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className={INPUT_CLS}
                    />
                  </Field>
                  <button type="submit" disabled={loading} className={`${BTN_TEAL} w-full py-2.5`}>
                    {loading ? t("جارٍ الإرسال...", "Sending...") : t("إصدار رابط الاستعادة", "Generate Reset Link")}
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigateAuthMode("login")}
                    className={`${BTN_SECONDARY} w-full`}
                  >
                    <ArrowRight className="w-4 h-4" />
                    <span>{t("العودة لتسجيل الدخول", "Back to Sign In")}</span>
                  </button>
                </form>
              </>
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
                  <form onSubmit={handleResetOrActivate} className="space-y-4">
                    <Field label={t("كلمة المرور الجديدة", "New Password")} required>
                      <input
                        type="password"
                        required
                        minLength={10}
                        dir="ltr"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        className={INPUT_CLS}
                        placeholder="StrongPass@2026!"
                      />
                    </Field>
                    <Field label={t("تأكيد كلمة المرور", "Confirm Password")} required>
                      <input
                        type="password"
                        required
                        minLength={10}
                        dir="ltr"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        className={INPUT_CLS}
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
          </div>
        </div>
      </main>

      <ForgotPasswordModal
        open={forgotModalOpen}
        initialIdentifier={email}
        onClose={() => setForgotModalOpen(false)}
        onOwnerPasswordResetSuccess={(ownerEmail) => {
          setEmail(ownerEmail);
          setPassword("");
          setError(null);
        }}
      />
    </div>
  );
}
