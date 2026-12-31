import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  History,
  KeyRound,
  Lock,
  QrCode,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Timer,
  UserCheck,
  UserCog,
} from "lucide-react";
import QRCode from "qrcode";
import { devApiRequest, DevApiError } from "../core/security/authHelpers";
import type { DevVaultStatusResponse } from "../shared/types";
import { DevVaultAuthModal, type VaultCredentialsPayload } from "./DevVaultAuthModal";

interface DevSecurityVaultPanelProps {
  vaultStatus: DevVaultStatusResponse | null;
  onRefreshVault: () => Promise<void>;
  onRefreshOverview: () => Promise<void>;
  onNotify: (msg: string, tone?: "success" | "error") => void;
}

type PendingVaultAction =
  | { type: "ROTATE_VAULT_KEY" }
  | { type: "ROTATE_MASTER_KEY" }
  | { type: "REBIND_TOTP" }
  | { type: "DEV_PASSWORD_CHANGE" }
  | { type: "OWNER_RESCUE" };

function formatFreezeTimer(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function DevSecurityVaultPanel({
  vaultStatus,
  onRefreshVault,
  onRefreshOverview,
  onNotify,
}: DevSecurityVaultPanelProps) {
  const [busy, setBusy] = useState(false);
  const [freezeRemaining, setFreezeRemaining] = useState(0);

  // One-time revealed secrets (never re-fetched)
  const [revealedVaultKey, setRevealedVaultKey] = useState<{ key: string; envHash: string } | null>(null);
  const [revealedMasterKey, setRevealedMasterKey] = useState<{ key: string; envHash: string } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // TOTP QR Setup Wizard state
  const [totpSetup, setTotpSetup] = useState<{
    secretBase32: string;
    otpauthUri: string;
    accountEmail: string;
    qrCodeDataUrl?: string;
  } | null>(null);
  const [totpQrDataUrl, setTotpQrDataUrl] = useState<string>("");
  const [totpVerifyCode, setTotpVerifyCode] = useState("");
  const [totpVerifying, setTotpVerifying] = useState(false);

  // Owner Credential Rescue form
  const [ownerNewEmail, setOwnerNewEmail] = useState("");
  const [ownerNewPassword, setOwnerNewPassword] = useState("");
  const [issueTempPassword, setIssueTempPassword] = useState(false);
  const [requireDualCustody, setRequireDualCustody] = useState(false);
  const [ownerConsentCode, setOwnerConsentCode] = useState("");
  const [ownerTempPasswordResult, setOwnerTempPasswordResult] = useState<{
    email: string;
    tempPassword: string;
  } | null>(null);

  // Developer Password Change form
  const [devNewPassword, setDevNewPassword] = useState("");
  const [devConfirmPassword, setDevConfirmPassword] = useState("");
  const [devEnvHashHelper, setDevEnvHashHelper] = useState<string | null>(null);

  // Vault Modal state
  const [pendingAction, setPendingAction] = useState<PendingVaultAction | null>(null);
  const [vaultModalError, setVaultModalError] = useState<string | null>(null);
  const [vaultModalBusy, setVaultModalBusy] = useState(false);

  useEffect(() => {
    setFreezeRemaining(vaultStatus?.remainingFreezeSeconds || 0);
  }, [vaultStatus?.remainingFreezeSeconds, vaultStatus?.frozenUntil]);

  useEffect(() => {
    if (freezeRemaining <= 0) return;
    const t = setInterval(() => {
      setFreezeRemaining((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(t);
  }, [freezeRemaining]);

  useEffect(() => {
    let cancelled = false;
    if (!totpSetup?.otpauthUri) {
      setTotpQrDataUrl("");
      return;
    }
    if (totpSetup.qrCodeDataUrl) {
      setTotpQrDataUrl(totpSetup.qrCodeDataUrl);
    }
    void QRCode.toDataURL(totpSetup.otpauthUri, {
      width: 240,
      margin: 3,
      errorCorrectionLevel: "M",
      color: {
        dark: "#0F1828",
        light: "#FFFFFF",
      },
    })
      .then((dataUrl) => {
        if (!cancelled) {
          setTotpQrDataUrl(dataUrl);
        }
      })
      .catch(() => {
        if (!cancelled && totpSetup.qrCodeDataUrl) {
          setTotpQrDataUrl(totpSetup.qrCodeDataUrl);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [totpSetup]);

  const copyText = (id: string, value: string) => {
    void navigator.clipboard?.writeText(value);
    setCopiedId(id);
    setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
  };

  // Initial one-time setup calls (or trigger Vault Modal if already active)
  const triggerSetupVaultKey = async () => {
    if (vaultStatus?.vaultReady) {
      setVaultModalError(null);
      setPendingAction({ type: "ROTATE_VAULT_KEY" });
      return;
    }
    setBusy(true);
    try {
      const res = await devApiRequest<{
        vaultKey: string;
        envHashHelper: string;
        message: string;
      }>("/vault/setup-key", { method: "POST", body: {} });
      setRevealedVaultKey({ key: res.vaultKey, envHash: res.envHashHelper });
      onNotify(res.message, "success");
      await onRefreshVault();
    } catch (err) {
      onNotify(err instanceof DevApiError ? err.message : "تعذر إنشاء مفتاح الخزنة.", "error");
    } finally {
      setBusy(false);
    }
  };

  const triggerSetupMasterRecoveryKey = async () => {
    if (vaultStatus?.masterRecoveryConfigured && vaultStatus?.vaultReady) {
      setVaultModalError(null);
      setPendingAction({ type: "ROTATE_MASTER_KEY" });
      return;
    }
    setBusy(true);
    try {
      const res = await devApiRequest<{
        masterRecoveryKey: string;
        envHashHelper: string;
        message: string;
      }>("/vault/setup-master-recovery", { method: "POST", body: {} });
      setRevealedMasterKey({ key: res.masterRecoveryKey, envHash: res.envHashHelper });
      onNotify(res.message, "success");
      await onRefreshVault();
    } catch (err) {
      onNotify(err instanceof DevApiError ? err.message : "تعذر إصدار مفتاح الاسترداد الرئيسي.", "error");
    } finally {
      setBusy(false);
    }
  };

  const triggerInitTotp = async () => {
    if (vaultStatus?.totpEnabled) {
      setVaultModalError(null);
      setPendingAction({ type: "REBIND_TOTP" });
      return;
    }
    setBusy(true);
    try {
      const res = await devApiRequest<{
        secretBase32: string;
        otpauthUri: string;
        qrCodeDataUrl?: string;
        accountEmail: string;
        message: string;
      }>("/vault/totp/init", { method: "POST", body: {} });
      setTotpSetup({
        secretBase32: res.secretBase32,
        otpauthUri: res.otpauthUri,
        accountEmail: res.accountEmail,
        qrCodeDataUrl: res.qrCodeDataUrl,
      });
      setTotpVerifyCode("");
      onNotify(res.message, "success");
    } catch (err) {
      onNotify(err instanceof DevApiError ? err.message : "تعذر بدء معالج المصادقة الثنائية.", "error");
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmTotp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{6}$/.test(totpVerifyCode.trim())) {
      onNotify("يرجى إدخال الرمز المكون من 6 أرقام من تطبيق المصادقة.", "error");
      return;
    }
    setTotpVerifying(true);
    try {
      const res = await devApiRequest<{ message: string }>("/vault/totp/confirm", {
        method: "POST",
        body: { code: totpVerifyCode.trim() },
      });
      setTotpSetup(null);
      setTotpVerifyCode("");
      onNotify(res.message, "success");
      await onRefreshVault();
    } catch (err) {
      onNotify(err instanceof DevApiError ? err.message : "رمز التحقق غير صحيح.", "error");
    } finally {
      setTotpVerifying(false);
    }
  };

  const handleRequestOwnerRescue = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ownerNewEmail.trim() && !ownerNewPassword && !issueTempPassword) {
      onNotify("أدخل بريداً إلكترونياً جديداً أو كلمة مرور جديدة أو اختر إصدار كلمة مرور مؤقتة.", "error");
      return;
    }
    if (requireDualCustody && !/^\d{6}$/.test(ownerConsentCode.trim())) {
      onNotify("يرجى إدخال رمز موافقة المالك المكون من 6 أرقام.", "error");
      return;
    }
    setVaultModalError(null);
    setPendingAction({ type: "OWNER_RESCUE" });
  };

  const handleRequestDevPasswordChange = (e: React.FormEvent) => {
    e.preventDefault();
    if (devNewPassword.length < 10) {
      onNotify("كلمة مرور المطور الجديدة يجب ألا تقل عن 10 أحرف.", "error");
      return;
    }
    if (devNewPassword !== devConfirmPassword) {
      onNotify("كلمتا مرور المطور غير متطابقتين.", "error");
      return;
    }
    setVaultModalError(null);
    setPendingAction({ type: "DEV_PASSWORD_CHANGE" });
  };

  const executeVaultConfirmedAction = async (creds: VaultCredentialsPayload) => {
    if (!pendingAction) return;
    setVaultModalBusy(true);
    setVaultModalError(null);

    try {
      if (pendingAction.type === "ROTATE_VAULT_KEY") {
        const res = await devApiRequest<{ vaultKey: string; envHashHelper: string; message: string }>(
          "/vault/setup-key",
          { method: "POST", body: { ...creds } }
        );
        setRevealedVaultKey({ key: res.vaultKey, envHash: res.envHashHelper });
        onNotify(res.message, "success");
      } else if (pendingAction.type === "ROTATE_MASTER_KEY") {
        const res = await devApiRequest<{ masterRecoveryKey: string; envHashHelper: string; message: string }>(
          "/vault/setup-master-recovery",
          { method: "POST", body: { ...creds } }
        );
        setRevealedMasterKey({ key: res.masterRecoveryKey, envHash: res.envHashHelper });
        onNotify(res.message, "success");
      } else if (pendingAction.type === "REBIND_TOTP") {
        const res = await devApiRequest<{
          secretBase32: string;
          otpauthUri: string;
          qrCodeDataUrl?: string;
          accountEmail: string;
          message: string;
        }>("/vault/totp/init", { method: "POST", body: { ...creds } });
        setTotpSetup({
          secretBase32: res.secretBase32,
          otpauthUri: res.otpauthUri,
          accountEmail: res.accountEmail,
          qrCodeDataUrl: res.qrCodeDataUrl,
        });
        setTotpVerifyCode("");
        onNotify(res.message, "success");
      } else if (pendingAction.type === "DEV_PASSWORD_CHANGE") {
        const res = await devApiRequest<{
          message: string;
          envConfigured: boolean;
          envHashHelper: string;
        }>("/credentials/dev-password", {
          method: "POST",
          body: {
            ...creds,
            newPassword: devNewPassword,
            confirmPassword: devConfirmPassword,
          },
        });
        setDevNewPassword("");
        setDevConfirmPassword("");
        setDevEnvHashHelper(res.envHashHelper);
        onNotify(res.message, "success");
      } else if (pendingAction.type === "OWNER_RESCUE") {
        const res = await devApiRequest<{
          ownerEmail: string;
          temporaryPassword: string | null;
          message: string;
        }>("/credentials/owner-rescue", {
          method: "POST",
          body: {
            ...creds,
            newEmail: ownerNewEmail.trim() || undefined,
            newPassword: issueTempPassword ? undefined : ownerNewPassword || undefined,
            issueTempPassword,
            requireDualCustody,
            ownerConsentCode: requireDualCustody ? ownerConsentCode.trim() : undefined,
          },
        });
        if (res.temporaryPassword) {
          setOwnerTempPasswordResult({
            email: res.ownerEmail,
            tempPassword: res.temporaryPassword,
          });
        }
        setOwnerNewEmail("");
        setOwnerNewPassword("");
        setOwnerConsentCode("");
        onNotify(res.message, "success");
        await onRefreshOverview();
      }

      setPendingAction(null);
      await onRefreshVault();
    } catch (err) {
      const msg = err instanceof DevApiError ? err.message : "فشل التحقق عبر درع الخزنة.";
      setVaultModalError(msg);
      await onRefreshVault();
    } finally {
      setVaultModalBusy(false);
    }
  };

  const modalMeta = (() => {
    switch (pendingAction?.type) {
      case "ROTATE_VAULT_KEY":
        return {
          title: "تدوير مفتاح الخزنة السيرفري",
          desc: "سيتم إلغاء مفتاح الخزنة الحالي وإصدار مفتاح جديد مشفّر. يتطلب ذلك تأكيد المفتاح الحالي + رمز TOTP.",
          tone: "warning" as const,
        };
      case "ROTATE_MASTER_KEY":
        return {
          title: "تدوير مفتاح الاسترداد الرئيسي للمطور",
          desc: "سيتم إبطال مفتاح الاسترداد الرئيسي السابق وإصدار مفتاح جديد.",
          tone: "warning" as const,
        };
      case "REBIND_TOTP":
        return {
          title: "إعادة ربط تطبيق المصادقة الثنائية (TOTP)",
          desc: "أدخل مفتاح الخزنة ورمز TOTP الحالي لبدء ربط هاتف جديد.",
          tone: "warning" as const,
        };
      case "DEV_PASSWORD_CHANGE":
        return {
          title: "تغيير كلمة مرور بوابة المطور",
          desc: "سيتم تحديث كلمة مرور المطور وإنهاء جميع الجلسات الأخرى فوراً.",
          tone: "primary" as const,
        };
      case "OWNER_RESCUE":
        return {
          title: "إنقاذ / تعديل بيانات دخول مالك المكتب",
          desc: "سيتم تعديل بيانات دخول مالك المكتب وإنهاء كافة جلساته النشطة وتسجيل العملية في سجل التدقيق.",
          tone: "danger" as const,
        };
      default:
        return { title: "", desc: "", tone: "primary" as const };
    }
  })();

  return (
    <div className="space-y-6">
      {/* Intrusion Freeze Active Banner */}
      {freezeRemaining > 0 && (
        <div className="p-4 rounded-xl bg-rose-950 text-white border border-rose-700 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <ShieldAlert className="w-6 h-6 text-rose-400 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-sm font-bold">التجميد التلقائي ضد الاختراق مفعّل حالياً!</h2>
              <p className="text-xs text-rose-200 mt-0.5">
                تم قفل كافة الإجراءات الحساسة لمدة 30 دقيقة بعد رصد 3 محاولات فاشلة متتالية لدرع الخزنة.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 bg-rose-900/80 border border-rose-700 px-3.5 py-2 rounded-lg">
            <Timer className="w-4 h-4 text-rose-300" />
            <span dir="ltr" className="font-mono text-base font-bold tabular-nums">
              {formatFreezeTimer(freezeRemaining)}
            </span>
          </div>
        </div>
      )}

      {/* Vault Shield Readiness Overview */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-[#17243A] text-[#D69A36] flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-[#17243A]">
                درع الخزنة المعزول ضد الاختراق (Zero-Trust Vault Shield)
              </h2>
              <p className="text-xs text-slate-500">
                حتى في حال اختراق جلسة المطور، يستحيل مسح البيانات أو تغيير كلمات المرور أو استعادة النسخ دون اجتياز العاملين معاً.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void onRefreshVault()}
            className="px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>تحديث حالة الخزنة</span>
          </button>
        </div>

        {/* 3 Status Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {/* Card 1: Server Vault Key */}
          <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#17243A] flex items-center gap-1.5">
                <KeyRound className="w-4 h-4 text-[#167D83]" />
                <span>1. مفتاح الخزنة (Vault Key)</span>
              </span>
              <span
                className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                  vaultStatus?.vaultKeyConfigured
                    ? "bg-emerald-100 text-emerald-800"
                    : "bg-amber-100 text-amber-800"
                }`}
              >
                {vaultStatus?.vaultKeyConfigured ? "مُفعّل" : "غير مُعد"}
              </span>
            </div>
            <p className="text-[11px] text-slate-600 leading-relaxed">
              {vaultStatus?.vaultKeyViaEnv
                ? "مُدار عبر متغير البيئة السيرفري DEV_VAULT_SECRET."
                : vaultStatus?.vaultKeyConfigured
                  ? "مُشفّر كبصمة Salted SHA-256 على الخادم (لا يُكشف في الواجهة)."
                  : "أنشئ مفتاح الخزنة لمرة واحدة واحفظه خارج النظام لتفعيل الدرع."}
            </p>
            {!vaultStatus?.vaultKeyViaEnv && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void triggerSetupVaultKey()}
                className="w-full py-2 px-3 rounded-lg bg-[#17243A] hover:bg-[#1E2F4C] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
              >
                {vaultStatus?.vaultKeyConfigured ? "تدوير مفتاح الخزنة" : "توليد مفتاح الخزنة الآن"}
              </button>
            )}
          </div>

          {/* Card 2: TOTP 2FA */}
          <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#17243A] flex items-center gap-1.5">
                <Smartphone className="w-4 h-4 text-[#167D83]" />
                <span>2. المصادقة الثنائية (TOTP 2FA)</span>
              </span>
              <span
                className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                  vaultStatus?.totpEnabled
                    ? "bg-emerald-100 text-emerald-800"
                    : "bg-amber-100 text-amber-800"
                }`}
              >
                {vaultStatus?.totpEnabled ? "مربوط ومُفعّل" : "غير مربوط"}
              </span>
            </div>
            <p className="text-[11px] text-slate-600 leading-relaxed">
              رمز مؤقت من 6 أرقام متوافق مع Google Authenticator و Authy (معيار RFC 6238 مشفّر بـ AES-256-GCM).
            </p>
            <button
              type="button"
              disabled={busy}
              onClick={() => void triggerInitTotp()}
              className="w-full py-2 px-3 rounded-lg bg-[#167D83] hover:bg-[#13696E] disabled:opacity-50 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <QrCode className="w-3.5 h-3.5" />
              <span>{vaultStatus?.totpEnabled ? "إعادة ربط هاتف جديد (QR)" : "بدء معالج الربط (QR)"}</span>
            </button>
          </div>

          {/* Card 3: Master Recovery Key */}
          <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#17243A] flex items-center gap-1.5">
                <Lock className="w-4 h-4 text-[#D69A36]" />
                <span>3. مفتاح استرداد المطور</span>
              </span>
              <span
                className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                  vaultStatus?.masterRecoveryConfigured
                    ? "bg-emerald-100 text-emerald-800"
                    : "bg-slate-200 text-slate-700"
                }`}
              >
                {vaultStatus?.masterRecoveryConfigured ? "جاهز للاسترداد" : "غير مُعد"}
              </span>
            </div>
            <p className="text-[11px] text-slate-600 leading-relaxed">
              مفتاح <span dir="ltr" className="font-mono font-semibold">DEV_MASTER_RECOVERY_KEY</span> المطلوب مع TOTP عند نسيان كلمة مرور المطور.
            </p>
            {!vaultStatus?.masterRecoveryViaEnv && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void triggerSetupMasterRecoveryKey()}
                className="w-full py-2 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-50 text-slate-800 text-xs font-semibold cursor-pointer"
              >
                {vaultStatus?.masterRecoveryConfigured ? "تدوير مفتاح الاسترداد" : "إصدار مفتاح الاسترداد الرئيسي"}
              </button>
            )}
          </div>
        </div>

        {/* One-Time Revealed Vault Key Banner */}
        {revealedVaultKey && (
          <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-950 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                <span>مفتاح الخزنة الجديد (يُعرض لمرة واحدة فقط — احفظه فوراً في مدير كلمات المرور)</span>
              </span>
              <button
                type="button"
                onClick={() => setRevealedVaultKey(null)}
                className="text-[11px] underline cursor-pointer"
              >
                إخفاء بعد الحفظ
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2 bg-white border border-emerald-200 rounded-lg p-3">
              <code dir="ltr" className="text-sm font-mono font-bold text-[#17243A] flex-1 select-all">
                {revealedVaultKey.key}
              </code>
              <button
                type="button"
                onClick={() => copyText("vault-key", revealedVaultKey.key)}
                className="px-3 py-1.5 rounded-lg bg-[#17243A] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                {copiedId === "vault-key" ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedId === "vault-key" ? "تم النسخ" : "نسخ المفتاح"}</span>
              </button>
            </div>
            <div className="text-[11px] text-emerald-900">
              للنشر الإنتاجي، يمكنك وضع البصمة المشفرة في متغير البيئة:{" "}
              <code dir="ltr" className="font-mono bg-white/80 px-1.5 py-0.5 rounded border border-emerald-200">
                DEV_VAULT_SECRET={revealedVaultKey.envHash}
              </code>
            </div>
          </div>
        )}

        {/* One-Time Revealed Master Recovery Key Banner */}
        {revealedMasterKey && (
          <div className="p-4 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 text-amber-700" />
                <span>مفتاح الاسترداد الرئيسي للمطور (DEV_MASTER_RECOVERY_KEY — يُعرض مرة واحدة فقط)</span>
              </span>
              <button
                type="button"
                onClick={() => setRevealedMasterKey(null)}
                className="text-[11px] underline cursor-pointer"
              >
                إخفاء بعد الحفظ
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2 bg-white border border-amber-200 rounded-lg p-3">
              <code dir="ltr" className="text-sm font-mono font-bold text-[#17243A] flex-1 select-all">
                {revealedMasterKey.key}
              </code>
              <button
                type="button"
                onClick={() => copyText("master-key", revealedMasterKey.key)}
                className="px-3 py-1.5 rounded-lg bg-[#17243A] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                {copiedId === "master-key" ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedId === "master-key" ? "تم النسخ" : "نسخ المفتاح"}</span>
              </button>
            </div>
          </div>
        )}

        {/* TOTP QR Setup Wizard */}
        {totpSetup && (
          <div className="p-5 rounded-xl bg-slate-900 text-white border border-slate-700 space-y-4">
            <div className="flex items-center justify-between gap-2 border-b border-slate-700 pb-3">
              <div className="flex items-center gap-2">
                <QrCode className="w-4 h-4 text-[#D69A36]" />
                <h3 className="text-sm font-bold">معالج ربط تطبيق المصادقة الثنائية (Google Authenticator / Authy)</h3>
              </div>
              <button
                type="button"
                onClick={() => setTotpSetup(null)}
                className="text-xs text-slate-300 hover:text-white underline cursor-pointer"
              >
                إلغاء
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-[210px_1fr] gap-5 items-center">
              <div className="bg-white p-3 rounded-xl inline-flex items-center justify-center mx-auto w-[208px] h-[208px]">
                {totpQrDataUrl ? (
                  <img
                    src={totpQrDataUrl}
                    alt="TOTP QR Code"
                    width={184}
                    height={184}
                    className="block rounded w-[184px] h-[184px]"
                  />
                ) : (
                  <span className="text-xs text-slate-500 font-semibold">جارٍ توليد رمز QR...</span>
                )}
              </div>

              <div className="space-y-3">
                <p className="text-xs text-slate-300 leading-relaxed">
                  1. افتح تطبيق <strong className="text-white">Google Authenticator</strong> أو{" "}
                  <strong className="text-white">Authy</strong> على هاتفك وامسح رمز QR المقابل، أو أدخل المفتاح اليدوي أدناه:
                </p>
                <div className="flex flex-wrap items-center gap-2 bg-slate-800 border border-slate-700 rounded-lg p-2.5">
                  <code dir="ltr" className="text-xs font-mono font-bold text-[#D69A36] tracking-wider flex-1 select-all">
                    {totpSetup.secretBase32}
                  </code>
                  <button
                    type="button"
                    onClick={() => copyText("totp-secret", totpSetup.secretBase32)}
                    className="px-2.5 py-1 rounded bg-slate-700 hover:bg-slate-600 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    {copiedId === "totp-secret" ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedId === "totp-secret" ? "تم النسخ" : "نسخ السر"}</span>
                  </button>
                </div>

                <form onSubmit={handleConfirmTotp} className="space-y-2.5 pt-1">
                  <label className="block text-xs text-slate-200 font-semibold">
                    2. أدخل الرمز المؤقت (6 أرقام) الظاهر في التطبيق لتفعيل الحماية:
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      inputMode="numeric"
                      dir="ltr"
                      required
                      maxLength={6}
                      value={totpVerifyCode}
                      onChange={(e) => setTotpVerifyCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                      placeholder="123456"
                      className="w-40 px-3 py-2 text-center tracking-[0.35em] font-mono text-base font-bold rounded-lg bg-white text-slate-900 border border-slate-300"
                    />
                    <button
                      type="submit"
                      disabled={totpVerifying}
                      className="px-4 py-2.5 rounded-lg bg-[#167D83] hover:bg-[#1A9299] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                    >
                      {totpVerifying ? "جارٍ التفعيل..." : "تأكيد وتفعيل TOTP 2FA"}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Credential Managers Grid: Office Owner Rescue + Developer Password Change */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Office Owner Credential Rescue */}
        <form
          onSubmit={handleRequestOwnerRescue}
          className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
        >
          <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <UserCheck className="w-4 h-4 text-[#167D83]" />
              <div>
                <h3 className="text-sm font-bold text-[#17243A]">إنقاذ وتعديل بيانات مالك المكتب</h3>
                <p className="text-[11px] text-slate-500">
                  تغيير البريد الإلكتروني أو كلمة المرور (أو إصدار كلمة مرور مؤقتة) محمي بالكامل بدرع الخزنة.
                </p>
              </div>
            </div>
            <span className="px-2 py-0.5 rounded bg-rose-50 border border-rose-200 text-rose-700 text-[10px] font-bold">
              محمي بدرع الخزنة
            </span>
          </div>

          {vaultStatus?.ownerAccount.exists ? (
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-bold text-[#17243A]">{vaultStatus.ownerAccount.fullName}</div>
                <div dir="ltr" className="text-slate-600 font-mono text-[11px]">
                  {vaultStatus.ownerAccount.email}
                </div>
              </div>
              <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                مالك المكتب النشط
              </span>
            </div>
          ) : (
            <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs">
              لا يوجد حساب مالك مكتب نشط حالياً (النظام في وضع ما قبل التهيئة).
            </div>
          )}

          {ownerTempPasswordResult && (
            <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-300 text-emerald-950 space-y-2 text-xs">
              <div className="font-bold">تم إصدار كلمة مرور مؤقتة لمالك المكتب (تُعرض مرة واحدة فقط):</div>
              <div className="flex flex-wrap items-center gap-2 bg-white border border-emerald-200 rounded-lg p-2.5">
                <code dir="ltr" className="font-mono font-bold text-sm text-[#17243A] flex-1 select-all">
                  {ownerTempPasswordResult.tempPassword}
                </code>
                <button
                  type="button"
                  onClick={() => copyText("owner-temp", ownerTempPasswordResult.tempPassword)}
                  className="px-2.5 py-1 rounded bg-[#17243A] text-white text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                >
                  {copiedId === "owner-temp" ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedId === "owner-temp" ? "تم النسخ" : "نسخ"}</span>
                </button>
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              البريد الإلكتروني الجديد لمالك المكتب (اختياري)
            </label>
            <input
              type="email"
              dir="ltr"
              value={ownerNewEmail}
              onChange={(e) => setOwnerNewEmail(e.target.value)}
              placeholder={vaultStatus?.ownerAccount.email || "owner@agency.com"}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-[#167D83]/30"
            />
          </div>

          <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={issueTempPassword}
              onChange={(e) => setIssueTempPassword(e.target.checked)}
              className="w-4 h-4 rounded border-slate-300 accent-[#167D83]"
            />
            <span>إصدار كلمة مرور مؤقتة عشوائية عالية الأمان تلقائياً</span>
          </label>

          {!issueTempPassword && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                كلمة مرور جديدة لمالك المكتب (اختياري — 10 أحرف + كبير/صغير/رقم/رمز)
              </label>
              <input
                type="password"
                dir="ltr"
                value={ownerNewPassword}
                onChange={(e) => setOwnerNewPassword(e.target.value)}
                placeholder="••••••••••••"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-[#167D83]/30"
              />
            </div>
          )}

          {/* Optional Dual-Custody Owner Consent Toggle */}
          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-2.5">
            <label className="flex items-start gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={requireDualCustody}
                onChange={(e) => setRequireDualCustody(e.target.checked)}
                className="w-4 h-4 mt-0.5 rounded border-slate-300 accent-[#167D83]"
              />
              <span>
                تفعيل الموافقة المزدوجة (Dual-Custody): اشتراط رمز موافقة المالك (6 أرقام)
              </span>
            </label>
            {requireDualCustody && (
              <div>
                <input
                  type="text"
                  inputMode="numeric"
                  dir="ltr"
                  maxLength={6}
                  value={ownerConsentCode}
                  onChange={(e) => setOwnerConsentCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  placeholder="رمز موافقة المالك (6 أرقام)"
                  className="w-full px-3 py-2 text-center tracking-[0.35em] font-mono text-sm font-bold rounded-lg border border-slate-300 bg-white"
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  يطابق رمز الدخول المؤقت النشط الذي يولّده مالك المكتب من الإعدادات (الرموز النشطة:{" "}
                  <strong className="font-mono">{vaultStatus?.ownerAccount.activeSupportOtpCount ?? 0}</strong>).
                </p>
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={!vaultStatus?.ownerAccount.exists}
            className="w-full py-2.5 px-4 rounded-lg bg-[#17243A] hover:bg-[#1E2F4C] disabled:opacity-50 text-white text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
          >
            <Lock className="w-3.5 h-3.5" />
            <span>تنفيذ تحديث بيانات المالك (يتطلب درع الخزنة)</span>
          </button>
        </form>

        {/* Developer Password Change */}
        <form
          onSubmit={handleRequestDevPasswordChange}
          className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
        >
          <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <UserCog className="w-4 h-4 text-[#167D83]" />
              <div>
                <h3 className="text-sm font-bold text-[#17243A]">تغيير كلمة مرور بوابة المطور</h3>
                <p className="text-[11px] text-slate-500">
                  يُحدث كلمة مرور حساب المطور المعزول وينهي كافة الجلسات الأخرى فوراً.
                </p>
              </div>
            </div>
            <span className="px-2 py-0.5 rounded bg-rose-50 border border-rose-200 text-rose-700 text-[10px] font-bold">
              محمي بدرع الخزنة
            </span>
          </div>

          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs flex items-center justify-between gap-2">
            <div>
              <div className="text-slate-500 text-[11px]">حساب المطور الحالي</div>
              <div dir="ltr" className="font-mono font-bold text-[#17243A]">
                {vaultStatus?.devAccount.email || "—"}
              </div>
            </div>
            {vaultStatus?.devAccount.envConfigured && (
              <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-bold">
                مرتبط بمتغير بيئة ENV
              </span>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              كلمة مرور المطور الجديدة (10 أحرف على الأقل + كبير/صغير/رقم/رمز)
            </label>
            <input
              type="password"
              dir="ltr"
              required
              minLength={10}
              value={devNewPassword}
              onChange={(e) => setDevNewPassword(e.target.value)}
              placeholder="••••••••••••"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-[#167D83]/30"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              تأكيد كلمة مرور المطور الجديدة
            </label>
            <input
              type="password"
              dir="ltr"
              required
              minLength={10}
              value={devConfirmPassword}
              onChange={(e) => setDevConfirmPassword(e.target.value)}
              placeholder="••••••••••••"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-[#167D83]/30"
            />
          </div>

          {devEnvHashHelper && (
            <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-950 text-[11px] space-y-1.5">
              <div className="font-bold">بصمة التجزئة المملّحة الجديدة (DEV_PORTAL_PASSWORD_HASH):</div>
              <div className="flex items-center gap-2 bg-white border border-amber-200 rounded p-2">
                <code dir="ltr" className="font-mono break-all flex-1 text-[10px]">
                  {devEnvHashHelper}
                </code>
                <button
                  type="button"
                  onClick={() => copyText("dev-hash", devEnvHashHelper)}
                  className="px-2 py-1 rounded bg-[#17243A] text-white text-[10px] font-semibold cursor-pointer"
                >
                  {copiedId === "dev-hash" ? "تم" : "نسخ"}
                </button>
              </div>
            </div>
          )}

          <button
            type="submit"
            className="w-full py-2.5 px-4 rounded-lg bg-[#167D83] hover:bg-[#13696E] text-white text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
          >
            <Lock className="w-3.5 h-3.5" />
            <span>تحديث كلمة مرور المطور (يتطلب درع الخزنة)</span>
          </button>
        </form>
      </div>

      {/* Immutable Developer Security Audit Log */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-[#167D83]" />
            <div>
              <h3 className="text-sm font-bold text-[#17243A]">
                سجل التدقيق الأمني المعزول للمطور (Immutable Security Audit Log)
              </h3>
              <p className="text-xs text-slate-500">
                سجل غير قابل للمسح حتى مع التهيئة الكاملة للنظام — يوثّق كل محاولة فتح للخزنة أو تجميد أمني مع الوقت و IP و User-Agent.
              </p>
            </div>
          </div>
          <span dir="ltr" className="text-xs font-mono text-slate-500">
            {vaultStatus?.securityAuditLog.length ?? 0} سجل
          </span>
        </div>

        <div className="overflow-x-auto border border-slate-200 rounded-lg">
          <table className="w-full text-right text-xs">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="py-2.5 px-3 font-semibold whitespace-nowrap">الوقت</th>
                <th className="py-2.5 px-3 font-semibold whitespace-nowrap">الحالة</th>
                <th className="py-2.5 px-3 font-semibold whitespace-nowrap">الإجراء</th>
                <th className="py-2.5 px-3 font-semibold whitespace-nowrap">IP / الجهاز</th>
                <th className="py-2.5 px-3 font-semibold">التفاصيل</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {!vaultStatus?.securityAuditLog.length ? (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-slate-400">
                    لا توجد أحداث أمنية مسجلة في سجل الخزنة بعد.
                  </td>
                </tr>
              ) : (
                vaultStatus.securityAuditLog.map((entry) => {
                  const badgeCls =
                    entry.outcome === "FROZEN"
                      ? "bg-rose-700 text-white"
                      : entry.outcome === "DENIED"
                        ? "bg-rose-100 text-rose-800"
                        : entry.outcome === "ALLOWED"
                          ? "bg-emerald-100 text-emerald-800"
                          : "bg-slate-100 text-slate-700";
                  return (
                    <tr key={entry.id} className="hover:bg-slate-50/70">
                      <td dir="ltr" className="py-2.5 px-3 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                        {new Date(entry.timestamp).toLocaleString("en-GB")}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${badgeCls}`}>
                          {entry.outcome}
                        </span>
                      </td>
                      <td dir="ltr" className="py-2.5 px-3 font-mono text-[11px] font-semibold text-slate-800 whitespace-nowrap">
                        {entry.action}
                      </td>
                      <td dir="ltr" className="py-2.5 px-3 font-mono text-[10px] text-slate-500 max-w-[200px] truncate" title={entry.userAgent}>
                        {entry.ipAddress} — {entry.userAgent}
                      </td>
                      <td className="py-2.5 px-3 text-slate-700 leading-relaxed min-w-[240px]">
                        {entry.details}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Zero-Trust Vault Authorization Modal */}
      <DevVaultAuthModal
        open={Boolean(pendingAction)}
        actionTitle={modalMeta.title}
        actionDescription={modalMeta.desc}
        dangerTone={modalMeta.tone}
        vaultStatus={vaultStatus}
        busy={vaultModalBusy}
        errorMessage={vaultModalError}
        onClose={() => {
          if (!vaultModalBusy) {
            setPendingAction(null);
            setVaultModalError(null);
          }
        }}
        onConfirm={executeVaultConfirmedAction}
      />
    </div>
  );
}
