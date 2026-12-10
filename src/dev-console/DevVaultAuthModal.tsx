import React, { useEffect, useState } from "react";
import { AlertTriangle, KeyRound, Lock, ShieldAlert, ShieldCheck, Smartphone, Timer, X } from "lucide-react";
import type { DevVaultStatusResponse } from "../shared/types";

export interface VaultCredentialsPayload {
  vaultKey: string;
  totpCode: string;
}

interface DevVaultAuthModalProps {
  open: boolean;
  actionTitle: string;
  actionDescription: string;
  dangerTone?: "danger" | "warning" | "primary";
  vaultStatus: DevVaultStatusResponse | null;
  busy?: boolean;
  errorMessage?: string | null;
  onClose: () => void;
  onGoToVaultSetup?: () => void;
  onConfirm: (creds: VaultCredentialsPayload) => Promise<void> | void;
}

function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function DevVaultAuthModal({
  open,
  actionTitle,
  actionDescription,
  dangerTone = "danger",
  vaultStatus,
  busy = false,
  errorMessage = null,
  onClose,
  onGoToVaultSetup,
  onConfirm,
}: DevVaultAuthModalProps) {
  const [vaultKey, setVaultKey] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [localErr, setLocalErr] = useState<string | null>(null);
  const [freezeRemaining, setFreezeRemaining] = useState<number>(0);

  useEffect(() => {
    if (!open) {
      setVaultKey("");
      setTotpCode("");
      setLocalErr(null);
      return;
    }
    setFreezeRemaining(vaultStatus?.remainingFreezeSeconds || 0);
  }, [open, vaultStatus?.remainingFreezeSeconds, vaultStatus?.frozenUntil]);

  useEffect(() => {
    if (!open || freezeRemaining <= 0) return;
    const timer = setInterval(() => {
      setFreezeRemaining((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [open, freezeRemaining]);

  if (!open) return null;

  const isFrozen = freezeRemaining > 0;
  const vaultReady = vaultStatus?.vaultReady ?? false;
  const missingVaultKey = vaultStatus ? !vaultStatus.vaultKeyConfigured : false;
  const missingTotp = vaultStatus ? !vaultStatus.totpEnabled : false;

  const headerAccent =
    dangerTone === "danger"
      ? "bg-rose-950 border-rose-800/70"
      : dangerTone === "warning"
        ? "bg-amber-950 border-amber-800/70"
        : "bg-[#17243A] border-slate-700/70";

  const buttonAccent =
    dangerTone === "danger"
      ? "bg-rose-600 hover:bg-rose-700"
      : dangerTone === "warning"
        ? "bg-amber-600 hover:bg-amber-700"
        : "bg-[#167D83] hover:bg-[#13696E]";

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalErr(null);

    if (isFrozen) {
      setLocalErr("درع الخزنة مجمد أمنياً حالياً. انتظر انتهاء العدّاد.");
      return;
    }
    if (!vaultKey.trim()) {
      setLocalErr("يرجى إدخال مفتاح الخزنة (Server Vault Key).");
      return;
    }
    if (!/^\d{6}$/.test(totpCode.trim())) {
      setLocalErr("يرجى إدخال رمز التحقق الثنائي TOTP المكون من 6 أرقام.");
      return;
    }

    await onConfirm({
      vaultKey: vaultKey.trim(),
      totpCode: totpCode.trim(),
    });
  };

  return (
    <div
      dir="rtl"
      className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="التحقق عبر درع الخزنة المعزول"
    >
      <div className="w-full max-w-lg bg-white text-slate-900 rounded-xl border border-slate-200 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className={`${headerAccent} text-white px-5 py-4 border-b flex items-start justify-between gap-3`}>
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg bg-white/10 flex items-center justify-center shrink-0 mt-0.5">
              {dangerTone === "danger" ? (
                <ShieldAlert className="w-5 h-5 text-rose-300" />
              ) : (
                <ShieldCheck className="w-5 h-5 text-emerald-300" />
              )}
            </div>
            <div>
              <h3 className="text-sm font-bold leading-snug">درع الخزنة المعزول (Zero-Trust Vault Shield)</h3>
              <p className="text-xs text-slate-200 mt-0.5">{actionTitle}</p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
            aria-label="إغلاق"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <p className="text-xs text-slate-600 leading-relaxed bg-slate-50 border border-slate-200 rounded-lg p-3">
            {actionDescription}
          </p>

          {/* Intrusion Freeze Countdown Banner */}
          {isFrozen && (
            <div className="p-4 rounded-xl bg-rose-50 border border-rose-300 text-rose-900 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-bold text-xs">
                  <Timer className="w-4 h-4 text-rose-600" />
                  <span>التجميد التلقائي ضد الاختراق مفعّل (30 دقيقة)</span>
                </div>
                <span
                  dir="ltr"
                  className="px-2.5 py-1 rounded-md bg-rose-700 text-white font-mono text-sm font-bold tabular-nums"
                >
                  {formatCountdown(freezeRemaining)}
                </span>
              </div>
              <p className="text-[11px] leading-relaxed">
                تم إغلاق كافة الإجراءات الحساسة تلقائياً بعد 3 محاولات فاشلة متتالية وتم تسجيل الواقعة في سجل التدقيق الأمني المعزول.
              </p>
            </div>
          )}

          {/* Setup Required Notice */}
          {!isFrozen && !vaultReady && (
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 space-y-2.5">
              <div className="flex items-center gap-2 font-bold text-xs">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                <span>يجب إكمال إعداد درع الخزنة قبل تنفيذ هذا الإجراء</span>
              </div>
              <ul className="text-[11px] space-y-1 pr-4 list-disc">
                {missingVaultKey && <li>إعداد مفتاح الخزنة السيرفري (DEV_VAULT_SECRET أو المفتاح المشفّر للمعاينة).</li>}
                {missingTotp && <li>ربط تطبيق المصادقة الثنائية (Google Authenticator / Authy TOTP 6 أرقام).</li>}
              </ul>
              {onGoToVaultSetup && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onGoToVaultSetup();
                  }}
                  className="px-3.5 py-2 rounded-lg bg-[#17243A] hover:bg-[#1E2F4C] text-white text-xs font-semibold cursor-pointer"
                >
                  الانتقال إلى إعدادات الأمان والخزنة
                </button>
              )}
            </div>
          )}

          {/* Error Display */}
          {(localErr || errorMessage) && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
              {localErr || errorMessage}
            </div>
          )}

          {/* Two-Factor Vault Form */}
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 mb-1.5">
                <KeyRound className="w-3.5 h-3.5 text-[#167D83]" />
                <span>العامل الأول: مفتاح الخزنة (Server Vault Key)</span>
              </label>
              <input
                type="password"
                dir="ltr"
                required
                disabled={busy || isFrozen || !vaultReady}
                autoComplete="off"
                value={vaultKey}
                onChange={(e) => setVaultKey(e.target.value)}
                placeholder="WASIT-VLT-XXXXX-XXXXX-XXXXX-XXXXX"
                className="w-full px-3.5 py-2.5 text-sm font-mono rounded-lg border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-[#167D83]/30 focus:border-[#167D83] disabled:bg-slate-100"
              />
            </div>

            <div>
              <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 mb-1.5">
                <Smartphone className="w-3.5 h-3.5 text-[#167D83]" />
                <span>العامل الثاني: رمز التحقق المؤقت من التطبيق (TOTP — 6 أرقام)</span>
              </label>
              <input
                type="text"
                inputMode="numeric"
                dir="ltr"
                required
                maxLength={6}
                disabled={busy || isFrozen || !vaultReady}
                autoComplete="one-time-code"
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                placeholder="000000"
                className="w-full px-3.5 py-2.5 text-center tracking-[0.45em] text-base font-mono font-bold rounded-lg border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-[#167D83]/30 focus:border-[#167D83] disabled:bg-slate-100"
              />
            </div>

            <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1">
              <span>
                المحاولات الفاشلة المسجلة:{" "}
                <strong className="font-mono text-slate-800">
                  {vaultStatus?.failedAttempts ?? 0} / {vaultStatus?.maxFailedAttempts ?? 3}
                </strong>
              </span>
              <span>التجميد التلقائي: 30 دقيقة عند 3 محاولات خاطئة</span>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={busy}
                onClick={onClose}
                className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={busy || isFrozen || !vaultReady}
                className={`px-4 py-2 rounded-lg ${buttonAccent} disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-2 cursor-pointer`}
              >
                <Lock className="w-3.5 h-3.5" />
                <span>{busy ? "جارٍ التحقق والتنفيذ..." : "التحقق عبر الخزنة والتنفيذ"}</span>
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
