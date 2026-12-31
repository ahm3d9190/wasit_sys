import type { Lang } from "../i18n.tsx";
import { localizeRole, localizeStatus } from "../i18n.tsx";
import {
  DEFAULT_QR_CODE_SETTINGS,
  type CustomReportBlock,
  type FinanceLineItem,
  type InvoiceRecord,
  type OfficeProfile,
  type PaymentRecord,
  type QrCodeSettings,
  type QuoteRecord,
  type TaxMode,
  type VoucherRecord,
} from "../shared/types.ts";
import { calculateAccountingTotals, normalizeTaxMode } from "../shared/taxCalculator.ts";
import { buildZatcaTlvBase64, renderQrSvg } from "./qrCode.ts";
import { buildDefaultOfficeStampDataUrl, type StampPrintMode } from "./defaultOfficeStamp.ts";
import { toLatinDigits } from "../shared/latinDigits.ts";
import { safeDynamicImport } from "./lazyWithRetry.ts";
import { applyPrintThemeToHtml, resolveRuntimePrintTheme } from "./printThemeRuntime.ts";
import type { PrintDocumentType, PrintTemplateId } from "../shared/printTheme.ts";

export function escapeHtml(value: unknown): string {
  const str = String(value ?? "");
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function getBaseUrl(): string {
  if (typeof window !== "undefined" && window.location?.origin) {
    return window.location.origin;
  }
  return "";
}

let cachedLogoDataUri: string | null = null;
let cachedFontEmbedCss: string | null = null;

const GOOGLE_FONTS_URL =
  "https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;600;700&family=Plus+Jakarta+Sans:wght@400;600;700;800&family=Tajawal:wght@400;500;700;800&display=swap";

function blobToDataUri(blob: Blob): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Failed to read blob"));
    reader.readAsDataURL(blob);
  });
}

