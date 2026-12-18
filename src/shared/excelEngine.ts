import ExcelJS from "exceljs";
import * as XLSX from "xlsx";
import { toLatinDigits, LATIN_AR_LOCALE } from "./latinDigits";
import { normalizeArabicSearch } from "./referenceCatalog";

export interface ExcelColumnDef<T = Record<string, unknown>> {
  key: string;
  header: string;
  /** Optional alternative header names (Arabic/English) recognized during import */
  aliases?: string[];
  width?: number;
  required?: boolean;
  align?: "right" | "center" | "left";
  /** Optional value extractor for export */
  accessor?: (row: T, index: number) => string | number | boolean | null | undefined;
  /** Optional sample value used in downloadable import template */
  sample?: string | number;
  /** Optional custom validator/transformer for import */
  validate?: (rawValue: string, rowIndex: number) => { value: unknown; error?: string };
}

export interface ExcelExportOptions<T = Record<string, unknown>> {
  filename: string;
  sheetName: string;
  title?: string;
  columns: ExcelColumnDef<T>[];
  rows: T[];
  rtl?: boolean;
}

export interface ParsedImportRow<T = Record<string, unknown>> {
  rowNumber: number;
  raw: Record<string, string>;
  mapped: T;
  isValid: boolean;
  errors: string[];
}

export interface ParsedImportResult<T = Record<string, unknown>> {
  fileName: string;
  detectedDelimiter?: string;
  detectedHeaders: string[];
  matchedColumns: Record<string, string>;
  unmappedHeaders: string[];
  totalRows: number;
  validRows: ParsedImportRow<T>[];
  invalidRows: ParsedImportRow<T>[];
  allRows: ParsedImportRow<T>[];
}

const WASIT_TEAL_HEX = "FF0F766E";
const WASIT_NAVY_HEX = "FF0F2933";
const WASIT_ZEBRA_HEX = "FFF8FAFC";
const WASIT_BORDER_HEX = "FFCBD5E1";

function ensureXlsxExtension(filename: string): string {
  const clean = filename.replace(/\.(csv|xls|xlsx)$/i, "");
  return `${clean}.xlsx`;
}

export function neutralizeExcelFormula(str: string): string {
  // Preserve genuine negative numbers (e.g. "-123.45") while neutralizing formula injection payloads
  if (/^-\d+(?:\.\d+)?$/.test(str.trim())) {
    return str;
  }
  if (/^[\t\r ]*[=+\-@]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

export function formatExcelCellValue(value: unknown): string | number {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : 0;
  }
  if (typeof value === "boolean") {
    return value ? "نعم" : "لا";
  }
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return "";
    return toLatinDigits(
      value.toLocaleDateString(LATIN_AR_LOCALE, {
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      })
    );
  }
  return neutralizeExcelFormula(toLatinDigits(String(value)));
}

/**
 * Generates and downloads a genuine, professionally styled RTL `.xlsx` workbook using ExcelJS.
 */
export async function exportStyledExcel<T = Record<string, unknown>>(
  options: ExcelExportOptions<T>
): Promise<void> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "WASIT ERP (وسيط التعاون)";
  workbook.created = new Date();

  const safeSheetName = (options.sheetName || "البيانات")
    .replace(/[\\/?*[\]:]/g, " ")
    .trim()
    .slice(0, 31) || "Sheet1";

  const rtl = options.rtl !== false;
  const worksheet = workbook.addWorksheet(safeSheetName, {
    views: [{ rightToLeft: rtl, state: "frozen", ySplit: options.title ? 2 : 1 }],
  });

  const columns = options.columns;
  const totalCols = Math.max(1, columns.length);

  if (options.title) {
    const titleRow = worksheet.addRow([toLatinDigits(options.title)]);
    titleRow.height = 28;
    worksheet.mergeCells(1, 1, 1, totalCols);
    const titleCell = titleRow.getCell(1);
    titleCell.font = { name: "Arial", size: 13, bold: true, color: { argb: "FFFFFFFF" } };
    titleCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: WASIT_NAVY_HEX } };
    titleCell.alignment = { horizontal: rtl ? "right" : "left", vertical: "middle" };
  }

  const headerRow = worksheet.addRow(columns.map((c) => toLatinDigits(c.header)));
  headerRow.height = 26;
  headerRow.eachCell((cell) => {
    cell.font = { name: "Arial", size: 11, bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: WASIT_TEAL_HEX } };
    cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
    cell.border = {
      top: { style: "thin", color: { argb: WASIT_BORDER_HEX } },
      left: { style: "thin", color: { argb: WASIT_BORDER_HEX } },
      bottom: { style: "medium", color: { argb: WASIT_TEAL_HEX } },
      right: { style: "thin", color: { argb: WASIT_BORDER_HEX } },
    };
  });

  const colMaxLengths = columns.map((c) => Math.max(c.width || 14, c.header.length + 4));

  options.rows.forEach((row, idx) => {
    const values = columns.map((col, colIdx) => {
      const rawVal = col.accessor
        ? col.accessor(row, idx)
        : (row as Record<string, unknown>)[col.key];
      const formatted = formatExcelCellValue(rawVal);
      const len = String(formatted).length + 3;
      if (len > colMaxLengths[colIdx]) {
        colMaxLengths[colIdx] = Math.min(len, 48);
      }
      return formatted;
    });

    const dataRow = worksheet.addRow(values);
    dataRow.height = 22;
    const isZebra = idx % 2 === 1;

    dataRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      const colDef = columns[colNumber - 1];
      if (typeof cell.value === "string" && /^0\d+/.test(cell.value)) {
        cell.numFmt = "@";
      }
      cell.font = { name: "Arial", size: 10, color: { argb: "FF0F172A" } };
      if (isZebra) {
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: WASIT_ZEBRA_HEX } };
      }
      cell.alignment = {
        horizontal: colDef?.align || (rtl ? "right" : "left"),
        vertical: "middle",
        wrapText: true,
      };
      cell.border = {
        top: { style: "thin", color: { argb: WASIT_BORDER_HEX } },
        left: { style: "thin", color: { argb: WASIT_BORDER_HEX } },
        bottom: { style: "thin", color: { argb: WASIT_BORDER_HEX } },
        right: { style: "thin", color: { argb: WASIT_BORDER_HEX } },
      };
    });
  });

  columns.forEach((col, i) => {
    worksheet.getColumn(i + 1).width = col.width || Math.max(14, Math.min(48, colMaxLengths[i]));
  });
  worksheet.autoFilter = {
    from: { row: headerRow.number, column: 1 },
    to: { row: headerRow.number, column: totalCols },
  };

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = ensureXlsxExtension(options.filename);
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Generates and downloads a ready-to-fill `.xlsx` import template with exact headers + 1 sample row.
 */
