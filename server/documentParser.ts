import crypto from "crypto";
import * as XLSX from "xlsx";
import { extractText, getDocumentProxy } from "unpdf";
import type { SmartDocumentParseResult, SmartImportRow } from "../src/shared/types.ts";

function normalizeArabicDigits(input: string): string {
  return input
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .trim();
}

function cleanSpaces(input: string): string {
  return input.replace(/\s+/g, " ").trim();
}

function inferCustomerType(rawType: string | undefined, customerName: string, identifier: string): "INDIVIDUAL" | "COMPANY" {
  const t = (rawType || "").toLowerCase().trim();
  if (t.includes("comp") || t.includes("corp") || t.includes("شرك") || t.includes("مؤسس") || t.includes("منشأ")) {
    return "COMPANY";
  }
  if (t.includes("ind") || t.includes("فرد") || t.includes("شخص")) {
    return "INDIVIDUAL";
  }
  const n = customerName.toLowerCase();
  if (
    /(شركة|مؤسسة|مجموعة|مطعم|فندق|مستشفى|صالون|مركز|مشغل|سبا)/i.test(customerName) ||
    /\b(co|company|est|establishment|estableshment|establesment|salon|spa|center|centre|industries|services|corp|ltd|llc|group|clinic|trading)\b/i.test(n)
  ) {
    return "COMPANY";
  }
  const cleanId = normalizeArabicDigits(identifier);
  if (/^(40|70|1010|2050|30)/.test(cleanId) && cleanId.length === 10 && !/^[12]/.test(cleanId)) {
    return "COMPANY";
  }
  return "INDIVIDUAL";
}

function parsePositiveInt(val: unknown, fallback = 1): number {
  const str = normalizeArabicDigits(String(val ?? "")).replace(/[^\d]/g, "");
  const n = Number(str);
  return Number.isFinite(n) && n >= 1 && n <= 100 ? Math.floor(n) : fallback;
}

function parseOptionalSalary(val: unknown): number | null {
  const str = normalizeArabicDigits(String(val ?? "")).replace(/[^\d.]/g, "");
  if (!str) return null;
  const n = Number(str);
  return Number.isFinite(n) && n >= 400 && n <= 30000 ? Math.round(n) : null;
}

function detectBackout(procedures: string, status: string, notes: string): boolean {
  const combined = `${procedures} ${status} ${notes}`.toLowerCase();
  return /(back\s*out|backout|withdr|cancel|انسحاب|منسحب|إلغاء|ملغي|رفضت السفر|not responding)/i.test(combined);
}

export function computeMissingFields(row: Omit<SmartImportRow, "missingFields">): string[] {
  const missing: string[] = [];
  if (!row.customerName.trim()) missing.push("customerName");
  if (!row.specialization.trim()) missing.push("specialization");
  if (!row.nationality.trim()) missing.push("nationality");
  if (!row.location.trim()) missing.push("location");
  if (!row.jobOrderDate.trim()) missing.push("jobOrderDate");
  if (!row.officer.trim()) missing.push("officer");
  if (!row.candidateName.trim()) missing.push("candidateName");
  if (!row.visaNo.trim()) missing.push("visaNo");
  return missing;
}

function summarizeParseResult(
  format: "EXCEL" | "CSV" | "PDF",
  templateType: "WASIT_STAGES_14COL" | "STANDARD_BULK",
  fileName: string,
  rawRows: Array<Omit<SmartImportRow, "missingFields">>,
  rawTextPreview: string,
  warnings: string[]
): SmartDocumentParseResult {
  const rows: SmartImportRow[] = rawRows.map((r) => ({
    ...r,
    missingFields: computeMissingFields(r),
  }));

  const emptyFieldsSummary: Record<string, number> = {};
  let candidateCount = 0;
  let procedureCount = 0;
  let vacantSlotCount = 0;

  for (const row of rows) {
    for (const mf of row.missingFields) {
      emptyFieldsSummary[mf] = (emptyFieldsSummary[mf] || 0) + 1;
    }
    if (row.candidateName.trim() || row.candidateNumber.trim()) {
      candidateCount++;
    } else {
      vacantSlotCount++;
    }
    if (row.procedures.trim() || row.visaNo.trim() || row.deployment.trim()) {
      procedureCount++;
    }
  }

  return {
    format,
    templateType,
    fileName,
    rows: rows.slice(0, 200),
    detectedModules: {
      customers: rows.length > 0,
      requests: rows.length > 0,
      candidates: candidateCount > 0,
      procedures: procedureCount > 0,
      candidateCount,
      procedureCount,
      vacantSlotCount,
    },
    emptyFieldsSummary,
    rawTextPreview,
    warnings,
  };
}