async function getLogoDataUri(): Promise<string | null> {
  if (cachedLogoDataUri) return cachedLogoDataUri;
  try {
    const res = await fetch("/brand/wasit/wasit-logo-light.png");
    if (!res.ok) return null;
    const blob = await res.blob();
    const dataUri = await blobToDataUri(blob);
    if (dataUri.startsWith("data:image/")) {
      cachedLogoDataUri = dataUri;
      return dataUri;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Fetches Google Fonts CSS via CORS-safe fetch() and inlines woff2 font files as data URIs,
 * avoiding `CSSStyleSheet.cssRules` SecurityError inside html-to-image.
 */
async function getEmbeddedFontCss(): Promise<string> {
  if (cachedFontEmbedCss !== null) return cachedFontEmbedCss;
  try {
    const res = await fetch(GOOGLE_FONTS_URL, { mode: "cors" });
    if (!res.ok) {
      cachedFontEmbedCss = "";
      return "";
    }
    let css = await res.text();
    const urlMatches = Array.from(css.matchAll(/url\((https:\/\/[^)]+)\)/g));
    const uniqueUrls = Array.from(new Set(urlMatches.map((m) => m[1])));
    const replacements = await Promise.all(
      uniqueUrls.map(async (url) => {
        try {
          const fontRes = await fetch(url, { mode: "cors" });
          if (!fontRes.ok) return [url, null] as const;
          const fontBlob = await fontRes.blob();
          const dataUri = await blobToDataUri(fontBlob);
          return [url, dataUri] as const;
        } catch {
          return [url, null] as const;
        }
      })
    );
    for (const [url, dataUri] of replacements) {
      if (dataUri) {
        css = css.split(url).join(dataUri);
      }
    }
    cachedFontEmbedCss = css;
    return css;
  } catch {
    cachedFontEmbedCss = "";
    return "";
  }
}

function fmtSar(amount: number, lang: Lang): string {
  const formatted = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(amount || 0);
  return lang === "ar" ? `${formatted} ر.س` : `SAR ${formatted}`;
}

function fmtDate(iso: string | null | undefined, lang: Lang): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(lang === "ar" ? "ar-SA-u-nu-latn" : "en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function fmtDateTime(iso: string | null | undefined, lang: Lang): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(lang === "ar" ? "ar-SA-u-nu-latn" : "en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function wrapA4Document(params: {
  title: string;
  lang: Lang;
  bodyHtml: string;
  templateId?: PrintTemplateId;
  docType?: PrintDocumentType;
  isNoBreakdown?: boolean;
}): string {
  const dir = params.lang === "ar" ? "rtl" : "ltr";
  const dataAttrs = [
    params.templateId ? `data-template-id="${escapeHtml(params.templateId)}"` : "",
    params.docType ? `data-doc-type="${escapeHtml(params.docType)}"` : "",
    params.isNoBreakdown ? `data-no-breakdown="1"` : "",
  ]
    .filter(Boolean)
    .join(" ");
  return `<!DOCTYPE html>
<html lang="${params.lang}" dir="${dir}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(params.title)}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="${GOOGLE_FONTS_URL}" rel="stylesheet" crossorigin="anonymous">
  <style>
    @page {
      size: A4;
      margin: 10mm 12mm;
      @top-left { content: none; }
      @top-center { content: none; }
      @top-right { content: none; }
      @bottom-left { content: none; }
      @bottom-center { content: none; }
      @bottom-right { content: none; }
    }
    html, body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      overflow: visible;
    }
    .print-doc, .print-doc * {
      box-sizing: border-box;
      font-synthesis: none;
      text-rendering: geometricPrecision;
      -webkit-font-smoothing: antialiased;
    }
    .print-doc {
      background: #ffffff;
      color: #17243A;
      font-family: ${params.lang === "ar" ? "'Tajawal', 'Plus Jakarta Sans', Tahoma, Arial, sans-serif" : "'Plus Jakarta Sans', 'Tajawal', Arial, sans-serif"};
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
      font-size: 12px;
      line-height: 1.5;
      overflow: visible;
      ${params.lang === "ar" ? "letter-spacing: 0 !important;" : ""}
    }
    .print-doc[dir="rtl"] * {
      letter-spacing: 0 !important;
    }
    .print-doc .sheet {
      width: 100%;
      max-width: 186mm;
      min-height: 274mm;
      margin: 0 auto;
      padding: 8mm 10mm;
      display: flex;
      flex-direction: column;
      background: #ffffff;
      overflow: visible;
    }
    .print-doc .sheet > :first-child {
      flex: 0 0 auto;
      min-width: 0;
    }
    .print-doc .sheet.compact-a4 {
      padding: 6mm 9mm;
    }
    .print-doc .sheet.compact-a4 .header-bar {
      padding-bottom: 8px;
      margin-bottom: 9px;
    }
    .print-doc .sheet.compact-a4 .brand-logo {
      height: 46px;
    }
    .print-doc .sheet.compact-a4 .info-grid {
      padding: 7px 11px;
      margin-bottom: 9px;
      gap: 5px 12px;
    }
    .print-doc .sheet.compact-a4 .kpi-grid-4 {
      gap: 7px;
      margin-bottom: 9px;
    }
    .print-doc .sheet.compact-a4 .kpi-box {
      padding: 6px 9px;
    }
    .print-doc .sheet.compact-a4 .kpi-val {
      font-size: 14.5px;
      margin-top: 2px;
    }
    .print-doc .sheet.compact-a4 .dist-grid-3 {
      gap: 7px;
      margin-bottom: 9px;
    }
    .print-doc .sheet.compact-a4 .dist-card {
      padding: 6px 9px;
    }
    .print-doc .sheet.compact-a4 .dist-row {
      padding: 2px 0;
      font-size: 10.5px;
    }
    .print-doc .sheet.compact-a4 .section-heading {
      margin: 8px 0 5px;
      font-size: 12px;
    }
    .print-doc .sheet.compact-a4 table {
      margin-bottom: 9px;
      font-size: 10.5px;
    }
    .print-doc .sheet.compact-a4 thead th,
    .print-doc .sheet.compact-a4 tbody td {
      padding: 4px 7px;
    }
    .print-doc .sheet.compact-a4 .signatures-qr-row {
      margin-top: 10px;
      margin-bottom: 6px;
    }
    .print-doc .sheet.compact-a4 .footer-bar {
      padding-top: 6px;
      font-size: 9.5px;
    }
    .print-doc .report-title-bar {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 14px;
      padding-bottom: 10px;
      border-bottom: 2px solid #CBD5E1;
      margin-bottom: 14px;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .print-doc .header-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 14px;
      padding-bottom: 10px;
      border-bottom: 3px solid #B8922E;
      margin-bottom: 12px;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .print-doc .brand-group {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .print-doc .brand-logo {
      height: 54px;
      width: auto;
      object-fit: contain;
    }
    .print-doc .brand-title-ar {
      font-size: 17px;
      font-weight: 800;
      color: #17243A;
      line-height: 1.25;
    }
    .print-doc .brand-title-en {
      font-size: 10.5px;
      font-weight: 700;
      color: #475569;
      letter-spacing: 0.4px;
      margin-top: 2px;
    }
    .print-doc .doc-meta-box {
      text-align: ${params.lang === "ar" ? "left" : "right"};
    }
    .print-doc .doc-type-title {
      font-size: 16px;
      font-weight: 800;
      color: #17243A;
    }
    .print-doc .doc-code {
      font-family: 'IBM Plex Mono', monospace;
      font-size: 12.5px;
      font-weight: 700;
      color: #0F766E;
      margin-top: 2px;
    }
    .print-doc .doc-sub {
      font-size: 10.5px;
      color: #64748B;
      margin-top: 2px;
    }
    .print-doc .info-grid {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 8px 14px;
      background: #F8FAFC;
      border: 1px solid #E2E8F0;
      border-radius: 8px;
      padding: 10px 12px;
      margin-bottom: 12px;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .print-doc .info-item-label {
      font-size: 10.5px;
      color: #64748B;
      font-weight: 500;
    }
    .print-doc .info-item-value {
      font-size: 12.5px;
      color: #17243A;
      font-weight: 700;
      margin-top: 2px;
    }
    .print-doc .mono {
      font-family: 'IBM Plex Mono', monospace !important;
      font-variant-numeric: tabular-nums;
    }
    .print-doc .summary-cards {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 8px;
      margin-bottom: 12px;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .print-doc .summary-card {
      border: 1px solid #CBD5E1;
      border-radius: 8px;
      padding: 9px 11px;
      background: #FFFFFF;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .print-doc .summary-card.paid {
      border-color: #6EE7B7;
      background: #ECFDF5;
    }
    .print-doc .summary-card.remaining {
      border-color: #FCD34D;
      background: #FFFBEB;
    }
    .print-doc .summary-card.remaining-zero {
      border-color: #CBD5E1;
      background: #F8FAFC;
    }
    .print-doc .summary-label {
      font-size: 10.5px;
      font-weight: 700;
      color: #475569;
    }
    .print-doc .summary-value {
      font-family: 'IBM Plex Mono', monospace;
      font-size: 16px;
      font-weight: 800;
      color: #17243A;
      margin-top: 3px;
    }
    .print-doc .summary-card.paid .summary-value { color: #047857; }
    .print-doc .summary-card.remaining .summary-value { color: #B45309; }
    .print-doc table {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 12px;
      font-size: 11.5px;
      break-inside: auto;
      page-break-inside: auto;
    }
    .print-doc thead { display: table-header-group; }
    .print-doc tfoot { display: table-footer-group; }
    .print-doc tr {
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .print-doc thead th {
      background: #0F766E;
      color: #ffffff;
      font-weight: 700;
      text-align: ${params.lang === "ar" ? "right" : "left"};
      padding: 6px 9px;
      border: 1px solid #0D655E;
    }
    .print-doc tbody td {
      padding: 6px 9px;
      border: 1px solid #E2E8F0;
      vertical-align: top;
    }
    .print-doc tbody tr:nth-child(even) {
      background: #F8FAFC;
    }
    .print-doc .notes-box {
      border: 1px dashed #CBD5E1;
      background: #F8FAFC;
      border-radius: 8px;
      padding: 8px 12px;
      margin-bottom: 12px;
      font-size: 11.5px;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .print-doc .signatures {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 20px;
      margin-top: 12px;
      margin-bottom: 8px;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .print-doc .signatures.signatures-3 {
      grid-template-columns: 1fr auto 1fr;
      align-items: end;
    }
    .print-doc .signatures-qr-row {
      display: grid;
      grid-template-columns: 1fr 1fr auto;
      gap: 16px;
      align-items: end;
      margin-top: 10px;
      margin-bottom: 6px;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .print-doc .signatures-qr-row.no-qr {
      grid-template-columns: 1fr 1fr;
    }
    .print-doc .sig-box {
      text-align: center;
      padding-top: 4px;
      display: flex;
      flex-direction: column;
      justify-content: flex-end;
      min-height: 62px;
    }
    .print-doc .sig-sub {
      font-size: 9.5px;
      color: #64748B;
      margin-top: 2px;
    }
    .print-doc .sig-line {
      margin-top: 20px;
      border-top: 1px solid #94A3B8;
      padding-top: 4px;
      font-size: 10.5px;
      color: #475569;
      font-weight: 700;
    }
    .print-doc .qr-verify-card {
      display: inline-flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 3px;
      padding: 4px 6px;
      border: 1px solid #CBD5E1;
      border-radius: 8px;
      background: #FFFFFF;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .print-doc .qr-verify-label {
      font-family: 'IBM Plex Mono', monospace;
      font-size: 8px;
      font-weight: 600;
      color: #475569;
      line-height: 1.2;
      max-width: 118px;
      text-align: center;
      word-break: break-all;
    }
    .print-doc .print-bottom-block {
      margin-top: auto;
      padding-top: 10px;
      flex-shrink: 0;
      break-inside: avoid !important;
      page-break-inside: avoid !important;
      display: block;
      overflow: visible;
    }
    .print-doc .footer-bar {
      margin-top: 6px;
      padding-top: 8px;
      border-top: 2.5px solid #B8922E;
      font-size: 10px;
      color: #475569;
      break-inside: avoid !important;
      page-break-inside: avoid !important;
    }
    .print-doc .footer-grid {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      gap: 4px 14px;
      align-items: center;
    }
    .print-doc .footer-contacts {
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
      margin-top: 4px;
      font-size: 10px;
      color: #17243A;
      font-weight: 600;
    }
    .print-doc .kpi-grid-4 {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 8px;
      margin-bottom: 11px;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .print-doc .kpi-box {
      border: 1px solid #E2E8F0;
      border-radius: 8px;
      padding: 8px 10px;
      background: #F8FAFC;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .print-doc .kpi-label { font-size: 10px; color: #64748B; font-weight: 500; }
    .print-doc .kpi-val { font-size: 15px; font-weight: 800; color: #17243A; margin-top: 2px; font-family: 'IBM Plex Mono', monospace; font-variant-numeric: tabular-nums; }
    .print-doc .dist-grid-3 {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 8px;
      margin-bottom: 11px;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .print-doc .dist-card {
      border: 1px solid #E2E8F0;
      border-radius: 8px;
      padding: 8px 10px;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .print-doc .dist-title {
      font-size: 11.5px;
      font-weight: 800;
      color: #17243A;
      margin-bottom: 5px;
      border-bottom: 1px solid #E2E8F0;
      padding-bottom: 3px;
      break-after: avoid;
      page-break-after: avoid;
    }
    .print-doc .dist-row {
      display: flex;
      justify-content: space-between;
      padding: 2px 0;
      font-size: 10.5px;
      border-bottom: 1px dashed #F1F5F9;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .print-doc .dist-row:last-child { border-bottom: 0; }
    .print-doc .section-heading {
      font-size: 12.5px;
      font-weight: 800;
      color: #17243A;
      margin: 10px 0 6px;
      break-after: avoid;
      page-break-after: avoid;
    }
    .print-doc .pipeline-grid-6 {
      display: grid;
      grid-template-columns: repeat(6, 1fr);
      gap: 6px;
      margin-bottom: 10px;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .print-doc .meta-grid {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 8px 12px;
      margin-bottom: 12px;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .print-doc .meta-card {
      border: 1px solid #E2E8F0;
      border-radius: 8px;
      padding: 7px 10px;
      background: #F8FAFC;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .print-doc .meta-label {
      font-size: 10px;
      color: #64748B;
      font-weight: 600;
    }
    .print-doc .meta-value {
      font-size: 12px;
      color: #17243A;
      font-weight: 700;
      margin-top: 2px;
    }
    .print-doc .no-print,
    .print-doc .print-branding-header,
    .print-doc .print-branding-footer {
      display: none !important;
      visibility: hidden !important;
    }
    /* Shared compact print & PDF-export layout rules */
    .print-doc.pdf-export-mode .sheet,
    .print-doc.pdf-export-mode .sheet.compact-a4 {
      display: block;
      padding: 0 !important;
      margin: 0 !important;
      min-height: 0;
      height: auto !important;
      max-width: none !important;
      overflow: visible !important;
    }
    .print-doc.pdf-export-mode .sheet > :first-child {
      flex: 0 0 auto;
      min-width: 0;
    }
    .print-doc.pdf-export-mode .header-bar {
      padding-bottom: 6px !important;
      margin-bottom: 8px !important;
    }
    .print-doc.pdf-export-mode .brand-logo {
      height: 46px !important;
    }
    .print-doc.pdf-export-mode .info-grid,
    .print-doc.pdf-export-mode .summary-cards,
    .print-doc.pdf-export-mode .kpi-grid-4,
    .print-doc.pdf-export-mode .dist-grid-3,
    .print-doc.pdf-export-mode .pipeline-grid-6,
    .print-doc.pdf-export-mode .meta-grid {
      margin-bottom: 8px !important;
      gap: 6px !important;
    }
    .print-doc.pdf-export-mode .info-grid { padding: 7px 10px !important; }
    .print-doc.pdf-export-mode .kpi-box,
    .print-doc.pdf-export-mode .dist-card,
    .print-doc.pdf-export-mode .summary-card,
    .print-doc.pdf-export-mode .notes-box { padding: 6px 9px !important; }
    .print-doc.pdf-export-mode .section-heading {
      margin: 7px 0 4px !important;
      font-size: 11.5px !important;
    }
    .print-doc.pdf-export-mode table {
      margin-bottom: 8px !important;
      font-size: 10.5px !important;
    }
    .print-doc.pdf-export-mode thead th,
    .print-doc.pdf-export-mode tbody td { padding: 4px 6px !important; }
    .print-doc.pdf-export-mode .signatures-qr-row,
    .print-doc.pdf-export-mode .signatures {
      margin-top: 8px !important;
      margin-bottom: 4px !important;
    }
    .print-doc.pdf-export-mode .sig-box { min-height: 50px !important; }
    .print-doc.pdf-export-mode .sig-line { margin-top: 14px !important; }
    .print-doc.pdf-export-mode .print-bottom-block {
      margin-top: 10px;
      padding-top: 6px !important;
      flex-shrink: 0 !important;
      display: block !important;
    }
    .print-doc.pdf-export-mode .footer-bar {
      margin-top: 4px !important;
      padding-top: 6px !important;
      font-size: 9.5px !important;
    }
    @media print {
      html, body {
        margin: 0 !important;
        padding: 0 !important;
        height: auto !important;
        min-height: 0 !important;
        background: #ffffff !important;
        overflow: visible !important;
      }
      .print-doc,
      .print-doc div,
      .print-doc section,
      .print-doc article,
      .print-doc main,
      .print-doc table,
      .print-doc thead,
      .print-doc tbody,
      .print-doc tfoot,
      .print-doc tr,
      .print-doc form,
      .print-doc fieldset {
        overflow: visible !important;
      }
      .print-doc .sheet,
      .print-doc .sheet.compact-a4 {
        display: flex !important;
        flex-direction: column !important;
        padding: 0 !important;
        margin: 0 auto !important;
        min-height: 274mm !important;
        height: auto !important;
        max-width: none !important;
        overflow: visible !important;
      }
      .print-doc .sheet > :first-child {
        flex: 0 0 auto !important;
        min-width: 0 !important;
      }
      .print-doc .header-bar {
        padding-bottom: 6px !important;
        margin-bottom: 8px !important;
      }
      .print-doc .brand-logo {
        height: 46px !important;
      }
      .print-doc .info-grid,
      .print-doc .summary-cards,
      .print-doc .kpi-grid-4,
      .print-doc .dist-grid-3,
      .print-doc .pipeline-grid-6,
      .print-doc .meta-grid {
        margin-bottom: 8px !important;
        gap: 6px !important;
      }
      .print-doc .info-grid {
        padding: 7px 10px !important;
      }
      .print-doc .kpi-box,
      .print-doc .dist-card,
      .print-doc .summary-card,
      .print-doc .notes-box {
        padding: 6px 9px !important;
      }
      .print-doc .section-heading {
        margin: 7px 0 4px !important;
        font-size: 11.5px !important;
      }
      .print-doc table {
        break-inside: auto !important;
        page-break-inside: auto !important;
        margin-bottom: 8px !important;
        font-size: 10.5px !important;
      }
      .print-doc thead th,
      .print-doc tbody td {
        padding: 4px 6px !important;
      }
      .print-doc thead { display: table-header-group !important; }
      .print-doc tfoot { display: table-footer-group !important; }
      .print-doc tbody tr:first-child {
        break-before: avoid !important;
        page-break-before: avoid !important;
      }
      .print-doc .signatures-qr-row,
      .print-doc .signatures {
        margin-top: 8px !important;
        margin-bottom: 4px !important;
      }
      .print-doc .sig-box {
        min-height: 50px !important;
      }
      .print-doc .sig-line {
        margin-top: 14px !important;
      }
      .print-doc .print-bottom-block {
        margin-top: auto !important;
        padding-top: 10px !important;
        flex-shrink: 0 !important;
        display: block !important;
        break-inside: avoid !important;
        page-break-inside: avoid !important;
      }
      .print-doc .footer-bar {
        margin-top: 4px !important;
        padding-top: 6px !important;
        font-size: 9.5px !important;
      }
      .print-doc tr,
      .print-doc th,
      .print-doc td,
      .print-doc form fieldset,
      .print-doc form > div,
      .print-doc .header-bar,
      .print-doc .info-grid,
      .print-doc .summary-cards,
      .print-doc .summary-card,
      .print-doc .notes-box,
      .print-doc .signatures,
      .print-doc .signatures-qr-row,
      .print-doc .qr-verify-card,
      .print-doc .print-bottom-block,
      .print-doc .footer-bar,
      .print-doc .kpi-box,
      .print-doc .kpi-grid-4,
      .print-doc .dist-card,
      .print-doc .dist-row,
      .print-doc .pipeline-grid-6,
      .print-doc .meta-card {
        break-inside: avoid !important;
        page-break-inside: avoid !important;
      }
      .print-doc h1,
      .print-doc h2,
      .print-doc h3,
      .print-doc h4,
      .print-doc .section-heading,
      .print-doc .dist-title {
        break-after: avoid !important;
        page-break-after: avoid !important;
      }
    }
  </style>
</head>
<body class="print-doc" dir="${dir}" ${dataAttrs}>
  ${params.bodyHtml}
</body>
</html>`.replace(/^[\s\S]*$/, (rawHtml) => {
    const resolved = resolveRuntimePrintTheme({
      templateId: params.templateId,
      docType: params.docType,
    });
    return applyPrintThemeToHtml(rawHtml, resolved.theme, {
      templateId: params.templateId,
      docType: params.docType,
      isNoBreakdown: params.isNoBreakdown,
    });
  });
}

function buildOfficeFooterHtml(office: Partial<OfficeProfile> | null | undefined, lang: Lang): string {
  const cr = office?.crNumber || "7034477831";
  const license = office?.licenseNumber || "—";
  const phone = office?.phone || "+966 12 000 0000";
  const email = office?.email || "wasitaltaoun@gmail.com";
  const addrAr = office?.addressAr || "المملكة العربية السعودية · مدينة جدة، ثلوث بني شهر، حي النزهة";
  const addrEn = office?.addressEn || "Kingdom of Saudi Arabia · Jeddah City, Thalut Bani Shahr, Al-Nuzha district";

  return `
    <div class="footer-bar">
      <div class="footer-grid">
        <div>${escapeHtml(addrAr)}</div>
        <div dir="ltr">${escapeHtml(addrEn)}</div>
      </div>
      <div class="footer-contacts">
        <span>${lang === "ar" ? "الهاتف:" : "Phone:"} <span class="mono" dir="ltr">${escapeHtml(phone)}</span></span>
        <span>${lang === "ar" ? "البريد:" : "Email:"} <span class="mono" dir="ltr">${escapeHtml(email)}</span></span>
        <span>${lang === "ar" ? "س.ت:" : "C.R:"} <span class="mono">${escapeHtml(cr)}</span></span>
        <span>${lang === "ar" ? "الترخيص:" : "License:"} <span class="mono">${escapeHtml(license)}</span></span>
      </div>
    </div>
  `;
}

function computeVerificationHash(payload: string): string {
  let hash = 2166136261;
  for (let i = 0; i < payload.length; i++) {
    hash ^= payload.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return hash.toString(16).toUpperCase().padStart(8, "0");
}

export type PrintableQrDocKind = "report" | "candidateProposal" | "voucher" | "taxInvoice";

export function resolveQrCodeSettings(
  office?: Partial<OfficeProfile> | null
): QrCodeSettings {
  const raw = office?.settings?.qrSettings;
  return {
    ...DEFAULT_QR_CODE_SETTINGS,
    ...(raw || {}),
    qrOnTaxInvoices: true,
  };
}

function isQrEnabledForDocKind(
  settings: QrCodeSettings,
  kind: PrintableQrDocKind
): boolean {
  if (kind === "taxInvoice") return true; // Strictly mandatory by ZATCA
  if (kind === "report") return settings.qrOnReports !== false;
  if (kind === "candidateProposal") return settings.qrOnCandidateProposals !== false;
  if (kind === "voucher") return settings.qrOnVouchers !== false;
  return true;
}

export function buildConfiguredQrPayload(params: {
  office?: Partial<OfficeProfile> | null;
  docKind: PrintableQrDocKind;
  docCode: string;
  referencePayload: string;
}): string {
  if (params.docKind === "taxInvoice") {
    return params.referencePayload; // Always ZATCA TLV Base64
  }
  const settings = resolveQrCodeSettings(params.office);
  if (settings.contentMode === "official_url") {
    const cleanBase = (settings.customBaseUrl || "").trim().replace(/\/+$/, "");
    if (cleanBase && /^https?:\/\//i.test(cleanBase)) {
      const sep = cleanBase.includes("?") ? "&" : "?";
      return `${cleanBase}${sep}ref=${encodeURIComponent(params.docCode)}`;
    }
    const phoneDigits = (params.office?.phone || "").replace(/[^\d]/g, "");
    if (phoneDigits.length >= 7) {
      const msg = `${params.office?.nameAr || "مكتب وسيط التعاون للاستقدام"} | مرجع المستند: ${params.docCode}`;
      return `https://wa.me/${phoneDigits}?text=${encodeURIComponent(msg)}`;
    }
    const origin = getBaseUrl();
    if (origin) {
      return `${origin}/verify?ref=${encodeURIComponent(params.docCode)}`;
    }
  }
  return params.referencePayload;
}

function buildVerificationQrSvg(
  payload: string,
  label?: string,
  sizePx = 82
): string {
  const safeSize = Math.max(64, Math.min(112, Math.round(sizePx)));
  const qrSvg = renderQrSvg(payload, { sizePx: safeSize, darkColor: "#0F172A" });
  const verifyHex = computeVerificationHash(payload);
  return `
    <div class="qr-verify-card">
      ${qrSvg}
      <div class="qr-verify-label" dir="ltr">${escapeHtml(label || `VERIFY-${verifyHex}`)}</div>
    </div>
  `;
}

function buildDocumentQrSlots(params: {
  office?: Partial<OfficeProfile> | null;
  docKind: PrintableQrDocKind;
  docCode: string;
  referencePayload: string;
  label?: string;
  compactSizeOverride?: number;
}): { headerQrHtml: string; bottomQrHtml: string; enabled: boolean } {
  const settings = resolveQrCodeSettings(params.office);
  const enabled = isQrEnabledForDocKind(settings, params.docKind);
  if (!enabled) {
    return { headerQrHtml: "", bottomQrHtml: "", enabled: false };
  }
  const payload = buildConfiguredQrPayload({
    office: params.office,
    docKind: params.docKind,
    docCode: params.docCode,
    referencePayload: params.referencePayload,
  });
  const effectiveSize =
    params.compactSizeOverride && settings.sizePx === 84
      ? params.compactSizeOverride
      : settings.sizePx;
  const qrHtml = buildVerificationQrSvg(payload, params.label || params.docCode, effectiveSize);
  if (settings.placement === "top_header_left") {
    return { headerQrHtml: qrHtml, bottomQrHtml: "", enabled: true };
  }
  return { headerQrHtml: "", bottomQrHtml: qrHtml, enabled: true };
}

function buildSignaturesQrRowHtml(params: {
  rightLabel: string;
  rightSub?: string;
  centerLabel: string;
  centerSub?: string;
  office?: Partial<OfficeProfile> | null;
  lang: Lang;
  showStamp?: boolean;
  bottomQrHtml?: string;
}): string {
  const stampHtml = params.showStamp ? buildStampBlockHtml(params.office, params.lang, true) : "";
  const managerSigSrc = resolveSafeBrandImageSrc(params.office?.managerSignatureDataUrl, "");
  const managerName = params.office?.managerName ? escapeHtml(params.office.managerName) : "";
  const resolvedRightSub = params.rightSub
    ? escapeHtml(params.rightSub)
    : managerName
    ? `${params.lang === "ar" ? "المدير المعتمد: " : "Manager: "}${managerName}`
    : "";
  const hasQr = Boolean(params.bottomQrHtml?.trim());
  return `
    <div class="signatures-qr-row ${hasQr ? "" : "no-qr"}">
      <div class="sig-box">
        ${managerSigSrc ? `<img src="${escapeHtml(managerSigSrc)}" alt="Signature" style="max-height:42px;max-width:120px;object-fit:contain;margin:0 auto 4px;" />` : ""}
        <div class="sig-line">${escapeHtml(params.rightLabel)}</div>
        ${resolvedRightSub ? `<div class="sig-sub">${resolvedRightSub}</div>` : ""}
      </div>
      <div class="sig-box">
        ${stampHtml}
        <div class="sig-line" ${stampHtml ? 'style="margin-top:8px;"' : ""}>${escapeHtml(params.centerLabel)}</div>
        ${params.centerSub ? `<div class="sig-sub">${escapeHtml(params.centerSub)}</div>` : managerName ? `<div class="sig-sub">${managerName}</div>` : ""}
      </div>
      ${hasQr ? `<div style="display:flex;justify-content:center;align-items:flex-end;">${params.bottomQrHtml}</div>` : ""}
    </div>
  `;
}

function buildStampBlockHtml(
  office: Partial<OfficeProfile> | null | undefined,
  lang: Lang,
  compact = false
): string {
  const customStampSrc = resolveSafeBrandImageSrc(office?.stampDataUrl, "");
  const defaultStampSrc = buildDefaultOfficeStampDataUrl(office?.nameAr, office?.nameEn);
  const activeSrc = customStampSrc || defaultStampSrc;
  return `
    <div class="wasit-stamp-block" data-print-stamp="true" data-scroll-target="stamp" data-stamp-custom="${customStampSrc ? "1" : "0"}" data-stamp-custom-src="${escapeHtml(customStampSrc)}" data-stamp-default-src="${escapeHtml(defaultStampSrc)}" style="display:flex;flex-direction:column;align-items:center;gap:2px;">
      <img class="wasit-stamp-img" src="${escapeHtml(activeSrc)}" alt="Stamp" style="max-height:${compact ? "52px" : "70px"};max-width:${compact ? "90px" : "105px"};object-fit:contain;opacity:0.92;" />
      ${compact ? "" : `<div style="font-size:9.5px;color:#64748B;">${lang === "ar" ? "الختم الرسمي المعتمد" : "Official Office Stamp"}</div>`}
    </div>
  `;
}

export function detectCustomStampInPrintHtml(html: string): boolean {
  return /data-stamp-custom="1"/.test(html);
}

export function applyStampModeToPrintHtml(html: string, mode: StampPrintMode): string {
  if (!html || !html.includes("wasit-stamp-block")) return html;
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(html, "text/html");
    const blocks = doc.querySelectorAll<HTMLElement>(".wasit-stamp-block");
    if (blocks.length === 0) return html;

    blocks.forEach((block) => {
      const img = block.querySelector<HTMLImageElement>(".wasit-stamp-img");
      const customSrc = block.getAttribute("data-stamp-custom-src") || "";
      const defaultSrc = block.getAttribute("data-stamp-default-src") || "";

      if (mode === "NONE") {
        block.style.display = "none";
      } else if (mode === "DEFAULT") {
        block.style.display = "flex";
        if (img && defaultSrc) img.setAttribute("src", defaultSrc);
      } else {
        // CUSTOM (falls back to default if custom not uploaded)
        block.style.display = "flex";
        if (img) img.setAttribute("src", customSrc || defaultSrc);
      }
    });

    return `<!DOCTYPE html>\n${doc.documentElement.outerHTML}`;
  } catch {
    return html;
  }
}

function buildHeaderHtml(params: {
  office?: Partial<OfficeProfile> | null;
  lang: Lang;
  docTitleAr: string;
  docTitleEn: string;
  docCode?: string;
  dateLabel?: string;
  officeTaxNumber?: string | null;
  headerQrHtml?: string;
}): string {
  const baseUrl = getBaseUrl();
  const logoSrc = resolveSafeBrandImageSrc(
    params.office?.logoDataUrl,
    `${baseUrl}/brand/wasit/wasit-logo-light.png`
  );
  const officeAr = params.office?.nameAr || "مكتب وسيط التعاون للاستقدام";
  const officeEn = params.office?.nameEn || "WASIT AL TAOUN for Recruitment";
  const taxNo = params.officeTaxNumber || params.office?.settings?.financeSettings?.officeTaxNumber || null;

  return `
    <div class="header-bar" data-print-slot="header" data-scroll-target="header">
      <div class="brand-group">
        <img class="brand-logo" src="${escapeHtml(logoSrc)}" alt="${escapeHtml(officeAr)}" />
        <div>
          <div class="brand-title-ar">${escapeHtml(officeAr)}</div>
          <div class="brand-title-en" dir="ltr">${escapeHtml(officeEn)}</div>
          ${
            taxNo
              ? `<div style="font-size:10.5px;color:#475569;margin-top:2px;">${
                  params.lang === "ar" ? "الرقم الضريبي:" : "VAT Reg No:"
                } <span class="mono" dir="ltr">${escapeHtml(taxNo)}</span></div>`
              : ""
          }
        </div>
      </div>
      <div style="display:flex;align-items:center;gap:12px;">
        <div class="doc-meta-box">
          <div class="doc-type-title" data-doc-type-badge="true" data-scroll-target="docTypeBadge">${escapeHtml(params.lang === "ar" ? params.docTitleAr : params.docTitleEn)}</div>
          ${params.docCode ? `<div class="doc-code" data-header-submeta="true" dir="ltr">${escapeHtml(params.docCode)}</div>` : ""}
          <div class="doc-sub" data-header-submeta="true">${escapeHtml(params.dateLabel || fmtDateTime(new Date().toISOString(), params.lang))}</div>
        </div>
        ${params.headerQrHtml || ""}
      </div>
    </div>
  `;
}

function buildFinanceTaxItemsAndSummaryHtml(params: {
  lang: Lang;
  requestCode: string;
  defaultItemLabelAr: string;
  defaultItemLabelEn: string;
  lineItems?: FinanceLineItem[];
  taxMode?: TaxMode;
  customPerItemVat?: boolean;
  vatRate: number;
  baseAmt: number;
  exemptGovFees: number;
  vatAmt: number;
  grandTotal: number;
}): string {
  const {
    lang,
    requestCode,
    defaultItemLabelAr,
    defaultItemLabelEn,
    lineItems,
    taxMode = "ADD_VAT",
    customPerItemVat = false,
    vatRate,
    baseAmt,
    exemptGovFees,
    vatAmt,
    grandTotal,
  } = params;

  const normalizedMode = normalizeTaxMode(taxMode);
  const isNoBreakdown = normalizedMode === "NO_BREAKDOWN";
  const hasLineItems = Array.isArray(lineItems) && lineItems.length > 0;
  const taxSummary = hasLineItems
    ? calculateAccountingTotals(lineItems, normalizedMode, vatRate, customPerItemVat)
    : null;

  const vatPct = isNoBreakdown ? 0 : taxSummary ? Math.round(taxSummary.vatRate * 100) : Math.round(vatRate);
  const netBeforeVat = taxSummary ? taxSummary.netBeforeVat : baseAmt;
  const finalVatAmt = isNoBreakdown ? 0 : taxSummary ? taxSummary.vatAmount : vatAmt;
  const finalGrandTotal = taxSummary ? taxSummary.grandTotal : grandTotal;
  const hasExtractedVat = taxSummary ? taxSummary.hasExtractedVat : false;
  const originalEnteredTotal = taxSummary ? taxSummary.originalEnteredTotal : grandTotal;

  if (isNoBreakdown) {
    const cleanRowsHtml = taxSummary
      ? taxSummary.items
          .map((item, idx) => {
            const desc =
              item.note.trim() ||
              (lang === "ar"
                ? `${defaultItemLabelAr} #${idx + 1} (${requestCode})`
                : `${defaultItemLabelEn} #${idx + 1} (${requestCode})`);
            return `
              <tr>
                <td>${escapeHtml(desc)}</td>
                <td class="mono" dir="ltr" style="width:160px;text-align:end;font-weight:700;">${escapeHtml(fmtSar(item.amount, lang))}</td>
              </tr>
            `;
          })
          .join("")
      : `
          <tr>
            <td>${lang === "ar" ? `${defaultItemLabelAr} (${requestCode})` : `${defaultItemLabelEn} (${requestCode})`}</td>
            <td class="mono" dir="ltr" style="width:160px;text-align:end;font-weight:700;">${escapeHtml(fmtSar(grandTotal, lang))}</td>
          </tr>
        `;

    return `
      <table>
        <thead>
          <tr>
            <th>${lang === "ar" ? "البيان / الملاحظة" : "Description / Note"}</th>
            <th style="width:160px;text-align:end;">${lang === "ar" ? "المبلغ (ر.س)" : "Amount (SAR)"}</th>
          </tr>
        </thead>
        <tbody>${cleanRowsHtml}</tbody>
      </table>
      <div style="margin-top:10px;border:1px solid #CBD5E1;border-radius:8px;overflow:visible;background:#FFFFFF;break-inside:avoid;page-break-inside:avoid;">
        <div style="display:flex;justify-content:space-between;align-items:center;padding:10px 12px;background:#F0FDF4;font-size:13px;">
          <span style="color:#17243A;font-weight:800;">${lang === "ar" ? "المبلغ الإجمالي:" : "Total Amount:"}</span>
          <strong class="mono" dir="ltr" style="color:#0F5E63;font-weight:900;">${escapeHtml(fmtSar(finalGrandTotal, lang))}</strong>
        </div>
      </div>
    `;
  }

  const rowsHtml = taxSummary
    ? taxSummary.items
        .map((item, idx) => {
          const desc =
            item.note.trim() ||
            (lang === "ar" ? `${defaultItemLabelAr} #${idx + 1} (${requestCode})` : `${defaultItemLabelEn} #${idx + 1} (${requestCode})`);
          const taxBadge = item.isVatAddedOnRow
            ? lang === "ar"
              ? `إضافة ضريبة ${vatPct}%`
              : `+ ${vatPct}% VAT`
            : lang === "ar"
            ? `شامل الضريبة ${vatPct}%`
            : `VAT ${vatPct}% Included`;
          return `
            <tr>
              <td>${escapeHtml(desc)}</td>
              <td style="width:150px;color:#475569;font-size:11px;">${escapeHtml(taxBadge)}</td>
              <td class="mono" dir="ltr" style="width:140px;text-align:end;font-weight:600;">${escapeHtml(fmtSar(item.amount, lang))}</td>
            </tr>
          `;
        })
        .join("")
    : `
        <tr>
          <td>${lang === "ar" ? `${defaultItemLabelAr} (${requestCode})` : `${defaultItemLabelEn} (${requestCode})`}</td>
          <td style="width:150px;color:#475569;font-size:11px;">${lang === "ar" ? `ضريبة ${vatPct}%` : `VAT ${vatPct}%`}</td>
          <td class="mono" dir="ltr" style="width:140px;text-align:end;font-weight:600;">${escapeHtml(fmtSar(baseAmt, lang))}</td>
        </tr>
        ${
          exemptGovFees > 0
            ? `<tr>
                <td>${lang === "ar" ? "رسوم حكومية معفاة من الضريبة (تأشيرة / مساند)" : "VAT-Exempt Government Fees (Visa / Musaned)"}</td>
                <td style="width:150px;color:#475569;font-size:11px;">${lang === "ar" ? "معفى من الضريبة" : "VAT Exempt"}</td>
                <td class="mono" dir="ltr" style="width:140px;text-align:end;font-weight:600;">${escapeHtml(fmtSar(exemptGovFees, lang))}</td>
              </tr>`
            : ""
        }
      `;

  const line1Html = hasExtractedVat
    ? `<div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;padding:8px 12px;border-bottom:1px solid #E2E8F0;font-size:12px;">
        <div><span style="color:#475569;font-weight:600;">${lang === "ar" ? "المبلغ الأصلي:" : "Original Amount:"}</span> <strong class="mono" dir="ltr" style="color:#17243A;">${escapeHtml(fmtSar(originalEnteredTotal, lang))}</strong></div>
        <div><span style="color:#475569;font-weight:600;">${lang === "ar" ? "الصافي مخصوم منه الضريبة:" : "Net Before VAT:"}</span> <strong class="mono" dir="ltr" style="color:#17243A;">${escapeHtml(fmtSar(netBeforeVat, lang))}</strong></div>
      </div>`
    : `<div style="display:flex;justify-content:space-between;align-items:center;padding:8px 12px;border-bottom:1px solid #E2E8F0;font-size:12px;">
        <span style="color:#475569;font-weight:600;">${lang === "ar" ? "المبلغ قبل الضريبة:" : "Amount Before VAT:"}</span>
        <strong class="mono" dir="ltr" style="color:#17243A;">${escapeHtml(fmtSar(netBeforeVat, lang))}</strong>
      </div>`;

  return `
    <table>
      <thead>
        <tr>
          <th>${lang === "ar" ? "البيان / الملاحظة" : "Description / Note"}</th>
          <th style="width:150px;">${lang === "ar" ? "حالة الضريبة" : "VAT Status"}</th>
          <th style="width:140px;text-align:end;">${lang === "ar" ? "المبلغ (ر.س)" : "Amount (SAR)"}</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>
    <div data-print-slot="totals" style="margin-top:10px;border:1px solid #CBD5E1;border-radius:8px;overflow:visible;background:#FFFFFF;break-inside:avoid;page-break-inside:avoid;">
      ${line1Html}
      <div data-vat-breakdown="true" class="vat-breakdown-row" style="display:flex;justify-content:space-between;align-items:center;padding:8px 12px;border-bottom:1px solid #E2E8F0;font-size:12px;">
        <span style="color:#475569;font-weight:600;">${lang === "ar" ? `قيمة الضريبة المضافة (${vatPct}%):` : `VAT Amount (${vatPct}%):`}</span>
        <strong class="mono" dir="ltr" style="color:#0F766E;">${escapeHtml(fmtSar(finalVatAmt, lang))}</strong>
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;padding:10px 12px;background:#F0FDF4;font-size:13px;">
        <span style="color:#17243A;font-weight:800;">${lang === "ar" ? "الإجمالي شامل الضريبة:" : "Grand Total (Inc. VAT):"}</span>
        <strong class="mono" dir="ltr" style="color:#0F5E63;font-weight:900;">${escapeHtml(fmtSar(finalGrandTotal, lang))}</strong>
      </div>
    </div>
  `;
}

export function buildInvoicePrintHtml(params: {
  invoice: InvoiceRecord;
  customerName: string;
  customerPhone?: string;
  requestCode: string;
  payments: PaymentRecord[];
  office?: (Partial<OfficeProfile> & { taxNumber?: string | null; iban?: string | null }) | null;
  lang: Lang;
}): string {
  const { invoice, customerName, customerPhone, requestCode, payments, office, lang } = params;
  const remaining = Math.max(0, invoice.totalAmountSar - invoice.paidAmountSar);
  const statusLabel = localizeStatus(invoice.status, lang);
  const officeTax = office?.taxNumber || office?.settings?.financeSettings?.officeTaxNumber || null;
  const officeIban = office?.iban || office?.settings?.financeSettings?.officeIban || null;
  const isNoBreakdown = normalizeTaxMode(invoice.taxMode) === "NO_BREAKDOWN";
  const vatRate = isNoBreakdown ? 0 : (invoice.vatRate ?? 15);
  const exemptGovFees = invoice.exemptGovFeesSar ?? 0;
  const hasBreakdown = !isNoBreakdown && (invoice.baseAmountSar !== undefined || invoice.vatAmountSar !== undefined || exemptGovFees > 0);
  const baseAmt = isNoBreakdown
    ? invoice.totalAmountSar
    : invoice.baseAmountSar !== undefined
    ? invoice.baseAmountSar
    : invoice.vatIncluded === false
    ? Math.max(0, invoice.totalAmountSar - exemptGovFees)
    : Math.round(((Math.max(0, invoice.totalAmountSar - exemptGovFees)) / (1 + vatRate / 100)) * 100) / 100;
  const vatAmt = isNoBreakdown
    ? 0
    : invoice.vatAmountSar !== undefined
    ? invoice.vatAmountSar
    : Math.max(0, Math.round((invoice.totalAmountSar - exemptGovFees - baseAmt) * 100) / 100);

  const zatcaTlvBase64 = buildZatcaTlvBase64({
    sellerName: office?.nameAr || office?.nameEn || "مكتب وسيط التعاون للاستقدام",
    vatNumber: officeTax || office?.crNumber || "300000000000003",
    timestamp: invoice.createdAt,
    totalWithVat: invoice.totalAmountSar,
    vatAmount: hasBreakdown ? vatAmt : 0,
  });

  const qrSlots = buildDocumentQrSlots({
    office,
    docKind: "taxInvoice",
    docCode: invoice.code,
    referencePayload: zatcaTlvBase64,
    label: `ZATCA · ${invoice.code}`,
  });

  const paymentRows =
    payments.length > 0
      ? payments
          .map(
            (p) => `
        <tr>
          <td class="mono" dir="ltr">${escapeHtml(p.code)}</td>
          <td class="mono" dir="ltr">${escapeHtml(fmtDate(p.createdAt, lang))}</td>
          <td>${escapeHtml(localizeStatus(p.method, lang))}</td>
          <td class="mono" dir="ltr">${escapeHtml(p.referenceNo || "—")}</td>
          <td>${escapeHtml(p.paymentNotes || localizeStatus(p.paymentType, lang))}</td>
          <td class="mono" dir="ltr" style="font-weight:700;color:${p.isReversal ? "#BE123C" : "#047857"};">${p.isReversal ? "-" : ""}${escapeHtml(fmtSar(p.amountSar, lang))}</td>
        </tr>`
          )
          .join("")
      : `<tr><td colspan="6" style="text-align:center;color:#64748B;">${
          lang === "ar" ? "لا توجد دفعات مسجلة على هذه الفاتورة حتى الآن." : "No payments recorded for this invoice yet."
        }</td></tr>`;

  const bodyHtml = `
    <div class="sheet">
      <div>
        ${buildHeaderHtml({
          office,
          lang,
          docTitleAr: isNoBreakdown ? "فاتورة مالية رسمية / خدمات استقدام" : "فاتورة ضريبية مبسطة / خدمات استقدام",
          docTitleEn: isNoBreakdown ? "Official Recruitment Invoice" : "Official Recruitment Tax Invoice",
          docCode: invoice.code,
          dateLabel: `${lang === "ar" ? "تاريخ الإصدار:" : "Issued:"} ${fmtDate(invoice.createdAt, lang)}`,
          officeTaxNumber: officeTax,
          headerQrHtml: qrSlots.headerQrHtml,
        })}

        <div class="info-grid" style="margin-bottom:14px;">
          <div>
            <div class="info-item-label">${lang === "ar" ? "العميل" : "Customer"}</div>
            <div class="info-item-value">${escapeHtml(customerName)}</div>
            ${customerPhone ? `<div class="doc-sub mono" dir="ltr">${escapeHtml(customerPhone)}</div>` : ""}
            ${
              invoice.clientTaxNumber
                ? `<div class="doc-sub">${lang === "ar" ? "الرقم الضريبي للعميل:" : "Client VAT:"} <span class="mono" dir="ltr">${escapeHtml(invoice.clientTaxNumber)}</span></div>`
                : ""
            }
          </div>
          <div>
            <div class="info-item-label">${lang === "ar" ? "رقم طلب الاستقدام" : "Recruitment Request"}</div>
            <div class="info-item-value mono" dir="ltr">${escapeHtml(requestCode)}</div>
          </div>
          <div>
            <div class="info-item-label">${lang === "ar" ? "تاريخ الاستحقاق" : "Due Date"}</div>
            <div class="info-item-value mono" dir="ltr">${escapeHtml(fmtDate(invoice.dueDate, lang))}</div>
          </div>
          <div>
            <div class="info-item-label">${lang === "ar" ? "حالة الفاتورة" : "Invoice Status"}</div>
            <div class="info-item-value">${escapeHtml(statusLabel)}</div>
          </div>
        </div>

        <div class="section-heading">${
          isNoBreakdown
            ? lang === "ar"
              ? "تفصيل البنود والإجمالي"
              : "Itemized Breakdown & Total"
            : lang === "ar"
            ? "تفصيل البنود وضريبة القيمة المضافة"
            : "Itemized Breakdown & VAT Summary"
        }</div>
        ${buildFinanceTaxItemsAndSummaryHtml({
          lang,
          requestCode,
          defaultItemLabelAr: "أتعاب خدمات الاستقدام",
          defaultItemLabelEn: "Recruitment Service Fee",
          lineItems: invoice.lineItems,
          taxMode: invoice.taxMode,
          customPerItemVat: invoice.customPerItemVat,
          vatRate,
          baseAmt: hasBreakdown ? baseAmt : invoice.totalAmountSar,
          exemptGovFees,
          vatAmt: hasBreakdown ? vatAmt : 0,
          grandTotal: invoice.totalAmountSar,
        })}

        <div class="summary-cards" style="margin-top:12px;">
          <div class="summary-card">
            <div class="summary-label">${lang === "ar" ? "الإجمالي المستحق" : "Total Amount"}</div>
            <div class="summary-value" dir="ltr">${escapeHtml(fmtSar(invoice.totalAmountSar, lang))}</div>
          </div>
          <div class="summary-card paid">
            <div class="summary-label">${lang === "ar" ? "إجمالي المدفوع" : "Amount Paid"}</div>
            <div class="summary-value" dir="ltr">${escapeHtml(fmtSar(invoice.paidAmountSar, lang))}</div>
          </div>
          <div class="summary-card ${remaining > 0 ? "remaining" : "remaining-zero"}">
            <div class="summary-label">${lang === "ar" ? "المبلغ المتبقي" : "Remaining Balance"}</div>
            <div class="summary-value" dir="ltr">${escapeHtml(fmtSar(remaining, lang))}</div>
          </div>
        </div>

        <div class="section-heading">${lang === "ar" ? "سجل الدفعات والتحصيلات المرتبطة" : "Associated Payments History"}</div>
        <table>
          <thead>
            <tr>
              <th>${lang === "ar" ? "رقم الدفعة" : "Payment #"}</th>
              <th>${lang === "ar" ? "التاريخ" : "Date"}</th>
              <th>${lang === "ar" ? "طريقة الدفع" : "Method"}</th>
              <th>${lang === "ar" ? "المرجع / السند" : "Reference / Voucher"}</th>
              <th>${lang === "ar" ? "البيان / الملاحظات" : "Notes"}</th>
              <th>${lang === "ar" ? "المبلغ" : "Amount"}</th>
            </tr>
          </thead>
          <tbody>${paymentRows}</tbody>
        </table>

        ${
          officeIban
            ? `<div class="notes-box" style="margin-top:10px;"><strong>${lang === "ar" ? "الحساب البنكي للمكتب (IBAN):" : "Office Bank IBAN:"}</strong> <span class="mono" dir="ltr">${escapeHtml(officeIban)}</span></div>`
            : ""
        }
        ${
          invoice.notes
            ? `<div class="notes-box"><strong>${lang === "ar" ? "ملاحظات الفاتورة:" : "Invoice Notes:"}</strong> ${escapeHtml(invoice.notes)}</div>`
            : ""
        }

      </div>

      <div class="print-bottom-block">
        ${buildSignaturesQrRowHtml({
          rightLabel: lang === "ar" ? "توقيع المحاسب / إدارة الحسابات" : "Accounting Officer Signature",
          centerLabel: lang === "ar" ? "توقيع العميل / المستلم" : "Customer Signature",
          office,
          lang,
          showStamp: true,
          bottomQrHtml: qrSlots.bottomQrHtml,
        })}
        ${buildOfficeFooterHtml(office, lang)}
      </div>
    </div>
  `;

  return wrapA4Document({
    title: `${invoice.code} - ${lang === "ar" ? "فاتورة" : "Invoice"}`,
    lang,
    bodyHtml,
    templateId: "invoice",
    docType: "invoice",
    isNoBreakdown,
  });
}

export function buildQuotePrintHtml(params: {
  quote: QuoteRecord;
  customerName: string;
  customerPhone?: string;
  requestCode: string;
  office?: (Partial<OfficeProfile> & { taxNumber?: string | null; iban?: string | null }) | null;
  lang: Lang;
}): string {
  const { quote, customerName, customerPhone, requestCode, office, lang } = params;
  const officeTax = office?.taxNumber || office?.settings?.financeSettings?.officeTaxNumber || null;
  const isNoBreakdown = normalizeTaxMode(quote.taxMode) === "NO_BREAKDOWN";
  const vatRate = isNoBreakdown ? 0 : (quote.vatRate ?? 15);
  const exemptGovFees = quote.exemptGovFeesSar ?? 0;
  const baseAmt = isNoBreakdown
    ? quote.amountSar
    : quote.baseAmountSar !== undefined
    ? quote.baseAmountSar
    : quote.vatIncluded
    ? Math.round(((Math.max(0, quote.amountSar - exemptGovFees)) / (1 + vatRate / 100)) * 100) / 100
    : Math.max(0, quote.amountSar - exemptGovFees);
  const vatAmt = isNoBreakdown
    ? 0
    : quote.vatAmountSar !== undefined
    ? quote.vatAmountSar
    : quote.vatIncluded
    ? Math.max(0, Math.round((quote.amountSar - exemptGovFees - baseAmt) * 100) / 100)
    : 0;

  const quoteHash = computeVerificationHash(`QUO|${quote.code}|${quote.createdAt}|${quote.amountSar}`);
  const qrSlots = buildDocumentQrSlots({
    office,
    docKind: "voucher",
    docCode: quote.code,
    referencePayload: JSON.stringify({
      type: "WASIT_QUOTE",
      code: quote.code,
      office: office?.nameEn || "WASIT AL TAOUN",
      date: quote.createdAt.slice(0, 10),
      totalSar: quote.amountSar,
      vatSar: vatAmt,
      hash: quoteHash,
    }),
    label: `VERIFY-${quoteHash}`,
  });

  const bodyHtml = `
    <div class="sheet">
      <div>
        ${buildHeaderHtml({
          office,
          lang,
          docTitleAr: "عرض سعر رسمي لخدمات الاستقدام",
          docTitleEn: "Official Recruitment Price Quotation",
          docCode: quote.code,
          dateLabel: `${lang === "ar" ? "تاريخ العرض:" : "Quote Date:"} ${fmtDate(quote.createdAt, lang)}`,
          officeTaxNumber: officeTax,
          headerQrHtml: qrSlots.headerQrHtml,
        })}

        <div class="info-grid" style="margin-bottom:14px;">
          <div>
            <div class="info-item-label">${lang === "ar" ? "مُقدّم إلى العميل" : "Prepared For"}</div>
            <div class="info-item-value">${escapeHtml(customerName)}</div>
            ${customerPhone ? `<div class="doc-sub mono" dir="ltr">${escapeHtml(customerPhone)}</div>` : ""}
            ${
              quote.clientTaxNumber
                ? `<div class="doc-sub">${lang === "ar" ? "الرقم الضريبي للعميل:" : "Client VAT:"} <span class="mono" dir="ltr">${escapeHtml(quote.clientTaxNumber)}</span></div>`
                : ""
            }
          </div>
          <div>
            <div class="info-item-label">${lang === "ar" ? "رقم طلب الاستقدام" : "Recruitment Request"}</div>
            <div class="info-item-value mono" dir="ltr">${escapeHtml(requestCode)}</div>
          </div>
          <div>
            <div class="info-item-label">${lang === "ar" ? "صالح حتى تاريخ" : "Valid Until"}</div>
            <div class="info-item-value mono" dir="ltr">${escapeHtml(fmtDate(quote.validUntil, lang))}</div>
          </div>
          <div>
            <div class="info-item-label">${lang === "ar" ? "حالة العرض" : "Quote Status"}</div>
            <div class="info-item-value">${escapeHtml(localizeStatus(quote.status, lang))}</div>
          </div>
        </div>

        <div class="section-heading">${
          isNoBreakdown
            ? lang === "ar"
              ? "تفاصيل التسعير والإجمالي"
              : "Pricing & Total"
            : lang === "ar"
            ? "تفاصيل التسعير وضريبة القيمة المضافة"
            : "Pricing & VAT Breakdown"
        }</div>
        ${buildFinanceTaxItemsAndSummaryHtml({
          lang,
          requestCode,
          defaultItemLabelAr: "أتعاب الاستقدام",
          defaultItemLabelEn: "Recruitment Fee",
          lineItems: quote.lineItems,
          taxMode: quote.taxMode,
          customPerItemVat: quote.customPerItemVat,
          vatRate,
          baseAmt,
          exemptGovFees,
          vatAmt,
          grandTotal: quote.amountSar,
        })}

        ${
          quote.notes
            ? `<div class="notes-box" style="margin-top:12px;"><strong>${lang === "ar" ? "الشروط والملاحظات:" : "Terms & Notes:"}</strong> ${escapeHtml(quote.notes)}</div>`
            : ""
        }

      </div>

      <div class="print-bottom-block">
        ${buildSignaturesQrRowHtml({
          rightLabel: lang === "ar" ? "إدارة المبيعات والحسابات" : "Accounts & Sales Department",
          centerLabel: lang === "ar" ? "موافقة وتوقيع العميل" : "Client Approval & Signature",
          office,
          lang,
          showStamp: true,
          bottomQrHtml: qrSlots.bottomQrHtml,
        })}
        ${buildOfficeFooterHtml(office, lang)}
      </div>
    </div>
  `;

  return wrapA4Document({
    title: `${quote.code} - ${lang === "ar" ? "عرض سعر" : "Quotation"}`,
    lang,
    bodyHtml,
    templateId: "quote",
    docType: "quote",
    isNoBreakdown,
  });
}

export function buildVoucherPrintHtml(params: {
  voucher: VoucherRecord;
  linkedInvoice?: InvoiceRecord | null;
  office?: (Partial<OfficeProfile> & { taxNumber?: string | null; iban?: string | null }) | null;
  lang: Lang;
}): string {
  const { voucher, linkedInvoice, office, lang } = params;
  const isReceipt = voucher.type === "RECEIPT";
  const remaining = linkedInvoice ? Math.max(0, linkedInvoice.totalAmountSar - linkedInvoice.paidAmountSar) : null;
  const officeTax = office?.taxNumber || office?.settings?.financeSettings?.officeTaxNumber || null;

  const voucherHash = computeVerificationHash(`VCH|${voucher.code}|${voucher.type}|${voucher.createdAt}|${voucher.amountSar}`);
  const qrSlots = buildDocumentQrSlots({
    office,
    docKind: "voucher",
    docCode: voucher.code,
    referencePayload: JSON.stringify({
      type: "WASIT_VOUCHER",
      code: voucher.code,
      voucherType: voucher.type,
      office: office?.nameEn || "WASIT AL TAOUN",
      ref: voucher.referenceNo || voucher.code,
      date: voucher.createdAt.slice(0, 10),
      amountSar: voucher.amountSar,
      hash: voucherHash,
    }),
    label: `VERIFY-${voucherHash}`,
  });

  const bodyHtml = `
    <div class="sheet">
      <div>
        ${buildHeaderHtml({
          office,
          lang,
          docTitleAr: isReceipt ? "سند قبض مالي رسمي" : "سند صرف مالي رسمي",
          docTitleEn: isReceipt ? "Official Receipt Voucher" : "Official Payment Voucher",
          docCode: voucher.code,
          dateLabel: `${lang === "ar" ? "تاريخ السند:" : "Voucher Date:"} ${fmtDateTime(voucher.createdAt, lang)}`,
          officeTaxNumber: officeTax,
          headerQrHtml: qrSlots.headerQrHtml,
        })}

        <div class="info-grid" style="margin-bottom:14px;">
          <div>
            <div class="info-item-label">${isReceipt ? (lang === "ar" ? "استلمنا من السيد / السادة" : "Received From") : (lang === "ar" ? "صُرف إلى" : "Paid To")}</div>
            <div class="info-item-value">${escapeHtml(voucher.partyName)}</div>
          </div>
          <div>
            <div class="info-item-label">${lang === "ar" ? "قيمة السند" : "Voucher Amount"}</div>
            <div class="info-item-value mono" dir="ltr" style="font-size:17px;color:${isReceipt ? "#047857" : "#BE123C"};">
              ${escapeHtml(fmtSar(voucher.amountSar, lang))}
            </div>
          </div>
          <div>
            <div class="info-item-label">${lang === "ar" ? "طريقة الدفع" : "Payment Method"}</div>
            <div class="info-item-value">${escapeHtml(localizeStatus(voucher.method, lang))}</div>
          </div>
          <div>
            <div class="info-item-label">${lang === "ar" ? "الرقم المرجعي / رقم السند" : "Reference / Voucher #"}</div>
            <div class="info-item-value mono" dir="ltr">${escapeHtml(voucher.referenceNo || voucher.code)}</div>
          </div>
          ${
            voucher.operationNo
              ? `<div>
                  <div class="info-item-label">${lang === "ar" ? "رقم العملية التلقائي" : "Operation No."}</div>
                  <div class="info-item-value mono" dir="ltr" style="color:#0F766E;">${escapeHtml(voucher.operationNo)}</div>
                </div>`
              : ""
          }
          ${
            voucher.responsibleEmployeeName
              ? `<div>
                  <div class="info-item-label">${lang === "ar" ? "الموظف المسؤول" : "Responsible Employee"}</div>
                  <div class="info-item-value">${escapeHtml(voucher.responsibleEmployeeName)}</div>
                </div>`
              : ""
          }
          <div style="grid-column: span 2;">
            <div class="info-item-label">${lang === "ar" ? "وذلك عن (البيان)" : "Description"}</div>
            <div class="info-item-value" style="font-weight:600;">${escapeHtml(voucher.description)}</div>
          </div>
          ${
            voucher.methodNote || voucher.paymentNotes
              ? `<div style="grid-column: span 2;">
                  <div class="info-item-label">${lang === "ar" ? "ملاحظة / توضيح طريقة الدفع" : "Method Note"}</div>
                  <div class="info-item-value" style="font-weight:600;color:#0F766E;">${escapeHtml(voucher.methodNote || voucher.paymentNotes || "")}</div>
                </div>`
              : ""
          }
        </div>

        ${
          linkedInvoice
            ? `
          <div class="section-heading">${lang === "ar" ? `ملخص الفاتورة المرتبطة (${linkedInvoice.code})` : `Linked Invoice Summary (${linkedInvoice.code})`}</div>
          <div class="summary-cards">
            <div class="summary-card">
              <div class="summary-label">${lang === "ar" ? "إجمالي الفاتورة" : "Invoice Total"}</div>
              <div class="summary-value" dir="ltr">${escapeHtml(fmtSar(linkedInvoice.totalAmountSar, lang))}</div>
            </div>
            <div class="summary-card paid">
              <div class="summary-label">${lang === "ar" ? "إجمالي المدفوع" : "Total Paid"}</div>
              <div class="summary-value" dir="ltr">${escapeHtml(fmtSar(linkedInvoice.paidAmountSar, lang))}</div>
            </div>
            <div class="summary-card ${remaining && remaining > 0 ? "remaining" : "remaining-zero"}">
              <div class="summary-label">${lang === "ar" ? "المبلغ المتبقي" : "Remaining Balance"}</div>
              <div class="summary-value" dir="ltr">${escapeHtml(fmtSar(remaining || 0, lang))}</div>
            </div>
          </div>
        `
            : ""
        }

      </div>

      <div class="print-bottom-block">
        ${buildSignaturesQrRowHtml({
          rightLabel: lang === "ar" ? "أمين الصندوق / المحاسب" : "Cashier / Accountant",
          centerLabel: isReceipt
            ? lang === "ar"
              ? "توقيع المسلم"
              : "Payer Signature"
            : lang === "ar"
              ? "توقيع المستلم"
              : "Recipient Signature",
          office,
          lang,
          showStamp: true,
          bottomQrHtml: qrSlots.bottomQrHtml,
        })}
        ${buildOfficeFooterHtml(office, lang)}
      </div>
    </div>
  `;

  return wrapA4Document({
    title: `${voucher.code} - ${isReceipt ? (lang === "ar" ? "سند قبض" : "Receipt Voucher") : (lang === "ar" ? "سند صرف" : "Payment Voucher")}`,
    lang,
    bodyHtml,
    templateId: "voucher",
    docType: "receipt",
  });
}

export interface AnalyticsPrintCustomization {
  reportTitle?: string;
  subtitle?: string;
  executiveSummary?: string;
  tableCaption?: string;
  footerNote?: string;
  showKpis?: boolean;
  showPipeline?: boolean;
  showFinance?: boolean;
  showDistributions?: boolean;
  showStaffTable?: boolean;
  showDelegateSla?: boolean;
  showStamp?: boolean;
}

export function buildAnalyticsReportPrintHtml(params: {
  office: OfficeProfile;
  offersMetrics: { totalOffers: number; acceptedOffers: number; acceptanceRate: number };
  finance: { totalInvoicedSar: number; totalCollectedSar: number; totalExpensesSar: number; cashSurplusSar?: number } | null;
  requestsByStatus: Record<string, number>;
  candidatesByStatus: Record<string, number>;
  proceduresByStage: Record<string, number>;
  employeePerformance: Array<{
    id: string;
    fullName: string;
    role: string;
    requestsAssigned: number;
    offersCreated: number;
    interviewsCoordinated?: number;
    proceduresHandled: number;
    auditActions: number;
  }>;
  delegatePerformance?: Array<{
    id: string;
    fullName: string;
    country: string | null;
    totalProcedures: number;
    onTimeCount: number;
    overdueCount: number;
    unresponsiveCount: number;
    handedOverCount: number;
    complianceRate: number;
  }>;
  pipelineFunnel?: Array<{ key: string; labelAr: string; labelEn: string; count: number }>;
  vitalKpis?: {
    totalErq: number;
    totalBookedAaq: number;
    totalInProgressIpq: number;
    totalDeliveredDhq: number;
    totalRemainingRuq: number;
    slaComplianceRate: number;
  };
  periodLabel?: string;
  hideFinancialAmounts?: boolean;
  customization?: AnalyticsPrintCustomization;
  lang: Lang;
}): string {
  const {
    office,
    offersMetrics,
    finance,
    requestsByStatus,
    candidatesByStatus,
    proceduresByStage,
    employeePerformance,
    delegatePerformance,
    pipelineFunnel,
    vitalKpis,
    periodLabel,
    hideFinancialAmounts,
    customization,
    lang,
  } = params;

  const vis = {
    kpis: customization?.showKpis ?? true,
    pipeline: customization?.showPipeline ?? true,
    finance: (customization?.showFinance ?? true) && !hideFinancialAmounts && finance !== null,
    distributions: customization?.showDistributions ?? true,
    staffTable: customization?.showStaffTable ?? true,
    delegateSla: customization?.showDelegateSla ?? true,
    stamp: customization?.showStamp ?? office.settings?.reportSettings?.features?.officialStampDefaultOn ?? true,
  };

  const cashSurplus = finance ? (finance.cashSurplusSar ?? finance.totalCollectedSar - finance.totalExpensesSar) : 0;
  const docTitle =
    customization?.reportTitle?.trim() ||
    (lang === "ar" ? "تقرير الأداء التشغيلي والمالي الشامل" : "Comprehensive Operations & Finance Report");
  const subtitleText =
    customization?.subtitle?.trim() ||
    periodLabel ||
    (lang === "ar" ? "تقرير تحليلي معتمد — مكتب وسيط التعاون للاستقدام" : "Certified Analytics Report — WASIT AL TAOUN");

  const renderDist = (title: string, map: Record<string, number>) => `
    <div class="dist-card">
      <div class="dist-title">${escapeHtml(title)}</div>
      ${Object.entries(map)
        .map(
          ([k, v]) => `
        <div class="dist-row">
          <span>${escapeHtml(localizeStatus(k, lang))}</span>
          <span class="mono" dir="ltr" style="font-weight:700;">${escapeHtml(v)}</span>
        </div>`
        )
        .join("")}
    </div>
  `;

  const empRows = employeePerformance
    .map(
      (e) => `
      <tr>
        <td style="font-weight:700;">${escapeHtml(e.fullName)}</td>
        <td>${escapeHtml(localizeRole(e.role, lang))}</td>
        <td class="mono" dir="ltr" style="text-align:center;">${e.requestsAssigned}</td>
        <td class="mono" dir="ltr" style="text-align:center;">${e.offersCreated}</td>
        <td class="mono" dir="ltr" style="text-align:center;">${e.proceduresHandled}</td>
        <td class="mono" dir="ltr" style="text-align:center;font-weight:700;color:#0F766E;">${e.auditActions}</td>
      </tr>`
    )
    .join("");

  const funnelHtml =
    vis.pipeline && pipelineFunnel && pipelineFunnel.length > 0
      ? `
      <div class="section-heading">${lang === "ar" ? "قمع مراحل الاستقدام والتحويل" : "End-to-End Recruitment Pipeline Funnel"}</div>
      <div class="pipeline-grid-6">
        ${pipelineFunnel
          .map(
            (st, i) => `
          <div style="border:1px solid #E2E8F0;border-radius:6px;padding:8px 6px;background:${
            i === pipelineFunnel.length - 1 ? "#ECFDF5" : "#F8FAFC"
          };text-align:center;">
            <div style="font-size:10px;color:#475569;font-weight:700;min-height:26px;">${escapeHtml(lang === "ar" ? st.labelAr : st.labelEn)}</div>
            <div class="mono" dir="ltr" style="font-size:16px;font-weight:800;color:${
              i === pipelineFunnel.length - 1 ? "#047857" : "#17243A"
            };margin-top:4px;">${st.count}</div>
          </div>`
          )
          .join("")}
      </div>`
      : "";

  const delegateRows =
    vis.delegateSla && delegatePerformance && delegatePerformance.length > 0
      ? `
      <div class="section-heading">${lang === "ar" ? "التزام المناديب بمدد الإنجاز (SLA)" : "External Delegate SLA Compliance"}</div>
      <table>
        <thead>
          <tr>
            <th>${lang === "ar" ? "المندوب" : "Delegate"}</th>
            <th>${lang === "ar" ? "الدولة" : "Country"}</th>
            <th style="text-align:center;">${lang === "ar" ? "الإجراءات" : "Procedures"}</th>
            <th style="text-align:center;">${lang === "ar" ? "في الموعد" : "On Time"}</th>
            <th style="text-align:center;">${lang === "ar" ? "متأخر / عدم رد" : "Overdue / Unresp."}</th>
            <th style="text-align:center;">${lang === "ar" ? "نسبة الالتزام" : "Compliance"}</th>
          </tr>
        </thead>
        <tbody>
          ${delegatePerformance
            .map(
              (d) => `
            <tr>
              <td style="font-weight:700;">${escapeHtml(d.fullName)}</td>
              <td>${escapeHtml(d.country || "—")}</td>
              <td class="mono" dir="ltr" style="text-align:center;">${d.totalProcedures}</td>
              <td class="mono" dir="ltr" style="text-align:center;color:#047857;font-weight:700;">${d.onTimeCount}</td>
              <td class="mono" dir="ltr" style="text-align:center;color:${d.overdueCount > 0 ? "#BE123C" : "#64748B"};font-weight:700;">${d.overdueCount} (${d.unresponsiveCount})</td>
              <td class="mono" dir="ltr" style="text-align:center;font-weight:800;color:#0F766E;">${d.complianceRate}%</td>
            </tr>`
            )
            .join("")}
        </tbody>
      </table>`
      : "";

  const analyticsQrSlots = buildDocumentQrSlots({
    office,
    docKind: "report",
    docCode: `RPT-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}`,
    referencePayload: JSON.stringify({
      type: "WASIT_ANALYTICS_REPORT",
      office: office?.nameEn || "WASIT AL TAOUN",
      date: new Date().toISOString().slice(0, 10),
      title: docTitle,
    }),
    compactSizeOverride: 82,
  });

  const bodyHtml = `
    <div class="sheet">
      <div>
        ${buildHeaderHtml({
          office,
          lang,
          docTitleAr: docTitle,
          docTitleEn: docTitle,
          dateLabel: fmtDateTime(new Date().toISOString(), lang),
          headerQrHtml: analyticsQrSlots.headerQrHtml,
        })}

        <div style="font-size:12px;color:#475569;margin-bottom:12px;">${escapeHtml(subtitleText)}</div>

        ${
          customization?.executiveSummary?.trim()
            ? `<div class="notes-box" style="margin-bottom:14px;background:#F8FAFC;">
                 <div style="font-weight:800;color:#17243A;margin-bottom:4px;">${lang === "ar" ? "الملخص التنفيذي وملاحظات الإدارة:" : "Executive Summary & Management Notes:"}</div>
                 <div style="white-space:pre-wrap;">${escapeHtml(customization.executiveSummary)}</div>
               </div>`
            : ""
        }

        ${
          vis.kpis
            ? `
          <div class="kpi-grid-4">
            <div class="kpi-box">
              <div class="kpi-label">${lang === "ar" ? "نسبة قبول العروض" : "Offer Acceptance"}</div>
              <div class="kpi-val" dir="ltr" style="color:#0F766E;">${offersMetrics.acceptanceRate}%</div>
              <div class="doc-sub mono" dir="ltr">${offersMetrics.acceptedOffers} / ${offersMetrics.totalOffers}</div>
            </div>
            <div class="kpi-box">
              <div class="kpi-label">${lang === "ar" ? "الأعداد الفعلية / المسلّم" : "Effective / Delivered"}</div>
              <div class="kpi-val" dir="ltr">${vitalKpis ? `${vitalKpis.totalErq} / ${vitalKpis.totalDeliveredDhq}` : "—"}</div>
              <div class="doc-sub mono" dir="ltr">${vitalKpis ? `IPQ: ${vitalKpis.totalInProgressIpq} · RUQ: ${vitalKpis.totalRemainingRuq}` : ""}</div>
            </div>
            ${
              vis.finance && finance
                ? `
              <div class="kpi-box">
                <div class="kpi-label">${lang === "ar" ? "المفوتر / المحصّل" : "Invoiced / Collected"}</div>
                <div class="kpi-val" dir="ltr" style="font-size:13.5px;color:#047857;">${escapeHtml(fmtSar(finance.totalCollectedSar, lang))}</div>
                <div class="doc-sub mono" dir="ltr">${escapeHtml(fmtSar(finance.totalInvoicedSar, lang))}</div>
              </div>
              <div class="kpi-box">
                <div class="kpi-label">${lang === "ar" ? "الفائض النقدي التشغيلي" : "Operational Cash Surplus"}</div>
                <div class="kpi-val" dir="ltr">${escapeHtml(fmtSar(cashSurplus, lang))}</div>
                <div class="doc-sub">${lang === "ar" ? "التحصيل − المصروفات (تدفق نقدي)" : "Collected − Expenses"}</div>
              </div>`
                : `
              <div class="kpi-box">
                <div class="kpi-label">${lang === "ar" ? "الالتزام بـ SLA" : "SLA Compliance"}</div>
                <div class="kpi-val" dir="ltr" style="color:#0F766E;">${vitalKpis?.slaComplianceRate ?? 100}%</div>
              </div>
              <div class="kpi-box">
                <div class="kpi-label">${lang === "ar" ? "المؤشرات المالية" : "Financial Figures"}</div>
                <div class="kpi-val" style="font-size:12px;color:#64748B;">${lang === "ar" ? "محجوب وفق الصلاحية" : "Masked by RBAC"}</div>
              </div>`
            }
          </div>`
            : ""
        }

        ${funnelHtml}

        ${
          vis.distributions
            ? `
          <div class="dist-grid-3">
            ${renderDist(lang === "ar" ? "توزيع حالات الطلبات" : "Requests by Status", requestsByStatus)}
            ${renderDist(lang === "ar" ? "توزيع حالات المرشحين" : "Candidates by Status", candidatesByStatus)}
            ${renderDist(lang === "ar" ? "مراحل الإجراءات الخارجية" : "Procedures by Stage", proceduresByStage)}
          </div>`
            : ""
        }

        ${
          vis.staffTable
            ? `
          <div class="section-heading">${lang === "ar" ? "تقرير أداء فريق العمل" : "Staff Performance Report"}</div>
          ${customization?.tableCaption?.trim() ? `<div style="font-size:11px;color:#64748B;margin-bottom:6px;">${escapeHtml(customization.tableCaption)}</div>` : ""}
          <table>
            <thead>
              <tr>
                <th>${lang === "ar" ? "الموظف" : "Employee"}</th>
                <th>${lang === "ar" ? "المسمى الوظيفي" : "Role"}</th>
                <th style="text-align:center;">${lang === "ar" ? "الطلبات" : "Requests"}</th>
                <th style="text-align:center;">${lang === "ar" ? "العروض" : "Offers"}</th>
                <th style="text-align:center;">${lang === "ar" ? "الإجراءات" : "Procedures"}</th>
                <th style="text-align:center;">${lang === "ar" ? "عمليات التدقيق" : "Audited Ops"}</th>
              </tr>
            </thead>
            <tbody>${empRows}</tbody>
          </table>`
            : ""
        }

        ${delegateRows}

        ${
          customization?.footerNote?.trim()
            ? `<div class="notes-box" style="margin-top:10px;">${escapeHtml(customization.footerNote)}</div>`
            : ""
        }

      </div>

      <div class="print-bottom-block">
        ${buildSignaturesQrRowHtml({
          rightLabel: lang === "ar" ? "إدارة التقارير والعمليات" : "Operations & Reporting",
          centerLabel: lang === "ar" ? "اعتماد الإدارة العامة" : "General Manager Approval",
          office,
          lang,
          showStamp: vis.stamp,
          bottomQrHtml: analyticsQrSlots.bottomQrHtml,
        })}
        ${buildOfficeFooterHtml(office, lang)}
      </div>
    </div>
  `;

  return wrapA4Document({
    title: docTitle,
    lang,
    bodyHtml,
    templateId: "analytics_report",
    docType: "analytics",
  });
}

export function buildLetterheadReportPrintHtml(params: {
  office: OfficeProfile;
  title: string;
  refNumber: string;
  reportDate: string;
  hijriDate?: string;
  subject?: string;
  recipient: string;
  signatoryName: string;
  signatoryTitle: string;
  showLetterhead?: boolean;
  showStamp?: boolean;
  showSignature?: boolean;
  showFooter?: boolean;
  customFooterAr?: string;
  customFooterEn?: string;
  blocks: CustomReportBlock[];
  lang: Lang;
}): string {
  const {
    office,
    title,
    refNumber,
    reportDate,
    hijriDate,
    subject,
    recipient,
    signatoryName,
    signatoryTitle,
    showLetterhead = true,
    showStamp = true,
    showSignature = true,
    showFooter = true,
    customFooterAr,
    customFooterEn,
    blocks,
    lang,
  } = params;

  const blocksHtml = blocks
    .map((blk) => {
      if (blk.blockType === "TABLE" && Array.isArray(blk.tableHeaders) && Array.isArray(blk.tableRows)) {
        const headers = blk.tableHeaders.map((h) => `<th>${escapeHtml(h)}</th>`).join("");
        const rows = blk.tableRows
          .map(
            (row) =>
              `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join("")}</tr>`
          )
          .join("");
        return `
          <div style="margin:14px 0;">
            ${blk.text?.trim() ? `<div class="section-heading" style="margin-bottom:6px;">${escapeHtml(blk.text)}</div>` : ""}
            <table>
              <thead><tr>${headers}</tr></thead>
              <tbody>${rows}</tbody>
            </table>
          </div>
        `;
      }

      const safeColor = /^#[0-9a-fA-F]{3,8}$/.test((blk.color || "").trim())
        ? blk.color.trim()
        : "#17243A";
      const safeAlign = ["right", "center", "left", "justify"].includes(blk.align)
        ? blk.align
        : "right";
      const safeFontSize = Math.min(40, Math.max(10, Math.round(Number(blk.fontSize) || 15)));
      const style = [
        `font-size:${safeFontSize}px`,
        `color:${safeColor}`,
        `font-weight:${blk.bold ? 700 : 400}`,
        `font-style:${blk.italic ? "italic" : "normal"}`,
        `text-decoration:${blk.underline ? "underline" : "none"}`,
        `text-align:${safeAlign}`,
        "line-height:1.85",
        "margin-bottom:12px",
      ].join(";");

      const lines = (blk.text || "").split("\n").filter((l) => l.trim().length > 0);
      if (blk.listType === "bullet") {
        return `<ul style="${style};padding-inline-start:22px;">${lines.map((l) => `<li>${escapeHtml(l)}</li>`).join("")}</ul>`;
      }
      if (blk.listType === "number") {
        return `<ol style="${style};padding-inline-start:22px;">${lines.map((l) => `<li>${escapeHtml(l)}</li>`).join("")}</ol>`;
      }
      return `<div style="${style};white-space:pre-wrap;">${escapeHtml(blk.text || "")}</div>`;
    })
    .join("");

  const customOfficeFooter = showFooter
    ? customFooterAr || customFooterEn
      ? `<div class="footer-bar">
           <div class="footer-grid">
             <div>${escapeHtml(customFooterAr || office.addressAr || "")}</div>
             <div dir="ltr">${escapeHtml(customFooterEn || office.addressEn || "")}</div>
           </div>
         </div>`
      : buildOfficeFooterHtml(office, lang)
    : "";

  const letterQr = buildDocumentQrSlots({
    office,
    docKind: "report",
    docCode: refNumber || "RT-DOC",
    referencePayload: JSON.stringify({
      type: "WASIT_OFFICIAL_LETTER",
      ref: refNumber || "RT-DOC",
      office: office.nameEn || "WASIT AL TAOUN",
      date: reportDate,
      hash: computeVerificationHash(`${refNumber}|${title}|${reportDate}`),
    }),
    label: refNumber ? `VERIFY-${refNumber}` : undefined,
    compactSizeOverride: 82,
  });

  const bodyHtml = `
    <div class="sheet">
      <div>
        ${
          showLetterhead
            ? buildHeaderHtml({
                office,
                lang,
                docTitleAr: "خطاب / تقرير رسمي",
                docTitleEn: "Official Office Letterhead Report",
                docCode: refNumber || undefined,
                dateLabel: reportDate || undefined,
                headerQrHtml: letterQr.headerQrHtml,
              })
            : ""
        }

        <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:10px;font-size:12px;margin-bottom:14px;padding:10px 14px;background:#F8FAFC;border:1px solid #E2E8F0;border-radius:6px;">
          <div><strong>${lang === "ar" ? "الرقم المرجعي:" : "Ref No:"}</strong> <span class="mono" dir="ltr">${escapeHtml(refNumber || "—")}</span></div>
          <div><strong>${lang === "ar" ? "التاريخ الميلادي:" : "Date:"}</strong> <span class="mono" dir="ltr">${escapeHtml(reportDate || "—")}</span></div>
          ${hijriDate ? `<div><strong>${lang === "ar" ? "التاريخ الهجري:" : "Hijri:"}</strong> <span class="mono">${escapeHtml(hijriDate)}</span></div>` : ""}
          ${recipient ? `<div style="width:100%;"><strong>${lang === "ar" ? "إلى / الجهة:" : "To:"}</strong> ${escapeHtml(recipient)}</div>` : ""}
          ${subject ? `<div style="width:100%;"><strong>${lang === "ar" ? "الموضوع:" : "Subject:"}</strong> ${escapeHtml(subject)}</div>` : ""}
        </div>

        <h1 style="text-align:center;font-size:20px;font-weight:800;color:#17243A;margin:18px 0 20px;">
          ${escapeHtml(title)}
        </h1>

        <div style="margin-bottom:28px;">
          ${blocksHtml}
        </div>

      </div>

      <div class="print-bottom-block">
        ${
          showSignature || showStamp || letterQr.bottomQrHtml
            ? buildSignaturesQrRowHtml({
                rightLabel: signatoryTitle || (lang === "ar" ? "إعداد وتحرير الخطاب" : "Prepared By"),
                rightSub: signatoryName || undefined,
                centerLabel: lang === "ar" ? "التوقيع والاعتماد الرسمي" : "Official Authorized Signature",
                office,
                lang,
                showStamp,
                bottomQrHtml: letterQr.bottomQrHtml,
              })
            : ""
        }
        ${customOfficeFooter}
      </div>
    </div>
  `;

  return wrapA4Document({
    title: title || "Official Report",
    lang,
    bodyHtml,
    templateId: "letterhead_report",
    docType: "letter",
  });
}

function resolveSafeBrandImageSrc(dataUrl: string | null | undefined, fallback: string): string {
  const clean = (dataUrl || "").trim();
  if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(clean)) {
    return clean;
  }
  return fallback;
}

