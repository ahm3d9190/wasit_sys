/**
 * Unified Multi-Page Client PDF Package Builder
 *
 * Combines 1..N distinct documents (e.g. Invoice/Quote + Financial Claim + Optional Reports/Letters)
 * into a SINGLE A4 print/PDF HTML document where:
 * - Each document starts on its own clean page (`page-break-before: always; break-before: page;`)
 * - Each page keeps its own scoped CSS/theme tokens and `NO_BREAKDOWN` VAT suppression intact
 * - Zero trailing blank spillover pages
 */

import { applyPrintThemeToHtml } from "./printThemeRuntime.ts";
import type {
  PrintDocumentType,
  PrintTemplateId,
  PrintThemeConfig,
} from "../shared/printTheme.ts";

export type UnifiedPdfPageKind = "primary" | "claim" | "letter" | "report";

export interface UnifiedPdfPageItem {
  id: string;
  kind: UnifiedPdfPageKind;
  title: string;
  html: string;
  enabled: boolean;
  templateId?: PrintTemplateId;
  docType?: PrintDocumentType;
  isNoBreakdown?: boolean;
  theme?: PrintThemeConfig | null;
}

function escapeHtml(value: string): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Safely prefixes simple CSS selectors inside a page stylesheet so styles from
 * Page 1 (e.g. Invoice NO_BREAKDOWN or Free Canvas offsets) never bleed into Page 2+.
 */
function scopeCssToContainer(css: string, scopeAttr: string): string {
  if (!css.trim()) return "";
  const prefix = `[data-unified-page="${scopeAttr}"]`;

  // Preserve @page and @media wrappers while scoping inner selectors
  return css
    .replace(/@page\s*\{[\s\S]*?\}/gi, "")
    .replace(/(^|[};])\s*([^{}@]+?)\s*\{/g, (full, lead: string, selectorList: string) => {
      const trimmed = selectorList.trim();
      if (!trimmed || trimmed.startsWith("@") || trimmed.startsWith("from") || trimmed.startsWith("to") || /^\d+%/.test(trimmed)) {
        return full;
      }
      const scoped = trimmed
        .split(",")
        .map((sel) => {
          const s = sel.trim();
          if (!s) return s;
          if (s === "html" || s === "body" || s === ":root") {
            return prefix;
          }
          if (s.startsWith(prefix)) return s;
          return `${prefix} ${s}`;
        })
        .join(", ");
      return `${lead} ${scoped} {`;
    });
}

function extractHeadStylesAndBody(rawHtml: string): {
  styles: string;
  body: string;
  bodyAttrs: string;
} {
  const styles: string[] = [];
  const styleRe = /<style[^>]*>([\s\S]*?)<\/style>/gi;
  let match: RegExpExecArray | null;
  while ((match = styleRe.exec(rawHtml)) !== null) {
    if (match[1]?.trim()) styles.push(match[1]);
  }
  const bodyMatch = rawHtml.match(/<body([^>]*)>([\s\S]*?)<\/body>/i);
  const bodyAttrs = bodyMatch ? (bodyMatch[1] || "").trim() : "";
  const body = bodyMatch ? bodyMatch[2] : rawHtml;
  return { styles: styles.join("\n"), body, bodyAttrs };
}

/**
 * Builds a single standalone HTML document ready for Chromium/browser PDF export
 * containing all enabled pages, each isolated cleanly on its own A4 page.
 */
