/**
 * Gulf-Formal Financial Claim Sheet ("المطالبة المالية") Builder & 2-Page PDF Combiner
 *
 * Respects:
 * - Active PrintThemeConfig (colors, header visibility, doc-type badge, density, footer anchoring)
 * - NO_BREAKDOWN tax mode (never leaks VAT breakdown when document is NO_BREAKDOWN)
 * - Official office stamp / custom stamp auto-replacement
 * - Safe HTML escaping on all dynamic inputs
 */

import { buildDefaultOfficeStampDataUrl } from "./defaultOfficeStamp.ts";
import { applyPrintThemeToHtml, resolveRuntimePrintTheme } from "./printThemeRuntime.ts";
import type { OfficeProfile } from "../shared/types.ts";

export interface FinancialClaimParagraph {
  id: string;
  text: string;
}

export interface FinancialClaimTable {
  id: string;
  title: string;
  headers: string[];
  rows: string[][];
}

export interface FinancialClaimData {
  docKind: "invoice" | "quote";
  docCode: string;
  requestCode?: string;
  claimRef: string;
  claimDate: string;
  dueDate?: string;
  customerName: string;
  customerAddress?: string;
  customerPhone?: string;
  customerTaxNumber?: string;
  amountSar: number;
  tafqeetText: string;
  isNoBreakdown: boolean;
  subject: string;
  greeting: string;
  bodyText: string;
  closingText: string;
  bankName: string;
  accountHolder: string;
  accountNumber: string;
  iban: string;
  crNumber: string;
  unifiedNumber: string;
  officeAddress: string;
  officePhone: string;
  officeEmail: string;
  signatoryTitle: string;
  signatoryName: string;
  showHeader: boolean;
  showDocTypeBadge: boolean;
  showBankBox: boolean;
  showStamp: boolean;
  showSignature: boolean;
  showFooter: boolean;
  extraParagraphs: FinancialClaimParagraph[];
  extraTables: FinancialClaimTable[];
}

function esc(value: string | number | null | undefined): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function resolveSafeImg(src: string | null | undefined, fallback: string): string {
  if (!src) return fallback;
  const trimmed = src.trim();
  if (
    trimmed.startsWith("data:image/") ||
    trimmed.startsWith("/") ||
    trimmed.startsWith("https://") ||
    trimmed.startsWith("http://")
  ) {
    return trimmed;
  }
  return fallback;
}

function getBaseUrl(): string {
  if (typeof window !== "undefined" && window.location?.origin) {
    return window.location.origin;
  }
  return "";
}