export function buildRequestWorkOrderPrintHtml(params: {
  request: {
    code: string;
    status: string;
    priority: string;
    customerName: string;
    customerCode?: string;
    customerPhone?: string;
    customerPhoneMasked?: boolean;
    customerType: "INDIVIDUAL" | "COMPANY";
    location?: string | null;
    jobOrderDate?: string | null;
    assignedUserName: string;
    officerName?: string | null;
    notes?: string | null;
    createdAt: string;
    lineItems: Array<{
      id: string;
      profession: string;
      nationality: string;
      religion?: string | null;
      maxSalarySar?: number | null;
      requireGccExperience?: boolean;
      notes?: string | null;
      quantities: {
        orq: number;
        cq: number;
        erq: number;
        aaq: number;
        ipq: number;
        dhq: number;
        ruq: number;
      };
    }>;
    linkedCandidatesByLineItem?: Record<
      string,
      Array<{
        candidateCode: string;
        candidateName: string;
        candidateNationality: string;
        candidateProfession: string;
        candidateStatus: string;
        reservationCode?: string | null;
        procedureCode?: string | null;
        procedureStage?: string | null;
        visaNumber?: string | null;
      }>
    >;
  };
  office?: Partial<OfficeProfile> | null;
  lang: Lang;
  hideClientPhones?: boolean;
  hideFinancialAmounts?: boolean;
}): string {
  const { request, office, lang, hideClientPhones, hideFinancialAmounts } = params;
  const baseUrl = getBaseUrl();
  const logoSrc = resolveSafeBrandImageSrc(
    office?.logoDataUrl,
    `${baseUrl}/brand/wasit/wasit-logo-light.png`
  );
  const stampSrc = resolveSafeBrandImageSrc(office?.stampDataUrl, "");
  const officeAr = office?.nameAr || "مكتب وسيط التعاون للاستقدام";
  const officeEn = office?.nameEn || "WASIT AL TAOUN for Recruitment";

  const totals = request.lineItems.reduce(
    (acc, li) => {
      acc.orq += li.quantities.orq;
      acc.cq += li.quantities.cq;
      acc.erq += li.quantities.erq;
      acc.aaq += li.quantities.aaq;
      acc.ipq += li.quantities.ipq;
      acc.dhq += li.quantities.dhq;
      acc.ruq += li.quantities.ruq;
      return acc;
    },
    { orq: 0, cq: 0, erq: 0, aaq: 0, ipq: 0, dhq: 0, ruq: 0 }
  );

  const clientTypeLabel =
    request.customerType === "COMPANY"
      ? lang === "ar"
        ? "شركة / مؤسسة"
        : "Company"
      : lang === "ar"
        ? "فرد"
        : "Individual";

  const phoneDisplay =
    hideClientPhones || request.customerPhoneMasked
      ? lang === "ar"
        ? "محجوب وفق الصلاحيات"
        : "Masked by RBAC"
      : request.customerPhone || "—";

  const lineRows = request.lineItems
    .map((li, idx) => {
      const conds: string[] = [];
      if (li.religion) conds.push(li.religion);
      if (!hideFinancialAmounts && li.maxSalarySar) {
        conds.push(
          lang === "ar"
            ? `حد الراتب: ${li.maxSalarySar} ر.س`
            : `Max Salary: ${li.maxSalarySar} SAR`
        );
      }
      if (li.requireGccExperience) {
        conds.push(lang === "ar" ? "خبرة خليجية" : "GCC Exp.");
      }
      if (li.notes) conds.push(li.notes);

      return `
        <tr>
          <td class="mono" style="text-align:center;">${idx + 1}</td>
          <td>
            <div style="font-weight:700;color:#17243A;">${escapeHtml(li.profession)} — ${escapeHtml(li.nationality)}</div>
            ${conds.length > 0 ? `<div style="font-size:10.5px;color:#64748B;margin-top:2px;">${escapeHtml(conds.join(" · "))}</div>` : ""}
          </td>
          <td class="mono" style="text-align:center;">${li.quantities.orq}</td>
          <td class="mono" style="text-align:center;color:#64748B;">${li.quantities.cq}</td>
          <td class="mono" style="text-align:center;font-weight:700;">${li.quantities.erq}</td>
          <td class="mono" style="text-align:center;font-weight:700;color:#0F766E;">${li.quantities.aaq}</td>
          <td class="mono" style="text-align:center;color:#B45309;">${li.quantities.ipq}</td>
          <td class="mono" style="text-align:center;font-weight:700;color:#047857;">${li.quantities.dhq}</td>
          <td class="mono" style="text-align:center;font-weight:700;color:${li.quantities.ruq > 0 ? "#BE123C" : "#64748B"};">${li.quantities.ruq}</td>
        </tr>
      `;
    })
    .join("");

  const allLinked = Object.values(request.linkedCandidatesByLineItem || {}).flat();
  const linkedRows =
    allLinked.length > 0
      ? allLinked
          .map(
            (lc) => `
          <tr>
            <td class="mono" dir="ltr">${escapeHtml(lc.candidateCode)}</td>
            <td style="font-weight:700;">${escapeHtml(lc.candidateName)}</td>
            <td>${escapeHtml(lc.candidateProfession)} · ${escapeHtml(lc.candidateNationality)}</td>
            <td>${escapeHtml(localizeStatus(lc.candidateStatus, lang))}</td>
            <td>${lc.procedureStage ? escapeHtml(localizeStatus(lc.procedureStage, lang)) : "—"}</td>
            <td class="mono" dir="ltr">${escapeHtml(lc.visaNumber || lc.procedureCode || lc.reservationCode || "—")}</td>
          </tr>`
          )
          .join("")
      : `<tr><td colspan="6" style="text-align:center;color:#64748B;">${
          lang === "ar"
            ? "لا توجد مرشحات مرتبطة أو محجوزة على هذا الطلب حتى الآن."
            : "No linked or reserved candidates assigned to this request yet."
        }</td></tr>`;

  const bodyHtml = `
    <div class="sheet">
      <div>
        <div class="header-bar">
          <div class="brand-group">
            <img class="brand-logo" src="${escapeHtml(logoSrc)}" alt="${escapeHtml(officeAr)}" />
            <div>
              <div class="brand-title-ar">${escapeHtml(officeAr)}</div>
              <div class="brand-title-en" dir="ltr">${escapeHtml(officeEn)}</div>
            </div>
          </div>
          <div class="doc-meta-box">
            <div class="doc-type-title">${escapeHtml(lang === "ar" ? "أمر عمل وملخص طلب استقدام" : "Recruitment Request Work Order")}</div>
            <div class="doc-code" dir="ltr">${escapeHtml(request.code)}</div>
            <div class="doc-sub mono">${escapeHtml(fmtDateTime(new Date().toISOString(), lang))}</div>
          </div>
        </div>

        <div class="info-grid">
          <div>
            <div class="info-item-label">${lang === "ar" ? "العميل" : "Client"}</div>
            <div class="info-item-value">${escapeHtml(request.customerName)} <span style="font-size:11px;font-weight:600;color:#0F766E;">(${escapeHtml(clientTypeLabel)})</span></div>
            <div class="doc-sub mono" dir="ltr">${escapeHtml(phoneDisplay)}${request.customerCode ? ` · ${escapeHtml(request.customerCode)}` : ""}</div>
          </div>
          <div>
            <div class="info-item-label">${lang === "ar" ? "الموظف المسؤول" : "Assigned Staff"}</div>
            <div class="info-item-value">${escapeHtml(request.officerName || request.assignedUserName)}</div>
            <div class="doc-sub">${lang === "ar" ? "الموقع:" : "Location:"} ${escapeHtml(request.location || "—")}</div>
          </div>
          <div>
            <div class="info-item-label">${lang === "ar" ? "حالة الطلب والأولوية" : "Status & Priority"}</div>
            <div class="info-item-value">${escapeHtml(localizeStatus(request.status, lang))} · ${escapeHtml(localizeStatus(request.priority, lang))}</div>
          </div>
          <div>
            <div class="info-item-label">${lang === "ar" ? "تاريخ الطلب / الإنشاء" : "Order / Created Date"}</div>
            <div class="info-item-value mono" dir="ltr">${escapeHtml(request.jobOrderDate || fmtDate(request.createdAt, lang))}</div>
          </div>
        </div>

        <div style="display:grid;grid-template-columns:repeat(5,1fr);gap:8px;margin-bottom:16px;">
          <div class="kpi-box">
            <div class="kpi-label">${lang === "ar" ? "الفعلي" : "Net Needed"}</div>
            <div class="kpi-val">${totals.erq}</div>
          </div>
          <div class="kpi-box">
            <div class="kpi-label">${lang === "ar" ? "المحجوز" : "Allocated"}</div>
            <div class="kpi-val" style="color:#0F766E;">${totals.aaq}</div>
          </div>
          <div class="kpi-box">
            <div class="kpi-label">${lang === "ar" ? "قيد الإجراء" : "In Progress"}</div>
            <div class="kpi-val" style="color:#B45309;">${totals.ipq}</div>
          </div>
          <div class="kpi-box">
            <div class="kpi-label">${lang === "ar" ? "المسلّم" : "Delivered"}</div>
            <div class="kpi-val" style="color:#047857;">${totals.dhq}</div>
          </div>
          <div class="kpi-box">
            <div class="kpi-label">${lang === "ar" ? "المتبقي" : "Remaining"}</div>
            <div class="kpi-val" style="color:${totals.ruq > 0 ? "#BE123C" : "#64748B"};">${totals.ruq}</div>
          </div>
        </div>

        <div class="section-heading">${lang === "ar" ? "بنود طلب الاستقدام ومتابعة الأعداد" : "Request Line Items & Quotas"}</div>
        <table>
          <thead>
            <tr>
              <th style="text-align:center;width:32px;">#</th>
              <th>${lang === "ar" ? "البند / المهنة / الجنسية / الشروط" : "Line Item / Profession / Nationality / Conditions"}</th>
              <th style="text-align:center;">${lang === "ar" ? "المطلوب" : "Req."}</th>
              <th style="text-align:center;">${lang === "ar" ? "الملغي" : "Canc."}</th>
              <th style="text-align:center;">${lang === "ar" ? "الفعلي" : "Net"}</th>
              <th style="text-align:center;">${lang === "ar" ? "المحجوز" : "Alloc."}</th>
              <th style="text-align:center;">${lang === "ar" ? "قيد الإجراء" : "In Prog."}</th>
              <th style="text-align:center;">${lang === "ar" ? "المسلّم" : "Deliv."}</th>
              <th style="text-align:center;">${lang === "ar" ? "المتبقي" : "Rem."}</th>
            </tr>
          </thead>
          <tbody>${lineRows}</tbody>
        </table>

        <div class="section-heading">${lang === "ar" ? "المرشحون المرتبطون ومراحل الإجراءات الخارجية" : "Assigned Candidates & External Procedures"}</div>
        <table>
          <thead>
            <tr>
              <th>${lang === "ar" ? "الرمز" : "Code"}</th>
              <th>${lang === "ar" ? "اسم المرشح" : "Candidate Name"}</th>
              <th>${lang === "ar" ? "المهنة والجنسية" : "Role & Nationality"}</th>
              <th>${lang === "ar" ? "حالة المرشح" : "Candidate Status"}</th>
              <th>${lang === "ar" ? "مرحلة الإجراء الخارجي" : "External Procedure Stage"}</th>
              <th>${lang === "ar" ? "التأشيرة / المرجع" : "Visa / Ref"}</th>
            </tr>
          </thead>
          <tbody>${linkedRows}</tbody>
        </table>

        ${
          request.notes
            ? `<div class="notes-box"><strong>${lang === "ar" ? "ملاحظات الطلب:" : "Request Notes:"}</strong> ${escapeHtml(request.notes)}</div>`
            : ""
        }

      </div>

      <div class="print-bottom-block">
        <div class="signatures">
          <div class="sig-box">
            ${
              stampSrc
                ? `<div style="height:64px;display:flex;align-items:center;justify-content:center;margin-bottom:-28px;"><img src="${escapeHtml(stampSrc)}" alt="Official Stamp" style="max-height:64px;max-width:110px;object-fit:contain;opacity:0.9;" /></div>`
                : ""
            }
            <div class="sig-line">${lang === "ar" ? "اعتماد وختم المكتب الرسمي" : "Official Office Approval & Stamp"}</div>
          </div>
          <div class="sig-box">
            <div class="sig-line">${lang === "ar" ? "توقيع الموظف المسؤول" : "Assigned Officer Signature"}</div>
          </div>
        </div>
        ${buildOfficeFooterHtml(office, lang)}
      </div>
    </div>
  `;

  return wrapA4Document({
    title: `${request.code} - ${lang === "ar" ? "أمر عمل طلب استقدام" : "Recruitment Request Sheet"}`,
    lang,
    bodyHtml,
    templateId: "work_order",
    docType: "letter",
  });
}