export async function downloadExcelTemplate<T = Record<string, unknown>>(params: {
  filename: string;
  sheetName: string;
  columns: ExcelColumnDef<T>[];
}): Promise<void> {
  const sampleRow: Record<string, unknown> = {};
  for (const col of params.columns) {
    sampleRow[col.key] = col.sample !== undefined ? col.sample : "";
  }
  await exportStyledExcel({
    filename: params.filename,
    sheetName: params.sheetName,
    columns: params.columns,
    rows: [sampleRow as T],
    rtl: true,
  });
}

/**
 * Auto-detects delimiter (comma, semicolon, or tab) outside of quoted strings.
 */
export function detectCsvDelimiter(text: string): string {
  const sampleLines = text.split(/\r?\n/).filter((l) => l.trim().length > 0).slice(0, 5);
  const candidates = [",", ";", "\t"];
  let best = ",";
  let bestScore = -1;

  for (const delim of candidates) {
    let counts: number[] = [];
    for (const line of sampleLines) {
      let inQuotes = false;
      let c = 0;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') {
          if (inQuotes && line[i + 1] === '"') {
            i++;
          } else {
            inQuotes = !inQuotes;
          }
        } else if (!inQuotes && ch === delim) {
          c++;
        }
      }
      counts.push(c);
    }
    const total = counts.reduce((a, b) => a + b, 0);
    const nonZero = counts.filter((n) => n > 0).length;
    const score = total > 0 ? total * (nonZero === sampleLines.length ? 2 : 1) : 0;
    if (score > bestScore) {
      bestScore = score;
      best = delim;
    }
  }
  return best;
}

/**
 * RFC-4180 compliant CSV parser supporting UTF-8 BOM, auto-detected delimiters, and quoted multi-line Arabic cells.
 */
