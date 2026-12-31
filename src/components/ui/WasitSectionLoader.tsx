import React from "react";
import { WasitBrandLogo } from "./WasitBrandLogo.tsx";

export interface WasitSectionLoaderProps {
  sectionLabel?: string;
  isAr?: boolean;
  fullScreen?: boolean;
}

const SECTION_LABELS_AR: Record<string, string> = {
  dashboard: "لوحة القيادة",
  office: "إدارة المكتب والموظفين",
  candidates: "المرشحون والسير الذاتية",
  customers: "العملاء والشركات",
  requests: "طلبات الاستقدام",
  matching: "المطابقة الذكية",
  interviews: "المقابلات ومركز واتساب",
  procedures: "الإجراءات الخارجية",
  finance: "الحسابات والمالية",
  reports: "التقارير الرسمية",
  settings: "الإعدادات والحوكمة",
  notifications: "مركز الإشعارات",
  recycleBin: "سلة المحذوفات",
  support: "الدعم الفني",
  "dev-console": "وحدة تحكم المطور",
};

export function WasitSectionLoader({
  sectionLabel,
  isAr = true,
  fullScreen = false,
}: WasitSectionLoaderProps) {
  const resolvedLabel = sectionLabel
    ? isAr
      ? SECTION_LABELS_AR[sectionLabel] || sectionLabel
      : sectionLabel
    : "";

  const message = resolvedLabel
    ? isAr
      ? `جارٍ تجهيز قسم ${resolvedLabel}...`
      : `Preparing ${resolvedLabel}...`
    : isAr
      ? "جارٍ تحميل القسم..."
      : "Loading section...";

  return (
    <div
      className={`${
        fullScreen ? "min-h-screen bg-[#F2F5F8]" : "min-h-[360px]"
      } flex items-center justify-center p-6`}
    >
      <div className="relative flex flex-col items-center justify-center rounded-2xl border border-[#E2E8F0] bg-white/90 backdrop-blur-md px-8 py-7 shadow-lg max-w-sm w-full text-center">
        {/* Dual Teal & Gold Orbital Rings */}
        <div className="relative flex items-center justify-center w-24 h-24 mb-4">
          <div className="absolute inset-0 rounded-full border-2 border-transparent border-t-[#0F766E] border-e-[#0F766E]/40 wasit-orbit-spin" />
          <div className="absolute inset-2 rounded-full border-2 border-transparent border-b-[#C9A227] border-s-[#C9A227]/40 wasit-orbit-spin-reverse" />
          <div className="wasit-logo-float">
            <WasitBrandLogo size="md" variant="monogram" animated interactive />
          </div>
        </div>

        <p className="text-sm font-extrabold text-[#0F2933] mb-1">{message}</p>
        <p className="text-[11px] font-semibold text-slate-500 mb-4" dir="ltr">
          WASIT Al-Taawun ERP
        </p>

        {/* Teal-to-Gold Shimmer Progress Bar */}
        <div className="w-44 h-1.5 rounded-full bg-slate-100 overflow-hidden">
          <div className="h-full w-full rounded-full wasit-progress-shimmer" />
        </div>
      </div>
    </div>
  );
}