/**
 * Triggers native browser printing on the preview iframe and detects whether
 * the browser's iframe sandbox silently blocked `print()` (missing allow-modals).
 */
export function triggerIframePrint(iframeEl: HTMLIFrameElement | null): "printed" | "blocked" {
  const win = iframeEl?.contentWindow;
  if (!win) return "blocked";
  let beforePrintFired = false;
  const onBeforePrint = () => {
    beforePrintFired = true;
  };
  try {
    win.addEventListener("beforeprint", onBeforePrint);
    win.focus();
    win.print();
  } catch {
    beforePrintFired = false;
  } finally {
    try {
      win.removeEventListener("beforeprint", onBeforePrint);
    } catch {
      // ignore
    }
  }
  return beforePrintFired ? "printed" : "blocked";
}

function sanitizeParsedPrintDocument(parsedDoc: Document): void {
  parsedDoc
    .querySelectorAll('script, iframe, object, embed, form, base, meta[http-equiv], link[rel="import"]')
    .forEach((el) => el.remove());
  parsedDoc.querySelectorAll("*").forEach((el) => {
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      const val = attr.value.trim().toLowerCase();
      if (name.startsWith("on") || name === "srcdoc") {
        el.removeAttribute(attr.name);
      } else if (
        (name === "href" || name === "src" || name === "xlink:href" || name === "action" || name === "formaction") &&
        (val.startsWith("javascript:") || val.startsWith("vbscript:") || val.startsWith("data:text/html"))
      ) {
        el.removeAttribute(attr.name);
      }
    }
  });
}

