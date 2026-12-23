import React from "react";
import { ArrowLeft, ArrowRight, Languages } from "lucide-react";
import { useI18n } from "../i18n.tsx";
import { WasitBrandLogo } from "../components/ui/WasitBrandLogo.tsx";
import {
  resolveBrandingContent,
  resolveBrandingIcon,
} from "../components/settings/BrandingContentTab.tsx";
import type { OfficeProfile } from "../shared/types.ts";

export function WelcomeView({
  office,
  onEnterSystem,
}: {
  office: OfficeProfile | null;
  onEnterSystem: () => void;
}) {
  const { lang, isRtl, toggleLang, t } = useI18n();
  const branding = resolveBrandingContent(office, lang);

  const officeTitle =
    lang === "en"
      ? office?.nameEn || branding.welcomeHeadingAccent || "Wasit Al-Taawon Recruitment"
      : branding.welcomeHeadingAccent || office?.nameAr || office?.nameEn || "وسيط التعاون للاستقدام";

  return (
    <div className="min-h-screen bg-[#0F2033] text-white overflow-y-auto overflow-x-clip py-6 sm:py-8 px-4 flex flex-col justify-between relative">
      {/* Subtle architectural gradient glow contained safely behind content */}
      <div
        aria-hidden="true"
        className="absolute inset-0 pointer-events-none overflow-hidden opacity-25"
        style={{
          backgroundImage:
            "radial-gradient(circle at 18% 18%, #167D83 0%, transparent 45%), radial-gradient(circle at 82% 82%, #D69A36 0%, transparent 42%)",
        }}
      />

      {/* Minimal Top Bar */}
      <header className="relative z-10 max-w-6xl w-full mx-auto px-2 sm:px-6 pb-5 flex items-center justify-between gap-4 border-b border-white/10 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <WasitBrandLogo size="sm" variant="dark" animated interactive title={officeTitle} />
        </div>
        <button
          type="button"
          onClick={toggleLang}
          className="inline-flex items-center gap-1.5 min-h-[40px] sm:min-h-0 text-xs font-semibold text-slate-200 hover:text-white border border-white/15 hover:border-white/30 rounded-lg px-3.5 py-2 transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <Languages className="w-4 h-4 text-[#D69A36]" />
          <span>{lang === "ar" ? "English" : "العربية"}</span>
        </button>
      </header>

      {/* Main Centered Welcome Hero (never vertically clipped on short laptop/mobile screens) */}
      <main className="relative z-10 max-w-6xl w-full mx-auto px-2 sm:px-6 py-8 sm:py-10 lg:py-12 flex-1 flex flex-col justify-center min-w-0">
        <div className="max-w-3xl mx-auto text-center w-full min-w-0">
          <WasitBrandLogo
            size="hero"
            variant="dark"
            animated
            interactive
            showSubtitle
            subtitleAr={officeTitle}
            title={officeTitle}
            className="mx-auto mb-5"
          />

          <div className="w-24 h-0.5 bg-[#D69A36] mx-auto mb-5" />

          <h1 className="text-2xl sm:text-4xl lg:text-5xl font-bold tracking-tight text-white leading-tight [text-wrap:balance]">
            {branding.welcomeHeadingPrimary}
            <span className="block text-[#D69A36] mt-2">{branding.welcomeHeadingAccent}</span>
          </h1>

          <p className="text-slate-300 text-sm sm:text-base mt-4 sm:mt-5 leading-relaxed max-w-2xl mx-auto">
            {branding.welcomeSubtitle}
          </p>

          <div className="mt-7 sm:mt-8 flex flex-wrap items-center justify-center gap-4">
            <button
              type="button"
              onClick={onEnterSystem}
              className="inline-flex items-center justify-center gap-2.5 min-h-[44px] bg-[#167D83] hover:bg-[#12666B] text-white font-bold text-sm sm:text-base px-8 py-3.5 rounded-xl transition-colors cursor-pointer whitespace-nowrap shadow-lg shadow-black/20"
            >
              <span>{branding.welcomeCtaLabel}</span>
              {isRtl ? <ArrowLeft className="w-4 h-4" /> : <ArrowRight className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Clean 4-Pillar Operational Highlights (dynamically configurable from Settings) */}
        <div className="mt-10 sm:mt-12 pt-8 border-t border-white/10 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
          {branding.welcomeCards.map((card, idx) => {
            const Icon = resolveBrandingIcon(card.icon);
            return (
              <div
                key={card.id || idx}
                className="border border-white/10 bg-white/[0.03] rounded-xl p-4 sm:p-5 min-w-0 overflow-hidden"
              >
                <Icon className="w-5 h-5 text-[#D69A36] mb-3 shrink-0" />
                <h2 className="text-sm font-bold text-white leading-snug">{card.title}</h2>
                <p className="text-xs text-slate-300 mt-1.5 leading-relaxed">{card.description}</p>
              </div>
            );
          })}
        </div>
      </main>

      {/* Quiet Official Footer */}
      <footer className="relative z-10 max-w-6xl w-full mx-auto px-2 sm:px-6 pt-5 border-t border-white/10 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-400 shrink-0">
        <div className="min-w-0">
          {office?.nameAr || officeTitle} · {t("سجل تجاري", "C.R.")}:{" "}
          <span dir="ltr" className="font-mono text-slate-200 tabular-nums">
            {office?.crNumber || "7034477831"}
          </span>
        </div>
        <div className="min-w-0">
          {lang === "ar"
            ? office?.addressAr || "المملكة العربية السعودية — مدينة جدة، ثلوث بني شهر، حي النزهة"
            : office?.addressEn ||
              "Kingdom of Saudi Arabia — Jeddah City, Thalut Bani Shahr, Al-Nuzha district"}
        </div>
      </footer>
    </div>
  );
}
