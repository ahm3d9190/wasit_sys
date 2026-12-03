import React, { useEffect, useState } from "react";
import { CheckCircle2, Clock, Loader2, Search, ShieldCheck, XCircle } from "lucide-react";
import { useI18n } from "../i18n.tsx";
import { BTN_TEAL, INPUT_CLS } from "../components/ui.tsx";

interface TrackCandidateResult {
  candidate: {
    code: string;
    fullName: string;
    profession: string;
    nationality: string;
    stepIndex: number;
    rejected: boolean;
    updatedAt: string;
  };
  office: {
    nameAr: string;
    nameEn: string;
    logoDataUrl: string | null;
  };
}

const TRACK_STEPS = [
  { step: 1, ar: "تم استلام الملف", en: "File Received" },
  { step: 2, ar: "قيد المراجعة والتدقيق", en: "Under Review & Verification" },
  { step: 3, ar: "مقبول ومتاح للمطابقة", en: "Approved & Available" },
  { step: 4, ar: "جاري الإجراء", en: "In Procedure" },
];

export function PublicTrackingView({ initialToken }: { initialToken?: string }) {
  const { lang, isRtl, t } = useI18n();
  const [query, setQuery] = useState(initialToken || "");
  const [loading, setLoading] = useState(Boolean(initialToken));
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<TrackCandidateResult | null>(null);

  const runSearch = async (value: string, isTokenLookup: boolean) => {
    const clean = value.trim();
    if (!clean) return;
    setLoading(true);
    setError(null);
    try {
      const param = isTokenLookup
        ? `token=${encodeURIComponent(clean)}`
        : `passport=${encodeURIComponent(clean)}`;
      const res = await fetch(`/api/public/track?${param}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "لم يتم العثور على سجل مطابق");
      setResult(data);
    } catch (err) {
      setResult(null);
      setError(err instanceof Error ? err.message : "تعذر البحث عن الملف");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!initialToken) return;
    void runSearch(initialToken, true);
    const timer = window.setInterval(() => {
      void fetch(`/api/public/track?token=${encodeURIComponent(initialToken.trim())}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data?.candidate) setResult(data);
        })
        .catch(() => {});
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [initialToken]);

  return (
    <div className="min-h-screen bg-[#F2F5F8] py-8 px-3 sm:px-6" dir={isRtl ? "rtl" : "ltr"}>
      <div className="max-w-xl mx-auto space-y-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h1 className="text-base sm:text-lg font-bold text-[#17243A]">
                {t("بوابة التتبع الذكي لملف المرشح", "Smart Candidate Tracking Portal")}
              </h1>
              <p className="text-xs text-slate-500 mt-0.5">
                {t(
                  "ابحث برقم الجواز أو رمز التتبع للاطلاع على المرحلة الحالية بأمان وخصوصية.",
                  "Search by Passport Number or Tracking Code to view your current stage safely."
                )}
              </p>
            </div>
            <ShieldCheck className="w-6 h-6 text-[#167D83] shrink-0" />
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              const isCode = /^(TRK-|CND-)/i.test(query.trim());
              void runSearch(query, isCode);
            }}
            className="flex flex-col sm:flex-row gap-2"
          >
            <input
              dir="ltr"
              className={`${INPUT_CLS} font-mono flex-1`}
              placeholder={t("أدخل رقم الجواز أو رمز التتبع (TRK-...)", "Enter Passport No or Tracking Code")}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <button type="submit" disabled={loading} className={`${BTN_TEAL} justify-center shrink-0`}>
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
              <span>{t("استعلام", "Track")}</span>
            </button>
          </form>

          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700">
              {error}
            </div>
          )}
        </div>

        {result && (
          <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 shadow-sm space-y-5">
            {/* Safe Identity Card (Strictly Name, Code, Profession, Nationality only) */}
            <div className="flex items-start justify-between gap-3 pb-4 border-b border-slate-200">
              <div className="space-y-1 min-w-0">
                <div className="text-xs font-mono font-bold text-[#167D83]" dir="ltr">
                  {result.candidate.code}
                </div>
                <h2 className="text-lg font-bold text-[#17243A] truncate">
                  {result.candidate.fullName}
                </h2>
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                  <span className="font-semibold">{result.candidate.profession}</span>
                  <span>·</span>
                  <span>{result.candidate.nationality}</span>
                </div>
              </div>
              {result.office.logoDataUrl && (
                <img
                  src={result.office.logoDataUrl}
                  alt={result.office.nameAr}
                  className="w-11 h-11 rounded-xl object-contain border border-slate-100 p-1 shrink-0"
                />
              )}
            </div>

            {/* Visual Status Stepper */}
            {result.candidate.rejected ? (
              <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 flex items-center gap-3 text-rose-800 text-xs font-semibold">
                <XCircle className="w-5 h-5 shrink-0 text-rose-600" />
                <span>{t("نعتذر، لم يتم قبول الملف في الفرز المبدئي.", "Sorry, this application was not accepted during initial screening.")}</span>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="text-xs font-bold text-[#17243A]">
                  {t("مراحل تقدم الملف", "Application Progress")}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                  {TRACK_STEPS.map((st) => {
                    const done = result.candidate.stepIndex >= st.step;
                    const current = result.candidate.stepIndex === st.step;
                    return (
                      <div
                        key={st.step}
                        className={`rounded-xl p-3 border text-xs transition-all ${
                          current
                            ? "border-[#167D83] bg-[#F0F8F8] text-[#17243A] shadow-xs"
                            : done
                              ? "border-emerald-200 bg-emerald-50/60 text-emerald-900"
                              : "border-slate-200 bg-slate-50/70 text-slate-400"
                        }`}
                      >
                        <div className="flex items-center gap-1.5 font-bold mb-1">
                          {done ? (
                            <CheckCircle2 className={`w-4 h-4 shrink-0 ${current ? "text-[#167D83]" : "text-emerald-600"}`} />
                          ) : (
                            <Clock className="w-4 h-4 shrink-0 text-slate-300" />
                          )}
                          <span>{st.step}</span>
                        </div>
                        <div className="font-semibold leading-snug">
                          {lang === "ar" ? st.ar : st.en}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

