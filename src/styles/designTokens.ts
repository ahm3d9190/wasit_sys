/**
 * WASIT Enterprise Design System Tokens (V2 — Single Source of Truth)
 * Brand palette, 8px spacing rhythm, typography scale, radii, shadows, and shared classes.
 */
export const WASIT_COLORS = {
  teal: "#0F766E",
  tealHover: "#0D655E",
  tealSoft: "#F0FDFA",
  navy: "#0F2933",
  navyTeal: "#0F2933",
  primaryInk: "#0F2933",
  secondaryInk: "#64748B",
  gold: "#C9A227",
  goldSoft: "#FFFBEB",
  bg: "#F8FAFC",
  surface: "#FFFFFF",
  surfaceMuted: "#F8FAFC",
  border: "#E2E8F0",
  success: "#059669",
  warning: "#D97706",
  danger: "#E11D48",
  info: "#0284C7",
} as const;

export const WASIT_SPACING = {
  micro: "4px",
  compact: "8px",
  small: "12px",
  standard: "16px",
  comfortable: "20px",
  section: "24px",
  major: "32px",
} as const;

export const WASIT_TYPOGRAPHY = {
  pageTitle: "text-lg sm:text-xl font-bold text-[#0F2933] tracking-tight leading-snug",
  sectionHeading: "text-sm sm:text-base font-bold text-[#0F2933] leading-snug",
  cardTitle: "text-sm font-bold text-[#0F2933] leading-snug",
  body: "text-sm text-[#0F2933] leading-relaxed",
  label: "text-xs font-semibold text-[#0F2933]",
  metadata: "text-xs text-[#64748B]",
  tableHeader: "text-xs font-bold text-[#0F2933]",
  metric: "text-xl sm:text-2xl font-bold tabular-nums tracking-tight",
} as const;

export const WASIT_UI_CLASSES = {
  card: "rounded-xl border border-[#E2E8F0] bg-white shadow-xs transition-shadow duration-150 hover:shadow-sm",
  cardHeader: "px-4 py-3 border-b border-[#E2E8F0] bg-[#F8FAFC]/70 flex items-center justify-between gap-3",
  tabActive: "bg-[#0F766E] text-white shadow-xs",
  tabInactive: "bg-white text-[#64748B] border border-[#E2E8F0] hover:bg-[#F0FDFA] hover:text-[#0F2933] hover:border-[#0F766E]/30",
  pillActive: "bg-[#0F766E] text-white shadow-xs",
  pillInactive: "bg-white text-[#64748B] border border-[#E2E8F0] hover:bg-[#F0FDFA] hover:text-[#0F2933]",
  tableWrap: "rounded-xl border border-[#E2E8F0] bg-white overflow-x-auto",
  tableHead: "bg-[#F8FAFC] border-b border-[#E2E8F0] text-xs font-bold text-[#0F2933]",
  tableRow: "hover:bg-[#F0FDFA]/45 transition-colors",
  badgeTeal: "inline-flex items-center gap-1 rounded-full bg-[#F0FDFA] text-[#0F766E] border border-[#0F766E]/25 px-2.5 py-0.5 text-[11px] font-bold",
  badgeGold: "inline-flex items-center gap-1 rounded-full bg-[#FFFBEB] text-[#92400E] border border-[#C9A227]/40 px-2.5 py-0.5 text-[11px] font-bold",
  badgeDanger: "inline-flex items-center gap-1 rounded-full bg-rose-50 text-rose-700 border border-rose-200 px-2.5 py-0.5 text-[11px] font-bold",
  loadingBox: "rounded-xl border border-[#E2E8F0] bg-white p-8 text-center text-sm text-[#64748B]",
  errorBox: "rounded-xl border border-rose-200 bg-rose-50/80 p-4 text-xs text-rose-800",
} as const;
