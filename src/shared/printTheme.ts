/**
 * Unified Print & Document Theme Configuration Schema, Presets, Contrast Checker,
 * and Scoped Resolution Engine for WASIT / Esnad ERP.
 *
 * Strictly Original-First:
 * - Default layoutMode is ALWAYS "original".
 * - Side headers are STRICTLY opt-in (`sideHeader.enabled: false`) across all templates.
 * - Tax mode `NO_BREAKDOWN` always suppresses VAT breakdown regardless of theme toggles.
 */

export type PrintLayoutMode = "original" | "themed";

export type PrintManualLayoutMode = "original" | "flow" | "free";

export type PrintSnapGridMm = 2 | 5;

export interface PrintFreePlacementItem {
  /** Horizontal offset in mm from the LEFT edge of the printable A4 area. */
  xMm: number;
  /** Vertical offset in mm from the TOP edge of the printable A4 area. */
  yMm: number;
  /** Element width in mm, clamped within printable A4 width. */
  widthMm: number;
  /** Stacking layer order inside the A4 canvas. */
  zIndex?: number;
}

export type PrintDocumentType =
  | "invoice"
  | "quote"
  | "letter"
  | "receipt"
  | "analytics"
  | "cv";

export type PrintTemplateId =
  | "invoice"
  | "quote"
  | "voucher"
  | "letterhead_report"
  | "analytics_report"
  | "work_order"
  | "candidate_comparison"
  | "customer_statement"
  | "customer_360"
  | "candidate_profile"
  | "external_procedure"
  | "specialized_analytics"
  | "requests_summary"
  | "custom_document";

export type PrintHeaderMode =
  | "original"
  | "banner"
  | "compact"
  | "side-left"
  | "side-right"
  | "hidden";

export type PrintFooterMode = "anchored" | "natural" | "hidden";

export type PrintDensity = "compact" | "comfortable" | "spacious";

export type PrintSectionSlot =
  | "header"
  | "meta"
  | "summary"
  | "body"
  | "tables"
  | "totals"
  | "footer";

export interface PrintSideHeaderConfig {
  /** Strictly opt-in; ALWAYS false by default across all 14+ templates. */
  enabled: boolean;
  side: "left" | "right";
  widthMm: number;
  content: string;
  showLogo: boolean;
  showMeta: boolean;
}

export interface PrintThemeColors {
  accent: string;
  tableHeaderBg: string;
  tableHeaderText: string;
  tableZebraBg: string;
  tableBorder: string;
  headingColor: string;
  bodyTextColor: string;
}

export interface PrintThemeVisibility {
  headerMode: PrintHeaderMode;
  /** Explicit checkbox toggle mirroring headerMode === "hidden" for clear UX. */
  hideHeader: boolean;
  /** Controls the «خطاب / تقرير رسمي» doc-type badge inside the header. */
  showDocTypeBadge: boolean;
  /** Controls reference code / date sub-lines inside the header meta box. */
  showHeaderSubMeta: boolean;
  showMetaBar: boolean;
  showBodySummary: boolean;
  showTables: boolean;
  /** Respects NO_BREAKDOWN mode: when NO_BREAKDOWN, VAT breakdown stays hidden regardless. */
  showVatBreakdown: boolean;
  showQrCode: boolean;
  showStamp: boolean;
  showSignatures: boolean;
  showContactBar: boolean;
  footerMode: PrintFooterMode;
}

export interface PrintSectionGroup {
  id: string;
  labelAr: string;
  slots: PrintSectionSlot[];
}

