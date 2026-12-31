import ExcelJS from "exceljs";
import { toLatinDigits, LATIN_AR_LOCALE } from "../../src/shared/latinDigits";

export interface ServerExcelColumn<T = Record<string, unknown>> {
  key: string;
  header: string;
  width?: number;
  align?: "right" | "center" | "left";
  accessor?: (row: T, index: number) => string | number | boolean | null | undefined;
}

export interface ServerExcelOptions<T = Record<string, unknown>> {
  sheetName: string;
  title?: string;
  columns: ServerExcelColumn<T>[];
  rows: T[];
  rtl?: boolean;
}

const WASIT_TEAL_HEX = "FF0F766E";
const WASIT_NAVY_HEX = "FF0F2933";
const WASIT_ZEBRA_HEX = "FFF8FAFC";
const WASIT_BORDER_HEX = "FFCBD5E1";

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

function formatServerCell(value: unknown): string | number {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (typeof value === "boolean") return value ? "نعم" : "لا";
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

export async function buildStyledExcelBuffer<T = Record<string, unknown>>(
  options: ServerExcelOptions<T>
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "WASIT ERP (وسيط التعاون)";
  workbook.created = new Date();

  const safeSheetName =
    (options.sheetName || "البيانات")
      .replace(/[\\/?*[\]:]/g, " ")
      .trim()
      .slice(0, 31) || "Sheet1";

  const rtl = options.rtl !== false;
  const worksheet = workbook.addWorksheet(safeSheetName, {
    views: [{ rightToLeft: rtl, state: "frozen", ySplit: options.title ? 2 : 1 }],
  });

  const totalCols = Math.max(1, options.columns.length);

  if (options.title) {
    const titleRow = worksheet.addRow([toLatinDigits(options.title)]);
    titleRow.height = 28;
    worksheet.mergeCells(1, 1, 1, totalCols);
    const titleCell = titleRow.getCell(1);
    titleCell.font = { name: "Arial", size: 13, bold: true, color: { argb: "FFFFFFFF" } };
    titleCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: WASIT_NAVY_HEX } };
    titleCell.alignment = { horizontal: rtl ? "right" : "left", vertical: "middle" };
  }

  const headerRow = worksheet.addRow(options.columns.map((c) => toLatinDigits(c.header)));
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

  const colMaxLengths = options.columns.map((c) => Math.max(c.width || 14, c.header.length + 4));

  options.rows.forEach((row, idx) => {
    const values = options.columns.map((col, colIdx) => {
      const rawVal = col.accessor
        ? col.accessor(row, idx)
        : (row as Record<string, unknown>)[col.key];
      const formatted = formatServerCell(rawVal);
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
      const colDef = options.columns[colNumber - 1];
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

  options.columns.forEach((col, i) => {
    worksheet.getColumn(i + 1).width = col.width || Math.max(14, Math.min(48, colMaxLengths[i]));
  });
  worksheet.autoFilter = {
    from: { row: headerRow.number, column: 1 },
    to: { row: headerRow.number, column: totalCols },
  };

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