export function buildFinancialClaimInnerHtml(
  claim: FinancialClaimData,
  office?: Partial<OfficeProfile> | null
): string {
  const baseUrl = getBaseUrl();
  const logoSrc = resolveSafeImg(
    office?.logoDataUrl,
    `${baseUrl}/brand/wasit/wasit-logo-light.png`
  );
  const customStampSrc = resolveSafeImg(office?.stampDataUrl, "");
  const defaultStampSrc = buildDefaultOfficeStampDataUrl(office?.nameAr, office?.nameEn);
  const activeStampSrc = customStampSrc || defaultStampSrc;
  const officeNameAr = office?.nameAr || "مكتب وسيط التعاون للاستقدام";
  const officeNameEn = office?.nameEn || "WASIT AL TAOUN for Recruitment";

  const formattedAmount = claim.amountSar.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  const extraParagraphsHtml = claim.extraParagraphs
    .filter((p) => p.text.trim())
    .map(
      (p) =>
        `<p style="margin:0 0 10px 0;font-size:12.5px;line-height:1.9;white-space:pre-wrap;color:var(--pt-body,#17243A);">${esc(p.text)}</p>`
    )
    .join("");

  const extraTablesHtml = claim.extraTables
    .filter((tbl) => tbl.headers.length > 0)
    .map((tbl) => {
      const ths = tbl.headers
        .map(
          (h) =>
            `<th style="padding:7px 9px;border:1px solid var(--pt-th-bg,#0F766E);background:var(--pt-th-bg,#0F766E);color:var(--pt-th-fg,#FFFFFF);font-weight:700;text-align:right;font-size:11.5px;">${esc(h)}</th>`
        )
        .join("");
      const trs = tbl.rows
        .map(
          (r, ri) =>
            `<tr>${tbl.headers
              .map(
                (_, ci) =>
                  `<td style="padding:6px 9px;border:1px solid var(--pt-border,#CBD5E1);background:${ri % 2 === 1 ? "var(--pt-zebra,#F8FAFC)" : "#FFFFFF"};color:var(--pt-body,#17243A);font-size:11.5px;">${esc(r[ci] ?? "")}</td>`
              )
              .join("")}</tr>`
        )
        .join("");
      return `
        <div data-print-slot="tables" data-scroll-target="tables" style="margin:12px 0;break-inside:avoid;page-break-inside:avoid;">
          ${tbl.title.trim() ? `<div class="section-heading" style="font-size:12px;font-weight:800;color:var(--pt-heading,#17243A);margin-bottom:5px;border-right:3px solid var(--pt-accent,#B8922E);padding-right:8px;">${esc(tbl.title)}</div>` : ""}
          <table style="width:100%;border-collapse:collapse;">
            <thead><tr>${ths}</tr></thead>
            <tbody>${trs}</tbody>
          </table>
        </div>
      `;
    })
    .join("");

  const docTypeLabel = claim.docKind === "invoice" ? "فاتورة" : "عرض سعر";

  return `
    <div class="sheet financial-claim-sheet" style="min-height:268mm;display:flex;flex-direction:column;justify-content:space-between;background:#FFFFFF;">
      <div style="flex:1 0 auto;">
        ${
          claim.showHeader
            ? `
          <div class="header-bar" data-print-slot="header" data-scroll-target="header" style="display:flex;align-items:center;justify-content:space-between;gap:14px;padding-bottom:8px;border-bottom:3px solid var(--pt-accent,#B8922E);margin-bottom:11px;">
            <div class="brand-group" style="display:flex;align-items:center;gap:12px;">
              <img class="brand-logo" src="${esc(logoSrc)}" alt="${esc(officeNameAr)}" style="height:56px;width:auto;object-fit:contain;" />
              <div>
                <div class="brand-title-ar" style="font-size:17px;font-weight:800;color:var(--pt-heading,#17243A);line-height:1.25;">${esc(officeNameAr)}</div>
                <div class="brand-title-en" dir="ltr" style="font-size:10.5px;font-weight:700;color:#475569;margin-top:2px;">${esc(officeNameEn)}</div>
                <div style="font-size:9.8px;color:#64748B;margin-top:2px;">
                  ${claim.crNumber ? `س.ت: <span class="mono" dir="ltr">${esc(claim.crNumber)}</span>` : ""}
                  ${claim.crNumber && claim.unifiedNumber ? " · " : ""}
                  ${claim.unifiedNumber ? `الرقم الموحد: <span class="mono" dir="ltr">${esc(claim.unifiedNumber)}</span>` : ""}
                </div>
              </div>
            </div>
            <div class="doc-meta-box" style="text-align:left;border:1px solid #CBD5E1;border-radius:8px;padding:7px 11px;background:#F8FAFC;min-width:160px;">
              ${
                claim.showDocTypeBadge
                  ? `<div class="doc-type-title" data-doc-type-badge="true" data-scroll-target="docTypeBadge" style="font-size:13.5px;font-weight:800;color:var(--pt-heading,#17243A);">مطالبة مالية رسمية</div>`
                  : ""
              }
              <div class="doc-code" data-header-submeta="true" dir="ltr" style="font-family:'IBM Plex Mono',monospace;font-size:11px;font-weight:700;color:var(--pt-accent,#B8922E);margin-top:2px;">${esc(claim.claimRef)}</div>
              <div class="doc-sub" data-header-submeta="true" style="font-size:10px;color:#475569;margin-top:1px;">${esc(claim.claimDate)}</div>
            </div>
          </div>
        `
            : ""
        }

        <!-- Formal Recipient & Reference Strip -->
        <div class="info-grid" data-print-slot="meta" data-scroll-target="meta" style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px 16px;padding:10px 12px;border:1px solid var(--pt-border,#CBD5E1);border-radius:8px;background:var(--pt-zebra,#F8FAFC);margin-bottom:14px;font-size:11.5px;">
          <div><strong style="color:#475569;">السادة / الأستاذ:</strong> <span style="font-weight:800;color:var(--pt-heading,#17243A);">${esc(claim.customerName)}</span></div>
          <div><strong style="color:#475569;">مرجع ${docTypeLabel}:</strong> <span class="mono" dir="ltr" style="font-weight:700;color:var(--pt-heading,#17243A);">${esc(claim.docCode)}</span>${claim.requestCode ? ` · <span class="mono" dir="ltr">${esc(claim.requestCode)}</span>` : ""}</div>
          <div><strong style="color:#475569;">تاريخ المطالبة:</strong> <span class="mono" dir="ltr">${esc(claim.claimDate)}</span></div>
          <div><strong style="color:#475569;">تاريخ الاستحقاق:</strong> <span class="mono" dir="ltr">${esc(claim.dueDate || "عند الاستلام")}</span></div>
          ${claim.customerAddress ? `<div style="grid-column:1/-1;"><strong style="color:#475569;">العنوان:</strong> ${esc(claim.customerAddress)}</div>` : ""}
        </div>

        <!-- Subject Line -->
        <div style="margin-bottom:14px;padding:8px 12px;border-right:4px solid var(--pt-accent,#B8922E);background:#FFFDF7;border-radius:6px;font-size:13px;font-weight:800;color:var(--pt-heading,#17243A);">
          الموضوع: ${esc(claim.subject)}
        </div>

        <!-- Formal Greeting & Body -->
        <div data-print-slot="body" data-scroll-target="body" style="margin-bottom:14px;">
          <p style="margin:0 0 10px 0;font-size:13px;font-weight:700;color:var(--pt-heading,#17243A);">${esc(claim.greeting)}</p>
          <p style="margin:0 0 12px 0;font-size:12.5px;line-height:1.95;white-space:pre-wrap;color:var(--pt-body,#17243A);">${esc(claim.bodyText)}</p>
          ${extraParagraphsHtml}
        </div>

        <!-- Highlighted Amount & Tafqeet Box -->
        <div data-print-slot="totals" data-scroll-target="vat" style="border:1.5px solid var(--pt-th-bg,#0F766E);border-radius:10px;overflow:hidden;margin:14px 0;break-inside:avoid;page-break-inside:avoid;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 14px;background:var(--pt-th-bg,#0F766E);color:var(--pt-th-fg,#FFFFFF);">
            <span style="font-size:12.5px;font-weight:700;">
              ${claim.isNoBreakdown ? "إجمالي مبلغ المطالبة المستحق (بدون تفصيل ضريبي)" : "إجمالي مبلغ المطالبة المستحق (شامل ضريبة القيمة المضافة إن وجدت)"}
            </span>
            <span class="mono" dir="ltr" style="font-size:18px;font-weight:800;letter-spacing:0.3px;">SAR ${esc(formattedAmount)}</span>
          </div>
          <div style="padding:10px 14px;background:#F8FAFC;font-size:12.5px;font-weight:700;color:var(--pt-heading,#17243A);border-top:1px solid var(--pt-border,#CBD5E1);">
            <span style="color:#475569;font-weight:600;">المبلغ كتابةً (التفقيط): </span>
            <span>${esc(claim.tafqeetText)}</span>
          </div>
        </div>

        ${extraTablesHtml}

        <!-- Gulf Formal Bank Transfer Box -->
        ${
          claim.showBankBox
            ? `
          <div style="border:1px solid var(--pt-border,#CBD5E1);border-radius:10px;padding:12px 14px;background:#FFFFFF;margin:14px 0;break-inside:avoid;page-break-inside:avoid;">
            <div class="section-heading" style="font-size:12.5px;font-weight:800;color:var(--pt-heading,#17243A);margin-bottom:8px;padding-bottom:5px;border-bottom:1px solid #E2E8F0;">
              بيانات التحويل البنكي الرسمي
            </div>
            <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px 18px;font-size:11.5px;">
              <div><span style="color:#64748B;">اسم البنك:</span> <strong style="color:var(--pt-heading,#17243A);">${esc(claim.bankName || "—")}</strong></div>
              <div><span style="color:#64748B;">اسم صاحب الحساب:</span> <strong style="color:var(--pt-heading,#17243A);">${esc(claim.accountHolder || officeNameAr)}</strong></div>
              <div><span style="color:#64748B;">رقم الحساب:</span> <strong class="mono" dir="ltr" style="color:var(--pt-heading,#17243A);">${esc(claim.accountNumber || "—")}</strong></div>
              <div><span style="color:#64748B;">رقم الآيبان (IBAN):</span> <strong class="mono" dir="ltr" style="color:#0F766E;font-size:11.5px;">${esc(claim.iban || "—")}</strong></div>
            </div>
          </div>
        `
            : ""
        }

        ${claim.closingText.trim() ? `<p style="margin:12px 0 0 0;font-size:12.5px;line-height:1.9;white-space:pre-wrap;color:var(--pt-body,#17243A);">${esc(claim.closingText)}</p>` : ""}
      </div>

      <!-- Anchored Bottom Block: Stamp, Signature & Contact Footer -->
      <div class="print-bottom-block" style="margin-top:auto;padding-top:16px;flex-shrink:0;break-inside:avoid;page-break-inside:avoid;">
        ${
          claim.showStamp || claim.showSignature
            ? `
          <div style="display:flex;align-items:flex-end;justify-content:space-between;gap:24px;padding-bottom:14px;">
            <div style="min-width:140px;text-align:center;">
              ${
                claim.showStamp
                  ? `
                <div class="wasit-stamp-block" data-print-stamp="true" data-scroll-target="stamp" data-stamp-custom="${customStampSrc ? "1" : "0"}" data-stamp-custom-src="${esc(customStampSrc)}" data-stamp-default-src="${esc(defaultStampSrc)}" style="display:flex;flex-direction:column;align-items:center;gap:2px;">
                  <img class="wasit-stamp-img" src="${esc(activeStampSrc)}" alt="Stamp" style="max-height:74px;max-width:110px;object-fit:contain;opacity:0.92;" />
                  <div style="font-size:9.5px;color:#64748B;">الختم الرسمي المعتمد</div>
                </div>
              `
                  : ""
              }
            </div>
            <div class="sig-box" data-print-signatures="true" data-scroll-target="signatures" style="min-width:210px;text-align:center;">
              ${
                claim.showSignature
                  ? `
                <div style="font-size:11.5px;font-weight:700;color:#475569;margin-bottom:4px;">${esc(claim.signatoryTitle)}</div>
                <div style="font-size:13.5px;font-weight:800;color:var(--pt-heading,#17243A);padding-bottom:26px;border-bottom:1.5px solid #94A3B8;">${esc(claim.signatoryName)}</div>
                <div style="font-size:9.5px;color:#64748B;margin-top:4px;">التوقيع والاعتماد</div>
              `
                  : ""
              }
            </div>
          </div>
        `
            : ""
        }

        ${
          claim.showFooter
            ? `
          <div class="footer-bar" data-print-contact="true" data-scroll-target="footer" style="border-top:3px solid var(--pt-accent,#B8922E);padding-top:7px;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;font-size:9.5px;color:#475569;">
            <span>${esc(claim.officeAddress || office?.addressAr || "")}</span>
            <span class="mono" dir="ltr">
              ${claim.officePhone ? `Tel: ${esc(claim.officePhone)}` : ""}
              ${claim.officePhone && claim.officeEmail ? " · " : ""}
              ${claim.officeEmail ? esc(claim.officeEmail) : ""}
            </span>
          </div>
        `
            : ""
        }
      </div>
    </div>
  `;
}

export function buildFinancialClaimDocumentHtml(
  claim: FinancialClaimData,
  office?: Partial<OfficeProfile> | null
): string {
  const inner = buildFinancialClaimInnerHtml(claim, office);
  const baseHtml = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <title>مطالبة مالية — ${esc(claim.claimRef)}</title>
  <style>
    @page { size: A4; margin: 10mm 12mm; }
    * { box-sizing: border-box; }
    body { margin: 0; padding: 0; font-family: 'Tajawal', 'Cairo', 'IBM Plex Sans Arabic', Tahoma, Arial, sans-serif; background: #FFFFFF; color: #17243A; }
    .mono { font-family: 'IBM Plex Mono', monospace; font-variant-numeric: tabular-nums; }
    @media screen {
      body { background: #E2E8F0; padding: 14px; }
      .print-doc .sheet { max-width: 210mm; margin: 0 auto; padding: 10mm 12mm; box-shadow: 0 6px 24px rgba(15, 23, 42, 0.14); border-radius: 6px; }
    }
    @media print {
      body { background: #FFFFFF; padding: 0; }
      .print-doc .sheet { box-shadow: none; padding: 0; max-width: none; }
    }
  </style>
</head>
<body>
  <div class="print-doc" dir="rtl" data-template-id="letterhead_report" data-doc-type="letter" ${claim.isNoBreakdown ? 'data-no-breakdown="1"' : ""}>
    ${inner}
  </div>
</body>
</html>`;

  const resolved = resolveRuntimePrintTheme({
    templateId: "letterhead_report",
    docType: "letter",
  });
  return applyPrintThemeToHtml(baseHtml, resolved.theme, {
    templateId: "letterhead_report",
    docType: "letter",
    isNoBreakdown: claim.isNoBreakdown,
  });
}

/**
 * Combines a primary Invoice or Quotation HTML document with the editable Financial Claim
 * page as a unified 2-page A4 print/PDF package with an explicit page break between them.
 */
export function combineDocumentWithFinancialClaimHtml(
  primaryDocHtml: string,
  claim: FinancialClaimData,
  office?: Partial<OfficeProfile> | null
): string {
  const claimInner = buildFinancialClaimInnerHtml(claim, office);
  const printResetStyle = `<style>
      @media screen {
        [data-financial-claim-page="true"] { margin-top: 20px; border-top: 2px dashed #94A3B8; padding-top: 16px; }
      }
      @media print {
        [data-financial-claim-page="true"] { margin-top: 0 !important; border-top: 0 !important; padding-top: 0 !important; page-break-before: always !important; break-before: page !important; }
        .financial-claim-sheet { min-height: 266mm !important; padding: 0 !important; box-shadow: none !important; }
      }
    </style>`;
  const pageBreakBlock = `
    ${printResetStyle}
    <div data-financial-claim-page="true">
      ${claimInner}
    </div>
  `;

  if (typeof DOMParser === "undefined") {
    return primaryDocHtml.includes("</body>")
      ? primaryDocHtml.replace("</body>", `${pageBreakBlock}\n</body>`)
      : `${primaryDocHtml}\n${pageBreakBlock}`;
  }

  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(primaryDocHtml, "text/html");
    doc.querySelectorAll("[data-financial-claim-page='true']").forEach((el) => el.remove());

    const printDoc = doc.querySelector(".print-doc");
    if (printDoc) {
      const container = doc.createElement("div");
      container.setAttribute("data-financial-claim-page", "true");
      container.style.pageBreakBefore = "always";
      container.style.breakBefore = "page";
      container.innerHTML = claimInner;
      printDoc.appendChild(container);
      if (claim.isNoBreakdown) {
        printDoc.setAttribute("data-no-breakdown", "1");
      }
    } else {
      const container = doc.createElement("div");
      container.setAttribute("data-financial-claim-page", "true");
      container.innerHTML = claimInner;
      doc.body.appendChild(container);
    }

    // Add screen separator style so users clearly see page 1 and page 2 inside preview
    const sepStyle = doc.createElement("style");
    sepStyle.textContent = `
      @media screen {
        [data-financial-claim-page="true"] { margin-top: 20px; border-top: 2px dashed #94A3B8; padding-top: 16px; }
      }
      @media print {
        [data-financial-claim-page="true"] { margin-top: 0 !important; border-top: 0 !important; padding-top: 0 !important; page-break-before: always !important; break-before: page !important; }
        .financial-claim-sheet { min-height: 266mm !important; padding: 0 !important; box-shadow: none !important; }
      }
    `;
    doc.head.appendChild(sepStyle);

    return `<!DOCTYPE html>\n${doc.documentElement.outerHTML}`;
  } catch {
    return primaryDocHtml.includes("</body>")
      ? primaryDocHtml.replace("</body>", `${pageBreakBlock}\n</body>`)
      : `${primaryDocHtml}\n${pageBreakBlock}`;
  }
}