export function sanitizePrintPreviewHtml(html: string): string {
  if (!html || typeof html !== "string") return "";
  if (typeof DOMParser === "undefined") {
    return html
      .replace(/<\s*\/?\s*(script|iframe|object|embed|form|base)[^>]*>/gi, "")
      .replace(/\bon[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
      .replace(/(?:javascript|vbscript)\s*:/gi, "");
  }
  const parser = new DOMParser();
  const parsedDoc = parser.parseFromString(html, "text/html");
  sanitizeParsedPrintDocument(parsedDoc);
  return `<!DOCTYPE html>\n${parsedDoc.documentElement.outerHTML}`;
}

/**
 * Generates and downloads a real, high-DPI A4 PDF file directly in the browser.
 * Works reliably inside sandboxed preview iframes where `window.print()` is blocked.
 */
export async function downloadPdfFromPrintHtml(html: string, fileName: string): Promise<void> {
  const safeBase = fileName
    .replace(/\.(html|htm|pdf)$/i, "")
    .replace(/[^a-zA-Z0-9\u0600-\u06FF._-]/g, "_") || "document";
  const pdfName = `${safeBase}.pdf`;

  const logoDataUri = await getLogoDataUri();
  const parser = new DOMParser();
  const parsedDoc = parser.parseFromString(html, "text/html");
  sanitizeParsedPrintDocument(parsedDoc);
  const dir = parsedDoc.documentElement.getAttribute("dir") || parsedDoc.body.getAttribute("dir") || "rtl";
  const styleText = Array.from(parsedDoc.querySelectorAll("style"))
    .map((s) => s.textContent || "")
    .join("\n");

  const host = document.createElement("div");
  host.style.position = "fixed";
  host.style.left = "-12000px";
  host.style.top = "0";
  host.style.width = "794px";
  host.style.background = "#ffffff";
  host.style.pointerEvents = "none";
  host.style.zIndex = "-1";
  host.setAttribute("aria-hidden", "true");

  const styleEl = document.createElement("style");
  styleEl.textContent = styleText;
  host.appendChild(styleEl);

  const root = document.createElement("div");
  root.className = "print-doc pdf-export-mode";
  root.setAttribute("dir", dir);
  root.style.width = "794px";
  root.style.background = "#ffffff";
  root.style.overflow = "visible";
  root.innerHTML = parsedDoc.body.innerHTML;

  if (logoDataUri) {
    root.querySelectorAll("img").forEach((img) => {
      const src = img.getAttribute("src") || "";
      if (src.includes("wasit-logo-light.png")) {
        img.setAttribute("src", logoDataUri);
      }
    });
  }

  host.appendChild(root);
  document.body.appendChild(host);

  try {
    if ("fonts" in document) {
      try {
        await Promise.race([
          Promise.all([
            document.fonts.load('400 14px "Tajawal"'),
            document.fonts.load('500 14px "Tajawal"'),
            document.fonts.load('700 14px "Tajawal"'),
            document.fonts.load('800 14px "Tajawal"'),
            document.fonts.load('400 14px "Plus Jakarta Sans"'),
            document.fonts.load('700 14px "Plus Jakarta Sans"'),
            document.fonts.load('400 14px "IBM Plex Mono"'),
            document.fonts.load('700 14px "IBM Plex Mono"'),
          ]).then(() => document.fonts.ready),
          new Promise<void>((resolve) => setTimeout(resolve, 2500)),
        ]);
      } catch {
        // ignore font loading timeout
      }
    }

    const imgs = Array.from(root.querySelectorAll("img"));
    await Promise.all(
      imgs.map(
        (img) =>
          new Promise<void>((resolve) => {
            if (img.complete && img.naturalWidth > 0) {
              resolve();
              return;
            }
            const done = () => resolve();
            img.addEventListener("load", done, { once: true });
            img.addEventListener("error", done, { once: true });
            window.setTimeout(done, 1500);
          })
      )
    );

    const targetEl = (root.querySelector(".sheet") as HTMLElement | null) || root;
    const bottomEl = targetEl.querySelector(":scope > .print-bottom-block") as HTMLElement | null;

    // 1. Measure natural un-padded height first so multi-page reports never gain a blank spillover page
    targetEl.style.display = "block";
    targetEl.style.width = "794px";
    targetEl.style.maxWidth = "794px";
    targetEl.style.minHeight = "0";
    targetEl.style.height = "auto";
    targetEl.style.margin = "0";
    targetEl.style.padding = "0";
    targetEl.style.overflow = "visible";
    if (bottomEl) {
      bottomEl.style.marginTop = "10px";
      bottomEl.style.paddingTop = "6px";
      bottomEl.style.flexShrink = "0";
    }

    // Match @page { size: A4; margin: 10mm 12mm; }
    const pageWidthMm = 210;
    const pageHeightMm = 297;
    const marginXMm = 12;
    const marginYMm = 10;
    const contentWidthMm = pageWidthMm - marginXMm * 2; // 186mm
    const contentHeightMm = pageHeightMm - marginYMm * 2; // 277mm

    const captureWidth = 794;
    const pageContentHeightCssPx = Math.floor((captureWidth * contentHeightMm) / contentWidthMm);
    const naturalHeight = Math.ceil(targetEl.scrollHeight);

    // 2. Single-page reports anchor the footer cleanly to the bottom A4 margin via flex column + margin-top: auto
    const isSinglePage = naturalHeight <= pageContentHeightCssPx - 2;
    if (isSinglePage && bottomEl) {
      const targetSingleHeight = Math.max(naturalHeight, pageContentHeightCssPx - 2);
      targetEl.style.display = "flex";
      targetEl.style.flexDirection = "column";
      targetEl.style.minHeight = `${targetSingleHeight}px`;
      bottomEl.style.marginTop = "auto";
      bottomEl.style.paddingTop = "10px";
    }

    const captureHeight = isSinglePage
      ? Math.min(pageContentHeightCssPx, Math.ceil(targetEl.scrollHeight))
      : naturalHeight;

    // Measure atomic avoid-break blocks and keep-with-next headings in CSS px before rasterizing
    const targetRect = targetEl.getBoundingClientRect();
    const atomicSelector = [
      ".print-bottom-block",
      ".footer-bar",
      ".signatures-qr-row",
      ".signatures",
      ".qr-verify-card",
      ".header-bar",
      ".info-grid",
      ".summary-cards",
      ".summary-card",
      ".kpi-grid-4",
      ".kpi-box",
      ".dist-grid-3",
      ".dist-card",
      ".pipeline-grid-6",
      ".meta-card",
      ".notes-box",
      "tbody tr",
      "thead tr",
      "tfoot tr",
    ].join(", ");
    const headingSelector = "h1, h2, h3, h4, .section-heading, .dist-title";

    type BoxRange = { top: number; bottom: number; height: number; isBottomBlock: boolean };
    const avoidRanges: BoxRange[] = [];
    targetEl.querySelectorAll<HTMLElement>(atomicSelector).forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.height <= 0) return;
      const top = r.top - targetRect.top;
      const bottom = r.bottom - targetRect.top;
      avoidRanges.push({
        top,
        bottom,
        height: r.height,
        isBottomBlock: el.classList.contains("print-bottom-block"),
      });
    });

    type HeadingKeep = { top: number; keepUntil: number };
    const headingKeeps: HeadingKeep[] = [];
    targetEl.querySelectorAll<HTMLElement>(headingSelector).forEach((h) => {
      const hr = h.getBoundingClientRect();
      if (hr.height <= 0) return;
      const hTop = hr.top - targetRect.top;
      let keepUntil = hr.bottom - targetRect.top + 64;
      const next = h.nextElementSibling as HTMLElement | null;
      if (next) {
        const nr = next.getBoundingClientRect();
        if (next.tagName === "TABLE") {
          const firstRow = next.querySelector("tbody tr, thead tr") as HTMLElement | null;
          const frHeight = firstRow ? firstRow.getBoundingClientRect().height : 36;
          const thead = next.querySelector("thead") as HTMLElement | null;
          const thHeight = thead ? thead.getBoundingClientRect().height : 28;
          keepUntil = Math.max(keepUntil, nr.top - targetRect.top + thHeight + frHeight + 4);
        } else {
          keepUntil = Math.max(keepUntil, nr.top - targetRect.top + Math.min(nr.height, 96));
        }
      }
      headingKeeps.push({ top: hTop, keepUntil });
    });

    // Compute clean CSS-pixel page break positions
    const breakPointsCss: number[] = [0];
    if (captureHeight > pageContentHeightCssPx + 14) {
      let pageStart = 0;
      let guard = 0;
      while (pageStart + pageContentHeightCssPx < captureHeight && guard < 100) {
        guard += 1;
        let idealEnd = pageStart + pageContentHeightCssPx;
        let adjustedEnd = idealEnd;

        // 1. Push any indivisible block that would be sliced (prioritizing .print-bottom-block)
        let changed = true;
        let iter = 0;
        while (changed && iter < 12) {
          changed = false;
          iter += 1;
          for (const box of avoidRanges) {
            if (box.height > pageContentHeightCssPx - 8) continue;
            if (box.top > pageStart + 20 && box.top < adjustedEnd && box.bottom > adjustedEnd) {
              const candidate = Math.floor(box.top) - 2;
              if (candidate > pageStart + 20 && candidate < adjustedEnd) {
                adjustedEnd = candidate;
                changed = true;
              }
            }
          }
          // 2. Pull orphaned headings onto the next page with their following content
          for (const hk of headingKeeps) {
            if (hk.top > pageStart + 20 && hk.top < adjustedEnd && hk.keepUntil > adjustedEnd) {
              const candidate = Math.floor(hk.top) - 2;
              if (candidate > pageStart + 20 && candidate < adjustedEnd) {
                adjustedEnd = candidate;
                changed = true;
              }
            }
          }
        }

        if (adjustedEnd <= pageStart + 40) {
          adjustedEnd = idealEnd;
        }
        breakPointsCss.push(adjustedEnd);
        pageStart = adjustedEnd;
      }
    }
    breakPointsCss.push(captureHeight);

    const fontEmbedCSS = await getEmbeddedFontCss();

    const [{ toCanvas }, { jsPDF }] = await Promise.all([
      safeDynamicImport(() => import("html-to-image"), "html-to-image"),
      safeDynamicImport(() => import("jspdf"), "jspdf"),
    ]);

    const pixelRatio = 2;
    let canvas: HTMLCanvasElement;
    try {
      canvas = await toCanvas(targetEl, {
        width: captureWidth,
        height: captureHeight,
        pixelRatio,
        backgroundColor: "#ffffff",
        cacheBust: false,
        fontEmbedCSS,
      });
    } catch {
      canvas = await toCanvas(targetEl, {
        width: captureWidth,
        height: captureHeight,
        pixelRatio,
        backgroundColor: "#ffffff",
        cacheBust: false,
        skipFonts: true,
      });
    }

    const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4", compress: true });
    const scaleY = canvas.height / captureHeight;
    const imgWidthPx = canvas.width;

    for (let i = 0; i < breakPointsCss.length - 1; i++) {
      const cssStart = breakPointsCss[i];
      const cssEnd = breakPointsCss[i + 1];
      const pyStart = Math.max(0, Math.round(cssStart * scaleY));
      const pyEnd = Math.min(canvas.height, Math.round(cssEnd * scaleY));
      const sliceHeightPx = pyEnd - pyStart;
      if (sliceHeightPx <= 2) continue;

      const pageCanvas = document.createElement("canvas");
      pageCanvas.width = imgWidthPx;
      pageCanvas.height = sliceHeightPx;
      const ctx = pageCanvas.getContext("2d");
      if (ctx) {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, pageCanvas.width, pageCanvas.height);
        ctx.drawImage(canvas, 0, pyStart, imgWidthPx, sliceHeightPx, 0, 0, imgWidthPx, sliceHeightPx);
      }

      if (i > 0) pdf.addPage();
      const rawSliceMm = (sliceHeightPx * contentWidthMm) / imgWidthPx;
      const sliceHeightMm = Math.min(contentHeightMm, rawSliceMm);
      pdf.addImage(
        pageCanvas.toDataURL("image/png"),
        "PNG",
        marginXMm,
        marginYMm,
        contentWidthMm,
        sliceHeightMm,
        undefined,
        "FAST"
      );
    }

    pdf.save(pdfName);
  } finally {
    host.remove();
  }
}

