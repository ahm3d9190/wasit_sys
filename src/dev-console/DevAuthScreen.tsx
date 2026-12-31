import React, { useState } from "react";
import { ArrowRight, Check, Copy, KeyRound, Lock, ShieldAlert, ShieldCheck, Smartphone, Terminal } from "lucide-react";
import { devApiRequest, DevApiError, setDevAuthCredentials } from "../core/security/authHelpers";

interface DevAuthScreenProps {
  needsInitialSetup: boolean;
  envConfigured: boolean;
  envMissingInProduction?: boolean;
  missingEnvVars?: string[];
  totpEnabled?: boolean;
  masterRecoveryConfigured?: boolean;
  onAuthenticated: (email: string, envHashHelper?: string) => void;
}

export function DevAuthScreen({
  needsInitialSetup,
  envConfigured,
  envMissingInProduction = false,
  missingEnvVars = [],
  totpEnabled = false,
  masterRecoveryConfigured = false,
  onAuthenticated,
}: DevAuthScreenProps) {
  const [mode, setMode] = useState<"login" | "forgot">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  // Developer Forgot Password state
  const [masterRecoveryKey, setMasterRecoveryKey] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [recoverySuccess, setRecoverySuccess] = useState<{
    message: string;
    envConfigured: boolean;
    envHashHelper?: string;
  } | null>(null);
  const [copiedHash, setCopiedHash] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleBackToSystemLogin = () => {
    try {
      window.sessionStorage.setItem("wasit_skip_welcome_once", "1");
    } catch {
      // ignore storage restriction
    }
    window.dispatchEvent(new CustomEvent("wasit:exit-dev-console"));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const normalizedEmail = email.trim().toLowerCase();
    const trimmedPassword = password.trim();
    const trimmedConfirm = confirmPassword.trim();

    if (needsInitialSetup && trimmedPassword !== trimmedConfirm) {
      setError("تأكيد كلمة المرور غير متطابق.");
      return;
    }

    setLoading(true);
    try {
      const endpoint = needsInitialSetup ? "/auth/claim" : "/auth/login";
      const res = await devApiRequest<{
        authenticated: boolean;
        email: string;
        csrfToken: string;
        devToken: string;
        envHashHelper?: string;
      }>(endpoint, {
        method: "POST",
        body: { email: normalizedEmail, password: trimmedPassword },
      });

      setDevAuthCredentials(res.csrfToken, res.devToken);
      onAuthenticated(res.email, res.envHashHelper);
    } catch (err) {
      if (err instanceof DevApiError) {
        setError(err.message);
      } else {
        setError("تعذر الاتصال بخادم التحقق.");
      }
    } finally {
      setLoading(false);
    }
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setRecoverySuccess(null);

    const normalizedEmail = email.trim().toLowerCase();
    const trimmedRecoveryKey = masterRecoveryKey.trim();
    const trimmedNewPassword = newPassword.trim();
    const trimmedConfirmNew = confirmNewPassword.trim();

    if (trimmedNewPassword !== trimmedConfirmNew) {
      setError("كلمتا المرور الجديدتان غير متطابقتين.");
      return;
    }
    if (totpEnabled && !/^\d{6}$/.test(totpCode.trim())) {
      setError("يرجى إدخال رمز المصادقة الثنائية (TOTP) المكون من 6 أرقام.");
      return;
    }

    setLoading(true);
    try {
      const res = await devApiRequest<{
        success: boolean;
        message: string;
        envConfigured: boolean;
        envHashHelper?: string;
      }>("/auth/forgot-password", {
        method: "POST",
        body: {
          email: normalizedEmail,
          masterRecoveryKey: trimmedRecoveryKey,
          totpCode: totpCode.trim(),
          newPassword: trimmedNewPassword,
          confirmPassword: trimmedConfirmNew,
        },
      });
      setRecoverySuccess({
        message: res.message,
        envConfigured: res.envConfigured,
        envHashHelper: res.envHashHelper,
      });
      setMasterRecoveryKey("");
      setTotpCode("");
      setNewPassword("");
      setConfirmNewPassword("");
    } catch (err) {
      if (err instanceof DevApiError) {
        setError(err.message);
      } else {
        setError("تعذر إتمام عملية استرداد كلمة مرور المطور.");
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div dir="rtl" className="min-h-screen bg-[#0F1828] text-slate-100 flex items-center justify-center p-6">
      <div className="w-full max-w-md bg-white text-slate-900 rounded-xl border border-slate-200 overflow-hidden">
        <div className="bg-[#17243A] text-white px-6 py-5 border-b border-slate-700/60">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-[#167D83] flex items-center justify-center text-white shrink-0">
              <Terminal className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-base font-bold tracking-tight">بوابة التحكم للمطور — WASIT</h1>
              <p className="text-xs text-slate-300 mt-0.5">
                {mode === "forgot"
                  ? "استرداد كلمة مرور المطور (مفتاح الاسترداد الرئيسي + TOTP)"
                  : needsInitialSetup
                    ? "التهيئة الأمنية الأولية لحساب المطور (لمرة واحدة)"
                    : "دخول معزول ومشفّر لإدارة التراخيص وقواعد البيانات"}
              </p>
            </div>
          </div>
        </div>

        {mode === "forgot" && !needsInitialSetup ? (
          <form onSubmit={handleForgotSubmit} className="p-6 space-y-4">
            <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-700 text-xs leading-relaxed flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 text-[#167D83] shrink-0 mt-0.5" />
              <div>
                تتطلب إعادة تعيين كلمة مرور المطور{" "}
                <strong>مفتاح الاسترداد السيرفري (DEVELOPER_RECOVERY_KEY)</strong>
                {totpEnabled ? " بالإضافة إلى رمز التحقق الثنائي (TOTP 6 أرقام) من تطبيق المصادقة." : "."}
              </div>
            </div>

            {!masterRecoveryConfigured && (
              <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs">
                ملاحظة: لم يتم ضبط <span dir="ltr" className="font-mono font-semibold">DEVELOPER_RECOVERY_KEY</span> بعد. اضبطه في متغيرات البيئة (Vercel) أو من تبويب الأمان والخزنة.
              </div>
            )}

            {error && (
              <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
                {error}
              </div>
            )}

            {recoverySuccess && (
              <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-300 text-emerald-950 text-xs space-y-2">
                <div className="font-bold">{recoverySuccess.message}</div>
                {recoverySuccess.envConfigured && recoverySuccess.envHashHelper && (
                  <div className="flex items-center gap-2 bg-white border border-emerald-200 rounded p-2">
                    <code dir="ltr" className="font-mono text-[10px] break-all flex-1">
                      {recoverySuccess.envHashHelper}
                    </code>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(recoverySuccess.envHashHelper || "");
                        setCopiedHash(true);
                        setTimeout(() => setCopiedHash(false), 1800);
                      }}
                      className="px-2 py-1 rounded bg-[#17243A] text-white text-[10px] font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      {copiedHash ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedHash ? "تم" : "نسخ"}</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                البريد الإلكتروني للمطور
              </label>
              <input
                type="email"
                required
                dir="ltr"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="developer@domain.com"
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-[#167D83]/30 focus:border-[#167D83]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                مفتاح استرداد المطور (DEVELOPER_RECOVERY_KEY)
              </label>
              <input
                type="password"
                required
                dir="ltr"
                autoComplete="off"
                value={masterRecoveryKey}
                onChange={(e) => setMasterRecoveryKey(e.target.value)}
                placeholder="WASIT-MREC-XXXXX-XXXXX-XXXXX-XXXXX"
                className="w-full px-3.5 py-2.5 text-sm font-mono rounded-lg border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-[#167D83]/30 focus:border-[#167D83]"
              />
            </div>

            {totpEnabled && (
              <div>
                <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 mb-1.5">
                  <Smartphone className="w-3.5 h-3.5 text-[#167D83]" />
                  <span>رمز المصادقة الثنائية (TOTP — 6 أرقام)</span>
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  required
                  dir="ltr"
                  maxLength={6}
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  placeholder="000000"
                  className="w-full px-3.5 py-2.5 text-center tracking-[0.4em] font-mono text-base font-bold rounded-lg border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-[#167D83]/30 focus:border-[#167D83]"
                />
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  كلمة المرور الجديدة
                </label>
                <input
                  type="password"
                  required
                  dir="ltr"
                  minLength={10}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-[#167D83]/30"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  تأكيد كلمة المرور
                </label>
                <input
                  type="password"
                  required
                  dir="ltr"
                  minLength={10}
                  value={confirmNewPassword}
                  onChange={(e) => setConfirmNewPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-[#167D83]/30"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 px-4 rounded-lg bg-[#167D83] hover:bg-[#13696E] disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <KeyRound className="w-4 h-4" />
              <span>{loading ? "جارٍ التحقق وإعادة التعيين..." : "تعيين كلمة مرور المطور الجديدة"}</span>
            </button>

            <div className="flex flex-col gap-1.5 pt-1">
              <button
                type="button"
                onClick={() => {
                  setMode("login");
                  setError(null);
                }}
                className="w-full py-2 text-xs font-semibold text-slate-600 hover:text-[#17243A] flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <ArrowRight className="w-3.5 h-3.5" />
                <span>العودة لتسجيل الدخول</span>
              </button>

              <button
                type="button"
                onClick={handleBackToSystemLogin}
                className="w-full py-2 px-4 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 hover:text-[#17243A] flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <ArrowRight className="w-3.5 h-3.5 text-[#167D83]" />
                <span>العودة لشاشة تسجيل الدخول للنظام</span>
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleSubmit} className="p-6 space-y-4">
            {needsInitialSetup && (
              <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs leading-relaxed">
                <p className="font-semibold mb-1">إعداد حساب المطور لبيئة المعاينة</p>
                <p>
                  متغيرات البيئة <span dir="ltr" className="font-mono font-semibold">DEVELOPER_EMAIL</span> و
                  <span dir="ltr" className="font-mono font-semibold"> DEVELOPER_PASSWORD</span> غير مضبوطة بعد.
                  أنشئ بيانات دخول المطور الآن لتأمين البوابة فوراً، ثم انقلها إلى متغيرات البيئة قبل النشر.
                </p>
              </div>
            )}

            {!needsInitialSetup && envMissingInProduction && (
              <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-300 text-amber-950 text-xs leading-relaxed space-y-1">
                <p className="font-bold">تنبيه إعدادات الخادم (Vercel Environment Variables):</p>
                <p>
                  بعض متغيرات دخول المطور مفقودة على الخادم:{" "}
                  <span dir="ltr" className="font-mono font-semibold">
                    {(missingEnvVars.length > 0 ? missingEnvVars : ["DEVELOPER_EMAIL", "DEVELOPER_PASSWORD"]).join(", ")}
                  </span>
                  . أضفها في إعدادات البيئة ثم أعد النشر، أو استخدم{" "}
                  <strong>نسيت كلمة مرور المطور؟</strong> إذا كان مفتاح الاسترداد مفعلاً.
                </p>
              </div>
            )}

            {!needsInitialSetup && !envMissingInProduction && envConfigured && (
              <div className="flex items-center gap-2 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>التوثيق مفعّل عبر متغيرات البيئة المحمية على الخادم</span>
              </div>
            )}

            {error && (
              <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
                {error}
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                البريد الإلكتروني للمطور
              </label>
              <input
                type="email"
                required
                dir="ltr"
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="developer@domain.com"
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-[#167D83]/30 focus:border-[#167D83]"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-xs font-semibold text-slate-700">
                  كلمة المرور {needsInitialSetup ? "(10 أحرف على الأقل)" : ""}
                </label>
                {!needsInitialSetup && (
                  <button
                    type="button"
                    onClick={() => {
                      setMode("forgot");
                      setError(null);
                      setRecoverySuccess(null);
                    }}
                    className="text-[11px] font-semibold text-[#167D83] hover:underline cursor-pointer"
                  >
                    نسيت كلمة مرور المطور؟
                  </button>
                )}
              </div>
              <input
                type="password"
                required
                dir="ltr"
                minLength={needsInitialSetup ? 10 : 1}
                autoComplete={needsInitialSetup ? "new-password" : "current-password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••••••"
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-[#167D83]/30 focus:border-[#167D83]"
              />
            </div>

            {needsInitialSetup && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  تأكيد كلمة المرور
                </label>
                <input
                  type="password"
                  required
                  dir="ltr"
                  minLength={10}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-[#167D83]/30 focus:border-[#167D83]"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 px-4 rounded-lg bg-[#17243A] hover:bg-[#1E2F4C] disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              {needsInitialSetup ? <KeyRound className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
              <span>
                {loading
                  ? "جارٍ التحقق..."
                  : needsInitialSetup
                    ? "تأمين حساب المطور والدخول"
                    : "تسجيل الدخول لبوابة المطور"}
              </span>
            </button>

            <button
              type="button"
              onClick={handleBackToSystemLogin}
              className="w-full py-2.5 px-4 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 hover:text-[#17243A] text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <ArrowRight className="w-4 h-4 text-[#167D83]" />
              <span>العودة لشاشة تسجيل الدخول للنظام</span>
            </button>

            <p className="text-[11px] text-slate-500 text-center pt-1">
              جلسة مشفّرة ومعزولة كلياً عن حسابات موظفي المكتب — محمية بدرع الخزنة ضد هجمات التخمين.
            </p>
          </form>
        )}
      </div>
    </div>
  );
}

