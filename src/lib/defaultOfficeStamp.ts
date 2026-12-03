/**
 * Built-In Circular Arabic Corporate Default System Stamp (ختم النظام الافتراضي)
 * Self-contained inline SVG matching WASIT Navy (#17243A) / Teal (#167D83) / Gold (#D69A36).
 */

export type StampPrintMode = "CUSTOM" | "DEFAULT" | "NONE";

function escapeSvgText(val: string): string {
  return val
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function buildDefaultOfficeStampSvg(
  officeNameAr?: string | null,
  officeNameEn?: string | null
): string {
  const arName = escapeSvgText((officeNameAr || "مكتب وسيط التعاون للاستقدام").trim().slice(0, 34));
  const enName = escapeSvgText((officeNameEn || "WASIT RECRUITMENT").trim().slice(0, 32).toUpperCase());

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 220" width="220" height="220" role="img" aria-label="${arName}">
  <defs>
    <path id="wasitTopArc" d="M 32,110 A 78,78 0 1,1 188,110" />
    <path id="wasitBottomArc" d="M 186,114 A 76,76 0 1,1 34,114" />
  </defs>
  <circle cx="110" cy="110" r="102" fill="none" stroke="#17243A" stroke-width="4" />
  <circle cx="110" cy="110" r="95" fill="none" stroke="#D69A36" stroke-width="1.5" stroke-dasharray="4 3" />
  <circle cx="110" cy="110" r="64" fill="none" stroke="#167D83" stroke-width="2" />
  <circle cx="110" cy="110" r="59" fill="rgba(22,125,131,0.04)" stroke="#17243A" stroke-width="1" opacity="0.6" />
  <text fill="#17243A" font-family="Tajawal, Arial, sans-serif" font-size="13.5" font-weight="800" text-anchor="middle">
    <textPath href="#wasitTopArc" startOffset="50%">${arName}</textPath>
  </text>
  <text fill="#167D83" font-family="Plus Jakarta Sans, Arial, sans-serif" font-size="9.5" font-weight="700" letter-spacing="1.2" text-anchor="middle">
    <textPath href="#wasitBottomArc" startOffset="50%">${enName}</textPath>
  </text>
  <polygon points="110,73 113,81 121,81 115,86 117,94 110,89 103,94 105,86 99,81 107,81" fill="#D69A36" />
  <text x="110" y="112" text-anchor="middle" fill="#17243A" font-family="Tajawal, Arial, sans-serif" font-size="14" font-weight="800">الختم الرسمي</text>
  <text x="110" y="129" text-anchor="middle" fill="#167D83" font-family="Plus Jakarta Sans, Arial, sans-serif" font-size="9.5" font-weight="700" letter-spacing="1.4">APPROVED · VERIFIED</text>
  <line x1="72" y1="138" x2="148" y2="138" stroke="#D69A36" stroke-width="1.5" />
  <text x="110" y="151" text-anchor="middle" fill="#17243A" font-family="IBM Plex Mono, monospace" font-size="9" font-weight="700">ESNAD 2 ERP</text>
</svg>`;
}

export function buildDefaultOfficeStampDataUrl(
  officeNameAr?: string | null,
  officeNameEn?: string | null
): string {
  const svg = buildDefaultOfficeStampSvg(officeNameAr, officeNameEn);
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

