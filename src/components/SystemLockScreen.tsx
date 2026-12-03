import React, { useCallback, useEffect, useRef, useState } from "react";
import { KeyRound, Lock, Mail, Phone, ShieldAlert } from "lucide-react";
import type { RuntimePolicyResponse } from "../shared/types";

interface SystemLockScreenProps {
  policy: RuntimePolicyResponse;
  onUnlocked: (nextPolicy: RuntimePolicyResponse) => void;
  onOpenDevConsole?: () => void;
}

export function SystemLockScreen({ policy, onUnlocked, onOpenDevConsole }: SystemLockScreenProps) {
  const [renewalKey, setRenewalKey] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const shieldTapsRef = useRef<number[]>([]);

  const openHiddenDevConsole = useCallback(() => {
    if (onOpenDevConsole) {
      onOpenDevConsole();
      return;
    }
    try {
      window.location.hash = "#/dev-console";
    } catch {
      // Ignore restricted hash mutation in sandboxed frames
    }
    window.dispatchEvent(new CustomEvent("wasit:open-dev-console"));
  }, [onOpenDevConsole]);

  // Trigger 3: Silent Desktop Keyboard Shortcut (Ctrl + Shift + D, works on EN & AR layouts via e.code)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const keyLower = e.key.toLowerCase();
      if (e.ctrlKey && e.shiftKey && (keyLower === "d" || e.code === "KeyD")) {
        e.preventDefault();
        e.stopPropagation();
        openHiddenDevConsole();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [openHiddenDevConsole]);

  // Trigger 1: Silent Mobile/Touch Gesture (7 rapid taps on the top shield icon within 4 seconds)
  const handleShieldPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!e.isPrimary) return;
    const now = Date.now();
    const recent = shieldTapsRef.current.filter((ts) => now - ts <= 4000);
    recent.push(now);
    shieldTapsRef.current = recent;
    if (recent.length >= 7) {
      shieldTapsRef.current = [];
      openHiddenDevConsole();
    }
  };

  const handleRedeem = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = renewalKey.trim().toUpperCase();
    if (!cleaned) return;

    // Trigger 2: Silent Secret Command in license key input ("DEV-CONSOLE", case-insensitive)
    if (cleaned === "DEV-CONSOLE") {
      setRenewalKey("");
      setError(null);
      setSuccess(null);
      openHiddenDevConsole();
      return;
    }

    setSubmitting(true);
    setError(null);
    setSuccess(null);

    try {
      const res = await fetch("/api/system/redeem-renewal-key", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ keyCode: cleaned }),
      });
      const data = (await res.json()) as {
        success?: boolean;
        policy?: RuntimePolicyResponse;
        error?: string;
        message?: string;
      };
      if (!res.ok || !data.success || !data.policy) {
        setError(data.error || data.message || "مفتاح التجديد غير صالح أو مستخدم مسبقاً.");
        return;
      }
      setSuccess(data.message || "تم تجديد الاشتراك بنجاح.");
      onUnlocked(data.policy);
    } catch {
      setError("تعذر الاتصال بالخادم للتحقق من مفتاح التجديد.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div dir="rtl" className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-6 text-slate-900">
      <div className="max-w-lg w-full bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="bg-[#17243A] text-white px-6 py-6 text-center space-y-3">
          <div
            onPointerUp={handleShieldPointerUp}
            className="w-12 h-12 mx-auto rounded-xl bg-[#D69A36]/20 border border-[#D69A36]/40 text-[#D69A36] flex items-center justify-center select-none"
          >
            {policy.lockReason === "KILL_SWITCH" ? (
              <ShieldAlert className="w-6 h-6" />
            ) : (
              <Lock className="w-6 h-6" />
            )}
          </div>
          <h1 className="text-lg font-bold leading-snug">{policy.lockScreenTitleAr}</h1>
          <p className="text-xs text-slate-300 leading-relaxed">{policy.lockScreenMessageAr}</p>
        </div>

        <div className="p-6 space-y-5">
          {/* Developer Contact Info */}
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5 text-xs">
            <div className="font-bold text-[#17243A]">بيانات التواصل لتجديد الترخيص</div>
            {policy.developerContactName && (
              <div className="text-slate-700 font-medium">{policy.developerContactName}</div>
            )}
            <div className="flex flex-wrap items-center gap-4 text-slate-600 pt-1">
              {policy.developerContactPhone && (
                <div className="flex items-center gap-1.5">
                  <Phone className="w-3.5 h-3.5 text-[#167D83]" />
                  <span dir="ltr" className="font-mono font-semibold">
                    {policy.developerContactPhone}
                  </span>
                </div>
              )}
              {policy.developerContactEmail && (
                <div className="flex items-center gap-1.5">
                  <Mail className="w-3.5 h-3.5 text-[#167D83]" />
                  <span dir="ltr" className="font-mono">
                    {policy.developerContactEmail}
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Optional Renewal Key Redemption */}
          <form onSubmit={handleRedeem} className="space-y-3">
            <label className="block text-xs font-semibold text-slate-700">
              هل لديك مفتاح تجديد؟ أدخله لإعادة تفعيل النظام فوراً
            </label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                dir="ltr"
                value={renewalKey}
                onChange={(e) => setRenewalKey(e.target.value.toUpperCase())}
                placeholder="WASIT-LIC-XXXX-XXXX-XXXX"
                className="flex-1 px-3.5 py-2.5 text-xs font-mono rounded-lg border border-slate-300 focus:outline-none focus:border-[#167D83]"
              />
              <button
                type="submit"
                disabled={submitting || !renewalKey.trim()}
                className="px-4 py-2.5 rounded-lg bg-[#167D83] hover:bg-[#12686D] disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5 shrink-0 cursor-pointer"
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>{submitting ? "جارٍ التفعيل..." : "تفعيل"}</span>
              </button>
            </div>
            {error && (
              <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs">
                {error}
              </div>
            )}
            {success && (
              <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs">
                {success}
              </div>
            )}
          </form>

          <p className="text-[11px] text-slate-500 text-center">
            كافة سجلات العملاء والمرشحين والطلبات والحسابات محفوظة بالكامل ولم يتم حذف أي بيانات.
          </p>
        </div>
      </div>
    </div>
  );
}