export function buildUnifiedMultiPagePdfHtml(
  pages: UnifiedPdfPageItem[],
  options?: { documentTitle?: string }
): string {
  const activePages = pages.filter((p) => p.enabled && p.html?.trim());
  if (activePages.length === 0) return "";
  if (activePages.length === 1) {
    const only = activePages[0];
    return only.theme
      ? applyPrintThemeToHtml(only.html, only.theme, {
          templateId: only.templateId,
          docType: only.docType,
          isNoBreakdown: only.isNoBreakdown,
        })
      : only.html;
  }

  const scopedStyles: string[] = [];
  const pageSections: string[] = [];

  activePages.forEach((item, idx) => {
    const themedHtml = item.theme
      ? applyPrintThemeToHtml(item.html, item.theme, {
          templateId: item.templateId,
          docType: item.docType,
          isNoBreakdown: item.isNoBreakdown,
        })
      : item.html;

    const { styles, body, bodyAttrs } = extractHeadStylesAndBody(themedHtml);
    const scopeKey = `p-${idx}`;
    const scoped = scopeCssToContainer(styles, scopeKey);
    if (scoped) {
      scopedStyles.push(`/* Page ${idx + 1}: ${item.kind} */\n${scoped}`);
    }

    const noBreakdownAttr = item.isNoBreakdown ? ` data-no-breakdown="1"` : "";
    const breakClass = idx > 0 ? " unified-page-break" : "";
    const innerHtml = bodyAttrs ? `<div ${bodyAttrs}>${body}</div>` : body;
    pageSections.push(
      `<section class="unified-page${breakClass}" data-unified-page="${scopeKey}" data-page-kind="${escapeHtml(item.kind)}" data-page-index="${idx + 1}"${noBreakdownAttr}>
        ${innerHtml}
      </section>`
    );
  });

  const title = escapeHtml(options?.documentTitle || "حزمة المستندات الموحدة — PDF");

  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <title>${title}</title>
  <style>
    @page { size: A4; margin: 10mm 12mm; }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      font-family: 'Tajawal', 'Cairo', 'IBM Plex Sans Arabic', Tahoma, Arial, sans-serif;
      background: #FFFFFF;
      color: #17243A;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .unified-page {
      position: relative;
      width: 100%;
    }
    .unified-page .sheet,
    .unified-page .financial-claim-sheet {
      min-height: 266mm !important;
      box-shadow: none !important;
      margin: 0 !important;
      padding: 0 !important;
      border-radius: 0 !important;
    }
    @media screen {
      body {
        background: #E2E8F0;
        padding: 16px;
      }
      .unified-page {
        max-width: 210mm;
        margin: 0 auto 20px auto;
        background: #FFFFFF;
        padding: 10mm 12mm;
        border-radius: 6px;
        box-shadow: 0 6px 24px rgba(15, 23, 42, 0.14);
      }
      .unified-page:last-child {
        margin-bottom: 0;
      }
      .unified-page-break::before {
        content: "صفحة " attr(data-page-index);
        position: absolute;
        top: -10px;
        left: 12px;
        font-size: 10px;
        font-weight: 700;
        background: #0F766E;
        color: #FFFFFF;
        padding: 2px 8px;
        border-radius: 999px;
      }
    }
    @media print {
      body { background: #FFFFFF !important; padding: 0 !important; }
      .unified-page {
        margin: 0 !important;
        padding: 0 !important;
        max-width: none !important;
        box-shadow: none !important;
        border-radius: 0 !important;
      }
      .unified-page-break {
        page-break-before: always !important;
        break-before: page !important;
      }
      .unified-page-break::before {
        display: none !important;
      }
    }
    ${scopedStyles.join("\n\n")}
  </style>
</head>
<body>
  ${pageSections.join("\n")}
</body>
</html>`;
}

/**
 * Helper to build a clean optional attached Executive Note / Report HTML page
 * ready to append as Page 3+ inside any unified multi-page client PDF package.
 */
export function buildAttachedReportPageHtml(params: {
  title: string;
  bodyText: string;
  referenceCode?: string;
  officeNameAr?: string;
  accentColor?: string;
}): string {
  const accent = params.accentColor || "#B8922E";
  const officeName = params.officeNameAr || "مكتب وسيط التعاون للاستقدام";
  const today = new Date().toISOString().slice(0, 10);
  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(params.title)}</title>
  <style>
    @page { size: A4; margin: 10mm 12mm; }
    .mono { font-family: 'IBM Plex Mono', monospace; font-variant-numeric: tabular-nums; }
  </style>
</head>
<body>
  <div class="print-doc" dir="rtl" data-template-id="letterhead_report" data-doc-type="letter">
    <div class="sheet" style="min-height:266mm;display:flex;flex-direction:column;justify-content:space-between;background:#FFFFFF;">
      <div style="flex:1 0 auto;">
        <div class="header-bar" data-print-slot="header" style="display:flex;align-items:center;justify-content:space-between;border-bottom:3px solid ${escapeHtml(accent)};padding-bottom:10px;margin-bottom:14px;">
          <div>
            <div class="brand-title-ar" style="font-size:17px;font-weight:800;color:#17243A;">${escapeHtml(officeName)}</div>
            <div class="doc-type-title" data-doc-type-badge="true" style="font-size:12px;font-weight:700;color:#0F766E;margin-top:2px;">مرفق تقرير رسمي</div>
          </div>
          <div style="text-align:left;font-size:10.5px;color:#475569;">
            ${params.referenceCode ? `<div class="doc-code mono" dir="ltr" style="font-weight:700;color:#17243A;">${escapeHtml(params.referenceCode)}</div>` : ""}
            <div class="doc-sub mono" dir="ltr">${today}</div>
          </div>
        </div>
        <div data-print-slot="body">
          <h2 class="section-heading" style="font-size:15px;font-weight:800;color:#17243A;margin:0 0 12px 0;padding-right:10px;border-right:4px solid ${escapeHtml(accent)};">${escapeHtml(params.title)}</h2>
          <div style="font-size:12.5px;line-height:2;white-space:pre-wrap;color:#17243A;">${escapeHtml(params.bodyText)}</div>
        </div>
      </div>
      <div class="print-bottom-block" data-print-slot="footer" style="margin-top:auto;padding-top:12px;border-top:2px solid ${escapeHtml(accent)};font-size:10px;color:#64748B;display:flex;justify-content:space-between;">
        <span>${escapeHtml(officeName)} — مرفق ضمن الحزمة الموحدة</span>
        <span class="mono" dir="ltr">${today}</span>
      </div>
    </div>
  </div>
</body>
</html>`;
}