type ColumnFieldKey =
  | "officer"
  | "location"
  | "customerName"
  | "customerType"
  | "identifier"
  | "phone"
  | "jobOrderDate"
  | "candidateName"
  | "candidateNumber"
  | "specialization"
  | "nationality"
  | "orq"
  | "maxSalarySar"
  | "procedures"
  | "procedureDate"
  | "visaType"
  | "visaNo"
  | "deployment"
  | "stageStatus"
  | "notes";

const HEADER_ALIASES: Array<[ColumnFieldKey, string[]]> = [
  ["candidateNumber", ["candidate number", "رقم المرشحة", "رقم المرشح", "candidate no", "candidate id"]],
  ["candidateName", ["candidate name", "اسم المرشحة", "اسم المرشح", "المرشحة", "المرشح"]],
  ["jobOrderDate", ["job order date", "تاريخ طلب التوظيف", "تاريخ الطلب", "order date"]],
  ["customerName", ["customer name", "اسم العميل", "اسم المنشأة", "customer", "client", "العميل"]],
  ["customerType", ["customer type", "نوع العميل", "النوع", "التصنيف"]],
  ["officer", ["officer", "الموظف", "الموظف المسؤول", "المسؤول"]],
  ["location", ["location", "الموقع", "المدينة", "city", "المنطقة"]],
  ["specialization", ["specialization", "التخصص", "profession", "المهنة", "الوظيفة", "occupation"]],
  ["procedures", ["procedures", "إجراءات", "اجراءات", "الإجراءات", "الإجراء", "المرحلة", "stage"]],
  ["visaType", ["visa type", "نوع التاشيرة", "نوع التأشيرة", "نوع التاشيره"]],
  ["visaNo", ["visa no", "رقم التأشيرة", "رقم التاشيرة", "visa number", "التأشيرة"]],
  ["deployment", ["deployment", "الوصول والتسليم", "الوصول", "التسليم"]],
  ["stageStatus", ["status", "الحالة", "حالة"]],
  ["notes", ["notes", "ملاحظات", "مالحظات", "note", "remarks"]],
  ["nationality", ["nationality", "الجنسية", "الدولة", "country"]],
  ["identifier", ["identifier", "national id", "iqama", "cr number", "الهوية", "السجل التجاري", "الهوية / السجل", "الهوية/السجل"]],
  ["phone", ["phone", "mobile", "الجوال", "رقم الجوال", "الهاتف", "whatsapp"]],
  ["orq", ["orq", "qty", "quantity", "العدد", "الكمية", "المطلوب"]],
  ["maxSalarySar", ["max salary", "salary", "الراتب", "الراتب الأقصى"]],
  ["procedureDate", ["date", "التاريخ", "تاريخ الإجراء", "تاريخ الاجراء"]],
];

function matchHeaderKey(header: string): ColumnFieldKey | null {
  const norm = cleanSpaces(header.toLowerCase().replace(/[_\-:*\n\r]/g, " "));
  if (!norm) return null;
  for (const [key, aliases] of HEADER_ALIASES) {
    for (const alias of aliases) {
      if (norm === alias.toLowerCase() || norm.includes(alias.toLowerCase())) {
        return key;
      }
    }
  }
  return null;
}

function isRepeatingHeaderRow(cells: string[]): boolean {
  let matched = 0;
  for (const c of cells) {
    if (matchHeaderKey(c)) matched++;
  }
  return matched >= 4;
}

function formatExcelCell(val: unknown): string {
  if (val === null || val === undefined) return "";
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    const mm = String(val.getMonth() + 1).padStart(2, "0");
    const dd = String(val.getDate()).padStart(2, "0");
    return `${mm}/${dd}/${val.getFullYear()}`;
  }
  return cleanSpaces(String(val));
}

