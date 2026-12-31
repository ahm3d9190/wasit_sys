/**
 * Arabic Currency Tafqeet Converter (SAR — الريال السعودي والهللة)
 * Converts numeric amounts into accurate formal Arabic legal/financial words
 * suitable for Gulf invoices, quotations, vouchers, and financial claim letters.
 */

const ONES = [
  "",
  "واحد",
  "اثنان",
  "ثلاثة",
  "أربعة",
  "خمسة",
  "ستة",
  "سبعة",
  "ثمانية",
  "تسعة",
];

const ONES_FEM = [
  "",
  "واحدة",
  "اثنتان",
  "ثلاث",
  "أربع",
  "خمس",
  "ست",
  "سبع",
  "ثماني",
  "تسع",
];

const TEENS = [
  "عشرة",
  "أحد عشر",
  "اثنا عشر",
  "ثلاثة عشر",
  "أربعة عشر",
  "خمسة عشر",
  "ستة عشر",
  "سبعة عشر",
  "ثمانية عشر",
  "تسعة عشر",
];

const TEENS_FEM = [
  "عشر",
  "إحدى عشرة",
  "اثنتا عشرة",
  "ثلاث عشرة",
  "أربع عشرة",
  "خمس عشرة",
  "ست عشرة",
  "سبع عشرة",
  "ثماني عشرة",
  "تسع عشرة",
];

const TENS = [
  "",
  "",
  "عشرون",
  "ثلاثون",
  "أربعون",
  "خمسون",
  "ستون",
  "سبعون",
  "ثمانون",
  "تسعون",
];

const HUNDREDS = [
  "",
  "مائة",
  "مائتان",
  "ثلاثمائة",
  "أربعمائة",
  "خمسمائة",
  "ستمائة",
  "سبعمائة",
  "ثمانمائة",
  "تسعمائة",
];

function convertHundreds(num: number, feminine = false): string {
  const n = Math.floor(num);
  if (n === 0) return "";
  const parts: string[] = [];
  const h = Math.floor(n / 100);
  const rem = n % 100;

  if (h > 0) parts.push(HUNDREDS[h]);

  if (rem > 0) {
    if (rem < 10) {
      parts.push(feminine ? ONES_FEM[rem] : ONES[rem]);
    } else if (rem < 20) {
      parts.push(feminine ? TEENS_FEM[rem - 10] : TEENS[rem - 10]);
    } else {
      const o = rem % 10;
      const t = Math.floor(rem / 10);
      if (o > 0) {
        parts.push(`${feminine ? ONES_FEM[o] : ONES[o]} و${TENS[t]}`);
      } else {
        parts.push(TENS[t]);
      }
    }
  }

  return parts.join(" و");
}

function unitLabel(
  value: number,
  singular: string,
  dual: string,
  plural: string,
  singularAccusative: string
): string {
  if (value === 1) return singular;
  if (value === 2) return dual;
  const mod100 = value % 100;
  if (mod100 >= 3 && mod100 <= 10) return plural;
  if (mod100 >= 11 && mod100 <= 99) return singularAccusative;
  return singular;
}

export function numberToArabicWords(num: number, feminine = false): string {
  const abs = Math.floor(Math.abs(num));
  if (abs === 0) return "صفر";

  const parts: string[] = [];

  const billions = Math.floor(abs / 1_000_000_000);
  const millions = Math.floor((abs % 1_000_000_000) / 1_000_000);
  const thousands = Math.floor((abs % 1_000_000) / 1_000);
  const rest = abs % 1_000;

  if (billions > 0) {
    if (billions === 1) parts.push("مليار");
    else if (billions === 2) parts.push("ملياران");
    else {
      parts.push(
        `${convertHundreds(billions, false)} ${unitLabel(billions, "مليار", "ملياران", "مليارات", "ملياراً")}`
      );
    }
  }

  if (millions > 0) {
    if (millions === 1) parts.push("مليون");
    else if (millions === 2) parts.push("مليونان");
    else {
      parts.push(
        `${convertHundreds(millions, false)} ${unitLabel(millions, "مليون", "مليونان", "ملايين", "مليوناً")}`
      );
    }
  }

  if (thousands > 0) {
    if (thousands === 1) parts.push("ألف");
    else if (thousands === 2) parts.push("ألفان");
    else {
      parts.push(
        `${convertHundreds(thousands, false)} ${unitLabel(thousands, "ألف", "ألفان", "آلاف", "ألفاً")}`
      );
    }
  }

  if (rest > 0) {
    parts.push(convertHundreds(rest, feminine));
  }

  return parts.join(" و");
}

export function formatSarArabicTafqeet(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.max(0, amount) : 0;
  const rounded = Math.round(safe * 100);
  const riyals = Math.floor(rounded / 100);
  const halalas = rounded % 100;

  if (riyals === 0 && halalas === 0) {
    return "فقط صفر ريال سعودي لا غير";
  }

  const segments: string[] = [];

  if (riyals > 0) {
    if (riyals === 1) {
      segments.push("ريال سعودي واحد");
    } else if (riyals === 2) {
      segments.push("ريالان سعوديان");
    } else {
      const rUnit = unitLabel(
        riyals,
        "ريال سعودي",
        "ريالان سعوديان",
        "ريالات سعودية",
        "ريالاً سعودياً"
      );
      segments.push(`${numberToArabicWords(riyals, false)} ${rUnit}`);
    }
  }

  if (halalas > 0) {
    if (halalas === 1) {
      segments.push("هللة واحدة");
    } else if (halalas === 2) {
      segments.push("هللتان");
    } else {
      const hUnit = unitLabel(halalas, "هللة", "هللتان", "هللات", "هللة");
      segments.push(`${numberToArabicWords(halalas, true)} ${hUnit}`);
    }
  }

  return `فقط ${segments.join(" و")} لا غير`;
}
