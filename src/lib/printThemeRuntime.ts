import { apiRequest } from "./api.ts";
import {
  DEFAULT_FREE_PLACEMENTS,
  NATIVE_SECTION_ORDER,
  SYSTEM_FALLBACK_PRINT_THEME,
  clampFreePlacement,
  createDefaultPrintThemeStoreConfig,
  getEffectiveSideHeaderSide,
  isSideHeaderActive,
  resolvePrintTheme,
  sanitizeHexColor,
  sanitizePrintThemeStoreConfig,
  type PrintDocumentType,
  type PrintSectionSlot,
  type PrintTemplateId,
  type PrintThemeConfig,
  type PrintThemePartialOverride,
  type PrintThemeStoreConfig,
} from "../shared/printTheme.ts";

let cachedConfig: PrintThemeStoreConfig = createDefaultPrintThemeStoreConfig();
let fetchPromise: Promise<PrintThemeStoreConfig> | null = null;
const listeners = new Set<(cfg: PrintThemeStoreConfig) => void>();

export function getCachedPrintThemeConfig(): PrintThemeStoreConfig {
  return cachedConfig;
}

export function setCachedPrintThemeConfig(next: PrintThemeStoreConfig): void {
  cachedConfig = sanitizePrintThemeStoreConfig(next);
  for (const listener of listeners) {
    try {
      listener(cachedConfig);
    } catch {
      // isolate subscriber errors
    }
  }
}