function parseSpreadsheetBuffer(
  buffer: Buffer,
  format: "EXCEL" | "CSV",
  fileName: string
): SmartDocumentParseResult {
  const wb = XLSX.read(buffer, { type: "buffer", cellDates: true });
  const firstSheetName = wb.SheetNames[0];
  if (!firstSheetName) {
    return summarizeParseResult(format, "STANDARD_BULK", fileName, [], "", [
      "لم يتم العثور على أوراق عمل داخل ملف Excel",
    ]);
  }

  const sheet = wb.Sheets[firstSheetName];
  const ref = sheet["!ref"];
  if (!ref) {
    return summarizeParseResult(format, "STANDARD_BULK", fileName, [], "", [
      "الملف فارغ ولا يحتوي على صفوف بيانات",
    ]);
  }

  // Decode into a dense 2D matrix and propagate Excel merged cells (!merges)
  const range = XLSX.utils.decode_range(ref);
  const grid: string[][] = [];
  for (let r = range.s.r; r <= range.e.r; r++) {
    const rowArr: string[] = [];
    for (let c = range.s.c; c <= range.e.c; c++) {
      const addr = XLSX.utils.encode_cell({ r, c });
      const cell = sheet[addr];
      rowArr.push(cell ? formatExcelCell(cell.w ?? cell.v) : "");
    }
    grid.push(rowArr);
  }

  const merges = sheet["!merges"] || [];
  for (const m of merges) {
    const topLeftR = m.s.r - range.s.r;
    const topLeftC = m.s.c - range.s.c;
    const val = grid[topLeftR]?.[topLeftC] || "";
    if (!val) continue;
    for (let r = m.s.r - range.s.r; r <= m.e.r - range.s.r; r++) {
      for (let c = m.s.c - range.s.c; c <= m.e.c - range.s.c; c++) {
        if (grid[r] && !grid[r][c]) {
          grid[r][c] = val;
        }
      }
    }
  }

  const nonEmpty = grid.filter((row) => row.some((c) => c.trim().length > 0));
  if (nonEmpty.length === 0) {
    return summarizeParseResult(format, "STANDARD_BULK", fileName, [], "", [
      "الملف فارغ ولا يحتوي على صفوف بيانات",
    ]);
  }

  // Find the first header row (may not be row 0 if there's an office title banner above the table)
  let headerRowIdx = -1;
  let colMap = new Map<number, ColumnFieldKey>();

  for (let i = 0; i < Math.min(nonEmpty.length, 10); i++) {
    const candidateMap = new Map<number, ColumnFieldKey>();
    nonEmpty[i].forEach((cell, idx) => {
      const k = matchHeaderKey(cell);
      if (k && !Array.from(candidateMap.values()).includes(k)) {
        candidateMap.set(idx, k);
      }
    });
    if (candidateMap.size >= 3) {
      headerRowIdx = i;
      colMap = candidateMap;
      break;
    }
  }

  const hasHeader = headerRowIdx >= 0;
  const detectedFields = new Set(colMap.values());
  const isWasitStages =
    detectedFields.has("candidateName") ||
    detectedFields.has("visaNo") ||
    detectedFields.has("procedures") ||
    detectedFields.has("jobOrderDate") ||
    detectedFields.has("visaType");

  const dataRows = hasHeader ? nonEmpty.slice(headerRowIdx + 1) : nonEmpty;
  const parsedRows: Array<Omit<SmartImportRow, "missingFields">> = [];
  const warnings: string[] = [];

  // Track carried-over customer block values when a sheet repeats headers per customer without merges
  let lastOfficer = "";
  let lastLocation = "";
  let lastCustomerName = "";
  let lastJobOrderDate = "";

  for (let i = 0; i < dataRows.length; i++) {
    const cells = dataRows[i];
    if (hasHeader && isRepeatingHeaderRow(cells)) {
      // Reset carried-over context when a new customer block header appears
      lastOfficer = "";
      lastLocation = "";
      lastCustomerName = "";
      lastJobOrderDate = "";
      continue;
    }

    const rec: Record<ColumnFieldKey, string> = {
      officer: "",
      location: "",
      customerName: "",
      customerType: "",
      identifier: "",
      phone: "",
      jobOrderDate: "",
      candidateName: "",
      candidateNumber: "",
      specialization: "",
      nationality: "",
      orq: "",
      maxSalarySar: "",
      procedures: "",
      procedureDate: "",
      visaType: "",
      visaNo: "",
      deployment: "",
      stageStatus: "",
      notes: "",
    };

    if (hasHeader) {
      colMap.forEach((field, colIdx) => {
        rec[field] = cleanSpaces(cells[colIdx] || "");
      });
    } else {
      // Positional fallback: Standard 9-column CSV/Excel
      rec.customerName = cells[0] || "";
      rec.customerType = cells[1] || "";
      rec.identifier = cells[2] || "";
      rec.phone = cells[3] || "";
      rec.location = cells[4] || "";
      rec.specialization = cells[5] || "";
      rec.nationality = cells[6] || "";
      rec.orq = cells[7] || "1";
      rec.maxSalarySar = cells[8] || "";
    }

    // Carry forward customer-level columns inside a Wasit Stages block if blank on continuation lines
    if (isWasitStages) {
      if (rec.customerName) {
        lastCustomerName = rec.customerName;
        lastOfficer = rec.officer || lastOfficer;
        lastLocation = rec.location || lastLocation;
        lastJobOrderDate = rec.jobOrderDate || lastJobOrderDate;
      } else if (lastCustomerName && (rec.candidateName || rec.specialization || rec.visaNo || rec.procedures)) {
        rec.customerName = lastCustomerName;
        if (!rec.officer) rec.officer = lastOfficer;
        if (!rec.location) rec.location = lastLocation;
        if (!rec.jobOrderDate) rec.jobOrderDate = lastJobOrderDate;
      }
    }

    // Skip completely empty filler rows inside blocks
    const hasMeaningfulContent = Boolean(
      rec.candidateName ||
        rec.candidateNumber ||
        rec.specialization ||
        rec.procedures ||
        rec.visaNo ||
        rec.visaType ||
        rec.deployment ||
        rec.notes
    );
    const hasCustomerOnly = Boolean(rec.customerName && !hasMeaningfulContent);
    if (!hasMeaningfulContent && !hasCustomerOnly) continue;

    // For Wasit Stages blocks where a customer has multiple empty visual template rows beneath them,
    // only keep a customer-only row if no rows have been added for that customer yet
    if (isWasitStages && hasCustomerOnly) {
      const alreadyHasCustomerRow = parsedRows.some(
        (r) => r.customerName === rec.customerName && r.jobOrderDate === rec.jobOrderDate
      );
      if (alreadyHasCustomerRow) continue;
    }

    const specialization = rec.specialization || rec.visaType;
    const isBackout = detectBackout(rec.procedures, rec.stageStatus, rec.notes);
    parsedRows.push({
      rowId: crypto.randomUUID(),
      sourceFileName: fileName,
      officer: rec.officer,
      location: rec.location,
      customerName: rec.customerName,
      customerType: inferCustomerType(rec.customerType, rec.customerName, rec.identifier),
      identifier: normalizeArabicDigits(rec.identifier),
      phone: normalizeArabicDigits(rec.phone),
      jobOrderDate: normalizeArabicDigits(rec.jobOrderDate),
      candidateName: rec.candidateName,
      candidateNumber: normalizeArabicDigits(rec.candidateNumber),
      specialization,
      nationality: rec.nationality,
      orq: isWasitStages ? 1 : parsePositiveInt(rec.orq, 1),
      maxSalarySar: parseOptionalSalary(rec.maxSalarySar),
      procedures: rec.procedures,
      procedureDate: normalizeArabicDigits(rec.procedureDate),
      visaType: rec.visaType,
      visaNo: normalizeArabicDigits(rec.visaNo),
      deployment: rec.deployment,
      stageStatus: rec.stageStatus,
      notes: rec.notes,
      isBackout,
    });
  }

  const rawTextPreview = nonEmpty
    .slice(0, 15)
    .map((r) => r.filter(Boolean).join(" | "))
    .join("\n");

  return summarizeParseResult(
    format,
    isWasitStages ? "WASIT_STAGES_14COL" : "STANDARD_BULK",
    fileName,
    parsedRows,
    rawTextPreview,
    warnings
  );
}