export interface PrintPaperMarginsMm {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface PrintThemeConfig {
  presetId: string;
  layoutMode: PrintLayoutMode;
  manualLayoutEnabled: boolean;
  /** Unified manual layout mode across all print/preview/editor surfaces. */
  manualLayoutMode?: PrintManualLayoutMode;
  /** Snap-to-grid resolution in mm for the free-placement drag/touch canvas. */
  snapGridMm?: PrintSnapGridMm;
  /** Per-slot free-placement coordinates in mm relative to printable A4 bounds. */
  freePlacements?: Partial<Record<PrintSectionSlot, PrintFreePlacementItem>>;
  sideHeader: PrintSideHeaderConfig;
  colors: PrintThemeColors;
  visibility: PrintThemeVisibility;
  sectionOrder: PrintSectionSlot[];
  sectionSpacingMm: Partial<Record<PrintSectionSlot, number>>;
  sectionGroups: PrintSectionGroup[];
  density: PrintDensity;
  fontSizeScale: number;
  marginsMm: PrintPaperMarginsMm;
  printColorAdjustExact: boolean;
}

export type PrintThemePartialOverride = {
  presetId?: string;
  layoutMode?: PrintLayoutMode;
  manualLayoutEnabled?: boolean;
  manualLayoutMode?: PrintManualLayoutMode;
  snapGridMm?: PrintSnapGridMm;
  freePlacements?: Partial<Record<PrintSectionSlot, PrintFreePlacementItem>>;
  sideHeader?: Partial<PrintSideHeaderConfig>;
  colors?: Partial<PrintThemeColors>;
  visibility?: Partial<PrintThemeVisibility>;
  sectionOrder?: PrintSectionSlot[];
  sectionSpacingMm?: Partial<Record<PrintSectionSlot, number>>;
  sectionGroups?: PrintSectionGroup[];
  density?: PrintDensity;
  fontSizeScale?: number;
  marginsMm?: Partial<PrintPaperMarginsMm>;
  printColorAdjustExact?: boolean;
};

export interface PrintThemeStoreConfig {
  version: number;
  global: PrintThemeConfig;
  docTypes: Partial<Record<PrintDocumentType, PrintThemePartialOverride>>;
  templates: Partial<Record<PrintTemplateId, PrintThemePartialOverride>>;
  updatedAt: string | null;
  updatedBy: string | null;
}

export type ResolvedPrintThemeSource =
  | "per-print"
  | "template"
  | "docType"
  | "global"
  | "fallback";

export interface ResolvedPrintTheme {
  theme: PrintThemeConfig;
  source: ResolvedPrintThemeSource;
  appliedLayers: ResolvedPrintThemeSource[];
}

export const NATIVE_SECTION_ORDER: PrintSectionSlot[] = [
  "header",
  "meta",
  "summary",
  "body",
  "tables",
  "totals",
  "footer",
];

/**
 * Default non-overlapping A4 printable-area coordinates (mm) for Free Canvas mode.
 * Based on A4 (210×297mm) with default margins 10/12/10/12 → 186×277mm printable area.
 */
export const DEFAULT_FREE_PLACEMENTS: Record<PrintSectionSlot, PrintFreePlacementItem> = {
  header: { xMm: 0, yMm: 0, widthMm: 186, zIndex: 2 },
  meta: { xMm: 0, yMm: 28, widthMm: 186, zIndex: 2 },
  summary: { xMm: 0, yMm: 54, widthMm: 186, zIndex: 2 },
  body: { xMm: 0, yMm: 82, widthMm: 186, zIndex: 2 },
  tables: { xMm: 0, yMm: 122, widthMm: 186, zIndex: 2 },
  totals: { xMm: 0, yMm: 180, widthMm: 186, zIndex: 2 },
  footer: { xMm: 0, yMm: 224, widthMm: 186, zIndex: 3 },
};

export const ESTIMATED_SLOT_HEIGHT_MM: Record<PrintSectionSlot, number> = {
  header: 24,
  meta: 22,
  summary: 24,
  body: 34,
  tables: 54,
  totals: 32,
  footer: 42,
};

export function getPrintableAreaMm(margins?: Partial<PrintPaperMarginsMm>): {
  widthMm: number;
  heightMm: number;
} {
  const mTop = clamp(margins?.top, 4, 28, 10);
  const mRight = clamp(margins?.right, 4, 28, 12);
  const mBottom = clamp(margins?.bottom, 4, 28, 10);
  const mLeft = clamp(margins?.left, 4, 28, 12);
  return {
    widthMm: Math.max(120, Math.round((210 - mLeft - mRight) * 10) / 10),
    heightMm: Math.max(200, Math.round((297 - mTop - mBottom) * 10) / 10),
  };
}

export function snapMm(value: number, gridMm: PrintSnapGridMm = 5): number {
  const step = gridMm === 2 ? 2 : 5;
  return Math.round(value / step) * step;
}

export function clampFreePlacement(
  item: PrintFreePlacementItem,
  slot: PrintSectionSlot,
  margins?: Partial<PrintPaperMarginsMm>,
  options?: { footerY?: number; guardFooterOverlap?: boolean }
): PrintFreePlacementItem {
  const area = getPrintableAreaMm(margins);
  const minW = Math.min(48, area.widthMm);
  const widthMm = Math.round(clamp(item.widthMm, minW, area.widthMm, area.widthMm) * 10) / 10;
  const maxX = Math.max(0, area.widthMm - widthMm);
  const xMm = Math.round(clamp(item.xMm, 0, maxX, 0) * 10) / 10;
  const slotH = ESTIMATED_SLOT_HEIGHT_MM[slot] || 24;
  let maxY = Math.max(0, area.heightMm - slotH);
  if (
    slot !== "footer" &&
    options?.guardFooterOverlap &&
    typeof options.footerY === "number" &&
    Number.isFinite(options.footerY)
  ) {
    maxY = Math.max(0, Math.min(maxY, options.footerY - Math.min(slotH, 16) - 2));
  }
  const yMm = Math.round(clamp(item.yMm, 0, maxY, DEFAULT_FREE_PLACEMENTS[slot].yMm) * 10) / 10;
  return {
    xMm,
    yMm,
    widthMm,
    zIndex: Math.round(clamp(item.zIndex ?? (slot === "footer" ? 3 : 2), 1, 20, 2)),
  };
}

export const PRINT_SECTION_SLOT_LABELS: Record<PrintSectionSlot, { ar: string; en: string }> = {
  header: { ar: "الترويسة / الورق الرسمي", en: "Header / Letterhead" },
  meta: { ar: "شريط البيانات المرجعية", en: "Metadata Bar" },
  summary: { ar: "الملخص التنفيذي", en: "Executive Summary" },
  body: { ar: "نص الخطاب / المحتوى", en: "Body Content" },
  tables: { ar: "الجداول والبنود", en: "Tables & Line Items" },
  totals: { ar: "الإجماليات وتفصيل الضريبة", en: "Totals & VAT Breakdown" },
  footer: { ar: "التذييل والاعتماد والختم وQR", en: "Footer, Stamp, Signatures & QR" },
};

export const PRINT_DOCUMENT_TYPES: Array<{
  id: PrintDocumentType;
  labelAr: string;
  labelEn: string;
}> = [
  { id: "letter", labelAr: "الخطابات والتقارير الرسمية", labelEn: "Letters & Official Reports" },
  { id: "invoice", labelAr: "الفواتير المالية والضريبية", labelEn: "Invoices" },
  { id: "quote", labelAr: "عروض الأسعار", labelEn: "Quotations" },
  { id: "receipt", labelAr: "سندات القبض والصرف", labelEn: "Vouchers & Receipts" },
  { id: "analytics", labelAr: "التقارير التحليلية وكشوفات المتابعة", labelEn: "Analytics & Follow-up Reports" },
  { id: "cv", labelAr: "السير الذاتية وملفات المرشحين", labelEn: "CVs & Candidate Profiles" },
];

export interface PrintTemplateMeta {
  id: PrintTemplateId;
  docType: PrintDocumentType;
  labelAr: string;
  labelEn: string;
  descriptionAr: string;
}

export const PRINT_TEMPLATE_CATALOG: PrintTemplateMeta[] = [
  {
    id: "letterhead_report",
    docType: "letter",
    labelAr: "تقرير متابعة عمليات الاستقدام / الخطاب الرسمي",
    labelEn: "Official Letterhead & Recruitment Follow-up Report",
    descriptionAr: "القالب الرسمي الأصلي للخطابات والتقارير المحررة على ورق المكتب",
  },
  {
    id: "invoice",
    docType: "invoice",
    labelAr: "الفاتورة المالية / الضريبية",
    labelEn: "Official / Tax Invoice",
    descriptionAr: "تدعم نمط الفاتورة الضريبية ونمط بدون تفصيل ضريبة (NO_BREAKDOWN)",
  },
  {
    id: "quote",
    docType: "quote",
    labelAr: "عرض السعر الرسمي",
    labelEn: "Official Quotation",
    descriptionAr: "تفصيل بنود عرض السعر مع احترام نمط NO_BREAKDOWN",
  },
  {
    id: "voucher",
    docType: "receipt",
    labelAr: "سند قبض / سند صرف",
    labelEn: "Receipt / Payment Voucher",
    descriptionAr: "سندات الصندوق والبنك الرسمية مع رمز التحقق",
  },
  {
    id: "analytics_report",
    docType: "analytics",
    labelAr: "التقرير التحليلي التنفيذي",
    labelEn: "Executive Analytics Report",
    descriptionAr: "تقارير متعددة الصفحات لمؤشرات الأداء والعمليات",
  },
  {
    id: "specialized_analytics",
    docType: "analytics",
    labelAr: "التقارير التحليلية المتخصصة",
    labelEn: "Specialized Analytics Report",
    descriptionAr: "تقارير الفجوة والتحويل وتوزيع الجنسيات والمراحل",
  },
  {
    id: "requests_summary",
    docType: "analytics",
    labelAr: "ملخص طلبات الاستقدام",
    labelEn: "Requests Summary Report",
    descriptionAr: "كشف جماعي لطلبات الاستقدام وحالات التنفيذ",
  },
  {
    id: "work_order",
    docType: "letter",
    labelAr: "أمر عمل طلب الاستقدام",
    labelEn: "Request Work Order",
    descriptionAr: "ملف التشغيل الكامل لطلب العميل والمطابقات",
  },
  {
    id: "external_procedure",
    docType: "letter",
    labelAr: "تقرير الإجراءات الخارجية والوصول",
    labelEn: "External Procedure Report",
    descriptionAr: "تقرير متابعة التأشيرة والعقد والوصول والتسليم",
  },
  {
    id: "customer_statement",
    docType: "receipt",
    labelAr: "كشف حساب العميل",
    labelEn: "Customer Account Statement",
    descriptionAr: "كشف الحركات المالية والأرصدة المستحقة للعميل",
  },
  {
    id: "customer_360",
    docType: "letter",
    labelAr: "الملف الشامل للعميل (360)",
    labelEn: "Customer 360 Profile",
    descriptionAr: "ملخص بيانات العميل وطلباته وفواتيره وسجلاته",
  },
  {
    id: "candidate_profile",
    docType: "cv",
    labelAr: "السيرة الذاتية للمرشح / المرشحة",
    labelEn: "Candidate CV Profile",
    descriptionAr: "نموذج عرض السيرة الذاتية الرسمية للعميل",
  },
  {
    id: "candidate_comparison",
    docType: "cv",
    labelAr: "مقارنة المرشحين",
    labelEn: "Candidate Comparison Sheet",
    descriptionAr: "جدول مقارنة جنب إلى جنب بين عدة مرشحين",
  },
  {
    id: "custom_document",
    docType: "letter",
    labelAr: "المستندات المخصصة (Studio)",
    labelEn: "Custom Document Studio",
    descriptionAr: "الخطابات والعقود المنشأة عبر أستوديو القوالب المخصصة",
  },
];

export const TEMPLATE_TO_DOC_TYPE_MAP: Record<PrintTemplateId, PrintDocumentType> =
  PRINT_TEMPLATE_CATALOG.reduce(
    (acc, item) => {
      acc[item.id] = item.docType;
      return acc;
    },
    {} as Record<PrintTemplateId, PrintDocumentType>
  );

export const SYSTEM_FALLBACK_PRINT_THEME: PrintThemeConfig = {
  presetId: "wasit_original",
  layoutMode: "original",
  manualLayoutEnabled: false,
  manualLayoutMode: "original",
  snapGridMm: 5,
  freePlacements: {},
  sideHeader: {
    enabled: false,
    side: "right",
    widthMm: 46,
    content: "",
    showLogo: true,
    showMeta: true,
  },
  colors: {
    accent: "#B8922E",
    tableHeaderBg: "#0F766E",
    tableHeaderText: "#FFFFFF",
    tableZebraBg: "#F8FAFC",
    tableBorder: "#CBD5E1",
    headingColor: "#17243A",
    bodyTextColor: "#17243A",
  },
  visibility: {
    headerMode: "original",
    hideHeader: false,
    showDocTypeBadge: true,
    showHeaderSubMeta: true,
    showMetaBar: true,
    showBodySummary: true,
    showTables: true,
    showVatBreakdown: true,
    showQrCode: true,
    showStamp: true,
    showSignatures: true,
    showContactBar: true,
    footerMode: "anchored",
  },
  sectionOrder: [...NATIVE_SECTION_ORDER],
  sectionSpacingMm: {},
  sectionGroups: [],
  density: "comfortable",
  fontSizeScale: 1,
  marginsMm: { top: 10, right: 12, bottom: 10, left: 12 },
  printColorAdjustExact: true,
};

export interface PrintThemePreset {
  id: string;
  labelAr: string;
  labelEn: string;
  descriptionAr: string;
  layoutMode: PrintLayoutMode;
  colors: PrintThemeColors;
}

export const PRINT_THEME_PRESETS: PrintThemePreset[] = [
  {
    id: "wasit_original",
    labelAr: "القالب الأصلي (وسيط)",
    labelEn: "Wasit Original",
    descriptionAr: "الهوية الأصلية بتيل وسيط والذهبي دون أي تغيير هيكلي",
    layoutMode: "original",
    colors: {
      accent: "#B8922E",
      tableHeaderBg: "#0F766E",
      tableHeaderText: "#FFFFFF",
      tableZebraBg: "#F8FAFC",
      tableBorder: "#CBD5E1",
      headingColor: "#17243A",
      bodyTextColor: "#17243A",
    },
  },
  {
    id: "gulf_emerald_gold",
    labelAr: "الزمرد الخليجي والذهبي",
    labelEn: "Gulf Emerald & Gold",
    descriptionAr: "طابع تنفيذي خليجي فاخر بالزمردي العميق وإطار ذهبي رسمي",
    layoutMode: "themed",
    colors: {
      accent: "#C49B2F",
      tableHeaderBg: "#0B4F4A",
      tableHeaderText: "#FFFFFF",
      tableZebraBg: "#F2F8F7",
      tableBorder: "#BFD7D2",
      headingColor: "#0B3B37",
      bodyTextColor: "#132A28",
    },
  },
  {
    id: "corporate_navy",
    labelAr: "الكحلي المؤسسي",
    labelEn: "Corporate Navy",
    descriptionAr: "هوية شركات دولية رصينة بدرجات الكحلي والأزرق التنفيذي",
    layoutMode: "themed",
    colors: {
      accent: "#1D4ED8",
      tableHeaderBg: "#17243A",
      tableHeaderText: "#FFFFFF",
      tableZebraBg: "#F4F7FB",
      tableBorder: "#CBD5E1",
      headingColor: "#0F172A",
      bodyTextColor: "#1E293B",
    },
  },
  {
    id: "minimal_slate",
    labelAr: "الأردوازي البسيط",
    labelEn: "Minimal Slate",
    descriptionAr: "تصميم عصري هادئ قليل الحبر ومثالي للتقارير الطويلة",
    layoutMode: "themed",
    colors: {
      accent: "#475569",
      tableHeaderBg: "#334155",
      tableHeaderText: "#FFFFFF",
      tableZebraBg: "#F8FAFC",
      tableBorder: "#E2E8F0",
      headingColor: "#1E293B",
      bodyTextColor: "#334155",
    },
  },
  {
    id: "high_contrast_mono",
    labelAr: "أحادي اللون عالي التباين",
    labelEn: "High-Contrast Mono",
    descriptionAr: "مخصص لطابعات الليزر الأبيض والأسود بأعلى وضوح للطباعة",
    layoutMode: "themed",
    colors: {
      accent: "#000000",
      tableHeaderBg: "#111827",
      tableHeaderText: "#FFFFFF",
      tableZebraBg: "#F3F4F6",
      tableBorder: "#9CA3AF",
      headingColor: "#000000",
      bodyTextColor: "#111827",
    },
  },
];

export function createDefaultPrintThemeStoreConfig(): PrintThemeStoreConfig {
  return {
    version: 1,
    global: clonePrintTheme(SYSTEM_FALLBACK_PRINT_THEME),
    docTypes: {},
    templates: {},
    updatedAt: null,
    updatedBy: null,
  };
}

export function clonePrintTheme(theme: PrintThemeConfig): PrintThemeConfig {
  const clonedFree: Partial<Record<PrintSectionSlot, PrintFreePlacementItem>> = {};
  if (theme.freePlacements) {
    for (const slot of NATIVE_SECTION_ORDER) {
      const fp = theme.freePlacements[slot];
      if (fp) clonedFree[slot] = { ...fp };
    }
  }
  return {
    ...theme,
    manualLayoutMode: theme.manualLayoutMode ?? (theme.manualLayoutEnabled ? "flow" : "original"),
    snapGridMm: theme.snapGridMm === 2 ? 2 : 5,
    freePlacements: clonedFree,
    sideHeader: { ...theme.sideHeader },
    colors: { ...theme.colors },
    visibility: { ...theme.visibility },
    sectionOrder: [...theme.sectionOrder],
    sectionSpacingMm: { ...(theme.sectionSpacingMm || {}) },
    sectionGroups: (theme.sectionGroups || []).map((g) => ({
      ...g,
      slots: [...g.slots],
    })),
    marginsMm: { ...theme.marginsMm },
  };
}

const HEX_COLOR_RE = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

export function sanitizeHexColor(value: unknown, fallback: string): string {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim();
  if (!HEX_COLOR_RE.test(trimmed)) return fallback;
  if (trimmed.length === 4) {
    return `#${trimmed[1]}${trimmed[1]}${trimmed[2]}${trimmed[2]}${trimmed[3]}${trimmed[3]}`.toUpperCase();
  }
  return trimmed.toUpperCase();
}

function clamp(n: unknown, min: number, max: number, fallback: number): number {
  const num = Number(n);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

export function sanitizeSectionOrder(order: unknown): PrintSectionSlot[] {
  if (!Array.isArray(order)) return [...NATIVE_SECTION_ORDER];
  const validSet = new Set<PrintSectionSlot>(NATIVE_SECTION_ORDER);
  const picked: PrintSectionSlot[] = [];
  for (const item of order) {
    if (typeof item === "string" && validSet.has(item as PrintSectionSlot)) {
      if (!picked.includes(item as PrintSectionSlot)) {
        picked.push(item as PrintSectionSlot);
      }
    }
  }
  for (const slot of NATIVE_SECTION_ORDER) {
    if (!picked.includes(slot)) picked.push(slot);
  }
  return picked;
}

export function sanitizePartialPrintTheme(
  input: unknown
): PrintThemePartialOverride {
  if (!input || typeof input !== "object") return {};
  const raw = input as Record<string, unknown>;
  const out: PrintThemePartialOverride = {};

  if (typeof raw.presetId === "string" && raw.presetId.trim()) {
    out.presetId = raw.presetId.trim().slice(0, 48);
  }
  if (raw.layoutMode === "original" || raw.layoutMode === "themed") {
    out.layoutMode = raw.layoutMode;
  }
  if (raw.density === "compact" || raw.density === "comfortable" || raw.density === "spacious") {
    out.density = raw.density;
  }
  if (raw.fontSizeScale !== undefined) {
    out.fontSizeScale = Math.round(clamp(raw.fontSizeScale, 0.85, 1.2, 1) * 100) / 100;
  }
  if (typeof raw.manualLayoutEnabled === "boolean") {
    out.manualLayoutEnabled = raw.manualLayoutEnabled;
  }
  if (raw.manualLayoutMode === "original" || raw.manualLayoutMode === "flow" || raw.manualLayoutMode === "free") {
    out.manualLayoutMode = raw.manualLayoutMode;
  }
  if (raw.snapGridMm === 2 || raw.snapGridMm === 5) {
    out.snapGridMm = raw.snapGridMm;
  }
  if (raw.freePlacements && typeof raw.freePlacements === "object") {
    const cleanedFree: Partial<Record<PrintSectionSlot, PrintFreePlacementItem>> = {};
    const rawFree = raw.freePlacements as Record<string, unknown>;
    const marginsRaw = (raw.marginsMm && typeof raw.marginsMm === "object"
      ? (raw.marginsMm as Partial<PrintPaperMarginsMm>)
      : undefined);
    for (const slot of NATIVE_SECTION_ORDER) {
      const entry = rawFree[slot];
      if (!entry || typeof entry !== "object") continue;
      const e = entry as Record<string, unknown>;
      cleanedFree[slot] = clampFreePlacement(
        {
          xMm: Number(e.xMm ?? DEFAULT_FREE_PLACEMENTS[slot].xMm),
          yMm: Number(e.yMm ?? DEFAULT_FREE_PLACEMENTS[slot].yMm),
          widthMm: Number(e.widthMm ?? DEFAULT_FREE_PLACEMENTS[slot].widthMm),
          zIndex: e.zIndex !== undefined ? Number(e.zIndex) : undefined,
        },
        slot,
        marginsRaw
      );
    }
    if (Object.keys(cleanedFree).length > 0) out.freePlacements = cleanedFree;
  }
  if (typeof raw.printColorAdjustExact === "boolean") {
    out.printColorAdjustExact = raw.printColorAdjustExact;
  }
  if (Array.isArray(raw.sectionOrder)) {
    out.sectionOrder = sanitizeSectionOrder(raw.sectionOrder);
  }
  if (raw.sectionSpacingMm && typeof raw.sectionSpacingMm === "object") {
    const sp: Partial<Record<PrintSectionSlot, number>> = {};
    const rawSp = raw.sectionSpacingMm as Record<string, unknown>;
    for (const slot of NATIVE_SECTION_ORDER) {
      if (rawSp[slot] !== undefined) {
        sp[slot] = Math.round(clamp(rawSp[slot], 0, 24, 0));
      }
    }
    if (Object.keys(sp).length > 0) out.sectionSpacingMm = sp;
  }
  if (Array.isArray(raw.sectionGroups)) {
    const validSet = new Set<PrintSectionSlot>(NATIVE_SECTION_ORDER);
    const cleaned: PrintSectionGroup[] = [];
    for (const entry of raw.sectionGroups.slice(0, 8)) {
      if (!entry || typeof entry !== "object") continue;
      const g = entry as Record<string, unknown>;
      const id = typeof g.id === "string" && g.id.trim() ? g.id.trim().slice(0, 32) : "";
      const labelAr = typeof g.labelAr === "string" && g.labelAr.trim() ? g.labelAr.trim().slice(0, 60) : "";
      const slots = Array.isArray(g.slots)
        ? g.slots.filter((s): s is PrintSectionSlot => typeof s === "string" && validSet.has(s as PrintSectionSlot))
        : [];
      if (id && labelAr && slots.length > 0) {
        cleaned.push({ id, labelAr, slots: Array.from(new Set(slots)) });
      }
    }
    out.sectionGroups = cleaned;
  }

  if (raw.sideHeader && typeof raw.sideHeader === "object") {
    const sh = raw.sideHeader as Record<string, unknown>;
    const sidePatch: Partial<PrintSideHeaderConfig> = {};
    if (typeof sh.enabled === "boolean") sidePatch.enabled = sh.enabled;
    if (sh.side === "left" || sh.side === "right") sidePatch.side = sh.side;
    if (sh.widthMm !== undefined) sidePatch.widthMm = Math.round(clamp(sh.widthMm, 28, 70, 46));
    if (typeof sh.content === "string") sidePatch.content = sh.content.slice(0, 400);
    if (typeof sh.showLogo === "boolean") sidePatch.showLogo = sh.showLogo;
    if (typeof sh.showMeta === "boolean") sidePatch.showMeta = sh.showMeta;
    if (Object.keys(sidePatch).length > 0) out.sideHeader = sidePatch;
  }

  if (raw.colors && typeof raw.colors === "object") {
    const c = raw.colors as Record<string, unknown>;
    const colorPatch: Partial<PrintThemeColors> = {};
    const colorKeys: Array<keyof PrintThemeColors> = [
      "accent",
      "tableHeaderBg",
      "tableHeaderText",
      "tableZebraBg",
      "tableBorder",
      "headingColor",
      "bodyTextColor",
    ];
    for (const k of colorKeys) {
      if (typeof c[k] === "string" && HEX_COLOR_RE.test(c[k] as string)) {
        colorPatch[k] = sanitizeHexColor(c[k], SYSTEM_FALLBACK_PRINT_THEME.colors[k]);
      }
    }
    if (Object.keys(colorPatch).length > 0) out.colors = colorPatch;
  }

  if (raw.visibility && typeof raw.visibility === "object") {
    const v = raw.visibility as Record<string, unknown>;
    const visPatch: Partial<PrintThemeVisibility> = {};
    if (
      v.headerMode === "original" ||
      v.headerMode === "banner" ||
      v.headerMode === "compact" ||
      v.headerMode === "side-left" ||
      v.headerMode === "side-right" ||
      v.headerMode === "hidden"
    ) {
      visPatch.headerMode = v.headerMode;
    }
    const boolKeys: Array<Exclude<keyof PrintThemeVisibility, "headerMode" | "footerMode">> = [
      "hideHeader",
      "showDocTypeBadge",
      "showHeaderSubMeta",
      "showMetaBar",
      "showBodySummary",
      "showTables",
      "showVatBreakdown",
      "showQrCode",
      "showStamp",
      "showSignatures",
      "showContactBar",
    ];
    for (const k of boolKeys) {
      if (typeof v[k] === "boolean") visPatch[k] = v[k] as boolean;
    }
    if (v.footerMode === "anchored" || v.footerMode === "natural" || v.footerMode === "hidden") {
      visPatch.footerMode = v.footerMode;
    }
    if (Object.keys(visPatch).length > 0) out.visibility = visPatch;
  }

  if (raw.marginsMm && typeof raw.marginsMm === "object") {
    const m = raw.marginsMm as Record<string, unknown>;
    const marginPatch: Partial<PrintPaperMarginsMm> = {};
    if (m.top !== undefined) marginPatch.top = Math.round(clamp(m.top, 4, 28, 10));
    if (m.right !== undefined) marginPatch.right = Math.round(clamp(m.right, 4, 28, 12));
    if (m.bottom !== undefined) marginPatch.bottom = Math.round(clamp(m.bottom, 4, 28, 10));
    if (m.left !== undefined) marginPatch.left = Math.round(clamp(m.left, 4, 28, 12));
    if (Object.keys(marginPatch).length > 0) out.marginsMm = marginPatch;
  }

  return out;
}

export function mergePrintTheme(
  base: PrintThemeConfig,
  override?: PrintThemePartialOverride | null
): PrintThemeConfig {
  if (!override) return clonePrintTheme(base);
  const mergedFree: Partial<Record<PrintSectionSlot, PrintFreePlacementItem>> = {};
  for (const slot of NATIVE_SECTION_ORDER) {
    const candidate = override.freePlacements?.[slot] ?? base.freePlacements?.[slot];
    if (candidate) mergedFree[slot] = { ...candidate };
  }
  const effectiveManualMode: PrintManualLayoutMode =
    override.manualLayoutMode ??
    (override.manualLayoutEnabled === false
      ? "original"
      : override.manualLayoutEnabled === true
        ? (base.manualLayoutMode === "free" ? "free" : "flow")
        : base.manualLayoutMode ?? (base.manualLayoutEnabled ? "flow" : "original"));

  const next: PrintThemeConfig = {
    presetId: override.presetId ?? base.presetId,
    layoutMode: override.layoutMode ?? base.layoutMode,
    manualLayoutEnabled:
      effectiveManualMode === "free" || effectiveManualMode === "flow"
        ? true
        : (override.manualLayoutEnabled ?? base.manualLayoutEnabled ?? false),
    manualLayoutMode: effectiveManualMode,
    snapGridMm: override.snapGridMm ?? base.snapGridMm ?? 5,
    freePlacements: mergedFree,
    sideHeader: {
      ...base.sideHeader,
      ...(override.sideHeader || {}),
    },
    colors: {
      ...base.colors,
      ...(override.colors || {}),
    },
    visibility: {
      ...base.visibility,
      ...(override.visibility || {}),
    },
    sectionOrder: override.sectionOrder
      ? sanitizeSectionOrder(override.sectionOrder)
      : [...base.sectionOrder],
    sectionSpacingMm: {
      ...(base.sectionSpacingMm || {}),
      ...(override.sectionSpacingMm || {}),
    },
    sectionGroups: override.sectionGroups
      ? override.sectionGroups.map((g) => ({ ...g, slots: [...g.slots] }))
      : (base.sectionGroups || []).map((g) => ({ ...g, slots: [...g.slots] })),
    density: override.density ?? base.density,
    fontSizeScale: override.fontSizeScale ?? base.fontSizeScale,
    marginsMm: {
      ...base.marginsMm,
      ...(override.marginsMm || {}),
    },
    printColorAdjustExact:
      override.printColorAdjustExact ?? base.printColorAdjustExact,
  };
  // Keep hideHeader & headerMode="hidden" strictly synchronized.
  if (override.visibility?.hideHeader === true) {
    next.visibility.headerMode = "hidden";
    next.visibility.hideHeader = true;
    next.sideHeader.enabled = false;
  } else if (override.visibility?.headerMode === "hidden") {
    next.visibility.hideHeader = true;
    next.sideHeader.enabled = false;
  } else if (override.visibility?.hideHeader === false && next.visibility.headerMode === "hidden") {
    next.visibility.headerMode = "original";
    next.visibility.hideHeader = false;
  } else if (override.visibility?.headerMode) {
    next.visibility.hideHeader = false;
  }
  // Original mode strictly disables side header layout injection unless explicitly opted in.
  if (next.layoutMode === "original" && override.sideHeader?.enabled !== true) {
    next.sideHeader.enabled = false;
    if (next.visibility.headerMode === "side-left" || next.visibility.headerMode === "side-right") {
      next.visibility.headerMode = "original";
    }
  }
  return next;
}

/**
 * Restores native layout/slots/side-header while optionally preserving custom color tokens.
 */
export function restoreOriginalLayout(
  theme: PrintThemeConfig,
  preserveColors = true
): PrintThemeConfig {
  const next = clonePrintTheme(SYSTEM_FALLBACK_PRINT_THEME);
  if (preserveColors) {
    next.colors = { ...theme.colors };
    next.presetId = theme.presetId;
  }
  return next;
}

/**
 * Scoped Resolution Precedence:
 * per-print override -> template override -> docType default -> global default -> safe system fallback
 */
export function resolvePrintTheme(params: {
  config?: PrintThemeStoreConfig | null;
  templateId?: PrintTemplateId;
  docType?: PrintDocumentType;
  perPrintOverride?: PrintThemePartialOverride | null;
}): ResolvedPrintTheme {
  const { config, templateId, perPrintOverride } = params;
  const resolvedDocType =
    params.docType || (templateId ? TEMPLATE_TO_DOC_TYPE_MAP[templateId] : undefined);

  let current = clonePrintTheme(SYSTEM_FALLBACK_PRINT_THEME);
  let source: ResolvedPrintThemeSource = "fallback";
  const appliedLayers: ResolvedPrintThemeSource[] = ["fallback"];

  if (config?.global) {
    current = mergePrintTheme(current, config.global);
    source = "global";
    appliedLayers.push("global");
  }

  if (resolvedDocType && config?.docTypes?.[resolvedDocType]) {
    const dtOverride = config.docTypes[resolvedDocType];
    if (dtOverride && Object.keys(dtOverride).length > 0) {
      current = mergePrintTheme(current, dtOverride);
      source = "docType";
      appliedLayers.push("docType");
    }
  }

  if (templateId && config?.templates?.[templateId]) {
    const tplOverride = config.templates[templateId];
    if (tplOverride && Object.keys(tplOverride).length > 0) {
      current = mergePrintTheme(current, tplOverride);
      source = "template";
      appliedLayers.push("template");
    }
  }

  if (perPrintOverride && Object.keys(perPrintOverride).length > 0) {
    current = mergePrintTheme(current, perPrintOverride);
    source = "per-print";
    appliedLayers.push("per-print");
  }

  return { theme: current, source, appliedLayers };
}

export function sanitizePrintThemeStoreConfig(raw: unknown): PrintThemeStoreConfig {
  const base = createDefaultPrintThemeStoreConfig();
  if (!raw || typeof raw !== "object") return base;
  const obj = raw as Record<string, unknown>;

  base.global = mergePrintTheme(
    SYSTEM_FALLBACK_PRINT_THEME,
    sanitizePartialPrintTheme(obj.global)
  );

  if (obj.docTypes && typeof obj.docTypes === "object") {
    for (const dt of PRINT_DOCUMENT_TYPES) {
      const candidate = (obj.docTypes as Record<string, unknown>)[dt.id];
      const clean = sanitizePartialPrintTheme(candidate);
      if (Object.keys(clean).length > 0) {
        base.docTypes[dt.id] = clean;
      }
    }
  }

  if (obj.templates && typeof obj.templates === "object") {
    for (const tpl of PRINT_TEMPLATE_CATALOG) {
      const candidate = (obj.templates as Record<string, unknown>)[tpl.id];
      const clean = sanitizePartialPrintTheme(candidate);
      if (Object.keys(clean).length > 0) {
        base.templates[tpl.id] = clean;
      }
    }
  }

  base.updatedAt = typeof obj.updatedAt === "string" ? obj.updatedAt : null;
  base.updatedBy = typeof obj.updatedBy === "string" ? obj.updatedBy : null;
  return base;
}

// ============================================================
// WCAG / Print Contrast Analyzer
// ============================================================

function hexToRgb(hex: string): [number, number, number] {
  const clean = sanitizeHexColor(hex, "#000000").slice(1);
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function getContrastRatio(foregroundHex: string, backgroundHex: string): number {
  const l1 = relativeLuminance(foregroundHex);
  const l2 = relativeLuminance(backgroundHex);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return Math.round(((lighter + 0.05) / (darker + 0.05)) * 100) / 100;
}

export interface PrintContrastIssue {
  id: string;
  labelAr: string;
  ratio: number;
  minRatio: number;
  severity: "warning" | "error";
}

export function evaluatePrintContrast(colors: PrintThemeColors): {
  headerRatio: number;
  bodyRatio: number;
  headingRatio: number;
  zebraRatio: number;
  issues: PrintContrastIssue[];
  passed: boolean;
} {
  const headerRatio = getContrastRatio(colors.tableHeaderText, colors.tableHeaderBg);
  const bodyRatio = getContrastRatio(colors.bodyTextColor, "#FFFFFF");
  const headingRatio = getContrastRatio(colors.headingColor, "#FFFFFF");
  const zebraRatio = getContrastRatio(colors.bodyTextColor, colors.tableZebraBg);

  const issues: PrintContrastIssue[] = [];
  if (headerRatio < 4.5) {
    issues.push({
      id: "table-header",
      labelAr: "تباين نص رأس الجدول مع خلفيته منخفض وقد يضعف وضوح الطباعة",
      ratio: headerRatio,
      minRatio: 4.5,
      severity: headerRatio < 3 ? "error" : "warning",
    });
  }
  if (bodyRatio < 4.5) {
    issues.push({
      id: "body-text",
      labelAr: "تباين نص المحتوى مع الورقة البيضاء منخفض",
      ratio: bodyRatio,
      minRatio: 4.5,
      severity: bodyRatio < 3 ? "error" : "warning",
    });
  }
  if (headingRatio < 4.5) {
    issues.push({
      id: "heading-text",
      labelAr: "تباين لون العناوين مع الورقة البيضاء منخفض",
      ratio: headingRatio,
      minRatio: 4.5,
      severity: headingRatio < 3 ? "error" : "warning",
    });
  }
  if (zebraRatio < 4.5) {
    issues.push({
      id: "zebra-text",
      labelAr: "تباين النص مع صفوف الجدول المتناوبة منخفض",
      ratio: zebraRatio,
      minRatio: 4.5,
      severity: "warning",
    });
  }

  return {
    headerRatio,
    bodyRatio,
    headingRatio,
    zebraRatio,
    issues,
    passed: issues.length === 0,
  };
}

// ============================================================
// Diff Summary for Bulk Apply ("تعميم على الكل")
// ============================================================

export interface ThemeDiffItem {
  fieldAr: string;
  beforeAr: string;
  afterAr: string;
}

export function computeThemeDiffSummary(
  before: PrintThemeConfig,
  after: PrintThemeConfig
): ThemeDiffItem[] {
  const diffs: ThemeDiffItem[] = [];
  if (before.layoutMode !== after.layoutMode) {
    diffs.push({
      fieldAr: "نمط التخطيط",
      beforeAr: before.layoutMode === "original" ? "أصلي" : "مخصّص",
      afterAr: after.layoutMode === "original" ? "أصلي" : "مخصّص",
    });
  }
  if (before.presetId !== after.presetId) {
    diffs.push({
      fieldAr: "القالب اللوني",
      beforeAr: PRINT_THEME_PRESETS.find((p) => p.id === before.presetId)?.labelAr || before.presetId,
      afterAr: PRINT_THEME_PRESETS.find((p) => p.id === after.presetId)?.labelAr || after.presetId,
    });
  }
  if (before.sideHeader.enabled !== after.sideHeader.enabled) {
    diffs.push({
      fieldAr: "الترويسة الجانبية",
      beforeAr: before.sideHeader.enabled ? "مفعّلة" : "معطّلة",
      afterAr: after.sideHeader.enabled ? "مفعّلة (اختياري)" : "معطّلة",
    });
  }
  if (before.visibility.headerMode !== after.visibility.headerMode) {
    diffs.push({
      fieldAr: "موضع الترويسة",
      beforeAr: before.visibility.headerMode,
      afterAr: after.visibility.headerMode,
    });
  }
  if (before.visibility.footerMode !== after.visibility.footerMode) {
    diffs.push({
      fieldAr: "موضع التذييل",
      beforeAr: before.visibility.footerMode,
      afterAr: after.visibility.footerMode,
    });
  }
  if (before.density !== after.density) {
    diffs.push({
      fieldAr: "كثافة الجداول والتباعد",
      beforeAr: before.density,
      afterAr: after.density,
    });
  }
  if (before.colors.tableHeaderBg !== after.colors.tableHeaderBg) {
    diffs.push({
      fieldAr: "خلفية رأس الجدول",
      beforeAr: before.colors.tableHeaderBg,
      afterAr: after.colors.tableHeaderBg,
    });
  }
  if (before.colors.accent !== after.colors.accent) {
    diffs.push({
      fieldAr: "لون الإطار / التمييز",
      beforeAr: before.colors.accent,
      afterAr: after.colors.accent,
    });
  }
  const visPairs: Array<[Exclude<keyof PrintThemeVisibility, "headerMode" | "footerMode">, string]> = [
    ["hideHeader", "إخفاء الترويسة"],
    ["showDocTypeBadge", "شارة «خطاب / تقرير رسمي»"],
    ["showHeaderSubMeta", "سطر المرجع والتاريخ بالترويسة"],
    ["showMetaBar", "شريط البيانات المرجعية"],
    ["showBodySummary", "الملخص التنفيذي"],
    ["showTables", "الجداول"],
    ["showVatBreakdown", "تفصيل الضريبة"],
    ["showQrCode", "رمز QR"],
    ["showStamp", "الختم الرسمي"],
    ["showSignatures", "التوقيعات"],
    ["showContactBar", "شريط التواصل"],
  ];
  for (const [k, label] of visPairs) {
    if (before.visibility[k] !== after.visibility[k]) {
      diffs.push({
        fieldAr: label,
        beforeAr: before.visibility[k] ? "ظاهر" : "مخفي",
        afterAr: after.visibility[k] ? "ظاهر" : "مخفي",
      });
    }
  }
  return diffs;
}

export function isSideHeaderActive(theme: PrintThemeConfig): boolean {
  return (
    theme.sideHeader.enabled === true ||
    theme.visibility.headerMode === "side-left" ||
    theme.visibility.headerMode === "side-right"
  );
}

export function getEffectiveSideHeaderSide(theme: PrintThemeConfig): "left" | "right" {
  if (theme.visibility.headerMode === "side-left") return "left";
  if (theme.visibility.headerMode === "side-right") return "right";
  return theme.sideHeader.side;
}