export function subscribePrintThemeConfig(
  listener: (cfg: PrintThemeStoreConfig) => void
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export async function refreshPrintThemeConfigFromServer(): Promise<PrintThemeStoreConfig> {
  if (fetchPromise) return fetchPromise;
  fetchPromise = apiRequest<{ config: PrintThemeStoreConfig }>("/settings/print-themes")
    .then((res) => {
      if (res?.config) {
        setCachedPrintThemeConfig(res.config);
      }
      return cachedConfig;
    })
    .catch(() => cachedConfig)
    .finally(() => {
      fetchPromise = null;
    });
  return fetchPromise;
}

function escapeAttrAndText(value: string): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function getDensityVars(density: PrintThemeConfig["density"]): {
  padY: string;
  padX: string;
  tableFont: string;
  gap: string;
} {
  if (density === "compact") {
    return { padY: "4px", padX: "6px", tableFont: "10.2px", gap: "8px" };
  }
  if (density === "spacious") {
    return { padY: "9px", padX: "11px", tableFont: "12.2px", gap: "15px" };
  }
  return { padY: "6px", padX: "9px", tableFont: "11.5px", gap: "12px" };
}

export function buildPrintThemeCss(
  theme: PrintThemeConfig,
  options?: { isNoBreakdown?: boolean }
): string {
  const safeAccent = sanitizeHexColor(theme.colors.accent, SYSTEM_FALLBACK_PRINT_THEME.colors.accent);
  const safeThBg = sanitizeHexColor(
    theme.colors.tableHeaderBg,
    SYSTEM_FALLBACK_PRINT_THEME.colors.tableHeaderBg
  );
  const safeThText = sanitizeHexColor(
    theme.colors.tableHeaderText,
    SYSTEM_FALLBACK_PRINT_THEME.colors.tableHeaderText
  );
  const safeZebra = sanitizeHexColor(
    theme.colors.tableZebraBg,
    SYSTEM_FALLBACK_PRINT_THEME.colors.tableZebraBg
  );
  const safeBorder = sanitizeHexColor(
    theme.colors.tableBorder,
    SYSTEM_FALLBACK_PRINT_THEME.colors.tableBorder
  );
  const safeHeading = sanitizeHexColor(
    theme.colors.headingColor,
    SYSTEM_FALLBACK_PRINT_THEME.colors.headingColor
  );
  const safeBody = sanitizeHexColor(
    theme.colors.bodyTextColor,
    SYSTEM_FALLBACK_PRINT_THEME.colors.bodyTextColor
  );
  const density = getDensityVars(theme.density);
  const scale = Math.min(1.2, Math.max(0.85, Number(theme.fontSizeScale) || 1));
  const m = theme.marginsMm || SYSTEM_FALLBACK_PRINT_THEME.marginsMm;
  const sideActive = isSideHeaderActive(theme);
  const sideWidthMm = Math.min(70, Math.max(28, Number(theme.sideHeader.widthMm) || 46));
  const isNoBreakdown = Boolean(options?.isNoBreakdown);

  const isCustomOrder =
    (theme.layoutMode === "themed" || theme.manualLayoutEnabled) &&
    theme.sectionOrder.some((slot, idx) => slot !== NATIVE_SECTION_ORDER[idx]);

  const orderIndex = (slot: (typeof NATIVE_SECTION_ORDER)[number]) =>
    Math.max(0, theme.sectionOrder.indexOf(slot));

  const spacing = theme.sectionSpacingMm || {};
  const spacingCss = (slot: (typeof NATIVE_SECTION_ORDER)[number]) => {
    const val = spacing[slot];
    return typeof val === "number" && val > 0 ? `margin-bottom: ${Math.min(24, val)}mm !important;` : "";
  };

  const effectiveManualMode =
    theme.manualLayoutMode ?? (theme.manualLayoutEnabled ? "flow" : "original");
  const isFreeMode = effectiveManualMode === "free";

  const slotSelectorMap: Record<PrintSectionSlot, string> = {
    header: `.print-doc[data-manual-mode="free"] .header-bar, .print-doc[data-manual-mode="free"] [data-print-slot="header"]`,
    meta: `.print-doc[data-manual-mode="free"] .info-grid, .print-doc[data-manual-mode="free"] [data-print-slot="meta"]`,
    summary: `.print-doc[data-manual-mode="free"] .summary-cards, .print-doc[data-manual-mode="free"] .kpi-grid-4, .print-doc[data-manual-mode="free"] .dist-grid-3, .print-doc[data-manual-mode="free"] [data-print-slot="summary"]`,
    body: `.print-doc[data-manual-mode="free"] [data-print-slot="body"]`,
    tables: `.print-doc[data-manual-mode="free"] [data-print-slot="tables"]`,
    totals: `.print-doc[data-manual-mode="free"] [data-print-slot="totals"]`,
    footer: `.print-doc[data-manual-mode="free"] .print-bottom-block, .print-doc[data-manual-mode="free"] [data-print-slot="footer"]`,
  };

  const freePlacementCss = isFreeMode
    ? (() => {
        const footerRaw = theme.freePlacements?.footer ?? DEFAULT_FREE_PLACEMENTS.footer;
        const clampedFooter = clampFreePlacement(footerRaw, "footer", m);
        const rules: string[] = [
          `.print-doc[data-manual-mode="free"] .sheet { position: relative !important; min-height: 266mm !important; display: block !important; box-sizing: border-box !important; }`,
          `.print-doc[data-manual-mode="free"] .sheet > :first-child { position: static !important; display: block !important; }`,
        ];
        for (const slot of NATIVE_SECTION_ORDER) {
          const rawPos = theme.freePlacements?.[slot] ?? DEFAULT_FREE_PLACEMENTS[slot];
          const pos =
            slot === "footer"
              ? clampedFooter
              : clampFreePlacement(rawPos, slot, m, {
                  footerY: clampedFooter.yMm,
                  guardFooterOverlap: false,
                });
          rules.push(
            `${slotSelectorMap[slot]} {
              position: absolute !important;
              left: ${pos.xMm}mm !important;
              right: auto !important;
              top: ${pos.yMm}mm !important;
              bottom: auto !important;
              width: ${pos.widthMm}mm !important;
              max-width: ${pos.widthMm}mm !important;
              margin: 0 !important;
              z-index: ${pos.zIndex ?? (slot === "footer" ? 3 : 2)} !important;
              box-sizing: border-box !important;
            }`
          );
        }
        return rules.join("\n");
      })()
    : "";

  const colorAdjustCss = theme.printColorAdjustExact
    ? `-webkit-print-color-adjust: exact !important; print-color-adjust: exact !important;`
    : `-webkit-print-color-adjust: economy; print-color-adjust: economy;`;

  return `
/* === WASIT PRINT THEME RUNTIME (layoutMode: ${theme.layoutMode}, sideHeader: ${sideActive ? "OPT-IN" : "OFF"}) === */
@page {
  size: A4;
  margin: ${m.top}mm ${m.right}mm ${m.bottom}mm ${m.left}mm;
  @top-left { content: none; }
  @top-center { content: none; }
  @top-right { content: none; }
  @bottom-left { content: none; }
  @bottom-center { content: none; }
  @bottom-right { content: none; }
}

.print-doc {
  --pt-accent: ${safeAccent};
  --pt-th-bg: ${safeThBg};
  --pt-th-fg: ${safeThText};
  --pt-zebra: ${safeZebra};
  --pt-border: ${safeBorder};
  --pt-heading: ${safeHeading};
  --pt-body: ${safeBody};
  color: var(--pt-body) !important;
  font-size: ${Math.round(12 * scale * 10) / 10}px !important;
  ${colorAdjustCss}
}

/* Strip any interactive editor chrome in print / PDF output */
.print-doc input::-webkit-calendar-picker-indicator,
.print-doc input::-webkit-clear-button,
.print-doc input::-webkit-inner-spin-button,
.print-doc input::-webkit-outer-spin-button,
.print-doc .no-print,
.print-doc button,
.print-doc [data-editor-chrome="true"] {
  display: none !important;
}
.print-doc textarea {
  resize: none !important;
  border: none !important;
  outline: none !important;
  background: transparent !important;
}
.print-doc input[type="text"],
.print-doc input[type="date"] {
  border-style: solid !important;
  border-color: transparent !important;
  background: transparent !important;
  appearance: none !important;
  -webkit-appearance: none !important;
}
.print-doc .border-dashed,
.print-doc [class*="border-dashed"] {
  border-style: solid !important;
}

/* Theme colors (preserve native layout structure when layoutMode === "original") */
.print-doc .header-bar {
  border-bottom-color: var(--pt-accent) !important;
}
.print-doc .brand-title-ar,
.print-doc .doc-type-title,
.print-doc .section-heading,
.print-doc h1,
.print-doc h2,
.print-doc h3 {
  color: var(--pt-heading) !important;
}
.print-doc .footer-bar {
  border-top-color: var(--pt-accent) !important;
}
.print-doc thead th {
  background: var(--pt-th-bg) !important;
  color: var(--pt-th-fg) !important;
  border-color: var(--pt-th-bg) !important;
  padding: ${density.padY} ${density.padX} !important;
  ${colorAdjustCss}
}
.print-doc tbody td {
  border-color: var(--pt-border) !important;
  padding: ${density.padY} ${density.padX} !important;
  color: var(--pt-body) !important;
}
.print-doc tbody tr:nth-child(even) td {
  background: var(--pt-zebra) !important;
  ${colorAdjustCss}
}
.print-doc table {
  font-size: ${Math.round(parseFloat(density.tableFont) * scale * 10) / 10}px !important;
  margin-bottom: ${density.gap} !important;
}
.print-doc .info-grid {
  border-color: var(--pt-border) !important;
  margin-bottom: ${density.gap} !important;
}

/* Header Modes (NO sidebar unless explicitly opted in) */
${
  theme.visibility.hideHeader || theme.visibility.headerMode === "hidden"
    ? `.print-doc .header-bar, .print-doc [data-print-slot="header"] { display: none !important; }`
    : ""
}
${
  !theme.visibility.showDocTypeBadge
    ? `.print-doc .doc-type-title, .print-doc [data-doc-type-badge="true"] { display: none !important; }`
    : ""
}
${
  !theme.visibility.showHeaderSubMeta
    ? `.print-doc .doc-code, .print-doc .doc-sub, .print-doc [data-header-submeta="true"] { display: none !important; }`
    : ""
}
${
  theme.visibility.headerMode === "compact"
    ? `.print-doc .header-bar { padding-bottom: 6px !important; margin-bottom: 8px !important; }
       .print-doc .brand-logo { height: 36px !important; }
       .print-doc .brand-title-ar { font-size: 14px !important; }
       .print-doc .doc-type-title { font-size: 13.5px !important; }`
    : ""
}
${
  theme.visibility.headerMode === "banner"
    ? `.print-doc .header-bar {
         background: var(--pt-th-bg) !important;
         color: var(--pt-th-fg) !important;
         padding: 12px 14px !important;
         border-radius: 8px !important;
         border-bottom: 4px solid var(--pt-accent) !important;
         ${colorAdjustCss}
       }
       .print-doc .header-bar .brand-title-ar,
       .print-doc .header-bar .brand-title-en,
       .print-doc .header-bar .doc-type-title,
       .print-doc .header-bar .doc-code,
       .print-doc .header-bar .doc-sub,
       .print-doc .header-bar div,
       .print-doc .header-bar span {
         color: var(--pt-th-fg) !important;
       }
       .print-doc .header-bar .brand-logo {
         background: #ffffff;
         border-radius: 6px;
         padding: 3px;
       }`
    : ""
}

/* Granular Element Visibility */
${!theme.visibility.showMetaBar ? `.print-doc .info-grid, .print-doc [data-print-slot="meta"] { display: none !important; }` : ""}
${!theme.visibility.showBodySummary ? `.print-doc .summary-cards, .print-doc .kpi-grid-4, .print-doc .dist-grid-3, .print-doc [data-print-slot="summary"] { display: none !important; }` : ""}
${!theme.visibility.showTables ? `.print-doc table, .print-doc [data-print-slot="tables"] { display: none !important; }` : ""}
${
  isNoBreakdown || !theme.visibility.showVatBreakdown
    ? `.print-doc [data-vat-breakdown="true"], .print-doc .vat-breakdown-row { display: none !important; }`
    : ""
}
${!theme.visibility.showQrCode ? `.print-doc .qr-verify-card, .print-doc [data-print-qr="true"] { display: none !important; }` : ""}
${!theme.visibility.showStamp ? `.print-doc .wasit-stamp-block, .print-doc [data-print-stamp="true"] { display: none !important; }` : ""}
${!theme.visibility.showSignatures ? `.print-doc .sig-box, .print-doc [data-print-signatures="true"] { display: none !important; }` : ""}
${!theme.visibility.showContactBar ? `.print-doc .footer-bar, .print-doc [data-print-contact="true"] { display: none !important; }` : ""}

/* Footer Positioning */
${
  theme.visibility.footerMode === "hidden"
    ? `.print-doc .print-bottom-block { display: none !important; }`
    : theme.visibility.footerMode === "natural"
      ? `.print-doc .print-bottom-block { margin-top: 18px !important; break-inside: avoid; page-break-inside: avoid; }`
      : `.print-doc .print-bottom-block { margin-top: auto; padding-top: 10px; flex-shrink: 0; break-inside: avoid; page-break-inside: avoid; }`
}

/* Optional Section Reordering & Manual Spacing (active when layoutMode === "themed" or manualLayoutEnabled) */
${
  isCustomOrder
    ? `.print-doc .sheet > :first-child { display: flex; flex-direction: column; }
       .print-doc .header-bar { order: ${orderIndex("header")}; }
       .print-doc .info-grid, .print-doc [data-print-slot="meta"] { order: ${orderIndex("meta")}; }
       .print-doc .summary-cards, .print-doc .kpi-grid-4, .print-doc .dist-grid-3, .print-doc [data-print-slot="summary"] { order: ${orderIndex("summary")}; }
       .print-doc [data-print-slot="body"] { order: ${orderIndex("body")}; }
       .print-doc table, .print-doc [data-print-slot="tables"] { order: ${orderIndex("tables")}; }
       .print-doc [data-print-slot="totals"] { order: ${orderIndex("totals")}; }`
    : ""
}
${
  theme.manualLayoutEnabled
    ? `
       .print-doc .header-bar { ${spacingCss("header")} }
       .print-doc .info-grid, .print-doc [data-print-slot="meta"] { ${spacingCss("meta")} }
       .print-doc .summary-cards, .print-doc .kpi-grid-4, .print-doc .dist-grid-3, .print-doc [data-print-slot="summary"] { ${spacingCss("summary")} }
       .print-doc [data-print-slot="body"] { ${spacingCss("body")} }
       .print-doc table, .print-doc [data-print-slot="tables"] { ${spacingCss("tables")} }
       .print-doc [data-print-slot="totals"] { ${spacingCss("totals")} }
       .print-doc .print-bottom-block { ${spacingCss("footer")} }
       .print-doc .doc-meta-box { border-color: var(--pt-accent) !important; }
       .print-doc .section-heading { border-color: var(--pt-accent) !important; color: var(--pt-heading) !important; }`
    : ""
}

/* Free Pointer/Touch Placement Mode (millimeter-exact coordinates matching A4 drag canvas) */
${freePlacementCss}

/* Strictly Opt-In Side Header (NEVER active unless explicitly enabled) */
${
  sideActive
    ? `.print-doc .wasit-side-layout {
         display: flex;
         flex-direction: row;
         gap: 5mm;
         align-items: stretch;
         flex: 1 1 auto;
       }
       .print-doc .wasit-optin-side-header {
         width: ${sideWidthMm}mm;
         min-width: ${sideWidthMm}mm;
         max-width: ${sideWidthMm}mm;
         flex: 0 0 ${sideWidthMm}mm;
         background: var(--pt-zebra);
         border: 1px solid var(--pt-border);
         border-top: 4px solid var(--pt-accent);
         border-radius: 8px;
         padding: 8px 9px;
         display: flex;
         flex-direction: column;
         gap: 8px;
         font-size: 10px;
         color: var(--pt-body);
         break-inside: avoid;
         page-break-inside: avoid;
         ${colorAdjustCss}
       }
       .print-doc .wasit-optin-side-header img {
         max-height: 44px;
         width: auto;
         object-fit: contain;
       }
       .print-doc .wasit-side-main {
         flex: 1 1 auto;
         min-width: 0;
         display: flex;
         flex-direction: column;
       }
       .print-doc .wasit-side-layout .header-bar .brand-group {
         display: none !important;
       }`
    : ""
}
`.trim();
}

/**
 * Applies a resolved PrintThemeConfig cleanly to any HTML document generated by printDocument.ts.
 * Idempotent: removes any previous injected theme style/side-header before applying.
 */
export function applyPrintThemeToHtml(
  html: string,
  theme: PrintThemeConfig,
  options?: {
    templateId?: PrintTemplateId;
    docType?: PrintDocumentType;
    isNoBreakdown?: boolean;
  }
): string {
  if (!html || typeof html !== "string") return html;
  const sideActive = isSideHeaderActive(theme);
  const sideSide = getEffectiveSideHeaderSide(theme);
  const isNoBreakdown =
    options?.isNoBreakdown ??
    (/data-no-breakdown\s*=\s*["']1["']/i.test(html) ||
      /بدون تفصيل ضريبة|NO_BREAKDOWN/.test(html));

  const css = buildPrintThemeCss(theme, { isNoBreakdown });

  if (typeof DOMParser === "undefined") {
    const effectiveManualMode =
      theme.manualLayoutMode ?? (theme.manualLayoutEnabled ? "flow" : "original");
    // Node/SSR safe fallback: strip old injected style, tag data-manual-mode, and append fresh style
    let stripped = html.replace(
      /<style[^>]*data-wasit-print-theme=["']true["'][^>]*>[\s\S]*?<\/style>/gi,
      ""
    );
    stripped = stripped.replace(
      /(<(?:div|body)[^>]*class=["'][^"']*print-doc[^"']*["'][^>]*?)(\s*>)/i,
      (_m, openTag: string, close: string) => {
        const cleaned = openTag.replace(/\sdata-manual-mode=["'][^"']*["']/gi, "");
        return `${cleaned} data-manual-mode="${effectiveManualMode}"${close}`;
      }
    );
    const styleTag = `<style data-wasit-print-theme="true">${css}</style>`;
    if (stripped.includes("</head>")) {
      return stripped.replace("</head>", `${styleTag}\n</head>`);
    }
    return `${styleTag}\n${stripped}`;
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(html, "text/html");

  // Remove any previously injected theme artifacts (idempotency)
  doc.querySelectorAll('style[data-wasit-print-theme="true"]').forEach((el) => el.remove());

  // Unwrap any previous opt-in side layout so switching side-header OFF restores exact original DOM!
  doc.querySelectorAll(".wasit-side-layout").forEach((wrapper) => {
    const main = wrapper.querySelector(".wasit-side-main");
    const parent = wrapper.parentNode;
    if (parent && main) {
      while (main.firstChild) {
        parent.insertBefore(main.firstChild, wrapper);
      }
      parent.removeChild(wrapper);
    }
  });
  doc.querySelectorAll(".wasit-optin-side-header").forEach((el) => el.remove());

  const printDocEl = doc.querySelector(".print-doc");
  const effectiveManualMode =
    theme.manualLayoutMode ?? (theme.manualLayoutEnabled ? "flow" : "original");
  if (printDocEl) {
    printDocEl.setAttribute("data-print-layout-mode", theme.layoutMode);
    printDocEl.setAttribute(
      "data-manual-layout",
      effectiveManualMode === "free" || effectiveManualMode === "flow" || theme.manualLayoutEnabled
        ? "1"
        : "0"
    );
    printDocEl.setAttribute("data-manual-mode", effectiveManualMode);
    printDocEl.setAttribute("data-print-density", theme.density);
    printDocEl.setAttribute(
      "data-header-mode",
      theme.visibility.hideHeader ? "hidden" : theme.visibility.headerMode
    );
    printDocEl.setAttribute("data-footer-mode", theme.visibility.footerMode);
    printDocEl.setAttribute("data-side-header", sideActive ? sideSide : "none");
    if (options?.templateId) {
      printDocEl.setAttribute("data-template-id", options.templateId);
    }
    if (options?.docType) {
      printDocEl.setAttribute("data-doc-type", options.docType);
    }
    if (isNoBreakdown) {
      printDocEl.setAttribute("data-no-breakdown", "1");
    }
  }

  // Ensure semantic scroll targets exist across ALL 14+ templates for smooth scroll-to-change in previews
  doc.querySelectorAll(".header-bar").forEach((el) => el.setAttribute("data-scroll-target", "header"));
  doc.querySelectorAll(".doc-type-title").forEach((el) => {
    el.setAttribute("data-doc-type-badge", "true");
    el.setAttribute("data-scroll-target", "docTypeBadge");
  });
  doc.querySelectorAll(".doc-code, .doc-sub").forEach((el) => {
    el.setAttribute("data-header-submeta", "true");
  });
  doc.querySelectorAll(".info-grid").forEach((el) => el.setAttribute("data-scroll-target", "meta"));
  doc.querySelectorAll(".summary-cards, .kpi-grid-4, .dist-grid-3").forEach((el) =>
    el.setAttribute("data-scroll-target", "summary")
  );
  doc.querySelectorAll("table").forEach((el) => {
    if (!el.getAttribute("data-scroll-target")) el.setAttribute("data-scroll-target", "tables");
  });
  doc.querySelectorAll("[data-vat-breakdown='true']").forEach((el) =>
    el.setAttribute("data-scroll-target", "vat")
  );
  doc.querySelectorAll(".qr-verify-card, [data-print-qr='true']").forEach((el) =>
    el.setAttribute("data-scroll-target", "qr")
  );
  doc.querySelectorAll(".wasit-stamp-block, [data-print-stamp='true']").forEach((el) =>
    el.setAttribute("data-scroll-target", "stamp")
  );
  doc.querySelectorAll(".sig-box, [data-print-signatures='true']").forEach((el) =>
    el.setAttribute("data-scroll-target", "signatures")
  );
  doc.querySelectorAll(".footer-bar, [data-print-contact='true']").forEach((el) =>
    el.setAttribute("data-scroll-target", "footer")
  );

  // Strip interactive editor chrome attributes cleanly
  doc.querySelectorAll("[data-editor-chrome='true'], .no-print").forEach((el) => el.remove());

  // Explicitly build opt-in side header ONLY when user enabled it
  if (sideActive) {
    const sheet = doc.querySelector(".print-doc .sheet");
    if (sheet) {
      const contentWrapper = sheet.firstElementChild;
      if (contentWrapper) {
        const docDir = (printDocEl?.getAttribute("dir") || "rtl").toLowerCase();
        const logoImg = sheet.querySelector(".brand-logo") as HTMLImageElement | null;
        const brandAr = sheet.querySelector(".brand-title-ar")?.textContent?.trim() || "";
        const brandEn = sheet.querySelector(".brand-title-en")?.textContent?.trim() || "";
        const docCode = sheet.querySelector(".doc-code")?.textContent?.trim() || "";
        const docSub = sheet.querySelector(".doc-sub")?.textContent?.trim() || "";

        const layout = doc.createElement("div");
        layout.className = "wasit-side-layout";

        const aside = doc.createElement("aside");
        aside.className = "wasit-optin-side-header";
        aside.setAttribute("data-side-header-optin", "true");

        const parts: string[] = [];
        if (theme.sideHeader.showLogo && logoImg?.getAttribute("src")) {
          parts.push(
            `<div style="text-align:center;"><img src="${escapeAttrAndText(logoImg.getAttribute("src") || "")}" alt="${escapeAttrAndText(brandAr || "Logo")}" /></div>`
          );
        }
        if (brandAr) {
          parts.push(`<div style="font-weight:800;font-size:11.5px;color:var(--pt-heading);line-height:1.3;">${escapeAttrAndText(brandAr)}</div>`);
        }
        if (brandEn) {
          parts.push(`<div dir="ltr" style="font-size:8.5px;color:#475569;font-weight:600;">${escapeAttrAndText(brandEn)}</div>`);
        }
        if (theme.sideHeader.showMeta && (docCode || docSub)) {
          parts.push(`<div style="border-top:1px solid var(--pt-border);padding-top:6px;font-size:9.5px;color:#475569;">
            ${docCode ? `<div class="mono" dir="ltr" style="font-weight:700;color:var(--pt-heading);margin-bottom:2px;">${escapeAttrAndText(docCode)}</div>` : ""}
            ${docSub ? `<div>${escapeAttrAndText(docSub)}</div>` : ""}
          </div>`);
        }
        if (theme.sideHeader.content.trim()) {
          parts.push(
            `<div style="border-top:1px solid var(--pt-border);padding-top:6px;white-space:pre-wrap;line-height:1.55;">${escapeAttrAndText(theme.sideHeader.content.trim())}</div>`
          );
        }
        aside.innerHTML = parts.join("");

        const mainCol = doc.createElement("div");
        mainCol.className = "wasit-side-main";
        sheet.insertBefore(layout, contentWrapper);
        mainCol.appendChild(contentWrapper);

        // In RTL, first flex child renders on the RIGHT; in LTR, first flex child renders on the LEFT.
        const placeFirst =
          (docDir === "rtl" && sideSide === "right") ||
          (docDir !== "rtl" && sideSide === "left");
        if (placeFirst) {
          layout.appendChild(aside);
          layout.appendChild(mainCol);
        } else {
          layout.appendChild(mainCol);
          layout.appendChild(aside);
        }
      }
    }
  }

  const styleEl = doc.createElement("style");
  styleEl.setAttribute("data-wasit-print-theme", "true");
  styleEl.textContent = css;
  doc.head.appendChild(styleEl);

  return `<!DOCTYPE html>\n${doc.documentElement.outerHTML}`;
}

export function resolveRuntimePrintTheme(params: {
  templateId?: PrintTemplateId;
  docType?: PrintDocumentType;
  perPrintOverride?: PrintThemePartialOverride | null;
}) {
  return resolvePrintTheme({
    config: cachedConfig,
    templateId: params.templateId,
    docType: params.docType,
    perPrintOverride: params.perPrintOverride,
  });
}