export async function downloadPrintableHtml(html: string, fileName: string): Promise<void> {
  const safeHtml = sanitizePrintPreviewHtml(html);
  const logoDataUri = await getLogoDataUri();
  const finalHtml = logoDataUri
    ? safeHtml.replace(/https?:\/\/[^"']+\/brand\/wasit\/wasit-logo-light\.png|\/brand\/wasit\/wasit-logo-light\.png/g, logoDataUri)
    : safeHtml;
  const safeName = fileName.replace(/[^a-zA-Z0-9\u0600-\u06FF._-]/g, "_");
  const blob = new Blob([finalHtml], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = safeName.endsWith(".html") ? safeName : `${safeName}.html`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export interface CandidateComparisonPrintItem {
  code: string;
  fullName: string;
  nationality: string;
  profession: string;
  age: number;
  religion: string;
  experienceYears: number;
  gccExperience: boolean;
  skills: string[];
  expectedSalarySar: number;
  heightCm?: number | null;
  weightKg?: number | null;
  internalInterviewScore?: number | null;
  hasVideo: boolean;
  matchScore: number;
  matchReasonsAr: string[];
  matchReasonsEn: string[];
}

export function buildCandidateComparisonPrintHtml(params: {
  requestCode: string;
  customerName: string;
  lineItemProfession: string;
  lineItemNationality: string;
  candidates: CandidateComparisonPrintItem[];
  hideFinancialAmounts?: boolean;
  office?: Partial<OfficeProfile> | null;
  lang: Lang;
}): string {
  const {
    requestCode,
    customerName,
    lineItemProfession,
    lineItemNationality,
    candidates,
    hideFinancialAmounts,
    office,
    lang,
  } = params;

  const isAr = lang === "ar";
  const colHeaders = candidates
    .map(
      (c) => `
      <th style="width:${Math.floor(74 / Math.max(1, candidates.length))}%;text-align:center;vertical-align:top;">
        <div style="font-size:13px;font-weight:800;color:#17243A;">${escapeHtml(c.fullName)}</div>
        <div class="mono" dir="ltr" style="font-size:11px;color:#0F766E;margin-top:2px;">${escapeHtml(c.code)}</div>
        <div style="margin-top:5px;display:inline-block;padding:2px 8px;border-radius:999px;background:#F0F8F8;border:1px solid #0F766E;color:#0F766E;font-size:11px;font-weight:800;" dir="ltr">
          ${escapeHtml(String(c.matchScore))}% ${isAr ? "تطابق" : "Match"}
        </div>
      </th>`
    )
    .join("");

  const buildRow = (labelAr: string, labelEn: string, cells: string[]) => `
    <tr>
      <td style="font-weight:700;background:#F8FAFC;color:#17243A;width:26%;">${escapeHtml(isAr ? labelAr : labelEn)}</td>
      ${cells.map((html) => `<td style="text-align:center;">${html}</td>`).join("")}
    </tr>`;

  const rowsHtml = [
    buildRow(
      "الجنسية والمهنة",
      "Nationality & Profession",
      candidates.map((c) => `${escapeHtml(c.nationality)} · ${escapeHtml(c.profession)}`)
    ),
    buildRow(
      "العمر والديانة",
      "Age & Religion",
      candidates.map(
        (c) =>
          `<span class="mono" dir="ltr">${escapeHtml(String(c.age))}</span> ${isAr ? "سنة" : "yrs"} · ${escapeHtml(c.religion || "—")}`
      )
    ),
    buildRow(
      "سنوات الخبرة",
      "Experience",
      candidates.map(
        (c) =>
          `<span class="mono" dir="ltr">${escapeHtml(String(c.experienceYears))}</span> ${isAr ? "سنوات" : "yrs"}${
            c.gccExperience ? (isAr ? " · خبرة خليجية" : " · GCC Exp.") : ""
          }`
      )
    ),
    buildRow(
      "التقييم الداخلي",
      "Internal Score",
      candidates.map((c) =>
        typeof c.internalInterviewScore === "number"
          ? `<span class="mono" dir="ltr" style="font-weight:700;color:#0F766E;">${escapeHtml(String(c.internalInterviewScore))}/100</span>`
          : "—"
      )
    ),
    ...(hideFinancialAmounts
      ? []
      : [
          buildRow(
            "الراتب المتوقع",
            "Expected Salary",
            candidates.map((c) =>
              c.expectedSalarySar > 0
                ? `<span class="mono" dir="ltr" style="font-weight:700;">${escapeHtml(fmtSar(c.expectedSalarySar, lang))}</span>`
                : "—"
            )
          ),
        ]),
    buildRow(
      "الطول / الوزن",
      "Height / Weight",
      candidates.map((c) =>
        c.heightCm || c.weightKg
          ? `<span class="mono" dir="ltr">${c.heightCm ? `${escapeHtml(String(c.heightCm))} cm` : "—"} / ${
              c.weightKg ? `${escapeHtml(String(c.weightKg))} kg` : "—"
            }</span>`
          : "—"
      )
    ),
    buildRow(
      "المهارات الأساسية",
      "Key Skills",
      candidates.map((c) =>
        c.skills && c.skills.length > 0 ? escapeHtml(c.skills.slice(0, 6).join("، ")) : "—"
      )
    ),
    buildRow(
      "فيديو تعريفي",
      "Intro Video",
      candidates.map((c) => (c.hasVideo ? (isAr ? "متوفر ✓" : "Available ✓") : isAr ? "غير متوفر" : "N/A"))
    ),
    buildRow(
      "نقاط التوافق مع الطلب",
      "Request Fit Highlights",
      candidates.map((c) => {
        const list = (isAr ? c.matchReasonsAr : c.matchReasonsEn).slice(0, 4);
        if (list.length === 0) return "—";
        return `<div style="text-align:${isAr ? "right" : "left"};font-size:11px;line-height:1.6;">${list
          .map((r) => `• ${escapeHtml(r)}`)
          .join("<br/>")}</div>`;
      })
    ),
  ].join("");

  const cmpQr = buildDocumentQrSlots({
    office,
    docKind: "candidateProposal",
    docCode: requestCode,
    referencePayload: JSON.stringify({
      type: "WASIT_CANDIDATE_COMPARISON",
      requestCode,
      candidatesCount: candidates.length,
      office: office?.nameEn || "WASIT AL TAOUN",
      date: new Date().toISOString().slice(0, 10),
    }),
    label: `PROPOSAL · ${requestCode}`,
    compactSizeOverride: 82,
  });

  const bodyHtml = `
    <div class="sheet">
      <div>
        ${buildHeaderHtml({
          office,
          lang,
          docTitleAr: "بطاقة مقارنة مرشحين للعميل",
          docTitleEn: "Client Candidate Comparison Sheet",
          docCode: requestCode,
          headerQrHtml: cmpQr.headerQrHtml,
        })}

        <div class="info-grid">
          <div>
            <div class="info-item-label">${isAr ? "العميل" : "Client"}</div>
            <div class="info-item-value">${escapeHtml(customerName)}</div>
          </div>
          <div>
            <div class="info-item-label">${isAr ? "رقم طلب الاستقدام" : "Request Code"}</div>
            <div class="info-item-value mono" dir="ltr">${escapeHtml(requestCode)}</div>
          </div>
          <div>
            <div class="info-item-label">${isAr ? "البند المطلوب" : "Requested Line"}</div>
            <div class="info-item-value">${escapeHtml(lineItemProfession)} · ${escapeHtml(lineItemNationality)}</div>
          </div>
          <div>
            <div class="info-item-label">${isAr ? "عدد المرشحين بالمقارنة" : "Candidates Compared"}</div>
            <div class="info-item-value mono" dir="ltr">${escapeHtml(String(candidates.length))}</div>
          </div>
        </div>

        <div class="section-heading">${
          isAr ? "جدول المقارنة التفصيلي للمرشحين المعتمدين" : "Approved Candidates Side-by-Side Comparison"
        }</div>
        <table>
          <thead>
            <tr>
              <th>${isAr ? "المعيار" : "Criterion"}</th>
              ${colHeaders}
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
        </table>

        <div class="notes-box" style="margin-top:12px;">
          <div style="font-weight:800;color:#17243A;margin-bottom:4px;">${
            isAr ? "ملاحظة هامة للعميل:" : "Important Client Notice:"
          }</div>
          <div>${
            isAr
              ? "تم إعداد هذه البطاقة للعميل الكريم مع حجب بيانات جواز السفر ومصدر السيرة الذاتية الخارجي حفاظاً على الخصوصية والحوكمة. لتأكيد اختيار مرشح أو طلب مقابلة عبر واتساب، يرجى التواصل مع مستشار الاستقدام في مكتب وسيط التعاون."
              : "Prepared exclusively for the client with passport numbers and external CV sources strictly masked for privacy and governance. To confirm a selection or request a WhatsApp interview, please contact your WASIT recruitment advisor."
          }</div>
        </div>
      </div>
      <div class="print-bottom-block">
        ${buildSignaturesQrRowHtml({
          rightLabel: isAr ? "مستشار المطابقة والاستقدام" : "Recruitment Advisor",
          centerLabel: isAr ? "اعتماد اختيار العميل" : "Client Selection Approval",
          office,
          lang,
          showStamp: true,
          bottomQrHtml: cmpQr.bottomQrHtml,
        })}
        ${buildOfficeFooterHtml(office, lang)}
      </div>
    </div>
  `;

  return wrapA4Document({
    title: isAr ? `مقارنة مرشحين — ${requestCode}` : `Candidate Comparison — ${requestCode}`,
    lang,
    bodyHtml,
    templateId: "candidate_comparison",
    docType: "cv",
  });
}

export function buildCustomerStatementPrintHtml(params: {
  customer: {
    code: string;
    name: string;
    customerType: string;
    city: string;
    phone: string;
    taxNumber?: string | null;
  };
  invoices: InvoiceRecord[];
  payments: PaymentRecord[];
  totals: { totalInvoicedSar: number; totalPaidSar: number; remainingSar: number };
  office?: (Partial<OfficeProfile> & { taxNumber?: string | null; iban?: string | null }) | null;
  showStamp?: boolean;
  lang: Lang;
}): string {
  const { customer, invoices, payments, totals, office, showStamp = true, lang } = params;
  const isAr = lang === "ar";

  const invRows =
    invoices.length > 0
      ? invoices
          .map(
            (i) => `
          <tr>
            <td class="mono" dir="ltr">${escapeHtml(i.code)}</td>
            <td class="mono" dir="ltr">${escapeHtml(fmtDate(i.createdAt, lang))}</td>
            <td class="mono" dir="ltr">${escapeHtml(fmtDate(i.dueDate, lang))}</td>
            <td>${escapeHtml(localizeStatus(i.status, lang))}</td>
            <td class="mono" dir="ltr" style="text-align:end;font-weight:700;">${escapeHtml(fmtSar(i.totalAmountSar, lang))}</td>
            <td class="mono" dir="ltr" style="text-align:end;color:#047857;font-weight:700;">${escapeHtml(fmtSar(i.paidAmountSar, lang))}</td>
          </tr>`
          )
          .join("")
      : `<tr><td colspan="6" style="text-align:center;color:#64748B;">${isAr ? "لا توجد فواتير مسجلة لهذا العميل" : "No invoices recorded"}</td></tr>`;

  const payRows =
    payments.length > 0
      ? payments
          .map(
            (p) => `
          <tr>
            <td class="mono" dir="ltr">${escapeHtml(p.code)}</td>
            <td class="mono" dir="ltr">${escapeHtml(fmtDate(p.createdAt, lang))}</td>
            <td>${escapeHtml(localizeStatus(p.method, lang))}</td>
            <td class="mono" dir="ltr">${escapeHtml(p.referenceNo || "—")}</td>
            <td class="mono" dir="ltr" style="text-align:end;font-weight:700;color:${p.isReversal ? "#BE123C" : "#047857"};">${p.isReversal ? "-" : ""}${escapeHtml(fmtSar(p.amountSar, lang))}</td>
          </tr>`
          )
          .join("")
      : `<tr><td colspan="5" style="text-align:center;color:#64748B;">${isAr ? "لا توجد دفعات مسجلة" : "No payments recorded"}</td></tr>`;

  const bodyHtml = `
    <div class="sheet">
      <div>
        ${buildHeaderHtml({
          office,
          lang,
          docTitleAr: "كشف حساب مالي للعميل",
          docTitleEn: "Client Financial Account Statement",
          docCode: customer.code,
        })}

        <div class="info-grid">
          <div>
            <div class="info-item-label">${isAr ? "العميل" : "Client"}</div>
            <div class="info-item-value">${escapeHtml(customer.name)}</div>
          </div>
          <div>
            <div class="info-item-label">${isAr ? "رقم الهاتف / المدينة" : "Phone / City"}</div>
            <div class="info-item-value mono" dir="ltr">${escapeHtml(customer.phone)} · ${escapeHtml(customer.city)}</div>
          </div>
          <div>
            <div class="info-item-label">${isAr ? "النوع" : "Client Type"}</div>
            <div class="info-item-value">${escapeHtml(customer.customerType === "COMPANY" ? (isAr ? "شركة / مؤسسة" : "Company") : (isAr ? "فرد" : "Individual"))}</div>
          </div>
          <div>
            <div class="info-item-label">${isAr ? "الرقم الضريبي للعميل" : "Client VAT Number"}</div>
            <div class="info-item-value mono" dir="ltr">${escapeHtml(customer.taxNumber || "—")}</div>
          </div>
        </div>

        <div class="summary-cards">
          <div class="summary-card">
            <div class="summary-label">${isAr ? "إجمالي المفوتر" : "Total Invoiced"}</div>
            <div class="summary-value" dir="ltr">${escapeHtml(fmtSar(totals.totalInvoicedSar, lang))}</div>
          </div>
          <div class="summary-card paid">
            <div class="summary-label">${isAr ? "إجمالي المدفوع" : "Total Collected"}</div>
            <div class="summary-value" dir="ltr">${escapeHtml(fmtSar(totals.totalPaidSar, lang))}</div>
          </div>
          <div class="summary-card ${totals.remainingSar > 0 ? "remaining" : "remaining-zero"}">
            <div class="summary-label">${isAr ? "الرصيد المتبقي" : "Remaining Balance"}</div>
            <div class="summary-value" dir="ltr">${escapeHtml(fmtSar(totals.remainingSar, lang))}</div>
          </div>
        </div>

        <div class="section-heading">${isAr ? "سجل الفواتير" : "Invoices"}</div>
        <table>
          <thead>
            <tr>
              <th>${isAr ? "الفاتورة" : "Invoice"}</th>
              <th>${isAr ? "الإصدار" : "Issued"}</th>
              <th>${isAr ? "الاستحقاق" : "Due"}</th>
              <th>${isAr ? "الحالة" : "Status"}</th>
              <th>${isAr ? "الإجمالي" : "Total"}</th>
              <th>${isAr ? "المدفوع" : "Paid"}</th>
            </tr>
          </thead>
          <tbody>${invRows}</tbody>
        </table>

        <div class="section-heading">${isAr ? "سجل الدفعات والقيود العكسية" : "Payments & Reversals"}</div>
        <table>
          <thead>
            <tr>
              <th>${isAr ? "الدفعة" : "Payment"}</th>
              <th>${isAr ? "التاريخ" : "Date"}</th>
              <th>${isAr ? "الطريقة" : "Method"}</th>
              <th>${isAr ? "المرجع" : "Reference"}</th>
              <th>${isAr ? "المبلغ" : "Amount"}</th>
            </tr>
          </thead>
          <tbody>${payRows}</tbody>
        </table>

      </div>
      <div class="print-bottom-block">
        <div class="signatures signatures-3" style="align-items:flex-end;">
          <div class="sig-box"><div class="sig-line">${isAr ? "إدارة الحسابات" : "Accounts Department"}</div></div>
          ${showStamp ? buildStampBlockHtml(office, lang) : "<div></div>"}
          <div class="sig-box"><div class="sig-line">${isAr ? "مصادقة العميل" : "Client Confirmation"}</div></div>
        </div>
        ${buildOfficeFooterHtml(office, lang)}
      </div>
    </div>
  `;

  return wrapA4Document({
    title: `${customer.code} - ${isAr ? "كشف حساب عميل" : "Client Statement"}`,
    lang,
    bodyHtml,
    templateId: "customer_statement",
    docType: "receipt",
  });
}

export function buildCustomer360PrintHtml(params: {
  customer: {
    code: string;
    customerType: string;
    name: string;
    nationalIdOrIqama?: string | null;
    crNumber?: string | null;
    phone: string;
    secondaryPhone?: string | null;
    email?: string | null;
    city: string;
    address?: string | null;
    taxNumber?: string | null;
    createdAt: string;
  };
  requests: Array<{ code: string; status: string; createdAt: string; erq: number; dhq: number }>;
  procedures: Array<{ code: string; stage: string; candidateName: string; updatedAt: string }>;
  financialSummary: { invoicedSar: number; paidSar: number } | null;
  linkedFamilyMembers?: Array<{ code: string; fullName: string; city: string }>;
  nominations?: Array<{
    code: string;
    candidateName: string;
    candidateCode: string;
    status: string;
    requestCode: string;
  }>;
  office?: Partial<OfficeProfile> | null;
  showStamp?: boolean;
  lang: Lang;
}): string {
  const {
    customer,
    requests,
    procedures,
    financialSummary,
    linkedFamilyMembers = [],
    nominations = [],
    office,
    showStamp = true,
    lang,
  } = params;
  const isAr = lang === "ar";

  const bodyHtml = `
    <div class="sheet">
      <div>
        ${buildHeaderHtml({
          office,
          lang,
          docTitleAr: "ملف العميل الشامل (360°)",
          docTitleEn: "Client 360° Profile Sheet",
          docCode: customer.code,
        })}

        <div class="info-grid">
          <div>
            <div class="info-item-label">${isAr ? "الاسم / المنشأة" : "Client Name"}</div>
            <div class="info-item-value">${escapeHtml(customer.name)}</div>
          </div>
          <div>
            <div class="info-item-label">${isAr ? "رقم الهوية / السجل" : "ID / C.R Number"}</div>
            <div class="info-item-value mono" dir="ltr">${escapeHtml(customer.crNumber || customer.nationalIdOrIqama || "—")}</div>
          </div>
          <div>
            <div class="info-item-label">${isAr ? "الهاتف" : "Phone"}</div>
            <div class="info-item-value mono" dir="ltr">${escapeHtml(customer.phone)}</div>
          </div>
          <div>
            <div class="info-item-label">${isAr ? "المدينة والعنوان" : "City & Address"}</div>
            <div class="info-item-value">${escapeHtml(customer.city)}${customer.address ? ` — ${escapeHtml(customer.address)}` : ""}</div>
          </div>
        </div>

        ${
          linkedFamilyMembers.length > 0
            ? `
          <div class="section-heading">${isAr ? "حسابات العائلة المرتبطة بنفس رقم الجوال" : "Linked Shared-Phone Family Accounts"}</div>
          <table>
            <thead>
              <tr>
                <th>${isAr ? "الكود" : "Code"}</th>
                <th>${isAr ? "الاسم" : "Name"}</th>
                <th>${isAr ? "المدينة" : "City"}</th>
              </tr>
            </thead>
            <tbody>
              ${linkedFamilyMembers
                .map(
                  (fm) => `
                <tr>
                  <td class="mono" dir="ltr">${escapeHtml(fm.code)}</td>
                  <td style="font-weight:700;">${escapeHtml(fm.fullName)}</td>
                  <td>${escapeHtml(fm.city)}</td>
                </tr>`
                )
                .join("")}
            </tbody>
          </table>`
            : ""
        }

        ${
          financialSummary
            ? `
          <div class="summary-cards">
            <div class="summary-card">
              <div class="summary-label">${isAr ? "إجمالي المفوتر" : "Total Invoiced"}</div>
              <div class="summary-value" dir="ltr">${escapeHtml(fmtSar(financialSummary.invoicedSar, lang))}</div>
            </div>
            <div class="summary-card paid">
              <div class="summary-label">${isAr ? "إجمالي المدفوع" : "Total Paid"}</div>
              <div class="summary-value" dir="ltr">${escapeHtml(fmtSar(financialSummary.paidSar, lang))}</div>
            </div>
            <div class="summary-card">
              <div class="summary-label">${isAr ? "المتبقي" : "Balance"}</div>
              <div class="summary-value" dir="ltr">${escapeHtml(fmtSar(Math.max(0, financialSummary.invoicedSar - financialSummary.paidSar), lang))}</div>
            </div>
          </div>`
            : ""
        }

        <div class="section-heading">${isAr ? "طلبات الاستقدام المرتبطة" : "Linked Recruitment Requests"}</div>
        <table>
          <thead>
            <tr>
              <th>${isAr ? "الطلب" : "Request"}</th>
              <th>${isAr ? "الحالة" : "Status"}</th>
              <th style="text-align:center;">${isAr ? "العدد الفعلي" : "Net"}</th>
              <th style="text-align:center;">${isAr ? "المسلّم" : "Delivered"}</th>
              <th>${isAr ? "تاريخ الإنشاء" : "Created"}</th>
            </tr>
          </thead>
          <tbody>
            ${
              requests.length > 0
                ? requests
                    .map(
                      (r) => `
                  <tr>
                    <td class="mono" dir="ltr">${escapeHtml(r.code)}</td>
                    <td>${escapeHtml(localizeStatus(r.status, lang))}</td>
                    <td class="mono" dir="ltr" style="text-align:center;">${r.erq}</td>
                    <td class="mono" dir="ltr" style="text-align:center;color:#047857;font-weight:700;">${r.dhq}</td>
                    <td class="mono" dir="ltr">${escapeHtml(fmtDate(r.createdAt, lang))}</td>
                  </tr>`
                    )
                    .join("")
                : `<tr><td colspan="5" style="text-align:center;color:#64748B;">${isAr ? "لا توجد طلبات مسجلة" : "No requests"}</td></tr>`
            }
          </tbody>
        </table>

        ${
          nominations.length > 0
            ? `
          <div class="section-heading">${isAr ? "الترشيحات والحجوزات النشطة" : "Nominations & Reservations"}</div>
          <table>
            <thead>
              <tr>
                <th>${isAr ? "المرجع" : "Ref"}</th>
                <th>${isAr ? "المرشحة" : "Candidate"}</th>
                <th>${isAr ? "الطلب" : "Request"}</th>
                <th>${isAr ? "الحالة" : "Status"}</th>
              </tr>
            </thead>
            <tbody>
              ${nominations
                .map(
                  (n) => `
                <tr>
                  <td class="mono" dir="ltr">${escapeHtml(n.code)}</td>
                  <td style="font-weight:700;">${escapeHtml(n.candidateName)} <span class="mono" dir="ltr" style="color:#64748B;">(${escapeHtml(n.candidateCode)})</span></td>
                  <td class="mono" dir="ltr">${escapeHtml(n.requestCode)}</td>
                  <td>${escapeHtml(localizeStatus(n.status, lang))}</td>
                </tr>`
                )
                .join("")}
            </tbody>
          </table>`
            : ""
        }

        <div class="section-heading">${isAr ? "ملفات الإجراءات الخارجية" : "External Procedures"}</div>
        <table>
          <thead>
            <tr>
              <th>${isAr ? "رقم الإجراء" : "Procedure"}</th>
              <th>${isAr ? "المرشحة" : "Candidate"}</th>
              <th>${isAr ? "المرحلة" : "Stage"}</th>
              <th>${isAr ? "آخر تحديث" : "Updated"}</th>
            </tr>
          </thead>
          <tbody>
            ${
              procedures.length > 0
                ? procedures
                    .map(
                      (p) => `
                  <tr>
                    <td class="mono" dir="ltr">${escapeHtml(p.code)}</td>
                    <td style="font-weight:700;">${escapeHtml(p.candidateName)}</td>
                    <td>${escapeHtml(localizeStatus(p.stage, lang))}</td>
                    <td class="mono" dir="ltr">${escapeHtml(fmtDate(p.updatedAt, lang))}</td>
                  </tr>`
                    )
                    .join("")
                : `<tr><td colspan="4" style="text-align:center;color:#64748B;">${isAr ? "لا توجد إجراءات خارجية" : "No procedures"}</td></tr>`
            }
          </tbody>
        </table>

      </div>
      <div class="print-bottom-block">
        <div class="signatures signatures-3" style="align-items:flex-end;">
          <div class="sig-box"><div class="sig-line">${isAr ? "خدمة العملاء" : "Customer Service"}</div></div>
          ${showStamp ? buildStampBlockHtml(office, lang) : "<div></div>"}
          <div class="sig-box"><div class="sig-line">${isAr ? "مدير العمليات" : "Operations Manager"}</div></div>
        </div>
        ${buildOfficeFooterHtml(office, lang)}
      </div>
    </div>
  `;

  return wrapA4Document({
    title: `${customer.code} - ${isAr ? "ملف عميل" : "Client Profile"}`,
    lang,
    bodyHtml,
    templateId: "customer_360",
    docType: "letter",
  });
}

export function buildCandidateProfilePrintHtml(params: {
  candidate: {
    code: string;
    fullName: string;
    nationality: string;
    profession: string;
    secondaryProfession?: string | null;
    age: number;
    religion: string;
    experienceYears: number;
    gccExperience: boolean;
    skills: string[];
    expectedSalarySar: number | null;
    heightCm: number | null;
    weightKg: number | null;
    hasVideo: boolean;
    internalInterviewScore: number | null;
    internalInterviewNotes: string | null;
    medicalStatus: string;
    status: string;
    passportNumber: string;
    externalSource: string;
    cvMarkdown?: string | null;
    serviceDeliveryType?: string | null;
    arabicLevel?: string | null;
    englishLevel?: string | null;
    educationLevel?: string | null;
    availabilityToTravel?: string | null;
    hasDrivingLicense?: boolean;
    portfolioCount?: number;
  };
  mode?: "CLIENT_SAFE" | "INTERNAL_FULL";
  hideSponsorDetails?: boolean;
  office?: Partial<OfficeProfile> | null;
  showStamp?: boolean;
  lang: Lang;
}): string {
  const { candidate, mode = "CLIENT_SAFE", hideSponsorDetails = false, office, showStamp = true, lang } = params;
  const isAr = lang === "ar";
  const isInternal = mode === "INTERNAL_FULL";
  const isBeauty = /تجميل|كوافير|صالون|مناكير|منيكير|بديكير|أظافر|اظافر|تقليم|مكياج|شعر|حلاق|مساج|سبا|حناء|رموش|حواجب|بشرة|beauty|salon|beautician|hair|nail|manicure|pedicure|makeup|spa|massage|henna|lash|brow|barber/i.test(
    `${candidate.profession || ""} ${candidate.secondaryProfession || ""}`
  );
  const serviceLabel =
    candidate.serviceDeliveryType === "HOME_SERVICE"
      ? isAr
        ? "خدمة منزلية (Home Service)"
        : "Home Service"
      : candidate.serviceDeliveryType === "SALON_ONLY"
        ? isAr
          ? "داخل الصالون فقط"
          : "Salon Only"
        : candidate.serviceDeliveryType === "MULTI"
          ? isAr
            ? "متعدد (صالون + خدمة منزلية)"
            : "Multi (Salon + Home Service)"
          : "";

  const clientDisplayRef = isInternal ? candidate.code : "";

  const candQrSlots = buildDocumentQrSlots({
    office,
    docKind: "candidateProposal",
    docCode: clientDisplayRef,
    referencePayload: JSON.stringify(
      isInternal
        ? {
            type: "WASIT_CANDIDATE_INTERNAL",
            code: candidate.code,
            nationality: candidate.nationality,
            profession: candidate.profession,
            office: office?.nameEn || "WASIT AL TAOUN",
            date: new Date().toISOString().slice(0, 10),
          }
        : {
            type: "WASIT_CANDIDATE_PROPOSAL",
            name: candidate.fullName,
            nationality: candidate.nationality,
            profession: candidate.profession,
            office: office?.nameEn || "WASIT AL TAOUN",
            date: new Date().toISOString().slice(0, 10),
          }
    ),
    label: isInternal ? candidate.code : isAr ? "ملف معتمد" : "Verified",
    compactSizeOverride: 82,
  });

  const passportDisplayHtml = isInternal
    ? `<span class="mono" dir="ltr" style="font-weight:700;color:#17243A;">${escapeHtml(candidate.passportNumber || "••••")}</span>`
    : `<span style="color:#64748B;">${isAr ? "محجوب تلقائياً (خصوصية المرشح)" : "Strictly Masked"}</span>`;

  const sourceDisplayHtml =
    isInternal && !hideSponsorDetails
      ? `<span style="font-weight:700;color:#17243A;">${escapeHtml(candidate.externalSource || "—")}</span>`
      : `<span style="color:#64748B;">${
          isInternal && hideSponsorDetails
            ? isAr
              ? "محجوب وفق صلاحية المستخدم"
              : "Masked by User Permission"
            : isAr
              ? "محجوب تلقائياً (خصوصية المكتب)"
              : "Strictly Masked"
        }</span>`;

  const strengths: string[] = [];
  if (candidate.gccExperience) {
    strengths.push(isAr ? "خبرة عملية سابقة في دول الخليج" : "Prior GCC work experience");
  }
  if ((candidate.experienceYears || 0) >= 3) {
    strengths.push(
      isAr
        ? `خبرة عملية قوية (${candidate.experienceYears} سنوات)`
        : `Strong practical experience (${candidate.experienceYears} yrs)`
    );
  }
  if (candidate.arabicLevel === "ممتاز" || candidate.arabicLevel === "جيد") {
    strengths.push(isAr ? `تواصل جيد باللغة العربية (${candidate.arabicLevel})` : "Good Arabic communication");
  }
  if (candidate.englishLevel === "ممتاز" || candidate.englishLevel === "جيد") {
    strengths.push(isAr ? `تواصل جيد باللغة الإنجليزية (${candidate.englishLevel})` : "Good English communication");
  }
  if (candidate.hasDrivingLicense) {
    strengths.push(isAr ? "رخصة قيادة سارية" : "Valid driving license");
  }
  if (candidate.availabilityToTravel === "فوراً") {
    strengths.push(isAr ? "جاهزة للسفر والمباشرة فوراً" : "Ready to travel immediately");
  }
  if (isBeauty && serviceLabel) {
    strengths.push(isAr ? `نطاق العمل: ${serviceLabel}` : `Service Type: ${serviceLabel}`);
  }
  if (candidate.internalInterviewScore !== null && candidate.internalInterviewScore >= 80) {
    strengths.push(
      isAr
        ? `تقييم مقابلة داخلية متميز (${candidate.internalInterviewScore}/100)`
        : `High internal interview score (${candidate.internalInterviewScore}/100)`
    );
  }

  const strengthsHtml =
    strengths.length > 0
      ? `<div style="margin-top:10px;border:1px solid #99F6E4;border-radius:8px;padding:8px 10px;background:#F0FDFA;">
          <div style="font-size:11px;font-weight:800;color:#0F766E;margin-bottom:5px;">
            ${isAr ? "أبرز نقاط القوة والتوافق مع متطلبات العميل" : "Key Strengths & Client Fit"}
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:6px;">
            ${strengths
              .map(
                (pt) =>
                  `<span style="display:inline-block;padding:2px 8px;border-radius:6px;background:#FFFFFF;border:1px solid #CCFBF1;color:#0F2933;font-size:10px;font-weight:700;">✓ ${escapeHtml(pt)}</span>`
              )
              .join("")}
          </div>
        </div>`
      : "";

  const portfolioCount = candidate.portfolioCount || 0;
  const portfolioHtml =
    portfolioCount > 0 || candidate.hasVideo
      ? `<div style="margin-top:10px;border:1px solid #C7D2FE;border-radius:8px;padding:8px 10px;background:#EEF2FF;">
          <div style="font-size:11px;font-weight:800;color:#3730A3;margin-bottom:4px;">
            ${isAr ? "الأعمال السابقة والمرفقات التعريفية" : "Previous Work Portfolio & Intro Media"}
          </div>
          <div style="font-size:10.5px;color:#312E81;line-height:1.5;">
            ${
              portfolioCount > 0
                ? isAr
                  ? `• يتوفر عدد (${portfolioCount}) صور/مقاطع فيديو لأعمال سابقة معتمدة — متاحة للعرض الفوري عبر فريقنا.`
                  : `• ${portfolioCount} verified previous work photo(s)/video(s) available upon request.`
                : ""
            }
            ${
              candidate.hasVideo
                ? `${portfolioCount > 0 ? "<br/>" : ""}${
                    isAr
                      ? "• يتوفر فيديو تعريفي للمرشح/المرشحة جاهز للمشاركة."
                      : "• An introductory video is available for client review."
                  }`
                : ""
            }
          </div>
        </div>`
      : "";

  // Render clean, escaped CV Markdown bullet lines when available (max 14 lines)
  const cvBulletLines = (candidate.cvMarkdown || "")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.startsWith("- ") || l.startsWith("### "))
    .filter(
      (l) =>
        isInternal ||
        !/(?:جواز|passport|مصدر|agency|source|هاتف|جوال|واتساب|phone|whatsapp|mobile|email|بريد|طوارئ|emergency|CND-|EXT-|REQ-|CLI-)/i.test(
          l
        )
    )
    .slice(0, 14);

  const cvHighlightsHtml =
    cvBulletLines.length > 0
      ? `<div style="margin-top:10px;border:1px solid #E2E8F0;border-radius:8px;padding:8px 10px;background:#F8FAFC;">
          <div style="font-size:11px;font-weight:800;color:#17243A;margin-bottom:5px;border-bottom:1px solid #E2E8F0;padding-bottom:3px;">
            ${isAr ? "ملخص السيرة والخبرات" : "Experience & CV Highlights"}
          </div>
          <div style="font-size:10.5px;line-height:1.5;color:#334155;">
            ${cvBulletLines
              .map((line) => {
                if (line.startsWith("### ")) {
                  return `<div style="font-weight:800;color:#0F766E;margin-top:4px;">${escapeHtml(line.replace(/^###\s+/, ""))}</div>`;
                }
                const clean = line.replace(/^-\s+/, "").replace(/\*\*/g, "");
                return `<div style="margin-bottom:2px;">• ${escapeHtml(clean)}</div>`;
              })
              .join("")}
          </div>
        </div>`
      : "";

  const versionBadgeHtml = isInternal
    ? `<div style="display:inline-block;margin-bottom:8px;padding:3px 9px;border-radius:6px;background:#FEF3C7;border:1px solid #F59E0B;color:#92400E;font-size:10px;font-weight:800;">
        ${isAr ? "نسخة داخلية كاملة — للاستخدام الإداري فقط" : "INTERNAL FULL COPY — STAFF USE ONLY"}
      </div>`
    : `<div style="display:inline-block;margin-bottom:8px;padding:3px 9px;border-radius:6px;background:#ECFDF5;border:1px solid #10B981;color:#065F46;font-size:10px;font-weight:800;">
        ${isAr ? "ملف ترشيح معتمد للعميل — البيانات الشخصية الحساسة محمية" : "APPROVED CLIENT PROFILE — PRIVACY PROTECTED"}
      </div>`;

  const bodyHtml = `
    <div class="sheet">
      <div>
        ${buildHeaderHtml({
          office,
          lang,
          docTitleAr: isInternal ? "ملف المرشح الكامل (نسخة داخلية)" : "ملف سيرة مرشح معتمد",
          docTitleEn: isInternal ? "Internal Full Candidate File" : "Approved Candidate Profile",
          docCode: isInternal ? candidate.code : "",
          headerQrHtml: candQrSlots.headerQrHtml,
        })}

        ${versionBadgeHtml}

        <div class="info-grid">
          <div>
            <div class="info-item-label">${isAr ? "الاسم الكامل" : "Full Name"}</div>
            <div class="info-item-value">${escapeHtml(candidate.fullName)}</div>
          </div>
          <div>
            <div class="info-item-label">${isAr ? "الجنسية والمهنة" : "Nationality & Profession"}</div>
            <div class="info-item-value">${escapeHtml(candidate.nationality)} · ${escapeHtml(candidate.profession)}</div>
          </div>
          <div>
            <div class="info-item-label">${isAr ? "العمر والديانة" : "Age & Religion"}</div>
            <div class="info-item-value"><span class="mono" dir="ltr">${candidate.age}</span> ${isAr ? "سنة" : "yrs"} · ${escapeHtml(candidate.religion)}</div>
          </div>
          <div>
            <div class="info-item-label">${isAr ? "الخبرة العملية" : "Experience"}</div>
            <div class="info-item-value"><span class="mono" dir="ltr">${candidate.experienceYears}</span> ${isAr ? "سنوات" : "yrs"} ${candidate.gccExperience ? (isAr ? "(خبرة خليجية)" : "(GCC)") : ""}</div>
          </div>
          ${
            isBeauty && serviceLabel
              ? `<div>
                  <div class="info-item-label">${isAr ? "نوع الخدمة (قطاع التجميل)" : "Service Delivery Type"}</div>
                  <div class="info-item-value" style="color:#0F766E;">${escapeHtml(serviceLabel)}</div>
                </div>`
              : ""
          }
          <div>
            <div class="info-item-label">${isAr ? "الجاهزية للسفر / التعليم" : "Availability / Education"}</div>
            <div class="info-item-value">${escapeHtml(candidate.availabilityToTravel || "—")} · ${escapeHtml(candidate.educationLevel || "—")}</div>
          </div>
          <div>
            <div class="info-item-label">${isAr ? "الراتب المتوقع" : "Expected Salary"}</div>
            <div class="info-item-value mono" dir="ltr">${candidate.expectedSalarySar !== null ? escapeHtml(fmtSar(candidate.expectedSalarySar, lang)) : (isAr ? "عند التنسيق" : "Upon Request")}</div>
          </div>
          ${
            isInternal
              ? `<div>
                  <div class="info-item-label">${isAr ? "التقييم الطبي والوضع الحالي" : "Medical & Status"}</div>
                  <div class="info-item-value">${escapeHtml(localizeStatus(candidate.medicalStatus, lang))} · ${escapeHtml(localizeStatus(candidate.status, lang))}</div>
                </div>
                <div>
                  <div class="info-item-label">${isAr ? "رقم جواز السفر" : "Passport Number"}</div>
                  <div class="info-item-value">${passportDisplayHtml}</div>
                </div>
                <div>
                  <div class="info-item-label">${isAr ? "المكتب الخارجي / المصدر" : "External Agency Source"}</div>
                  <div class="info-item-value">${sourceDisplayHtml}</div>
                </div>`
              : ""
          }
        </div>

        ${strengthsHtml}

        <table style="margin-top:10px;">
          <tbody>
            <tr>
              <td style="width:28%;font-weight:700;background:#F8FAFC;">${isAr ? "المهارات" : "Key Skills"}</td>
              <td>${escapeHtml(candidate.skills?.join("، ") || "—")}</td>
            </tr>
            <tr>
              <td style="font-weight:700;background:#F8FAFC;">${isAr ? "اللغات" : "Languages"}</td>
              <td>${escapeHtml(
                [
                  candidate.arabicLevel ? `${isAr ? "العربية" : "Arabic"}: ${candidate.arabicLevel}` : "",
                  candidate.englishLevel ? `${isAr ? "الإنجليزية" : "English"}: ${candidate.englishLevel}` : "",
                ]
                  .filter(Boolean)
                  .join(" | ") || "—"
              )}</td>
            </tr>
            <tr>
              <td style="font-weight:700;background:#F8FAFC;">${isAr ? "الطول / الوزن" : "Height / Weight"}</td>
              <td class="mono" dir="ltr">${candidate.heightCm || "—"} cm / ${candidate.weightKg || "—"} kg</td>
            </tr>
            <tr>
              <td style="font-weight:700;background:#F8FAFC;">${isAr ? "فيديو تعريفي / المقابلة الداخلية" : "Intro Video & Evaluation"}</td>
              <td>${candidate.hasVideo ? (isAr ? "يتوفر فيديو تعريفي" : "Intro Video Available") : (isAr ? "غير مرفق" : "Not attached")} · <span class="mono" dir="ltr" style="font-weight:700;color:#0F766E;">${candidate.internalInterviewScore !== null ? `${candidate.internalInterviewScore}/100` : "—"}</span></td>
            </tr>
            ${
              candidate.internalInterviewNotes
                ? `<tr><td style="font-weight:700;background:#F8FAFC;">${isAr ? "ملاحظات التقييم" : "Evaluation Notes"}</td><td>${escapeHtml(candidate.internalInterviewNotes)}</td></tr>`
                : ""
            }
          </tbody>
        </table>

        ${portfolioHtml}
        ${cvHighlightsHtml}

      </div>
      <div class="print-bottom-block">
        ${buildSignaturesQrRowHtml({
          rightLabel: isAr ? "مسؤول المرشحين" : "Candidate Officer",
          centerLabel: isAr ? "اعتماد الإدارة" : "Management Approval",
          office,
          lang,
          showStamp,
          bottomQrHtml: candQrSlots.bottomQrHtml,
        })}
        ${buildOfficeFooterHtml(office, lang)}
      </div>
    </div>
  `;

  return wrapA4Document({
    title: isInternal ? `${candidate.code} - ${candidate.fullName}` : candidate.fullName,
    lang,
    bodyHtml,
    templateId: "candidate_profile",
    docType: "cv",
  });
}

export function buildExternalProcedurePrintHtml(params: {
  procedure: {
    code: string;
    requestCode: string;
    customerName: string;
    customerPhone: string;
    candidateCode: string;
    candidateName: string;
    candidateNationality: string;
    candidateProfession: string;
    delegateName: string;
    stage: string;
    musanedContractNo?: string | null;
    visaNumber?: string | null;
    medicalStatus: string;
    flightNumber?: string | null;
    arrivalDate?: string | null;
    arrivalProofVerified: boolean;
    handover: {
      completedAt: string;
      recipientName: string;
      recipientNationalId: string;
      recipientIdVerified: boolean;
      signedMinutesConfirmed: boolean;
    } | null;
    timeline: Array<{ stage: string; note: string; timestamp: string; actorName: string }>;
  };
  office?: Partial<OfficeProfile> | null;
  showStamp?: boolean;
  lang: Lang;
}): string {
  const { procedure, office, showStamp = true, lang } = params;
  const isAr = lang === "ar";

  const bodyHtml = `
    <div class="sheet">
      <div>
        ${buildHeaderHtml({
          office,
          lang,
          docTitleAr: "بطاقة إجراء خارجي ومحضر التسليم الرسمي",
          docTitleEn: "External Procedure & Official Handover Sheet",
          docCode: procedure.code,
        })}

        <div class="info-grid">
          <div>
            <div class="info-item-label">${isAr ? "المرشحة" : "Candidate"}</div>
            <div class="info-item-value">${escapeHtml(procedure.candidateName)} <span class="mono" dir="ltr">(${escapeHtml(procedure.candidateCode)})</span></div>
            <div class="doc-sub">${escapeHtml(procedure.candidateNationality)} · ${escapeHtml(procedure.candidateProfession)}</div>
          </div>
          <div>
            <div class="info-item-label">${isAr ? "العميل وطلب الاستقدام" : "Client & Request"}</div>
            <div class="info-item-value">${escapeHtml(procedure.customerName)}</div>
            <div class="doc-sub mono" dir="ltr">${escapeHtml(procedure.requestCode)} · ${escapeHtml(procedure.customerPhone)}</div>
          </div>
          <div>
            <div class="info-item-label">${isAr ? "المرحلة الحالية والمندوب" : "Current Stage & Delegate"}</div>
            <div class="info-item-value" style="color:#0F766E;">${escapeHtml(localizeStatus(procedure.stage, lang))}</div>
            <div class="doc-sub">${escapeHtml(procedure.delegateName)}</div>
          </div>
          <div>
            <div class="info-item-label">${isAr ? "مساند / التأشيرة / الطبي / الرحلة" : "Musaned / Visa / Medical / Flight"}</div>
            <div class="info-item-value mono" dir="ltr">${escapeHtml(procedure.musanedContractNo || "—")} · ${escapeHtml(procedure.visaNumber || "—")}</div>
            <div class="doc-sub">${escapeHtml(localizeStatus(procedure.medicalStatus, lang))} · ${escapeHtml(procedure.flightNumber || "—")} (${escapeHtml(procedure.arrivalDate || "—")})</div>
          </div>
        </div>

        ${
          procedure.handover
            ? `
          <div class="notes-box" style="background:#ECFDF5;border-color:#6EE7B7;">
            <div style="font-weight:800;color:#047857;margin-bottom:4px;">${isAr ? "توثيق بوابة التسليم الرسمي المعتمدة" : "Verified Official Handover Gate"}</div>
            <div>${isAr ? "المستلم:" : "Recipient:"} <strong>${escapeHtml(procedure.handover.recipientName)}</strong> · ${isAr ? "الهوية:" : "ID:"} <span class="mono" dir="ltr">${escapeHtml(procedure.handover.recipientNationalId)}</span></div>
            <div style="font-size:11px;margin-top:3px;">${isAr ? "تاريخ التسليم:" : "Handed Over:"} <span class="mono" dir="ltr">${escapeHtml(fmtDateTime(procedure.handover.completedAt, lang))}</span></div>
          </div>`
            : `<div class="notes-box">${isAr ? "بوابة التسليم الرسمي: لم يكتمل التسليم النهائي بعد (بانتظار الوصول + محضر التسليم الموقع + مطابقة هوية المستلم)." : "Official Handover Gate: Pending (requires arrival proof + signed minutes + recipient ID verification)."}</div>`
        }

        <div class="section-heading">${isAr ? "سجل المراحل والمتابعة" : "Procedure Timeline"}</div>
        <table>
          <thead>
            <tr>
              <th>${isAr ? "التاريخ" : "Timestamp"}</th>
              <th>${isAr ? "المرحلة" : "Stage"}</th>
              <th>${isAr ? "المسؤول" : "Actor"}</th>
              <th>${isAr ? "الملاحظات" : "Note"}</th>
            </tr>
          </thead>
          <tbody>
            ${procedure.timeline
              .map(
                (t) => `
              <tr>
                <td class="mono" dir="ltr">${escapeHtml(fmtDateTime(t.timestamp, lang))}</td>
                <td>${escapeHtml(localizeStatus(t.stage, lang))}</td>
                <td>${escapeHtml(t.actorName)}</td>
                <td>${escapeHtml(t.note)}</td>
              </tr>`
              )
              .join("")}
          </tbody>
        </table>

      </div>
      <div class="print-bottom-block">
        <div class="signatures signatures-3" style="align-items:flex-end;">
          <div class="sig-box"><div class="sig-line">${isAr ? "مندوب التسليم" : "Handover Representative"}</div></div>
          ${showStamp ? buildStampBlockHtml(office, lang) : "<div></div>"}
          <div class="sig-box"><div class="sig-line">${isAr ? "اعتماد المكتب" : "Office Approval"}</div></div>
        </div>
        ${buildOfficeFooterHtml(office, lang)}
      </div>
    </div>
  `;

  return wrapA4Document({
    title: `${procedure.code} - ${isAr ? "إجراء خارجي" : "External Procedure"}`,
    lang,
    bodyHtml,
    templateId: "external_procedure",
    docType: "letter",
  });
}

export function buildSpecializedAnalyticsPrintHtml(params: {
  presetId: "ANALYTICS_FINANCE" | "ANALYTICS_STAFF" | "ANALYTICS_DELEGATES";
  office: OfficeProfile;
  finance: { totalInvoicedSar: number; totalCollectedSar: number; totalExpensesSar: number; cashSurplusSar?: number } | null;
  employeePerformance: Array<{
    id: string;
    fullName: string;
    role: string;
    requestsAssigned: number;
    offersCreated: number;
    interviewsCoordinated?: number;
    proceduresHandled: number;
    auditActions: number;
  }>;
  delegatePerformance: Array<{
    id: string;
    fullName: string;
    country: string | null;
    totalProcedures: number;
    onTimeCount: number;
    overdueCount: number;
    unresponsiveCount: number;
    handedOverCount: number;
    complianceRate: number;
  }>;
  showStamp?: boolean;
  lang: Lang;
}): string {
  const { presetId, office, finance, employeePerformance, delegatePerformance, showStamp = true, lang } = params;
  const isAr = lang === "ar";

  let docTitleAr = "تقرير تحليلي متخصص";
  let docTitleEn = "Specialized Analytics Report";
  let sectionHtml = "";

  if (presetId === "ANALYTICS_FINANCE" && finance) {
    docTitleAr = "تقرير الملخص المالي والتدفقات النقدية";
    docTitleEn = "Financial Summary & Operational Cashflow Report";
    const surplus = finance.cashSurplusSar ?? finance.totalCollectedSar - finance.totalExpensesSar;
    sectionHtml = `
      <div class="kpi-grid-4">
        <div class="kpi-box"><div class="kpi-label">${isAr ? "إجمالي المفوتر" : "Invoiced"}</div><div class="kpi-val" dir="ltr">${escapeHtml(fmtSar(finance.totalInvoicedSar, lang))}</div></div>
        <div class="kpi-box"><div class="kpi-label">${isAr ? "إجمالي المحصّل" : "Collected"}</div><div class="kpi-val" dir="ltr" style="color:#047857;">${escapeHtml(fmtSar(finance.totalCollectedSar, lang))}</div></div>
        <div class="kpi-box"><div class="kpi-label">${isAr ? "إجمالي المصروفات" : "Expenses"}</div><div class="kpi-val" dir="ltr" style="color:#B45309;">${escapeHtml(fmtSar(finance.totalExpensesSar, lang))}</div></div>
        <div class="kpi-box"><div class="kpi-label">${isAr ? "الفائض النقدي التشغيلي" : "Cash Surplus"}</div><div class="kpi-val" dir="ltr" style="color:#0F766E;">${escapeHtml(fmtSar(surplus, lang))}</div></div>
      </div>
      <div class="notes-box">${isAr ? "تنبيه محاسبي: الفائض النقدي التشغيلي يمثّل صافي التدفق النقدي التشغيلي (المحصّل الفعلي − المصروفات التشغيلية)، ويُميّز عن صافي الربح المحاسبي على أساس الاستحقاق." : "Note: Operational Cash Surplus reflects Collected minus Operational Expenses (cash flow), distinct from accrual accounting net profit."}</div>
    `;
  } else if (presetId === "ANALYTICS_DELEGATES") {
    docTitleAr = "تقرير التزام المناديب بمدد الإنجاز (SLA) والتأخيرات";
    docTitleEn = "External Delegates SLA & Delay Compliance Report";
    sectionHtml = `
      <table>
        <thead>
          <tr>
            <th>${isAr ? "المندوب" : "Delegate"}</th>
            <th>${isAr ? "الدولة" : "Country"}</th>
            <th style="text-align:center;">${isAr ? "الإجراءات" : "Procedures"}</th>
            <th style="text-align:center;">${isAr ? "في الموعد" : "On Time"}</th>
            <th style="text-align:center;">${isAr ? "متأخر" : "Overdue"}</th>
            <th style="text-align:center;">${isAr ? "عدم رد" : "Unresponsive"}</th>
            <th style="text-align:center;">${isAr ? "المسلّم" : "Handed Over"}</th>
            <th style="text-align:center;">${isAr ? "نسبة الالتزام" : "Compliance"}</th>
          </tr>
        </thead>
        <tbody>
          ${delegatePerformance
            .map(
              (d) => `
            <tr>
              <td style="font-weight:700;">${escapeHtml(d.fullName)}</td>
              <td>${escapeHtml(d.country || "—")}</td>
              <td class="mono" dir="ltr" style="text-align:center;">${d.totalProcedures}</td>
              <td class="mono" dir="ltr" style="text-align:center;color:#047857;font-weight:700;">${d.onTimeCount}</td>
              <td class="mono" dir="ltr" style="text-align:center;color:#D69A36;font-weight:700;">${d.overdueCount}</td>
              <td class="mono" dir="ltr" style="text-align:center;color:#BE123C;font-weight:700;">${d.unresponsiveCount}</td>
              <td class="mono" dir="ltr" style="text-align:center;">${d.handedOverCount}</td>
              <td class="mono" dir="ltr" style="text-align:center;font-weight:800;color:#0F766E;">${d.complianceRate}%</td>
            </tr>`
            )
            .join("")}
        </tbody>
      </table>
    `;
  } else {
    docTitleAr = "تقرير أداء وإنتاجية فريق العمل";
    docTitleEn = "Staff Productivity & Audit Performance Report";
    sectionHtml = `
      <table>
        <thead>
          <tr>
            <th>${isAr ? "الموظف" : "Employee"}</th>
            <th>${isAr ? "المسمى الوظيفي" : "Role"}</th>
            <th style="text-align:center;">${isAr ? "الطلبات" : "Requests"}</th>
            <th style="text-align:center;">${isAr ? "العروض" : "Offers"}</th>
            <th style="text-align:center;">${isAr ? "المقابلات" : "Interviews"}</th>
            <th style="text-align:center;">${isAr ? "الإجراءات" : "Procedures"}</th>
            <th style="text-align:center;">${isAr ? "التدقيق" : "Audited Ops"}</th>
          </tr>
        </thead>
        <tbody>
          ${employeePerformance
            .map(
              (e) => `
            <tr>
              <td style="font-weight:700;">${escapeHtml(e.fullName)}</td>
              <td>${escapeHtml(localizeRole(e.role, lang))}</td>
              <td class="mono" dir="ltr" style="text-align:center;">${e.requestsAssigned}</td>
              <td class="mono" dir="ltr" style="text-align:center;">${e.offersCreated}</td>
              <td class="mono" dir="ltr" style="text-align:center;">${e.interviewsCoordinated ?? 0}</td>
              <td class="mono" dir="ltr" style="text-align:center;">${e.proceduresHandled}</td>
              <td class="mono" dir="ltr" style="text-align:center;font-weight:700;color:#0F766E;">${e.auditActions}</td>
            </tr>`
            )
            .join("")}
        </tbody>
      </table>
    `;
  }

  const bodyHtml = `
    <div class="sheet">
      <div>
        ${buildHeaderHtml({ office, lang, docTitleAr, docTitleEn })}
        ${sectionHtml}
      </div>
      <div class="print-bottom-block">
        <div class="signatures signatures-3" style="align-items:flex-end;">
          <div class="sig-box"><div class="sig-line">${isAr ? "إعداد قسم التقارير" : "Prepared By"}</div></div>
          ${showStamp ? buildStampBlockHtml(office, lang) : "<div></div>"}
          <div class="sig-box"><div class="sig-line">${isAr ? "المدير العام" : "General Manager"}</div></div>
        </div>
        ${buildOfficeFooterHtml(office, lang)}
      </div>
    </div>
  `;

  return wrapA4Document({
    title: isAr ? docTitleAr : docTitleEn,
    lang,
    bodyHtml,
    templateId: "specialized_analytics",
    docType: "analytics",
  });
}

export interface RequestsSummaryPrintRow {
  code: string;
  customerName: string;
  customerType: "INDIVIDUAL" | "COMPANY";
  status: string;
  priority?: string;
  assignedUserName: string;
  createdAt: string;
  jobOrderDate?: string | null;
  orq: number;
  cq: number;
  erq: number;
  aaq: number;
  ipq: number;
  dhq: number;
  ruq: number;
  professions: string[];
  nationalities: string[];
}

export function buildRequestsSummaryPrintHtml(params: {
  requests: RequestsSummaryPrintRow[];
  office?: Partial<OfficeProfile> | null;
  lang: Lang;
  filterSummaryAr?: string;
  filterSummaryEn?: string;
  preparedByName?: string;
  showStamp?: boolean;
}): string {
  const {
    requests,
    office,
    lang,
    filterSummaryAr,
    filterSummaryEn,
    preparedByName,
    showStamp = true,
  } = params;
  const isAr = lang === "ar";
  const now = new Date();
  const dateTag = now.toISOString().slice(0, 10).replace(/-/g, "");
  const docCode = `REQ-SUM-${dateTag}`;

  const totals = requests.reduce(
    (acc, r) => {
      acc.orq += r.orq;
      acc.cq += r.cq;
      acc.erq += r.erq;
      acc.aaq += r.aaq;
      acc.ipq += r.ipq;
      acc.dhq += r.dhq;
      acc.ruq += r.ruq;
      return acc;
    },
    { orq: 0, cq: 0, erq: 0, aaq: 0, ipq: 0, dhq: 0, ruq: 0 }
  );

  const fulfillmentPct = totals.erq > 0 ? Math.round((totals.dhq / totals.erq) * 100) : 0;
  const allocationPct = totals.erq > 0 ? Math.round((totals.aaq / totals.erq) * 100) : 0;

  // Status distribution
  const statusMap = new Map<string, number>();
  const natMap = new Map<string, number>();
  const profMap = new Map<string, number>();
  for (const r of requests) {
    statusMap.set(r.status, (statusMap.get(r.status) || 0) + 1);
    for (const n of r.nationalities) {
      const k = n.trim();
      if (k) natMap.set(k, (natMap.get(k) || 0) + 1);
    }
    for (const p of r.professions) {
      const k = p.trim();
      if (k) profMap.set(k, (profMap.get(k) || 0) + 1);
    }
  }

  const statusRows = Array.from(statusMap.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5);
  const topNats = Array.from(natMap.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5);
  const topProfs = Array.from(profMap.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5);

  const statusColor = (status: string): string => {
    if (status === "COMPLETED") return "#047857";
    if (status === "IN_PROGRESS" || status === "PARTIALLY_FULFILLED") return "#0F766E";
    if (status === "CANCELLED") return "#BE123C";
    return "#B45309";
  };

  const verifyPayload = `${docCode}|OFFICE:${office?.nameEn || "WASIT"}|COUNT:${requests.length}|ERQ:${totals.erq}|DHQ:${totals.dhq}|RUQ:${totals.ruq}|${now.toISOString().slice(0, 10)}`;
  const qrSlots = buildDocumentQrSlots({
    office,
    docKind: "report",
    docCode,
    referencePayload: verifyPayload,
    label: docCode,
    compactSizeOverride: 82,
  });

  const tableRowsHtml =
    requests.length > 0
      ? requests
          .map((r, idx) => {
            const profText = r.professions.slice(0, 2).join("، ") + (r.professions.length > 2 ? ` (+${r.professions.length - 2})` : "");
            const natText = r.nationalities.slice(0, 2).join("، ") + (r.nationalities.length > 2 ? ` (+${r.nationalities.length - 2})` : "");
            const clientTypeLabel =
              r.customerType === "COMPANY"
                ? isAr
                  ? "شركة"
                  : "Company"
                : isAr
                  ? "فرد"
                  : "Individual";
            return `
              <tr>
                <td class="mono" dir="ltr" style="text-align:center;color:#64748B;">${idx + 1}</td>
                <td class="mono" dir="ltr" style="font-weight:700;color:#17243A;white-space:nowrap;">${escapeHtml(r.code)}</td>
                <td>
                  <div style="font-weight:700;color:#17243A;">${escapeHtml(r.customerName)}</div>
                  <div style="font-size:9.5px;color:#64748B;">${escapeHtml(clientTypeLabel)} · ${escapeHtml(r.assignedUserName || "—")}</div>
                </td>
                <td>
                  <div style="font-weight:600;color:#1E293B;">${escapeHtml(profText || "—")}</div>
                  <div style="font-size:9.5px;color:#64748B;">${escapeHtml(natText || "—")}</div>
                </td>
                <td style="font-weight:700;color:${statusColor(r.status)};white-space:nowrap;">${escapeHtml(localizeStatus(r.status, lang))}</td>
                <td class="mono" dir="ltr" style="text-align:center;font-weight:700;">${r.erq}</td>
                <td class="mono" dir="ltr" style="text-align:center;color:#0F766E;font-weight:700;">${r.ipq}</td>
                <td class="mono" dir="ltr" style="text-align:center;color:#047857;font-weight:700;">${r.dhq}</td>
                <td class="mono" dir="ltr" style="text-align:center;font-weight:800;color:${r.ruq > 0 ? "#B45309" : "#047857"};">${r.ruq}</td>
                <td class="mono" dir="ltr" style="font-size:10px;color:#475569;white-space:nowrap;">${escapeHtml(fmtDate(r.jobOrderDate || r.createdAt, lang))}</td>
              </tr>`;
          })
          .join("")
      : `<tr><td colspan="10" style="text-align:center;color:#64748B;padding:18px;">${
          isAr ? "لا توجد طلبات استقدام مطابقة للعرض الحالي." : "No recruitment requests match the current filter."
        }</td></tr>`;

  const scopeText = isAr
    ? filterSummaryAr || "ملخص شامل لجميع طلبات الاستقدام المسجّلة"
    : filterSummaryEn || "Comprehensive summary of all registered recruitment requests";

  const bodyHtml = `
    <div class="sheet compact-a4">
      <div>
        ${buildHeaderHtml({
          office,
          lang,
          docTitleAr: "ملخص حالة طلبات الاستقدام",
          docTitleEn: "Recruitment Requests Status Summary",
          docCode,
          dateLabel: fmtDateTime(now.toISOString(), lang),
          headerQrHtml: qrSlots.headerQrHtml,
        })}

        <div class="info-grid" style="margin-bottom:14px;">
          <div>
            <div class="info-item-label">${isAr ? "نطاق التقرير" : "Report Scope"}</div>
            <div class="info-item-value">${escapeHtml(scopeText)}</div>
          </div>
          <div>
            <div class="info-item-label">${isAr ? "مُعدّ التقرير / تاريخ الإصدار" : "Prepared By / Issued"}</div>
            <div class="info-item-value">${escapeHtml(preparedByName || (isAr ? "إدارة عمليات الاستقدام" : "Recruitment Operations"))}</div>
            <div class="doc-sub mono" dir="ltr">${escapeHtml(fmtDateTime(now.toISOString(), lang))}</div>
          </div>
        </div>

        <div class="kpi-grid-4">
          <div class="kpi-box">
            <div class="kpi-label">${isAr ? "إجمالي الطلبات" : "Total Requests"}</div>
            <div class="kpi-val" dir="ltr">${requests.length}</div>
            <div style="font-size:9.5px;color:#64748B;margin-top:2px;">${isAr ? `نسبة الإنجاز ${fulfillmentPct}%` : `Delivered ${fulfillmentPct}%`}</div>
          </div>
          <div class="kpi-box">
            <div class="kpi-label">${isAr ? "المطلوب الفعلي (ERQ)" : "Net Needed (ERQ)"}</div>
            <div class="kpi-val" dir="ltr">${totals.erq}</div>
            <div style="font-size:9.5px;color:#64748B;margin-top:2px;" dir="ltr">ORQ ${totals.orq} − CQ ${totals.cq}</div>
          </div>
          <div class="kpi-box">
            <div class="kpi-label">${isAr ? "المحجوز والمسلّم (AAQ)" : "Allocated & Hired (AAQ)"}</div>
            <div class="kpi-val" dir="ltr" style="color:#0F766E;">${totals.aaq}</div>
            <div style="font-size:9.5px;color:#047857;margin-top:2px;">${isAr ? `قيد الإجراء ${totals.ipq} · مسلّم ${totals.dhq} (${allocationPct}%)` : `IPQ ${totals.ipq} · DHQ ${totals.dhq} (${allocationPct}%)`}</div>
          </div>
          <div class="kpi-box">
            <div class="kpi-label">${isAr ? "المتبقي للترشيح (RUQ)" : "Remaining Open (RUQ)"}</div>
            <div class="kpi-val" dir="ltr" style="color:${totals.ruq > 0 ? "#B45309" : "#047857"};">${totals.ruq}</div>
            <div style="font-size:9.5px;color:#64748B;margin-top:2px;">${isAr ? "مقاعد شاغرة حالياً" : "Open unfilled slots"}</div>
          </div>
        </div>

        <div class="dist-grid-3">
          <div class="dist-card">
            <div class="dist-title">${isAr ? "التوزيع حسب الحالة" : "By Status"}</div>
            ${
              statusRows.length > 0
                ? statusRows
                    .map(
                      ([st, cnt]) =>
                        `<div class="dist-row"><span>${escapeHtml(localizeStatus(st, lang))}</span><span class="mono" dir="ltr" style="font-weight:700;color:${statusColor(st)};">${cnt}</span></div>`
                    )
                    .join("")
                : `<div class="dist-row"><span>—</span><span>0</span></div>`
            }
          </div>
          <div class="dist-card">
            <div class="dist-title">${isAr ? "أكثر الجنسيات طلباً" : "Top Nationalities"}</div>
            ${
              topNats.length > 0
                ? topNats
                    .map(
                      ([nat, cnt]) =>
                        `<div class="dist-row"><span>${escapeHtml(nat)}</span><span class="mono" dir="ltr" style="font-weight:700;color:#17243A;">${cnt}</span></div>`
                    )
                    .join("")
                : `<div class="dist-row"><span>—</span><span>0</span></div>`
            }
          </div>
          <div class="dist-card">
            <div class="dist-title">${isAr ? "أكثر المهن طلباً" : "Top Professions"}</div>
            ${
              topProfs.length > 0
                ? topProfs
                    .map(
                      ([prof, cnt]) =>
                        `<div class="dist-row"><span>${escapeHtml(prof)}</span><span class="mono" dir="ltr" style="font-weight:700;color:#0F766E;">${cnt}</span></div>`
                    )
                    .join("")
                : `<div class="dist-row"><span>—</span><span>0</span></div>`
            }
          </div>
        </div>

        <div class="section-heading">${isAr ? "جدول ملخص طلبات الاستقدام الحالية" : "Current Recruitment Requests Breakdown"}</div>
        <table>
          <thead>
            <tr>
              <th style="text-align:center;width:28px;">#</th>
              <th>${isAr ? "رمز الطلب" : "Code"}</th>
              <th>${isAr ? "العميل والمسؤول" : "Client & Officer"}</th>
              <th>${isAr ? "المهنة والجنسية" : "Profession & Nationality"}</th>
              <th>${isAr ? "الحالة" : "Status"}</th>
              <th style="text-align:center;">${isAr ? "فعلي" : "ERQ"}</th>
              <th style="text-align:center;">${isAr ? "إجراء" : "IPQ"}</th>
              <th style="text-align:center;">${isAr ? "مسلّم" : "DHQ"}</th>
              <th style="text-align:center;">${isAr ? "متبقي" : "RUQ"}</th>
              <th>${isAr ? "التاريخ" : "Date"}</th>
            </tr>
          </thead>
          <tbody>
            ${tableRowsHtml}
            ${
              requests.length > 0
                ? `
              <tr style="background:#F1F5F9;font-weight:800;">
                <td colspan="5" style="text-align:${isAr ? "left" : "right"};color:#17243A;font-weight:800;">${
                    isAr ? `الإجمالي الكلي (${requests.length} طلب)` : `Grand Total (${requests.length} Requests)`
                  }</td>
                <td class="mono" dir="ltr" style="text-align:center;color:#17243A;">${totals.erq}</td>
                <td class="mono" dir="ltr" style="text-align:center;color:#0F766E;">${totals.ipq}</td>
                <td class="mono" dir="ltr" style="text-align:center;color:#047857;">${totals.dhq}</td>
                <td class="mono" dir="ltr" style="text-align:center;color:${totals.ruq > 0 ? "#B45309" : "#047857"};">${totals.ruq}</td>
                <td class="mono" dir="ltr" style="text-align:center;color:#64748B;">${fulfillmentPct}%</td>
              </tr>`
                : ""
            }
          </tbody>
        </table>

      </div>
      <div class="print-bottom-block">
        ${buildSignaturesQrRowHtml({
          rightLabel: isAr ? "إعداد قسم الاستقدام" : "Prepared By",
          rightSub: preparedByName || (isAr ? "قسم عمليات الاستقدام" : "Recruitment Operations"),
          centerLabel: isAr ? "اعتماد إدارة المكتب" : "Office Management Approval",
          office,
          lang,
          showStamp,
          bottomQrHtml: qrSlots.bottomQrHtml,
        })}
        ${buildOfficeFooterHtml(office, lang)}
      </div>
    </div>
  `;

  return wrapA4Document({
    title: `${docCode} - ${isAr ? "ملخص حالة طلبات الاستقدام" : "Recruitment Requests Status Summary"}`,
    lang,
    bodyHtml,
    templateId: "requests_summary",
    docType: "analytics",
  });
}

/**
 * Builds a unified official WASIT A4 document from the Universal Document Print Center
 * with centralized letterhead, escaped variable interpolation, manager signature, stamp, and QR.
 */
export function buildUnifiedCustomDocumentHtml(params: {
  office?: Partial<OfficeProfile> | null;
  lang: Lang;
  title: string;
  docCode: string;
  bodyText: string;
  issueDate?: string;
  qrSettings?: QrCodeSettings | null;
  showStamp?: boolean;
}): string {
  const { office, lang, title, docCode, bodyText, showStamp = true } = params;
  const isAr = lang === "ar";
  const issueDate = toLatinDigits(
    params.issueDate || new Date().toISOString().slice(0, 10)
  );
  const qrSlots = buildDocumentQrSlots({
    office,
    docKind: "report",
    docCode: toLatinDigits(docCode),
    referencePayload: `${toLatinDigits(docCode)}|${issueDate}`,
    label: toLatinDigits(docCode),
  });

  const formattedParagraphs = toLatinDigits(bodyText || "")
    .split(/\r?\n/)
    .map((line: string) => {
      const trimmed = line.trim();
      if (!trimmed) return '<div style="height:8px;"></div>';
      return `<p style="margin:0 0 8px 0;line-height:1.85;font-size:13px;color:#0F2933;">${escapeHtml(trimmed)}</p>`;
    })
    .join("");

  const bodyHtml = `
    <div class="sheet">
      <div class="sheet-main">
        ${buildHeaderHtml({
          office,
          lang,
          docTitleAr: toLatinDigits(title || "مستند رسمي"),
          docTitleEn: toLatinDigits(title || "Official Document"),
          docCode: toLatinDigits(docCode),
          dateLabel: issueDate,
          headerQrHtml: qrSlots.headerQrHtml,
        })}
        <div class="meta-grid" style="margin-bottom:16px;">
          <div class="meta-card">
            <div class="meta-label">${isAr ? "رقم المرجع" : "Reference No."}</div>
            <div class="meta-value mono" dir="ltr">${escapeHtml(toLatinDigits(docCode))}</div>
          </div>
          <div class="meta-card">
            <div class="meta-label">${isAr ? "تاريخ الإصدار" : "Issue Date"}</div>
            <div class="meta-value mono" dir="ltr">${escapeHtml(issueDate)}</div>
          </div>
        </div>
        <div style="border:1px solid #E2E8F0;border-radius:10px;padding:18px 20px;background:#FFFFFF;min-height:240px;">
          ${formattedParagraphs}
        </div>
      </div>
      <div class="print-bottom-block">
        ${buildSignaturesQrRowHtml({
          rightLabel: isAr ? "اعتماد وتوقيع المدير" : "Manager Signature",
          centerLabel: isAr ? "الختم الرسمي للمكتب" : "Official Office Stamp",
          office,
          lang,
          showStamp,
          bottomQrHtml: qrSlots.bottomQrHtml,
        })}
        ${buildOfficeFooterHtml(office, lang)}
      </div>
    </div>
  `;

  return wrapA4Document({
    title: `${toLatinDigits(docCode)} - ${toLatinDigits(title)}`,
    lang,
    bodyHtml,
    templateId: "custom_document",
    docType: "letter",
  });
}

