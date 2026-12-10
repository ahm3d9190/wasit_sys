import fs from "fs";
import path from "path";
import { jsPDF } from "jspdf";
import type {
  DailyReportLanguageMode,
  DailyReportPayload,
} from "../../src/shared/dailyReportsTypes.ts";

let cachedRegularFontB64: string | null = null;
let cachedBoldFontB64: string | null = null;

function resolveFontFile(fileName: string): string | null {
  const candidates = [
    path.resolve(process.cwd(), "server", "assets", "fonts", fileName),
    path.resolve(process.cwd(), "..", "server", "assets", "fonts", fileName),
    `/usr/share/fonts/truetype/dejavu/${fileName}`,
  ];
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) return p;
    } catch {
      // continue checking next path
    }
  }
  return null;
}

function loadFontBase64(kind: "regular" | "bold"): string | null {
  if (kind === "regular" && cachedRegularFontB64) return cachedRegularFontB64;
  if (kind === "bold" && cachedBoldFontB64) return cachedBoldFontB64;
  const fileName = kind === "bold" ? "DejaVuSans-Bold.ttf" : "DejaVuSans.ttf";
  const resolved = resolveFontFile(fileName);
  if (!resolved) return null;
  try {
    const b64 = fs.readFileSync(resolved).toString("base64");
    if (kind === "regular") cachedRegularFontB64 = b64;
    else cachedBoldFontB64 = b64;
    return b64;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Compact Arabic Presentation Forms-B Contextual Shaper + Visual BiDi Helper
// Ensures Arabic glyphs connect & read right-to-left inside jsPDF cleanly.
// ---------------------------------------------------------------------------
type ArabicFormTuple = [number, number, number?, number?]; // [isolated, final, initial?, medial?]

const ARABIC_FORMS: Record<number, ArabicFormTuple> = {
  0x0621: [0xfe80, 0xfe80], // HAMZA
  0x0622: [0xfe81, 0xfe82], // ALEF WITH MADDA ABOVE
  0x0623: [0xfe83, 0xfe84], // ALEF WITH HAMZA ABOVE
  0x0624: [0xfe85, 0xfe86], // WAW WITH HAMZA ABOVE
  0x0625: [0xfe87, 0xfe88], // ALEF WITH HAMZA BELOW
  0x0626: [0xfe89, 0xfe8a, 0xfe8b, 0xfe8c], // YEH WITH HAMZA ABOVE
  0x0627: [0xfe8d, 0xfe8e], // ALEF
  0x0628: [0xfe8f, 0xfe90, 0xfe91, 0xfe92], // BEH
  0x0629: [0xfe93, 0xfe94], // TEH MARBUTA
  0x062a: [0xfe95, 0xfe96, 0xfe97, 0xfe98], // TEH
  0x062b: [0xfe99, 0xfe9a, 0xfe9b, 0xfe9c], // THEH
  0x062c: [0xfe9d, 0xfe9e, 0xfe9f, 0xfea0], // JEEM
  0x062d: [0xfea1, 0xfea2, 0xfea3, 0xfea4], // HAH
  0x062e: [0xfea5, 0xfea6, 0xfea7, 0xfea8], // KHAH
  0x062f: [0xfea9, 0xfeaa], // DAL
  0x0630: [0xfeab, 0xfeac], // THAL
  0x0631: [0xfead, 0xfeae], // REH
  0x0632: [0xfeaf, 0xfeb0], // ZAIN
  0x0633: [0xfeb1, 0xfeb2, 0xfeb3, 0xfeb4], // SEEN
  0x0634: [0xfeb5, 0xfeb6, 0xfeb7, 0xfeb8], // SHEEN
  0x0635: [0xfeb9, 0xfeba, 0xfebb, 0xfebc], // SAD
  0x0636: [0xfebd, 0xfebe, 0xfebf, 0xfec0], // DAD
  0x0637: [0xfec1, 0xfec2, 0xfec3, 0xfec4], // TAH
  0x0638: [0xfec5, 0xfec6, 0xfec7, 0xfec8], // ZAH
  0x0639: [0xfec9, 0xfeca, 0xfecb, 0xfecc], // AIN
  0x063a: [0xfecd, 0xfece, 0xfecf, 0xfed0], // GHAIN
  0x0641: [0xfed1, 0xfed2, 0xfed3, 0xfed4], // FEH
  0x0642: [0xfed5, 0xfed6, 0xfed7, 0xfed8], // QAF
  0x0643: [0xfed9, 0xfeda, 0xfedb, 0xfedc], // KAF
  0x0644: [0xfedd, 0xfede, 0xfedf, 0xfee0], // LAM
  0x0645: [0xfee1, 0xfee2, 0xfee3, 0xfee4], // MEEM
  0x0646: [0xfee5, 0xfee6, 0xfee7, 0xfee8], // NOON
  0x0647: [0xfee9, 0xfeea, 0xfeeb, 0xfeec], // HEH
  0x0648: [0xfeed, 0xfeee], // WAW
  0x0649: [0xfeef, 0xfef0], // ALEF MAKSURA
  0x064a: [0xfef1, 0xfef2, 0xfef3, 0xfef4], // YEH
};

const LAM_ALEF_LIGATURES: Record<number, [number, number]> = {
  0x0622: [0xfef5, 0xfef6],
  0x0623: [0xfef7, 0xfef8],
  0x0625: [0xfef9, 0xfefa],
  0x0627: [0xfefb, 0xfefc],
};

function isDiacritic(cp: number): boolean {
  return (cp >= 0x064b && cp <= 0x065f) || cp === 0x0670;
}

function isArabicChar(cp: number): boolean {
  return (cp >= 0x0600 && cp <= 0x06ff) || (cp >= 0xfe70 && cp <= 0xfefc);
}

function canConnectAfter(cp: number): boolean {
  if (cp === 0x0640) return true; // tatweel
  const tuple = ARABIC_FORMS[cp];
  return Boolean(tuple && tuple[2] !== undefined);
}

function canConnectBefore(cp: number): boolean {
  if (cp === 0x0640) return true;
  return Boolean(ARABIC_FORMS[cp]);
}

function shapeArabicRun(run: string): string {
  const codes = Array.from(run)
    .map((ch) => ch.codePointAt(0) || 0)
    .filter((cp) => !isDiacritic(cp));

  const shaped: number[] = [];
  for (let i = 0; i < codes.length; i += 1) {
    const cur = codes[i];
    const prev = i > 0 ? codes[i - 1] : 0;
    const next = i + 1 < codes.length ? codes[i + 1] : 0;

    // Handle Lam + Alef ligatures
    if (cur === 0x0644 && next && LAM_ALEF_LIGATURES[next]) {
      const prevConnects = Boolean(prev && canConnectAfter(prev));
      const [iso, fin] = LAM_ALEF_LIGATURES[next];
      shaped.push(prevConnects ? fin : iso);
      i += 1;
      continue;
    }

    const forms = ARABIC_FORMS[cur];
    if (!forms) {
      shaped.push(cur);
      continue;
    }

    const connectPrev = Boolean(prev && canConnectAfter(prev));
    const connectNext = Boolean(next && canConnectBefore(next) && forms[2] !== undefined);

    if (connectPrev && connectNext && forms[3] !== undefined) {
      shaped.push(forms[3]);
    } else if (connectPrev) {
      shaped.push(forms[1]);
    } else if (connectNext && forms[2] !== undefined) {
      shaped.push(forms[2]);
    } else {
      shaped.push(forms[0]);
    }
  }

  return shaped
    .reverse()
    .map((cp) => String.fromCodePoint(cp))
    .join("");
}

/**
 * Reorders mixed Arabic + LTR Latin/digits text for visual left-to-right drawing in jsPDF.
 */
export function preparePdfText(raw: string): string {
  const text = String(raw || "").replace(/\s+/g, " ").trim();
  if (!text) return "";

  const hasArabic = Array.from(text).some((ch) => isArabicChar(ch.codePointAt(0) || 0));
  if (!hasArabic) return text;

  // Tokenize into RTL Arabic runs vs LTR runs (Latin/Digits/Codes) vs neutral punctuation/spaces
  const tokens: Array<{ type: "RTL" | "LTR" | "NEUTRAL"; text: string }> = [];
  let curType: "RTL" | "LTR" | "NEUTRAL" | null = null;
  let buf = "";

  const classifyChar = (ch: string): "RTL" | "LTR" | "NEUTRAL" => {
    const cp = ch.codePointAt(0) || 0;
    if (isArabicChar(cp)) return "RTL";
    if (/[A-Za-z0-9@#%$+\-/.:_]/.test(ch)) return "LTR";
    return "NEUTRAL";
  };

  for (const ch of text) {
    const t = classifyChar(ch);
    if (t === curType) {
      buf += ch;
    } else {
      if (curType) tokens.push({ type: curType, text: buf });
      curType = t;
      buf = ch;
    }
  }
  if (curType) tokens.push({ type: curType, text: buf });

  // Merge spaces/punctuation bounded by LTR tokens or RTL tokens neatly
  const visualOrder = [...tokens].reverse().map((tok) => {
    if (tok.type === "RTL") return shapeArabicRun(tok.text);
    // Flip directional brackets in RTL context
    if (tok.type === "NEUTRAL") {
      return tok.text
        .replace(/\(/g, "__LPAREN__")
        .replace(/\)/g, "(")
        .replace(/__LPAREN__/g, ")");
    }
    return tok.text;
  });

  return visualOrder.join("");
}

function pdfAlignSafeText(
  doc: jsPDF,
  text: string,
  x: number,
  y: number,
  options?: { align?: "left" | "right" | "center" }
): void {
  doc.text(preparePdfText(text), x, y, options);
}

export function renderDailyReportPdfBase64(
  payload: DailyReportPayload,
  language: DailyReportLanguageMode = "BILINGUAL"
): string {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4", compress: true });

  const regularFont = loadFontBase64("regular");
  const boldFont = loadFontBase64("bold");
  let activeFamily = "helvetica";

  if (regularFont) {
    doc.addFileToVFS("DejaVuSans.ttf", regularFont);
    doc.addFont("DejaVuSans.ttf", "DejaVuSans", "normal");
    activeFamily = "DejaVuSans";
    if (boldFont) {
      doc.addFileToVFS("DejaVuSans-Bold.ttf", boldFont);
      doc.addFont("DejaVuSans-Bold.ttf", "DejaVuSans", "bold");
    }
  }

  const pageWidth = 210;
  const pageHeight = 297;
  const marginX = 14;
  const contentWidth = pageWidth - marginX * 2;
  let y = 14;

  const setFontSafe = (style: "normal" | "bold", size: number) => {
    if (activeFamily === "DejaVuSans") {
      doc.setFont("DejaVuSans", style === "bold" && boldFont ? "bold" : "normal");
    } else {
      doc.setFont("helvetica", style);
    }
    doc.setFontSize(size);
  };

  const drawHeaderBand = () => {
    doc.setFillColor(15, 41, 51); // #0F2933
    doc.rect(0, 0, pageWidth, 30, "F");
    doc.setFillColor(201, 162, 39); // #C9A227 Gold rule
    doc.rect(0, 30, pageWidth, 1.4, "F");

    doc.setTextColor(255, 255, 255);
    setFontSafe("bold", 14);
    const titleText =
      language === "EN"
        ? `Daily Executive Report — ${payload.officeNameEn || payload.officeNameAr}`
        : `التقرير اليومي للإدارة — ${payload.officeNameAr || payload.officeNameEn}`;
    pdfAlignSafeText(doc, titleText, pageWidth - marginX, 12, { align: "right" });

    setFontSafe("normal", 8.5);
    doc.setTextColor(226, 232, 240);
    const metaLine = `${payload.reportCode}  |  ${payload.dateYmd}  |  ${payload.ownerName}`;
    doc.text(metaLine, marginX, 12);

    const scopeLine =
      language === "EN"
        ? `Selected Metrics: ${payload.selectedItems.length} | Sections Included: ${payload.sections.length}`
        : `البنود المختارة: ${payload.selectedItems.length} | الأقسام المشمولة: ${payload.sections.length}`;
    pdfAlignSafeText(doc, scopeLine, pageWidth - marginX, 22, { align: "right" });

    const tsLine = `Generated: ${new Date(payload.generatedAt).toISOString().replace("T", " ").slice(0, 16)} UTC`;
    doc.text(tsLine, marginX, 22);

    y = 39;
  };

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > pageHeight - 16) {
      doc.addPage();
      y = 16;
    }
  };

  drawHeaderBand();

  if (payload.sections.length === 0) {
    ensureSpace(24);
    doc.setFillColor(248, 250, 252);
    doc.roundedRect(marginX, y, contentWidth, 20, 2, 2, "F");
    doc.setTextColor(51, 65, 85);
    setFontSafe("normal", 10);
    pdfAlignSafeText(
      doc,
      language === "EN" ? "No metrics selected in report scope." : "لم يتم تحديد بنود في نطاق التقرير.",
      pageWidth - marginX - 4,
      y + 11,
      { align: "right" }
    );
  }

  for (const sec of payload.sections) {
    ensureSpace(22);

    // Section Title Strip
    doc.setFillColor(240, 253, 250);
    doc.setDrawColor(15, 118, 110);
    doc.roundedRect(marginX, y, contentWidth, 10, 1.5, 1.5, "FD");

    doc.setTextColor(15, 41, 51);
    setFontSafe("bold", 10.5);
    const secTitle =
      language === "EN"
        ? sec.labelEn
        : language === "AR"
          ? sec.labelAr
          : `${sec.labelAr} — ${sec.labelEn}`;
    pdfAlignSafeText(doc, secTitle, pageWidth - marginX - 3, y + 6.6, { align: "right" });

    setFontSafe("normal", 8);
    doc.setTextColor(15, 118, 110);
    doc.text(`${sec.selectedItemCount}/${sec.totalCatalogItemCount}`, marginX + 3, y + 6.4);

    y += 13;

    for (const metric of sec.metrics) {
      ensureSpace(24);

      // Metric KPI card header
      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(203, 213, 225);
      doc.roundedRect(marginX, y, contentWidth, 13, 1.5, 1.5, "FD");

      doc.setTextColor(15, 41, 51);
      setFontSafe("bold", 9.5);
      const metricLabel =
        language === "EN"
          ? metric.labelEn
          : language === "AR"
            ? metric.labelAr
            : `${metric.labelAr}`;
      pdfAlignSafeText(doc, metricLabel, pageWidth - marginX - 3, y + 5.5, { align: "right" });

      setFontSafe("bold", 10);
      doc.setTextColor(15, 118, 110);
      pdfAlignSafeText(doc, metric.primaryValue, marginX + 3, y + 6, { align: "left" });

      if (metric.secondaryValue) {
        setFontSafe("normal", 7.8);
        doc.setTextColor(100, 116, 139);
        pdfAlignSafeText(doc, metric.secondaryValue, pageWidth - marginX - 3, y + 10.5, { align: "right" });
      }

      y += 15;

      // Detailed rows for this metric
      if (metric.rows.length > 0) {
        for (const row of metric.rows.slice(0, 25)) {
          ensureSpace(7.5);
          doc.setDrawColor(241, 245, 249);
          doc.line(marginX, y + 5.5, pageWidth - marginX, y + 5.5);

          setFontSafe("normal", 8.2);
          doc.setTextColor(30, 41, 59);
          const rowTitle =
            language === "EN"
              ? row.titleEn
              : row.titleAr;
          const fullTitle = row.code ? `[${row.code}] ${rowTitle}` : rowTitle;
          pdfAlignSafeText(doc, fullTitle.slice(0, 72), pageWidth - marginX - 2, y + 3.8, { align: "right" });

          setFontSafe("bold", 8.2);
          doc.setTextColor(15, 41, 51);
          pdfAlignSafeText(doc, row.value, marginX + 2, y + 3.8, { align: "left" });

          y += 6.2;

          if (row.note) {
            ensureSpace(5);
            setFontSafe("normal", 7.2);
            doc.setTextColor(100, 116, 139);
            pdfAlignSafeText(doc, row.note.slice(0, 90), pageWidth - marginX - 4, y + 2.8, { align: "right" });
            y += 4.5;
          }
        }
      }

      y += 3;
    }

    y += 2;
  }

  // Page numbering footer
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p += 1) {
    doc.setPage(p);
    doc.setDrawColor(226, 232, 240);
    doc.line(marginX, pageHeight - 11, pageWidth - marginX, pageHeight - 11);
    setFontSafe("normal", 7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(`${payload.reportCode}`, marginX, pageHeight - 6.5);
    doc.text(`${p} / ${totalPages}`, pageWidth - marginX, pageHeight - 6.5, { align: "right" });
  }

  const buf = Buffer.from(doc.output("arraybuffer"));
  return buf.toString("base64");
}
