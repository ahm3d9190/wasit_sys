import React, { useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  Copy,
  Crown,
  Eye,
  EyeOff,
  KeyRound,
  Languages,
  Lock,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { apiRequest, ApiError, setAuthTokens } from "../lib/api.ts";
import { useI18n } from "../i18n.tsx";
import { BTN_PRIMARY, BTN_SECONDARY, BTN_TEAL, Field, INPUT_CLS, InlineAlert } from "./ui.tsx";
import type { ModuleVisibilityMap, OfficeProfile, PublicUser } from "../shared/types.ts";

export interface OfficeSetupSuccessPayload {
  user: PublicUser;
  sessionToken?: string;
  csrfToken: string;
  office: OfficeProfile;
  visibility: ModuleVisibilityMap;
}

interface FirstTimeOfficeSetupWizardProps {
  onCompleted: (payload: OfficeSetupSuccessPayload) => void;
}

interface PasswordStrengthResult {
  score: number; // 0..5
  labelAr: string;
  labelEn: string;
  barClass: string;
  textClass: string;
  checks: {
    length: boolean;
    upper: boolean;
    lower: boolean;
    digit: boolean;
    symbol: boolean;
  };
}

import { normalizePasswordInput } from "../shared/inputSanitizers.ts";

export function evaluatePasswordStrength(pwd: string): PasswordStrengthResult {
  const normalized = normalizePasswordInput(pwd || "");
  const hasArabicOrLatinLetter = /[A-Za-z\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/.test(normalized);
  const checks = {
    length: normalized.length >= 8,
    upper: /[A-Z]/.test(normalized) || /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/.test(normalized),
    lower: /[a-z]/.test(normalized) || hasArabicOrLatinLetter,
    digit: /[0-9]/.test(normalized),
    symbol: /[^A-Za-z0-9\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\s]/.test(normalized),
  };
  const score = Object.values(checks).filter(Boolean).length;
  if (!pwd) {
    return {
      score: 0,
      labelAr: "أدخل كلمة مرور قوية",
      labelEn: "Enter a strong password",
      barClass: "bg-slate-200",
      textClass: "text-slate-500",
      checks,
    };
  }
  if (score <= 2) {
    return {
      score,
      labelAr: "ضعيفة",
      labelEn: "Weak",
      barClass: "bg-rose-500",
      textClass: "text-rose-700",
      checks,
    };
  }
  if (score === 3) {
    return {
      score,
      labelAr: "متوسطة",
      labelEn: "Fair",
      barClass: "bg-amber-500",
      textClass: "text-amber-700",
      checks,
    };
  }
  if (score === 4) {
    return {
      score,
      labelAr: "جيدة — أضف الشرط المتبقي",
      labelEn: "Good — add remaining requirement",
      barClass: "bg-[#167D83]",
      textClass: "text-[#167D83]",
      checks,
    };
  }
  return {
    score: 5,
    labelAr: "قوية ومعتمدة",
    labelEn: "Strong & Approved",
    barClass: "bg-emerald-600",
    textClass: "text-emerald-700",
    checks,
  };
}

export function FirstTimeOfficeSetupWizard({ onCompleted }: FirstTimeOfficeSetupWizardProps) {
  const { lang, toggleLang, t } = useI18n();
  const [step, setStep] = useState<1 | 2 | 3>(1);

  // Step 1: Office Identity
  const [officeNameAr, setOfficeNameAr] = useState("");
  const [officeNameEn, setOfficeNameEn] = useState("");
  const [crOrLicenseNumber, setCrOrLicenseNumber] = useState("");
  const [phone, setPhone] = useState("");
  const [officeEmail, setOfficeEmail] = useState("");
  const [city, setCity] = useState("");

  // Step 2: Office Owner Account
  const [ownerFullName, setOwnerFullName] = useState("");
  const [ownerEmail, setOwnerEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  // Step 3: Generated Recovery Key & Ack
  const [recoveryKey, setRecoveryKey] = useState<string | null>(null);
  const [pendingAuthPayload, setPendingAuthPayload] = useState<OfficeSetupSuccessPayload | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);
  const [savedConfirmed, setSavedConfirmed] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const strength = useMemo(() => evaluatePasswordStrength(password), [password]);

  const handleNextStep1 = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (officeNameAr.trim().length < 2) {
      setError(t("يرجى إدخال اسم المكتب بشكل صحيح.", "Please enter the office name."));
      return;
    }
    if (crOrLicenseNumber.trim().length < 2) {
      setError(t("يرجى إدخال رقم السجل التجاري أو الترخيص.", "Please enter the CR or license number."));
      return;
    }
    if (phone.trim().length < 6) {
      setError(t("يرجى إدخال رقم هاتف المكتب.", "Please enter the office phone number."));
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(officeEmail.trim())) {
      setError(t("يرجى إدخال بريد إلكتروني صحيح للمكتب.", "Please enter a valid office email."));
      return;
    }
    if (city.trim().length < 2) {
      setError(t("يرجى إدخال المدينة.", "Please enter the city."));
      return;
    }
    if (!ownerEmail.trim()) {
      setOwnerEmail(officeEmail.trim());
    }
    setStep(2);
  };

  const handleSubmitOwner = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (ownerFullName.trim().length < 2) {
      setError(t("يرجى إدخال الاسم الكامل لمالك المكتب.", "Please enter the owner's full name."));
      return;
    }
    if (ownerEmail.trim().length < 3) {
      setError(t("يرجى إدخال البريد الإلكتروني أو اسم المستخدم للمالك.", "Please enter owner email or username."));
      return;
    }
    if (strength.score < 5) {
      setError(
        t(
          "يجب أن تتكون كلمة المرور من 10 أحرف على الأقل وتتضمن حرفاً كبيراً وحرفاً صغيراً ورقماً ورمزاً خاصاً.",
          "Password must be at least 10 characters with uppercase, lowercase, number, and special character."
        )
      );
      return;
    }
    if (password !== confirmPassword) {
      setError(t("كلمتا المرور غير متطابقتين.", "Passwords do not match."));
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiRequest<{
        success: boolean;
        isOfficeInitialized: boolean;
        recoveryKey: string;
        user: PublicUser;
        sessionToken?: string;
        csrfToken: string;
        office: OfficeProfile;
        visibility: ModuleVisibilityMap;
      }>("/auth/setup-office", {
        method: "POST",
        body: {
          officeNameAr: officeNameAr.trim(),
          officeNameEn: officeNameEn.trim(),
          crOrLicenseNumber: crOrLicenseNumber.trim(),
          phone: phone.trim(),
          officeEmail: officeEmail.trim(),
          city: city.trim(),
          ownerFullName: ownerFullName.trim(),
          ownerEmail: ownerEmail.trim(),
          password,
          confirmPassword,
        },
        skipOfflineQueue: true,
      });

      setAuthTokens(res.sessionToken || null, res.csrfToken);
      setRecoveryKey(res.recoveryKey);
      setPendingAuthPayload({
        user: res.user,
        sessionToken: res.sessionToken,
        csrfToken: res.csrfToken,
        office: res.office,
        visibility: res.visibility,
      });
      setStep(3);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : t("تعذر إتمام تهيئة المكتب. يرجى المحاولة مرة أخرى.", "Could not complete office setup.")
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyKey = async () => {
    if (!recoveryKey) return;
    try {
      await navigator.clipboard?.writeText(recoveryKey);
      setCopiedKey(true);
      setTimeout(() => setCopiedKey(false), 2200);
    } catch {
      // Fallback copy via textarea
      const ta = document.createElement("textarea");
      ta.value = recoveryKey;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
      setCopiedKey(true);
      setTimeout(() => setCopiedKey(false), 2200);
    }
  };

  const handleFinish = () => {
    if (!savedConfirmed || !pendingAuthPayload) return;
    onCompleted(pendingAuthPayload);
  };

  const stepsMeta = [
    { num: 1 as const, label: t("هوية المكتب", "Office Identity"), icon: Building2 },
    { num: 2 as const, label: t("حساب مالك المكتب", "Owner Account"), icon: Crown },
    { num: 3 as const, label: t("مفتاح الاسترداد", "Recovery Key"), icon: KeyRound },
  ];

  return (
    <div className="min-h-screen overflow-y-auto overflow-x-clip bg-[#F2F5F8] flex flex-col lg:flex-row">
      {/* Left / Right Brand Column */}
      <aside className="lg:w-[40%] bg-[#0F2033] text-white px-6 py-8 sm:p-8 lg:p-12 flex flex-col justify-between relative overflow-hidden shrink-0">
        <div
          className="absolute inset-0 opacity-[0.08] pointer-events-none"
          style={{
            backgroundImage:
              "radial-gradient(circle at 20% 20%, #167D83 0%, transparent 55%), radial-gradient(circle at 80% 85%, #D69A36 0%, transparent 50%)",
          }}
        />
        <div className="relative z-10 space-y-8">
          <div className="flex items-center justify-between gap-3">
            <img
              src="/brand/wasit/wasit-logo-dark.png"
              alt="WASIT"
              className="h-12 w-auto object-contain"
            />
            <button
              type="button"
              onClick={toggleLang}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-200 hover:text-white border border-white/15 rounded-lg px-3 py-1.5 cursor-pointer whitespace-nowrap"
            >
              <Languages className="w-3.5 h-3.5" />
              <span>{lang === "ar" ? "English" : "العربية"}</span>
            </button>
          </div>

          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#D69A36]">
              <ShieldCheck className="w-4 h-4" />
              <span>{t("إعداد النسخة الخاصة للمكتب لمرة واحدة", "One-Time Single-Office Provisioning")}</span>
            </div>
            <h1 className="text-2xl lg:text-3xl font-bold mt-2 leading-snug">
              {t("معالج تهيئة المكتب لأول مرة", "First-Time Office Setup Wizard")}
            </h1>
            <p className="text-slate-300 text-sm mt-3 leading-relaxed">
              {t(
                "أكمل الخطوات الثلاث لتعريف هوية مكتبك وإنشاء حساب مالك المكتب السيادي واستلام مفتاح الاسترداد الاحتياطي. سيتم إغلاق هذا المعالج نهائياً فور إتمام التهيئة.",
                "Complete these 3 steps to configure your agency identity, create the sovereign Office Owner account, and save your backup recovery key. This wizard locks permanently upon completion."
              )}
            </p>
          </div>

          {/* Vertical Stepper Summary */}
          <div className="space-y-3 pt-4 border-t border-white/10">
            {stepsMeta.map((s) => {
              const Icon = s.icon;
              const isDone = step > s.num;
              const isCurrent = step === s.num;
              return (
                <div
                  key={s.num}
                  className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl border transition-colors ${
                    isCurrent
                      ? "bg-[#167D83]/20 border-[#167D83] text-white"
                      : isDone
                        ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-200"
                        : "bg-white/[0.03] border-white/10 text-slate-400"
                  }`}
                >
                  <div
                    className={`w-7 h-7 rounded-lg flex items-center justify-center text-xs font-bold shrink-0 ${
                      isDone
                        ? "bg-emerald-500 text-white"
                        : isCurrent
                          ? "bg-[#167D83] text-white"
                          : "bg-white/10 text-slate-300"
                    }`}
                  >
                    {isDone ? <Check className="w-4 h-4" /> : s.num}
                  </div>
                  <div className="flex items-center gap-2 text-xs font-semibold">
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{s.label}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="relative z-10 mt-8 pt-4 border-t border-white/10 text-[11px] text-slate-400 flex items-center gap-2">
          <Lock className="w-3.5 h-3.5 text-[#D69A36] shrink-0" />
          <span>
            {t(
              "نظام مكتب واحد مستقل — لا يتوفر تسجيل عام للمستخدمين بعد التأسيس.",
              "Single-tenant deployment — public sign-up is permanently disabled after initialization."
            )}
          </span>
        </div>
      </aside>

      {/* Main Wizard Form Panel */}
      <main className="flex-1 flex items-center justify-center py-8 px-4 sm:p-6 lg:p-12 min-w-0">
        <div className="w-full max-w-xl min-w-0">
          <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-8 shadow-sm">
            {/* Compact Top Step Indicator */}
            <div className="flex items-center justify-between gap-2 pb-4 mb-6 border-b border-slate-100">
              <div className="text-xs font-bold text-[#167D83]">
                {t(`الخطوة ${step} من 3`, `Step ${step} of 3`)}
              </div>
              <div className="flex items-center gap-1.5">
                {[1, 2, 3].map((n) => (
                  <span
                    key={n}
                    className={`h-1.5 rounded-full transition-all ${
                      n === step
                        ? "w-8 bg-[#167D83]"
                        : n < step
                          ? "w-5 bg-emerald-500"
                          : "w-5 bg-slate-200"
                    }`}
                  />
                ))}
              </div>
            </div>

            {error && (
              <div className="mb-5">
                <InlineAlert tone="danger">{error}</InlineAlert>
              </div>
            )}

            {/* STEP 1: OFFICE IDENTITY */}
            {step === 1 && (
              <form onSubmit={handleNextStep1} className="space-y-4">
                <div className="mb-2">
                  <h2 className="text-xl font-bold text-[#17243A] flex items-center gap-2">
                    <Building2 className="w-5 h-5 text-[#167D83]" />
                    <span>{t("بيانات هوية المكتب", "Office Identity Details")}</span>
                  </h2>
                  <p className="text-xs text-slate-500 mt-1">
                    {t(
                      "ستُستخدم هذه البيانات في الترويسة الرسمية، التقارير، والفواتير ويمكن تعديلها لاحقاً من إدارة المكتب.",
                      "Used on official letterheads, reports, and invoices. Editable later in Office Management."
                    )}
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="sm:col-span-2">
                    <Field label={t("اسم المكتب", "Office Name")} required>
                      <input
                        type="text"
                        required
                        value={officeNameAr}
                        onChange={(e) => setOfficeNameAr(e.target.value)}
                        className={INPUT_CLS}
                        placeholder={t("مثال: مكتب وسيط التعاون للاستقدام", "e.g., Wasit Recruitment Office")}
                      />
                    </Field>
                  </div>

                  <div className="sm:col-span-2">
                    <Field label={t("اسم المكتب بالإنجليزية (اختياري)", "Office Name in English (Optional)")}>
                      <input
                        type="text"
                        dir="ltr"
                        value={officeNameEn}
                        onChange={(e) => setOfficeNameEn(e.target.value)}
                        className={INPUT_CLS}
                        placeholder="WASIT AL TAOUN for Recruitment"
                      />
                    </Field>
                  </div>

                  <Field label={t("رقم السجل التجاري / الترخيص", "CR / License Number")} required>
                    <input
                      type="text"
                      required
                      dir="ltr"
                      value={crOrLicenseNumber}
                      onChange={(e) => setCrOrLicenseNumber(e.target.value)}
                      className={`${INPUT_CLS} font-mono`}
                      placeholder="7034477831"
                    />
                  </Field>

                  <Field label={t("المدينة", "City")} required>
                    <input
                      type="text"
                      required
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      className={INPUT_CLS}
                      placeholder={t("مثال: الرياض / جدة", "e.g., Riyadh / Jeddah")}
                    />
                  </Field>

                  <Field label={t("رقم هاتف المكتب", "Office Phone")} required>
                    <input
                      type="tel"
                      required
                      dir="ltr"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      className={`${INPUT_CLS} font-mono`}
                      placeholder="+9665XXXXXXXX"
                    />
                  </Field>

                  <Field label={t("البريد الإلكتروني للمكتب", "Office Email")} required>
                    <input
                      type="email"
                      required
                      dir="ltr"
                      value={officeEmail}
                      onChange={(e) => setOfficeEmail(e.target.value)}
                      className={`${INPUT_CLS} font-mono`}
                      placeholder="info@office.sa"
                    />
                  </Field>
                </div>

                <div className="pt-3 flex justify-end">
                  <button type="submit" className={`${BTN_PRIMARY} px-6 py-2.5`}>
                    <span>{t("التالي: إنشاء حساب المالك", "Next: Create Owner Account")}</span>
                    {lang === "ar" ? <ArrowLeft className="w-4 h-4" /> : <ArrowRight className="w-4 h-4" />}
                  </button>
                </div>
              </form>
            )}

            {/* STEP 2: OFFICE OWNER ACCOUNT */}
            {step === 2 && (
              <form onSubmit={handleSubmitOwner} className="space-y-4">
                <div className="mb-2">
                  <h2 className="text-xl font-bold text-[#17243A] flex items-center gap-2">
                    <Crown className="w-5 h-5 text-[#D69A36]" />
                    <span>{t("إنشاء حساب مالك المكتب", "Create Office Owner Account")}</span>
                  </h2>
                  <p className="text-xs text-slate-500 mt-1">
                    {t(
                      "حساب مالك المكتب يمتلك الصلاحيات السيادية الكاملة ومحمي ضد التعليق أو التعديل من أي مستخدم آخر.",
                      "The Office Owner holds full sovereign permissions and is protected from modification by other users."
                    )}
                  </p>
                </div>

                <Field label={t("الاسم الكامل لمالك المكتب", "Owner Full Name")} required>
                  <input
                    type="text"
                    required
                    value={ownerFullName}
                    onChange={(e) => setOwnerFullName(e.target.value)}
                    className={INPUT_CLS}
                    placeholder={t("مثال: عبدالله محمد العتيبي", "e.g., Abdullah Al-Otaibi")}
                  />
                </Field>

                <Field label={t("البريد الإلكتروني / اسم المستخدم", "Email / Username")} required>
                  <input
                    type="text"
                    required
                    dir="ltr"
                    value={ownerEmail}
                    onChange={(e) => setOwnerEmail(e.target.value)}
                    className={`${INPUT_CLS} font-mono`}
                    placeholder="owner@office.sa"
                  />
                </Field>

                <Field label={t("كلمة المرور", "Password")} required>
                  <div className="relative">
                    <input
                      type={showPassword ? "text" : "password"}
                      required
                      minLength={10}
                      dir="ltr"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className={`${INPUT_CLS} pe-10`}
                      placeholder="StrongPass@2026!"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute top-1/2 -translate-y-1/2 end-2.5 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                      aria-label={showPassword ? "Hide password" : "Show password"}
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>

                  {/* Password Strength Indicator */}
                  <div className="mt-2 space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-slate-500">{t("قوة كلمة المرور:", "Password strength:")}</span>
                      <span className={`font-bold ${strength.textClass}`}>
                        {lang === "ar" ? strength.labelAr : strength.labelEn}
                      </span>
                    </div>
                    <div className="grid grid-cols-5 gap-1">
                      {[1, 2, 3, 4, 5].map((i) => (
                        <div
                          key={i}
                          className={`h-1.5 rounded-full transition-colors ${
                            strength.score >= i ? strength.barClass : "bg-slate-200"
                          }`}
                        />
                      ))}
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-2 gap-y-1 pt-1 text-[11px] text-slate-500">
                      <span className={strength.checks.length ? "text-emerald-700 font-semibold" : ""}>
                        {strength.checks.length ? "✓" : "•"} {t("10 أحرف على الأقل", "10+ characters")}
                      </span>
                      <span className={strength.checks.upper ? "text-emerald-700 font-semibold" : ""}>
                        {strength.checks.upper ? "✓" : "•"} {t("حرف كبير (A-Z)", "Uppercase")}
                      </span>
                      <span className={strength.checks.lower ? "text-emerald-700 font-semibold" : ""}>
                        {strength.checks.lower ? "✓" : "•"} {t("حرف صغير (a-z)", "Lowercase")}
                      </span>
                      <span className={strength.checks.digit ? "text-emerald-700 font-semibold" : ""}>
                        {strength.checks.digit ? "✓" : "•"} {t("رقم (0-9)", "Number")}
                      </span>
                      <span className={strength.checks.symbol ? "text-emerald-700 font-semibold" : ""}>
                        {strength.checks.symbol ? "✓" : "•"} {t("رمز خاص (!@#)", "Special symbol")}
                      </span>
                    </div>
                  </div>
                </Field>

                <Field label={t("تأكيد كلمة المرور", "Confirm Password")} required>
                  <input
                    type={showPassword ? "text" : "password"}
                    required
                    minLength={10}
                    dir="ltr"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className={INPUT_CLS}
                  />
                </Field>

                <div className="pt-3 flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      setStep(1);
                    }}
                    className={BTN_SECONDARY}
                    disabled={submitting}
                  >
                    {lang === "ar" ? <ArrowRight className="w-4 h-4" /> : <ArrowLeft className="w-4 h-4" />}
                    <span>{t("السابق", "Back")}</span>
                  </button>

                  <button type="submit" disabled={submitting} className={`${BTN_TEAL} px-6 py-2.5`}>
                    <ShieldCheck className="w-4 h-4" />
                    <span>
                      {submitting
                        ? t("جارٍ إنشاء المكتب وتوليد مفتاح الاسترداد...", "Creating office & recovery key...")
                        : t("إنشاء الحساب وتوليد مفتاح الاسترداد", "Create Account & Generate Key")}
                    </span>
                  </button>
                </div>
              </form>
            )}

            {/* STEP 3: ONE-TIME OWNER RECOVERY KEY */}
            {step === 3 && recoveryKey && (
              <div className="space-y-5">
                <div>
                  <div className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 mb-1">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>{t("تمت تهيئة المكتب وحساب المالك بنجاح", "Office & Owner Initialized")}</span>
                  </div>
                  <h2 className="text-xl font-bold text-[#17243A] flex items-center gap-2">
                    <KeyRound className="w-5 h-5 text-[#D69A36]" />
                    <span>{t("مفتاح الاسترداد الاحتياطي لمالك المكتب", "Owner Backup Recovery Key")}</span>
                  </h2>
                  <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
                    {t(
                      "يظهر هذا المفتاح مرة واحدة فقط ولا يُخزَّن بنص مقروء في النظام. احتفظ به في مكان آمن لتتمكن من استعادة حساب مالك المكتب فوراً في حال نسيان كلمة المرور.",
                      "This key is displayed once and never stored in plaintext. Save it securely to reset your Owner password anytime."
                    )}
                  </p>
                </div>

                {/* High-contrast Key Display Box */}
                <div className="rounded-xl border-2 border-[#D69A36]/50 bg-[#0F2033] p-5 text-center space-y-3">
                  <div className="text-[11px] font-semibold text-[#D69A36] uppercase tracking-wider">
                    {t("مفتاح الاسترداد السري (لمرة واحدة)", "SECRET OWNER RECOVERY KEY")}
                  </div>
                  <div
                    dir="ltr"
                    className="font-mono text-lg sm:text-xl font-bold tracking-wider text-white bg-white/10 rounded-lg py-3 px-4 select-all break-all"
                  >
                    {recoveryKey}
                  </div>
                  <div className="flex justify-center">
                    <button
                      type="button"
                      onClick={() => void handleCopyKey()}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#D69A36] hover:bg-[#C28A2A] text-[#0F2033] text-xs font-bold transition-colors cursor-pointer"
                    >
                      {copiedKey ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                      <span>{copiedKey ? t("تم نسخ المفتاح", "Key Copied") : t("نسخ المفتاح", "Copy Key")}</span>
                    </button>
                  </div>
                </div>

                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3.5 flex items-start gap-2.5 text-xs text-amber-900">
                  <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <span className="leading-relaxed">
                    {t(
                      "تم إغلاق معالج التهيئة بشكل دائم. في الزيارات القادمة سيفتح النظام مباشرة على شاشة تسجيل الدخول فقط.",
                      "The setup wizard is now permanently locked. Future visits will go directly to the Login screen."
                    )}
                  </span>
                </div>

                <label className="flex items-start gap-2.5 p-3.5 rounded-xl border border-slate-200 hover:bg-slate-50 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={savedConfirmed}
                    onChange={(e) => setSavedConfirmed(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#167D83] focus:ring-[#167D83] cursor-pointer"
                  />
                  <span className="text-xs font-bold text-[#17243A] leading-relaxed">
                    {t(
                      "قمت بحفظ مفتاح الاسترداد في مكان آمن وأدرك أنه لن يُعرض مرة أخرى.",
                      "I have saved the recovery key in a safe place and understand it will not be shown again."
                    )}
                  </span>
                </label>

                <button
                  type="button"
                  disabled={!savedConfirmed}
                  onClick={handleFinish}
                  className={`${BTN_PRIMARY} w-full py-3 disabled:opacity-50`}
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>{t("الدخول إلى لوحة تحكم المكتب", "Enter Office Dashboard")}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