interface PdfTextToken {
  str: string;
  x: number;
  y: number;
  cx: number;
  w: number;
}

interface ColumnBand {
  key: ColumnFieldKey;
  cx: number;
  xMin: number;
  xMax: number;
}

/**
 * 2D Coordinate-Grid Extractor specifically engineered for the Wasit Al-Taoun
 * 14-column Recruitment Stages PDF (including out-of-order merged cells exported by Excel!).
 */
async function parseWasitStagesPdfByCoordinates(
  buffer: Buffer,
  fileName: string
): Promise<SmartDocumentParseResult | null> {
  const pdf = await getDocumentProxy(new Uint8Array(buffer));
  const allRows: Array<Omit<SmartImportRow, "missingFields">> = [];
  const rawPreviewLines: string[] = [];

  let detectedWasitLayout = false;
  let lastKnownColBands: ColumnBand[] = [];
  // Carry customer across page boundary if page 2 starts with rows before its first header (e.g. BI BEAUTY SALON)
  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const tc = await page.getTextContent();
    const tokens: PdfTextToken[] = [];
    for (const rawItem of tc.items as Array<{ str?: string; transform?: number[]; width?: number }>) {
      const str = cleanSpaces(rawItem.str || "");
      if (!str || !rawItem.transform) continue;
      const x = rawItem.transform[4];
      const y = rawItem.transform[5];
      const w = rawItem.width || 20;
      tokens.push({ str, x, y, cx: x + w / 2, w });
    }

    if (tokens.length === 0) continue;

    // Identify header rows by finding "Officer" tokens (the left-most column header repeated per customer block)
    const headerAnchorYs: number[] = [];
    for (const tok of tokens) {
      if (/^officer$/i.test(tok.str)) {
        if (!headerAnchorYs.some((hy) => Math.abs(hy - tok.y) < 22)) {
          headerAnchorYs.push(tok.y);
        }
      }
    }
    headerAnchorYs.sort((a, b) => b - a); // Top of page (higher Y) -> Bottom of page (lower Y)

    // Calibrate column X centers from the first header row on this page (or reuse previous page's calibration)
    let colBands: ColumnBand[] = lastKnownColBands;
    if (headerAnchorYs.length > 0) {
      const firstHy = headerAnchorYs[0];
      const headerTokens = tokens.filter((t) => Math.abs(t.y - firstHy) <= 22);
      const foundCenters = new Map<ColumnFieldKey, number[]>();

      for (const ht of headerTokens) {
        const key = matchHeaderKey(ht.str);
        if (!key) continue;
        // Disambiguate "Date" vs "Job Order Date" by X position (Job Order Date is near Customer Name, Date is after Procedures)
        const arr = foundCenters.get(key) || [];
        arr.push(ht.cx);
        foundCenters.set(key, arr);
      }

      if (foundCenters.size >= 6) {
        detectedWasitLayout = true;
        const sortedCols: Array<{ key: ColumnFieldKey; cx: number }> = [];
        foundCenters.forEach((xs, key) => {
          const avg = xs.reduce((a, b) => a + b, 0) / xs.length;
          sortedCols.push({ key, cx: avg });
        });
        sortedCols.sort((a, b) => a.cx - b.cx);

        colBands = sortedCols.map((col, idx) => {
          const prevCx = idx > 0 ? sortedCols[idx - 1].cx : col.cx - 80;
          const nextCx = idx < sortedCols.length - 1 ? sortedCols[idx + 1].cx : col.cx + 120;
          return {
            key: col.key,
            cx: col.cx,
            xMin: idx === 0 ? -Infinity : (prevCx + col.cx) / 2,
            xMax: idx === sortedCols.length - 1 ? Infinity : (col.cx + nextCx) / 2,
          };
        });
        lastKnownColBands = colBands;
      }
    }

    if (!detectedWasitLayout || colBands.length < 6) continue;

    // Build vertical Y-bands for each customer block on this page!
    // Band 0 (if exists above first header on page >= 2): top-of-page continuation block (e.g., BI BEAUTY SALON on page 2!)
    interface BlockBand {
      yTop: number;
      yBottom: number;
      tokens: PdfTextToken[];
    }
    const blockBands: BlockBand[] = [];
    const headerHalfHeight = 20;

    if (pageNum > 1 && headerAnchorYs.length > 0) {
      blockBands.push({
        yTop: Infinity,
        yBottom: headerAnchorYs[0] + headerHalfHeight,
        tokens: [],
      });
    }

    for (let i = 0; i < headerAnchorYs.length; i++) {
      const yTop = headerAnchorYs[i] - headerHalfHeight;
      const yBottom =
        i + 1 < headerAnchorYs.length ? headerAnchorYs[i + 1] + headerHalfHeight : -Infinity;
      blockBands.push({ yTop, yBottom, tokens: [] });
    }

    // Assign every non-header token on the page into its exact vertical customer block band
    for (const tok of tokens) {
      // Skip tokens belonging to any header row
      if (headerAnchorYs.some((hy) => Math.abs(tok.y - hy) <= headerHalfHeight)) continue;
      // Skip top-of-page brand title above the first header on page 1
      if (pageNum === 1 && headerAnchorYs.length > 0 && tok.y > headerAnchorYs[0] + headerHalfHeight) continue;

      const band = blockBands.find((b) => tok.y <= b.yTop && tok.y >= b.yBottom);
      if (band) {
        band.tokens.push(tok);
      }
    }

    const assignColumn = (tok: PdfTextToken): ColumnFieldKey | null => {
      for (const cb of colBands) {
        if (tok.cx >= cb.xMin && tok.cx < cb.xMax) return cb.key;
      }
      return null;
    };

    const joinTokensReadingOrder = (toks: PdfTextToken[]): string => {
      const sorted = [...toks].sort((a, b) => {
        if (Math.abs(a.y - b.y) > 6) return b.y - a.y; // Higher Y first (top line -> bottom line)
        return a.x - b.x;
      });
      return cleanSpaces(sorted.map((t) => t.str).join(" "));
    };

    const CUSTOMER_LEVEL_COLS = new Set<ColumnFieldKey>(["officer", "location", "customerName", "jobOrderDate"]);

    for (const band of blockBands) {
      if (band.tokens.length === 0) continue;

      // 1. Collect merged customer-level metadata for this block (may have been emitted at end of PDF stream!)
      const blockMetaTokens: Record<string, PdfTextToken[]> = {
        officer: [],
        location: [],
        customerName: [],
        jobOrderDate: [],
      };
      const rowTokens: Array<{ tok: PdfTextToken; col: ColumnFieldKey }> = [];

      for (const tok of band.tokens) {
        const col = assignColumn(tok);
        if (!col) continue;
        if (CUSTOMER_LEVEL_COLS.has(col)) {
          blockMetaTokens[col].push(tok);
        } else {
          rowTokens.push({ tok, col });
        }
      }

      const officer = joinTokensReadingOrder(blockMetaTokens.officer);
      const location = joinTokensReadingOrder(blockMetaTokens.location);
      const customerName = joinTokensReadingOrder(blockMetaTokens.customerName);
      const jobOrderDate = normalizeArabicDigits(joinTokensReadingOrder(blockMetaTokens.jobOrderDate));

      if (!customerName && rowTokens.length === 0) continue;

      // 2. Cluster candidate/slot row tokens by Y-coordinate!
      // Wrapped two-line cells (e.g. "NAIL CARE" at y=930 and "SPECIALIST" at y=915) are ~15pt apart,
      // while distinct table rows are ~30-35pt apart (e.g. y=923 vs y=888).
      // Sort descending by Y and cluster tokens within 21pt of cluster anchor.
      rowTokens.sort((a, b) => b.tok.y - a.tok.y);

      interface VisualRowCluster {
        ySum: number;
        yCount: number;
        yCenter: number;
        cols: Partial<Record<ColumnFieldKey, PdfTextToken[]>>;
      }

      const clusters: VisualRowCluster[] = [];
      for (const rt of rowTokens) {
        // Find an existing cluster within 21pt vertically whose column doesn't already have a far-apart entry
        let target: VisualRowCluster | undefined;
        for (const cl of clusters) {
          if (Math.abs(rt.tok.y - cl.yCenter) <= 21) {
            target = cl;
            break;
          }
        }
        if (!target) {
          target = {
            ySum: rt.tok.y,
            yCount: 1,
            yCenter: rt.tok.y,
            cols: {},
          };
          clusters.push(target);
        } else {
          target.ySum += rt.tok.y;
          target.yCount += 1;
          target.yCenter = target.ySum / target.yCount;
        }
        const list = target.cols[rt.col] || [];
        list.push(rt.tok);
        target.cols[rt.col] = list;
      }

      if (clusters.length === 0 && customerName) {
        // Customer block has a customer name (e.g. AYNAY SABA CENTER FOR PHYSICAL THERAPY) with no candidate rows filled yet
        const emptyRow: Omit<SmartImportRow, "missingFields"> = {
          rowId: crypto.randomUUID(),
          sourceFileName: fileName,
          officer,
          location,
          customerName,
          customerType: inferCustomerType("", customerName, ""),
          identifier: "",
          phone: "",
          jobOrderDate,
          candidateName: "",
          candidateNumber: "",
          specialization: "",
          nationality: "",
          orq: 1,
          maxSalarySar: null,
          procedures: "",
          procedureDate: "",
          visaType: "",
          visaNo: "",
          deployment: "",
          stageStatus: "",
          notes: "",
          isBackout: false,
        };
        allRows.push(emptyRow);
        rawPreviewLines.push(`${customerName} | ${location || "-"} | ${jobOrderDate || "-"} | (طلب بدون مرشحات بعد)`);
        continue;
      }

      for (const cl of clusters) {
        const getCol = (k: ColumnFieldKey) => (cl.cols[k] ? joinTokensReadingOrder(cl.cols[k]!) : "");
        const candidateName = getCol("candidateName");
        const candidateNumber = normalizeArabicDigits(getCol("candidateNumber"));
        const specialization = getCol("specialization");
        const procedures = getCol("procedures");
        const procedureDate = normalizeArabicDigits(getCol("procedureDate"));
        const visaType = getCol("visaType");
        const visaNo = normalizeArabicDigits(getCol("visaNo"));
        const deployment = getCol("deployment");
        const stageStatus = getCol("stageStatus");
        const notes = getCol("notes");
        const nationality = getCol("nationality");

        if (!candidateName && !specialization && !procedures && !visaNo && !visaType && !notes) {
          continue;
        }

        const isBackout = detectBackout(procedures, stageStatus, notes);
        allRows.push({
          rowId: crypto.randomUUID(),
          sourceFileName: fileName,
          officer,
          location,
          customerName,
          customerType: inferCustomerType("", customerName, ""),
          identifier: "",
          phone: "",
          jobOrderDate,
          candidateName,
          candidateNumber,
          specialization: specialization || visaType,
          nationality,
          orq: 1,
          maxSalarySar: null,
          procedures,
          procedureDate,
          visaType,
          visaNo,
          deployment,
          stageStatus,
          notes,
          isBackout,
        });

        rawPreviewLines.push(
          `${customerName || "-"} | ${location || "-"} | ${candidateName || "(مقعد شاغر)"} | ${specialization || visaType || "-"} | ${procedures || "-"} | ${visaNo || "-"}`
        );
      }
    }
  }

  if (!detectedWasitLayout) return null;

  const warnings: string[] = [];
  if (allRows.length === 0) {
    warnings.push("تم التعرف على ترويسة نموذج وسيط التعاون، لكن لم يتم العثور على صفوف بيانات مملوءة.");
  }
  return summarizeParseResult(
    "PDF",
    "WASIT_STAGES_14COL",
    fileName,
    allRows,
    rawPreviewLines.slice(0, 35).join("\n"),
    warnings
  );
}

