import React, { useCallback, useEffect, useState } from "react";
import { Check, Clock, Copy, Crown, ExternalLink, KeyRound, RefreshCw, ShieldCheck, XCircle } from "lucide-react";
import { devApiRequest, DevApiError } from "../core/security/authHelpers";

export interface ActiveSupportSessionRow {
  sessionId: string;
  targetUserName: string;
  targetUserEmail: string;
  grantedByName: string;
  createdAt: string;
  expiresAt: string;
}

interface DevSupportAccessPanelProps {
  activeSessions: ActiveSupportSessionRow[];
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, tone?: "success" | "error") => void;
}

export function DevSupportAccessPanel({
  activeSessions,
  onRefresh,
  onNotify,
}: DevSupportAccessPanelProps) {
  const [otpCode, setOtpCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [sessionOpened, setSessionOpened] = useState<{
    grantedByName: string;
    expiresAt: string;
  } | null>(null);

  // One-Time Owner Emergency Recovery Token state (hidden /dev-console only)
  const [ownerRecoveryStatus, setOwnerRecoveryStatus] = useState<{
    isOfficeInitialized: boolean;
    ownerName: string | null;
    ownerEmail: string | null;
    hasPermanentRecoveryKey: boolean;
    ownerRecoveryKeyUpdatedAt: string | null;
    tokens: Array<{
      id: string;
      issuedByEmail: string;
      createdAt: string;
      expiresAt: string;
      usedAt: string | null;
      revokedAt: string | null;
    }>;
  } | null>(null);
  const [generatingOwnerToken, setGeneratingOwnerToken] = useState(false);
  const [issuedOwnerToken, setIssuedOwnerToken] = useState<{
    code: string;
    expiresAt: string;
    ownerEmail: string;
    ownerName: string;
  } | null>(null);
  const [copiedOwnerToken, setCopiedOwnerToken] = useState(false);

  const loadOwnerRecoveryStatus = useCallback(async () => {
    try {
      const res = await devApiRequest<{
        isOfficeInitialized: boolean;
        ownerName: string | null;
        ownerEmail: string | null;
        hasPermanentRecoveryKey: boolean;
        ownerRecoveryKeyUpdatedAt: string | null;
        tokens: Array<{
          id: string;
          issuedByEmail: string;
          createdAt: string;
          expiresAt: string;
          usedAt: string | null;
          revokedAt: string | null;
        }>;
      }>("/owner-recovery/status");
      setOwnerRecoveryStatus(res);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void loadOwnerRecoveryStatus();
  }, [loadOwnerRecoveryStatus]);

  const handleGenerateOwnerRecoveryToken = async () => {
    setGeneratingOwnerToken(true);
    try {
      const res = await devApiRequest<{
        code: string;
        expiresAt: string;
        ownerName: string;
        ownerEmail: string;
        message: string;
      }>("/owner-recovery/generate", { method: "POST" });
      setIssuedOwnerToken({
        code: res.code,
        expiresAt: res.expiresAt,
        ownerEmail: res.ownerEmail,
        ownerName: res.ownerName,
      });
      await loadOwnerRecoveryStatus();
      onNotify(res.message, "success");
    } catch (err) {
      onNotify(
        err instanceof DevApiError ? err.message : "تعذر إصدار رمز استرداد المالك.",
        "error"
      );
    } finally {
      setGeneratingOwnerToken(false);
    }
  };

  const handleExchange = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = otpCode.replace(/\D/g, "");
    if (cleaned.length !== 6) {
      onNotify("يرجى إدخال رمز الدعم الفني المؤقت المكون من 6 أرقام.", "error");
      return;
    }

    setLoading(true);
    try {
      const res = await devApiRequest<{
        grantedByName: string;
        expiresAt: string;
        message: string;
      }>("/support-access/exchange", {
        method: "POST",
        body: { code: cleaned },
      });
      setOtpCode("");
      setSessionOpened({ grantedByName: res.grantedByName, expiresAt: res.expiresAt });
      await onRefresh();
      onNotify(res.message, "success");
    } catch (err) {
      onNotify(err instanceof DevApiError ? err.message : "فشل التحقق من رمز الدعم الفني.", "error");
    } finally {
      setLoading(false);
    }
  };

  const handleRevoke = async (sessionId: string) => {
    setLoading(true);
    try {
      await devApiRequest(`/support-access/revoke/${sessionId}`, { method: "POST" });
      await onRefresh();
      onNotify("تم إنهاء جلسة الدعم الفني فوراً وتوثيق ذلك في سجل التدقيق.", "success");
    } catch (err) {
      onNotify(err instanceof DevApiError ? err.message : "تعذر إنهاء الجلسة.", "error");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* OTP Entry Card */}
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-[#167D83]/10 text-[#167D83] flex items-center justify-center">
              <KeyRound className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-[#17243A]">الدخول المؤقت للمكتب برمز موافقة (OTP)</h2>
              <p className="text-xs text-slate-500">
                بدون أي باب خلفي — يتطلب رمزاً من 6 أرقام يولّده مالك المكتب أو المشرف من صفحة الإعدادات.
              </p>
            </div>
          </div>

          <form onSubmit={handleExchange} className="space-y-4 pt-2">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                رمز الدعم المؤقت (6 أرقام)
              </label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                dir="ltr"
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                placeholder="000000"
                className="w-full px-4 py-3 text-center text-2xl font-mono tracking-[0.4em] rounded-lg border border-slate-300 focus:outline-none focus:border-[#167D83] tabular-nums"
              />
            </div>

            <button
              type="submit"
              disabled={loading || otpCode.length !== 6}
              className="w-full py-2.5 px-4 rounded-lg bg-[#167D83] hover:bg-[#12686D] disabled:opacity-50 text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>{loading ? "جارٍ التحقق من الرمز..." : "تفعيل جلسة دعم فني لمدة 15 دقيقة"}</span>
            </button>
          </form>

          {sessionOpened && (
            <div className="p-4 rounded-lg bg-emerald-50 border border-emerald-200 space-y-2.5">
              <div className="text-xs font-bold text-emerald-900">
                تم فتح جلسة دعم مرخّصة بواسطة: {sessionOpened.grantedByName}
              </div>
              <div className="text-xs text-emerald-800">
                تنتهي تلقائياً في:{" "}
                <span dir="ltr" className="font-mono tabular-nums font-semibold">
                  {new Date(sessionOpened.expiresAt).toLocaleTimeString("en-GB")}
                </span>
              </div>
              <a
                href="/"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#17243A] hover:bg-[#1E2F4C] text-white text-xs font-semibold"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>الانتقال إلى واجهة المكتب الآن</span>
              </a>
            </div>
          )}
        </div>

        {/* Active Support Sessions Monitor */}
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#D69A36]" />
              <h3 className="text-sm font-bold text-[#17243A]">جلسات الدعم الفني النشطة حالياً</h3>
            </div>
            <span dir="ltr" className="text-xs font-mono font-semibold text-slate-600 tabular-nums">
              {activeSessions.length} active
            </span>
          </div>

          <p className="text-xs text-slate-500 leading-relaxed">
            تظهر شريط تنبيه مرئي داخل واجهة المكتب طوال مدة الجلسة، وتُغلق تلقائياً بعد 15 دقيقة أو فوراً عند الضغط على زر الإنهاء.
          </p>

          <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
            {activeSessions.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400">
                لا توجد جلسات دعم فني نشطة في الوقت الحالي.
              </div>
            ) : (
              activeSessions.map((sess) => (
                <div key={sess.sessionId} className="p-3.5 flex items-center justify-between gap-3">
                  <div className="space-y-0.5 text-xs">
                    <div className="font-bold text-[#17243A]">{sess.targetUserName}</div>
                    <div className="text-slate-500">
                      مصرّح بها من: <span className="font-semibold text-slate-700">{sess.grantedByName}</span>
                    </div>
                    <div dir="ltr" className="text-[11px] font-mono text-slate-500 tabular-nums text-right">
                      Expires: {new Date(sess.expiresAt).toLocaleTimeString("en-GB")}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => void handleRevoke(sess.sessionId)}
                    className="px-3 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    <span>إنهاء</span>
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* One-Time Office Owner Emergency Recovery Code Generator (/dev-console only) */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-[#D69A36]/15 text-[#B87D1E] flex items-center justify-center shrink-0">
              <Crown className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-[#17243A]">
                إصدار رمز استرداد طارئ لمالك المكتب (لمرة واحدة)
              </h2>
              <p className="text-xs text-slate-500">
                في حال فقدان مالك المكتب لكلمة المرور ومفتاح الاسترداد الاحتياطي معاً، يمكنك إصدار رمز استرداد لمرة واحدة صالح لمدة 30 دقيقة يستخدمه المالك من نافذة «نسيت كلمة المرور؟» لإعادة تعيين كلمة مروره وتوليد مفتاح استرداد جديد.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={generatingOwnerToken || !ownerRecoveryStatus?.ownerEmail}
            onClick={() => void handleGenerateOwnerRecoveryToken()}
            className="px-4 py-2 rounded-lg bg-[#17243A] hover:bg-[#1E2F4C] disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-2 cursor-pointer shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${generatingOwnerToken ? "animate-spin" : ""}`} />
            <span>{generatingOwnerToken ? "جارٍ التوليد..." : "إصدار رمز استرداد لمرة واحدة"}</span>
          </button>
        </div>

        {ownerRecoveryStatus && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs bg-slate-50 border border-slate-200/80 rounded-lg p-3.5">
            <div>
              <div className="text-slate-500">مالك المكتب الحالي</div>
              <div className="font-bold text-[#17243A] mt-0.5">
                {ownerRecoveryStatus.ownerName || "لم تتم التهيئة بعد"}
              </div>
            </div>
            <div>
              <div className="text-slate-500">بريد حساب المالك</div>
              <div dir="ltr" className="font-mono font-semibold text-[#17243A] mt-0.5 text-right">
                {ownerRecoveryStatus.ownerEmail || "—"}
              </div>
            </div>
            <div>
              <div className="text-slate-500">حالة مفتاح الاسترداد الدائم</div>
              <div className="font-semibold mt-0.5 text-[#167D83]">
                {ownerRecoveryStatus.hasPermanentRecoveryKey
                  ? "مُفعّل ومحفوظ بتجزئة آمنة"
                  : "غير مُعد بعد — يُولَّد فور أول استرداد"}
              </div>
            </div>
          </div>
        )}

        {issuedOwnerToken && (
          <div className="rounded-xl border-2 border-[#D69A36]/50 bg-[#0F2033] p-4 text-white flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="text-[11px] font-semibold text-[#D69A36]">
                رمز الاسترداد الطارئ لمرة واحدة (صالح حتى{" "}
                <span dir="ltr" className="font-mono">
                  {new Date(issuedOwnerToken.expiresAt).toLocaleTimeString("en-GB")}
                </span>
                )
              </div>
              <div dir="ltr" className="font-mono text-lg font-bold tracking-wider select-all text-right">
                {issuedOwnerToken.code}
              </div>
              <div className="text-[11px] text-slate-300">
                سلّم هذا الرمز لمالك المكتب ({issuedOwnerToken.ownerName}) لإدخاله في تبويب «مالك المكتب» داخل نافذة «نسيت كلمة المرور؟».
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(issuedOwnerToken.code);
                setCopiedOwnerToken(true);
                setTimeout(() => setCopiedOwnerToken(false), 2000);
              }}
              className="px-3.5 py-2 rounded-lg bg-[#D69A36] hover:bg-[#C28A2A] text-[#0F2033] text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              {copiedOwnerToken ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              <span>{copiedOwnerToken ? "تم النسخ" : "نسخ الرمز"}</span>
            </button>
          </div>
        )}

        {ownerRecoveryStatus && ownerRecoveryStatus.tokens.length > 0 && (
          <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg text-xs">
            {ownerRecoveryStatus.tokens.slice(0, 5).map((tok) => {
              const expired = new Date(tok.expiresAt).getTime() <= Date.now();
              const statusLabel = tok.usedAt
                ? "تم استخدامه"
                : tok.revokedAt
                  ? "ملغى"
                  : expired
                    ? "منتهي الصلاحية"
                    : "نشط الآن";
              const statusCls = tok.usedAt
                ? "text-emerald-700 bg-emerald-50 border-emerald-200"
                : tok.revokedAt || expired
                  ? "text-slate-500 bg-slate-100 border-slate-200"
                  : "text-amber-800 bg-amber-50 border-amber-200";
              return (
                <div key={tok.id} className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div className="text-slate-600">
                    أُصدر بواسطة <span className="font-mono font-semibold text-[#17243A]">{tok.issuedByEmail}</span> ·{" "}
                    <span dir="ltr" className="font-mono text-[11px]">
                      {new Date(tok.createdAt).toLocaleString("en-GB")}
                    </span>
                  </div>
                  <span className={`px-2 py-0.5 rounded border text-[11px] font-bold ${statusCls}`}>
                    {statusLabel}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
