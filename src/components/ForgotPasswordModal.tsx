import React, { useEffect, useMemo, useState } from "react";
import {
  Check,
  CheckCircle2,
  Copy,
  Crown,
  Eye,
  EyeOff,
  KeyRound,
  Mail,
  Send,
  ShieldCheck,
  Users,
} from "lucide-react";
import { apiRequest, ApiError } from "../lib/api.ts";
import { useI18n } from "../i18n.tsx";
import type { AuthCapabilitiesSummary } from "../shared/types.ts";
import { BTN_PRIMARY, BTN_SECONDARY, BTN_TEAL, Field, INPUT_CLS, InlineAlert, Modal } from "./ui.tsx";
import { evaluatePasswordStrength } from "../shared/passwordStrength.ts";
import { PasswordResetViaChannelPanel } from "./auth/PasswordResetViaChannelPanel.tsx";

interface ForgotPasswordModalProps {
  open: boolean;
  authCapabilities?: AuthCapabilitiesSummary | null;
  onClose: () => void;
  onOwnerPasswordResetSuccess?: (ownerEmail: string) => void;
}

export function ForgotPasswordModal({
  open,
  authCapabilities,
  onClose,
  onOwnerPasswordResetSuccess,
}: ForgotPasswordModalProps) {
  const { lang, t } = useI18n();
  const [rolePath, setRolePath] = useState<"channel" | "owner" | "staff">("channel");

  // Staff path state (always starts completely empty)
  const [staffIdentifier, setStaffIdentifier] = useState("");
  const [staffSubmitting, setStaffSubmitting] = useState(false);
  const [staffError, setStaffError] = useState<string | null>(null);
  const [staffSuccess, setStaffSuccess] = useState<string | null>(null);

  // Owner backup key path state (always starts completely empty)
  const [ownerIdentifier, setOwnerIdentifier] = useState("");
  const [recoveryKey, setRecoveryKey] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPwd, setShowPwd] = useState(false);
  const [ownerSubmitting, setOwnerSubmitting] = useState(false);
  const [ownerError, setOwnerError] = useState<string | null>(null);
  const [rotatedKeyResult, setRotatedKeyResult] = useState<{
    message: string;
    ownerEmail: string;
    newRecoveryKey: string;
    usedDevToken: boolean;
  } | null>(null);
  const [copiedNewKey, setCopiedNewKey] = useState(false);

  const strength = useMemo(() => evaluatePasswordStrength(newPassword), [newPassword]);

  const resetModalState = () => {
    setStaffIdentifier("");
    setStaffError(null);
    setStaffSuccess(null);
    setOwnerIdentifier("");
    setOwnerError(null);
    setRecoveryKey("");
    setNewPassword("");
    setConfirmPassword("");
    setRotatedKeyResult(null);
    setCopiedNewKey(false);
  };

  useEffect(() => {
    if (open) {
      resetModalState();
    }
  }, [open]);

  const handleClose = () => {
    resetModalState();
    onClose();
  };

  const handleStaffSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setStaffError(null);
    setStaffSuccess(null);
    if (staffIdentifier.trim().length < 2) {
      setStaffError(t("يرجى إدخال البريد الإلكتروني أو اسم المستخدم المسجّل.", "Enter your registered email or username."));
      return;
    }
    setStaffSubmitting(true);
    try {
      const res = await apiRequest<{ success: boolean; message: string }>("/auth/forgot-password/staff", {
        method: "POST",
        body: { identifier: staffIdentifier.trim() },
        skipOfflineQueue: true,
      });
      setStaffSuccess(res.message);
    } catch (err) {
      setStaffError(
        err instanceof ApiError ? err.message : t("تعذر إرسال الطلب حالياً.", "Could not submit request.")
      );
    } finally {
      setStaffSubmitting(false);
    }
  };

  const handleOwnerSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setOwnerError(null);
    if (ownerIdentifier.trim().length < 2) {
      setOwnerError(t("يرجى إدخال البريد الإلكتروني أو اسم المستخدم لمالك المكتب.", "Enter the owner email or username."));
      return;
    }
    if (recoveryKey.trim().length < 6) {
      setOwnerError(t("يرجى إدخال مفتاح الاسترداد الاحتياطي أو رمز المطور لمرة واحدة.", "Enter your backup recovery key or developer token."));
      return;
    }
    const classesMet = [strength.checks.lower, strength.checks.digit, strength.checks.symbol].filter(Boolean).length;
    if (!strength.checks.length || classesMet < 2) {
      setOwnerError(
        t(
          "يجب أن تتكون كلمة المرور الجديدة من 8 أحرف على الأقل وتجمع بين فئتين على الأقل (أحرف عربية أو إنجليزية، أرقام، أو رموز خاصة).",
          "New password must be at least 8 characters and combine at least 2 classes (Arabic/English letters, digits, or special symbols)."
        )
      );
      return;
    }
    if (newPassword !== confirmPassword) {
      setOwnerError(t("كلمتا المرور غير متطابقتين.", "Passwords do not match."));
      return;
    }

    setOwnerSubmitting(true);
    try {
      const res = await apiRequest<{
        success: boolean;
        ownerEmail: string;
        newRecoveryKey: string;
        usedDevToken: boolean;
        message: string;
      }>("/auth/forgot-password/owner-recovery", {
        method: "POST",
        body: {
          identifier: ownerIdentifier.trim(),
          recoveryKey: recoveryKey.trim(),
          newPassword,
          confirmPassword,
        },
        skipOfflineQueue: true,
      });
      setRotatedKeyResult(res);
      onOwnerPasswordResetSuccess?.(res.ownerEmail);
    } catch (err) {
      setOwnerError(
        err instanceof ApiError ? err.message : t("تعذر التحقق من مفتاح الاسترداد.", "Recovery verification failed.")
      );
    } finally {
      setOwnerSubmitting(false);
    }
  };

  const handleCopyRotatedKey = async () => {
    if (!rotatedKeyResult?.newRecoveryKey) return;
    try {
      await navigator.clipboard?.writeText(rotatedKeyResult.newRecoveryKey);
      setCopiedNewKey(true);
      setTimeout(() => setCopiedNewKey(false), 2200);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = rotatedKeyResult.newRecoveryKey;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
      setCopiedNewKey(true);
      setTimeout(() => setCopiedNewKey(false), 2200);
    }
  };

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title={t("استعادة كلمة المرور", "Password Recovery")}
      maxWidth="max-w-lg"
    >
      <div className="space-y-5">
        {/* Recovery Method Selector */}
        <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-slate-100 border border-slate-200">
          <button
            type="button"
            onClick={() => {
              setRolePath("channel");
              setStaffError(null);
              setOwnerError(null);
            }}
            className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg text-[11px] sm:text-xs font-bold transition-all cursor-pointer ${
              rolePath === "channel"
                ? "bg-teal-700 text-white shadow-sm"
                : "text-slate-600 hover:text-teal-800"
            }`}
          >
            <Mail className="w-3.5 h-3.5 shrink-0" />
            <span>{t("بريد / واتساب", "Email / WA")}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setRolePath("owner");
              setStaffError(null);
            }}
            className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg text-[11px] sm:text-xs font-bold transition-all cursor-pointer ${
              rolePath === "owner"
                ? "bg-teal-700 text-white shadow-sm"
                : "text-slate-600 hover:text-teal-800"
            }`}
          >
            <Crown className="w-3.5 h-3.5 text-[#D69A36] shrink-0" />
            <span>{t("مفتاح المالك", "Recovery Key")}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setRolePath("staff");
              setOwnerError(null);
            }}
            className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg text-[11px] sm:text-xs font-bold transition-all cursor-pointer ${
              rolePath === "staff"
                ? "bg-teal-700 text-white shadow-sm"
                : "text-slate-600 hover:text-teal-800"
            }`}
          >
            <Users className="w-3.5 h-3.5 shrink-0" />
            <span>{t("طلب للإدارة", "Staff Request")}</span>
          </button>
        </div>

        {/* PATH 1: SELF-SERVICE EMAIL OR WHATSAPP (MAGIC LINK + 6-DIGIT OTP) */}
        {rolePath === "channel" && (
          <PasswordResetViaChannelPanel
            authCapabilities={authCapabilities}
            onSuccessLoginRedirect={handleClose}
            onCancel={handleClose}
          />
        )}

        {/* PATH 2: OFFICE OWNER BACKUP RECOVERY KEY */}
        {rolePath === "owner" && (
          <div className="space-y-4">
            {rotatedKeyResult ? (
              <div className="space-y-4">
                <InlineAlert tone="success">
                  <div className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                    <span className="leading-relaxed">{rotatedKeyResult.message}</span>
                  </div>
                </InlineAlert>

                <div className="rounded-xl border-2 border-[#D69A36]/50 bg-[#0F2033] p-4 text-center space-y-2.5">
                  <div className="text-[11px] font-semibold text-[#D69A36]">
                    {t("مفتاح الاسترداد الاحتياطي الجديد (احفظه الآن)", "NEW ROTATED OWNER RECOVERY KEY (SAVE NOW)")}
                  </div>
                  <div
                    dir="ltr"
                    className="font-mono text-base sm:text-lg font-bold tracking-wider text-white bg-white/10 rounded-lg py-2.5 px-3 select-all break-all"
                  >
                    {rotatedKeyResult.newRecoveryKey}
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopyRotatedKey()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#D69A36] hover:bg-[#C28A2A] text-[#0F2033] text-xs font-bold cursor-pointer"
                  >
                    {copiedNewKey ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedNewKey ? t("تم النسخ", "Copied") : t("نسخ المفتاح الجديد", "Copy New Key")}</span>
                  </button>
                </div>

                <button type="button" onClick={handleClose} className={`${BTN_PRIMARY} w-full`}>
                  <ShieldCheck className="w-4 h-4" />
                  <span>{t("الانتقال لتسجيل الدخول بكلمة المرور الجديدة", "Proceed to Sign In")}</span>
                </button>
              </div>
            ) : (
              <>
                <p className="text-xs text-slate-600 leading-relaxed">
                  {t(
                    "يمكن لمالك المكتب إعادة تعيين كلمة المرور فوراً باستخدام مفتاح الاسترداد الاحتياطي المحفوظ لديه (أو رمز الاسترداد الطارئ لمرة واحدة الصادر من الدعم التقني عند فقدان المفتاح). سيتم تدوير وتوليد مفتاح استرداد جديد تلقائياً فور نجاح العملية.",
                    "The Office Owner can reset their password immediately using their saved Backup Recovery Key (or a one-time technical support recovery code). A new Recovery Key is automatically rotated upon success."
                  )}
                </p>

                {ownerError && <InlineAlert tone="danger">{ownerError}</InlineAlert>}

                <form onSubmit={handleOwnerSubmit} className="space-y-3.5" autoComplete="off">
                  <Field label={t("البريد الإلكتروني / اسم المستخدم لمالك المكتب", "Owner Email / Username")} required>
                    <input
                      type="text"
                      required
                      dir="auto"
                      autoComplete="off"
                      value={ownerIdentifier}
                      onChange={(e) => setOwnerIdentifier(e.target.value)}
                      className={INPUT_CLS}
                      placeholder={t("أدخل بريد أو معرف مالك المكتب", "Enter Office Owner email or username")}
                    />
                  </Field>

                  <Field
                    label={t("مفتاح الاسترداد الاحتياطي (أو رمز الاسترداد لمرة واحدة)", "Backup Recovery Key (or One-Time Code)")}
                    required
                  >
                    <input
                      type="text"
                      required
                      dir="ltr"
                      autoComplete="off"
                      value={recoveryKey}
                      onChange={(e) => setRecoveryKey(e.target.value)}
                      className={`${INPUT_CLS} font-mono uppercase`}
                      placeholder="WASIT-REC-XXXX-XXXX-XXXX"
                    />
                  </Field>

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
                        placeholder={t("10 أحرف فأكثر مع أحرف وأرقام ورموز", "10+ chars with letters, numbers & symbols")}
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
                    <button type="button" onClick={handleClose} className={BTN_SECONDARY}>
                      {t("إلغاء", "Cancel")}
                    </button>
                    <button type="submit" disabled={ownerSubmitting} className={BTN_PRIMARY}>
                      <KeyRound className="w-4 h-4" />
                      <span>
                        {ownerSubmitting
                          ? t("جارٍ التحقق والتحديث...", "Verifying & Updating...")
                          : t("إعادة تعيين كلمة مرور المالك", "Reset Owner Password")}
                      </span>
                    </button>
                  </div>
                </form>
              </>
            )}
          </div>
        )}

        {/* PATH 3: REGULAR STAFF APPROVAL REQUEST */}
        {rolePath === "staff" && (
          <div className="space-y-4">
            <p className="text-xs text-slate-600 leading-relaxed">
              {t(
                "أدخل بريدك الإلكتروني أو اسم المستخدم المسجّل لإرسال طلب إعادة تعيين كلمة المرور مباشرة إلى مالك المكتب أو المدير العام لتزويدك بكلمة مرور مؤقتة.",
                "Enter your registered email or username to send a password reset request directly to the Office Owner or Manager."
              )}
            </p>

            {staffError && <InlineAlert tone="danger">{staffError}</InlineAlert>}

            {staffSuccess ? (
              <div className="space-y-4">
                <InlineAlert tone="success">
                  <div className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                    <span className="leading-relaxed">{staffSuccess}</span>
                  </div>
                </InlineAlert>
                <button type="button" onClick={handleClose} className={`${BTN_PRIMARY} w-full`}>
                  {t("العودة لشاشة الدخول", "Back to Sign In")}
                </button>
              </div>
            ) : (
              <form onSubmit={handleStaffSubmit} className="space-y-4" autoComplete="off">
                <Field label={t("البريد الإلكتروني أو اسم المستخدم", "Registered Email or Username")} required>
                  <input
                    type="text"
                    required
                    dir="auto"
                    autoComplete="off"
                    value={staffIdentifier}
                    onChange={(e) => setStaffIdentifier(e.target.value)}
                    className={INPUT_CLS}
                    placeholder={t("أدخل بريدك الإلكتروني أو اسم المستخدم", "Enter your registered email or username")}
                  />
                </Field>

                <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                  <button type="button" onClick={handleClose} className={BTN_SECONDARY}>
                    {t("إلغاء", "Cancel")}
                  </button>
                  <button type="submit" disabled={staffSubmitting} className={BTN_TEAL}>
                    <Send className="w-4 h-4" />
                    <span>
                      {staffSubmitting
                        ? t("جارٍ إرسال الطلب...", "Sending request...")
                        : t("إرسال طلب إعادة تعيين للإدارة", "Send Reset Request to Management")}
                    </span>
                  </button>
                </div>
              </form>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