async function parsePdfBuffer(buffer: Buffer, fileName: string): Promise<SmartDocumentParseResult> {
  // Pass 0: Try 2D Coordinate-Grid Extractor for the 14-column Wasit Al-Taoun Recruitment Stages PDF
  try {
    const coordResult = await parseWasitStagesPdfByCoordinates(buffer, fileName);
    if (coordResult) return coordResult;
  } catch {
    // Fall back to standard text extraction below
  }

  const warnings: string[] = [];
  let text = "";
  try {
    const extracted = await extractText(new Uint8Array(buffer), { mergePages: true });
    text = Array.isArray(extracted.text) ? extracted.text.join("\n") : String(extracted.text || "");
  } catch {
    warnings.push(
      "تعذر قراءة النص من ملف PDF (قد يكون محمياً بكلمة مرور أو صورة ممسوحة ضوئياً). يمكنك إضافة الصفوف يدوياً مع حفظ الملف كمستند مرفق."
    );
    return summarizeParseResult("PDF", "STANDARD_BULK", fileName, [], "", warnings);
  }

  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length === 0) {
    warnings.push(
      "ملف PDF لا يحتوي على نص قابل للاستخراج (ملف ممسوح ضوئياً كصورة). يمكنك حفظه كمستند مرفق بالطلب أو تعبئة البنود في الجدول أدناه."
    );
    return summarizeParseResult("PDF", "STANDARD_BULK", fileName, [], "", warnings);
  }

  const rows: Array<Omit<SmartImportRow, "missingFields">> = [];

  // Pass 1: Structured delimited rows (comma / tab / pipe / semicolon)
  for (const line of lines) {
    const parts = line
      .split(/[,\t|;؛]/)
      .map((p) => p.trim())
      .filter(Boolean);
    if (parts.length >= 6) {
      if (matchHeaderKey(parts[0]) === "customerName" && matchHeaderKey(parts[1]) !== null) {
        continue;
      }
      const hasExplicitType = /^(INDIVIDUAL|COMPANY|فرد|شركة|مؤسسة)$/i.test(parts[1]);
      if (hasExplicitType && parts.length >= 7) {
        rows.push({
          rowId: crypto.randomUUID(),
          sourceFileName: fileName,
          officer: "",
          location: parts[4] || "",
          customerName: parts[0],
          customerType: inferCustomerType(parts[1], parts[0], parts[2]),
          identifier: normalizeArabicDigits(parts[2]),
          phone: normalizeArabicDigits(parts[3]),
          jobOrderDate: "",
          candidateName: "",
          candidateNumber: "",
          specialization: parts[5] || "",
          nationality: parts[6] || "",
          orq: parsePositiveInt(parts[7], 1),
          maxSalarySar: parseOptionalSalary(parts[8]),
          procedures: "",
          procedureDate: "",
          visaType: "",
          visaNo: "",
          deployment: "",
          stageStatus: "",
          notes: "",
          isBackout: false,
        });
      } else {
        rows.push({
          rowId: crypto.randomUUID(),
          sourceFileName: fileName,
          officer: "",
          location: parts[3] || "",
          customerName: parts[0],
          customerType: inferCustomerType("", parts[0], parts[1]),
          identifier: normalizeArabicDigits(parts[1]),
          phone: normalizeArabicDigits(parts[2]),
          jobOrderDate: "",
          candidateName: "",
          candidateNumber: "",
          specialization: parts[4] || "",
          nationality: parts[5] || "",
          orq: parsePositiveInt(parts[6], 1),
          maxSalarySar: parseOptionalSalary(parts[7]),
          procedures: "",
          procedureDate: "",
          visaType: "",
          visaNo: "",
          deployment: "",
          stageStatus: "",
          notes: "",
          isBackout: false,
        });
      }
    }
  }

  // Pass 2: Key-value block extraction (e.g., Arabic/English PDF request forms)
  if (rows.length === 0) {
    const fullText = lines.join("\n");
    const findField = (patterns: RegExp[]): string => {
      for (const re of patterns) {
        const m = fullText.match(re);
        if (m && m[1]?.trim()) return m[1].trim();
      }
      return "";
    };

    const customerName = findField([
      /(?:اسم العميل|العميل|اسم المنشأة|Customer Name|Client)\s*[:：\-]\s*(.+)/i,
    ]);
    const identifier = normalizeArabicDigits(
      findField([/(?:رقم الهوية|الهوية الوطنية|الإقامة|السجل التجاري|National ID|CR Number|ID)\s*[:：\-]\s*([0-9٠-٩]+)/i])
    );
    const phone = normalizeArabicDigits(
      findField([/(?:رقم الجوال|الجوال|الهاتف|Phone|Mobile)\s*[:：\-]\s*([+0-9٠-٩\-\s]{8,18})/i])
    );
    const location = findField([/(?:المدينة|الموقع|City|Location)\s*[:：\-]\s*(.+)/i]);
    const specialization = findField([/(?:المهنة المطلوبة|المهنة|التخصص|الوظيفة|Profession|Specialization|Job)\s*[:：\-]\s*(.+)/i]);
    const nationality = findField([/(?:الجنسية المطلوبة|الجنسية|Nationality)\s*[:：\-]\s*(.+)/i]);
    const orqStr = findField([/(?:العدد المطلوب|العدد|الكمية|Quantity|ORQ)\s*[:：\-]\s*([0-9٠-٩]+)/i]);
    const salaryStr = findField([/(?:الراتب الأقصى|الراتب|Salary)\s*[:：\-]\s*([0-9٠-٩,.]+)/i]);
    const visaNo = normalizeArabicDigits(findField([/(?:رقم التأشيرة|Visa No|Visa Number)\s*[:：\-]\s*([0-9٠-٩]+)/i]));

    if (customerName || specialization || nationality) {
      rows.push({
        rowId: crypto.randomUUID(),
        sourceFileName: fileName,
        officer: "",
        location,
        customerName,
        customerType: inferCustomerType("", customerName, identifier),
        identifier,
        phone: phone.replace(/\s+/g, ""),
        jobOrderDate: "",
        candidateName: "",
        candidateNumber: "",
        specialization,
        nationality,
        orq: parsePositiveInt(orqStr, 1),
        maxSalarySar: parseOptionalSalary(salaryStr),
        procedures: "",
        procedureDate: "",
        visaType: "",
        visaNo,
        deployment: "",
        stageStatus: "",
        notes: "",
        isBackout: false,
      });
    } else {
      warnings.push(
        "تم قراءة نص ملف PDF، لكن تنسيقه لا يطابق جدولاً قياسياً. يمكنك معاينة النص المستخرج أدناه وإضافة البنود يدوياً أو حفظ الملف مباشرة كمرفق."
      );
    }
  }

  return summarizeParseResult("PDF", "STANDARD_BULK", fileName, rows, text.slice(0, 1800), warnings);
}

export async function parseRecruitmentDocument(
  fileName: string,
  buffer: Buffer
): Promise<SmartDocumentParseResult> {
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".xlsx") || lower.endsWith(".xls")) {
    return parseSpreadsheetBuffer(buffer, "EXCEL", fileName);
  }
  if (lower.endsWith(".csv")) {
    return parseSpreadsheetBuffer(buffer, "CSV", fileName);
  }
  if (lower.endsWith(".pdf")) {
    return parsePdfBuffer(buffer, fileName);
  }
  throw new Error("نوع الملف غير مدعوم للاستيراد؛ الصيغ المدعومة هي PDF و Excel (.xlsx / .xls) و CSV.");
}