export function parseCsvMatrix(rawText: string): { matrix: string[][]; delimiter: string } {
  const cleanText = rawText.replace(/^\uFEFF/, "");
  const delimiter = detectCsvDelimiter(cleanText);
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = "";
  let inQuotes = false;

  for (let i = 0; i < cleanText.length; i++) {
    const ch = cleanText[i];
    if (inQuotes) {
      if (ch === '"') {
        if (cleanText[i + 1] === '"') {
          currentCell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        currentCell += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === delimiter) {
        currentRow.push(currentCell.trim());
        currentCell = "";
      } else if (ch === "\r" || ch === "\n") {
        if (ch === "\r" && cleanText[i + 1] === "\n") i++;
        currentRow.push(currentCell.trim());
        if (currentRow.some((cell) => cell.length > 0)) {
          rows.push(currentRow);
        }
        currentRow = [];
        currentCell = "";
      } else {
        currentCell += ch;
      }
    }
  }

  if (currentCell.length > 0 || currentRow.length > 0) {
    currentRow.push(currentCell.trim());
    if (currentRow.some((cell) => cell.length > 0)) {
      rows.push(currentRow);
    }
  }

  return { matrix: rows, delimiter };
}

function resolveColumnForHeader<T>(
  header: string,
  columns: ExcelColumnDef<T>[]
): ExcelColumnDef<T> | undefined {
  const normHeader = normalizeArabicSearch(toLatinDigits(header));
  if (!normHeader) return undefined;

  for (const col of columns) {
    if (normalizeArabicSearch(col.header) === normHeader) return col;
    if (normalizeArabicSearch(col.key) === normHeader) return col;
    if (col.aliases?.some((alias) => normalizeArabicSearch(alias) === normHeader)) return col;
  }

  // Fuzzy fallback: header contains or is contained by column header/aliases
  for (const col of columns) {
    const candidates = [col.header, col.key, ...(col.aliases || [])].map(normalizeArabicSearch);
    if (candidates.some((c) => c.length >= 3 && (normHeader.includes(c) || c.includes(normHeader)))) {
      return col;
    }
  }
  return undefined;
}

/**
 * Parses `.xlsx`, `.xls`, or `.csv` files column-by-column, normalizes Arabic headers & Latin digits,
 * and validates every row before committing.
 */
export async function parseSpreadsheetFile<T = Record<string, unknown>>(
  file: File,
  columns: ExcelColumnDef<T>[],
  rowValidator?: (mapped: Record<string, unknown>, raw: Record<string, string>, rowNumber: number) => string[]
): Promise<ParsedImportResult<T>> {
  const lowerName = file.name.toLowerCase();
  let matrix: string[][] = [];
  let detectedDelimiter: string | undefined;

  if (lowerName.endsWith(".csv") || lowerName.endsWith(".tsv") || lowerName.endsWith(".txt")) {
    const text = await file.text();
    const parsed = parseCsvMatrix(text);
    matrix = parsed.matrix;
    detectedDelimiter = parsed.delimiter;
  } else {
    const buffer = await file.arrayBuffer();
    const wb = XLSX.read(buffer, { type: "array", cellDates: true, raw: false });
    const firstSheetName = wb.SheetNames[0];
    if (!firstSheetName) {
      throw new Error("الملف فارغ ولا يحتوي على أي ورقة عمل.");
    }
    const ws = wb.Sheets[firstSheetName];
    const rawMatrix = XLSX.utils.sheet_to_json<unknown[]>(ws, {
      header: 1,
      defval: "",
      blankrows: false,
    });
    matrix = rawMatrix.map((r) =>
      (Array.isArray(r) ? r : []).map((cell) => toLatinDigits(formatExcelCellValue(cell)).trim())
    );
  }

  if (matrix.length === 0) {
    throw new Error("الملف لا يحتوي على صفوف بيانات.");
  }

  // Detect header row (skip optional merged title row if row 0 only has 1 non-empty cell and row 1 has multiple)
  let headerRowIdx = 0;
  if (
    matrix.length > 1 &&
    matrix[0].filter((c) => c.trim().length > 0).length <= 1 &&
    matrix[1].filter((c) => c.trim().length > 0).length >= 2
  ) {
    headerRowIdx = 1;
  }

  const detectedHeaders = matrix[headerRowIdx].map((h) => toLatinDigits(String(h || "")).trim());
  const colBindings: Array<{ index: number; header: string; col?: ExcelColumnDef<T> }> = [];
  const matchedColumns: Record<string, string> = {};
  const unmappedHeaders: string[] = [];

  detectedHeaders.forEach((header, idx) => {
    if (!header) return;
    const col = resolveColumnForHeader(header, columns);
    colBindings.push({ index: idx, header, col });
    if (col) {
      matchedColumns[header] = col.key;
    } else {
      unmappedHeaders.push(header);
    }
  });

  const dataRows = matrix.slice(headerRowIdx + 1);
  const allRows: ParsedImportRow<T>[] = [];

  dataRows.forEach((cells, offset) => {
    const hasAnyValue = cells.some((c) => String(c || "").trim().length > 0);
    if (!hasAnyValue) return;

    const rowNumber = headerRowIdx + offset + 2;
    const raw: Record<string, string> = {};
    const mapped: Record<string, unknown> = {};
    const errors: string[] = [];

    for (const binding of colBindings) {
      const val = toLatinDigits(String(cells[binding.index] ?? "")).trim();
      raw[binding.header] = val;
      if (binding.col) {
        if (binding.col.validate) {
          const res = binding.col.validate(val, rowNumber);
          mapped[binding.col.key] = res.value;
          if (res.error) errors.push(res.error);
        } else {
          mapped[binding.col.key] = val;
        }
      }
    }

    for (const col of columns) {
      if (col.required) {
        const val = mapped[col.key];
        if (val === undefined || val === null || String(val).trim() === "") {
          errors.push(`الحقل "${col.header}" مطلوب`);
        }
      }
    }

    if (rowValidator) {
      errors.push(...rowValidator(mapped, raw, rowNumber));
    }

    allRows.push({
      rowNumber,
      raw,
      mapped: mapped as T,
      isValid: errors.length === 0,
      errors: Array.from(new Set(errors)),
    });
  });

  return {
    fileName: file.name,
    detectedDelimiter,
    detectedHeaders,
    matchedColumns,
    unmappedHeaders,
    totalRows: allRows.length,
    validRows: allRows.filter((r) => r.isValid),
    invalidRows: allRows.filter((r) => !r.isValid),
    allRows,
  };
}

