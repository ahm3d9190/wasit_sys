import type {
  ExpenseRecord,
  FinanceSettings,
  InvoiceRecord,
  PaymentRecord,
  QuoteRecord,
  VoucherRecord,
} from "../shared/types";

export interface FinanceAttachmentItem {
  id: string;
  entityId: string;
  docType: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  uploadedByUserId: string;
  uploadedByName: string;
  createdAt: string;
}

export interface FinanceProfitabilityRow {
  requestId: string;
  requestCode: string;
  requestStatus: string;
  customerId: string;
  customerName: string;
  invoicedSar: number;
  collectedSar: number;
  outstandingSar: number;
  directExpensesSar: number;
  netOperationalMarginSar: number;
  marginPercent: number;
  expenseCount: number;
  expenseBreakdown: Record<string, number>;
  proceduresCount: number;
  arrivedCount: number;
  handedOverCount: number;
}

export interface FinanceDelegateDueRow {
  procedureId: string;
  procedureCode: string;
  requestId: string;
  requestCode: string;
  candidateName: string;
  candidateNationality: string;
  customerName: string;
  delegateUserId: string;
  delegateName: string;
  stage: string;
  arrivalDate: string | null;
  handoverCompletedAt: string | null;
  paidCommissionSar: number;
  commissionRecorded: boolean;
}

export interface FinanceActiveAlert {
  id: string;
  type: "FINANCE_INVOICE_OVERDUE" | "FINANCE_QUOTE_EXPIRING" | "FINANCE_REVERSAL_ISSUED" | "FINANCE_PAYMENT_RECEIVED";
  severity: "URGENT" | "HIGH" | "MEDIUM";
  code: string;
  entityId: string;
  titleAr: string;
  titleEn: string;
  bodyAr: string;
  bodyEn: string;
  customerName: string;
  customerPhone: string | null;
  customerPhoneRaw?: string;
  customerConsent: boolean;
  requestCode: string;
  amountSar: number;
  dueDate: string | null;
  createdAt: string;
}

export interface FinanceRbacFlags {
  canView: boolean;
  canCreateQuote: boolean;
  canCreateInvoice: boolean;
  canRecordPayment: boolean;
  canRecordExpense: boolean;
  canReversePayment: boolean;
  canManageAttachments: boolean;
  canEditMetadata: boolean;
  canManageSettings: boolean;
  canViewAuditLog?: boolean;
  canViewStatement?: boolean;
  canViewProfitability?: boolean;
  canDeleteInvoice?: boolean;
  canApproveExpense?: boolean;
  canExport?: boolean;
  canViewActor?: boolean;
  canManageTreasury?: boolean;
  canViewJournal?: boolean;
  canViewVat?: boolean;
  canViewCandidateLedger?: boolean;
  canManageCandidateLedger?: boolean;
  canViewPayroll?: boolean;
  canManagePayroll?: boolean;
  financialMasked: boolean;
  phonesMasked: boolean;
}

export interface FinanceRequestOption {
  id: string;
  code: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  customerPhoneRaw?: string;
  customerTaxNumber?: string | null;
  customerConsentNotifications?: boolean;
}

export interface FinanceDelegateOption {
  id: string;
  fullName: string;
  roles: string[];
  delegateCountry: string | null;
}

export interface FinanceOfficePrintInfo {
  nameAr: string;
  nameEn: string;
  crNumber: string | null;
  licenseNumber: string | null;
  phone: string | null;
  email: string | null;
  addressAr: string | null;
  addressEn: string | null;
  logoDataUrl?: string | null;
  stampDataUrl?: string | null;
  taxNumber?: string | null;
  iban?: string | null;
}

export interface FinancePayload {
  summary: {
    currency: "SAR";
    totalInvoicedSar: number;
    totalCollectedSar: number;
    outstandingReceivablesSar: number;
    totalExpensesSar: number;
    operationalCashSurplusSar: number;
  };
  quotes: QuoteRecord[];
  invoices: InvoiceRecord[];
  payments: PaymentRecord[];
  expenses: ExpenseRecord[];
  vouchers: VoucherRecord[];
  attachmentsByEntity: Record<string, FinanceAttachmentItem[]>;
  actorNameByUserId?: Record<string, string>;
  treasuryAccounts?: import("../shared/types.ts").TreasuryAccountRecord[];
  candidates?: Array<{ id: string; code: string; fullName: string; nationality: string; currentDebtSar: number }>;
  staffOptions?: Array<{ id: string; fullName: string; roleLabel: string }>;
  profitability: FinanceProfitabilityRow[];
  delegateDues: FinanceDelegateDueRow[];
  activeAlerts: FinanceActiveAlert[];
  settings: FinanceSettings;
  rbac: FinanceRbacFlags;
  nextVoucherCode: string;
  office: FinanceOfficePrintInfo;
  requests: FinanceRequestOption[];
  delegates: FinanceDelegateOption[];
}

export function formatFinanceDateTime(iso?: string | null): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso).slice(0, 16).replace("T", " ");
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const min = String(d.getMinutes()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd} — ${hh}:${min}`;
}

export type FinanceSmartPreset =
  | "ALL"
  | "OVERDUE"
  | "PARTIAL"
  | "REVERSALS"
  | "LINKED_REQUESTS"
  | "GENERAL_EXPENSES";

export function roundSarClient(val: number): number {
  return Math.round((val + Number.EPSILON) * 100) / 100;
}

export function calculateVatTotals(input: {
  baseAmountSar: number;
  exemptGovFeesSar: number;
  vatIncluded: boolean;
  vatRate: number;
}) {
  const base = Number.isFinite(input.baseAmountSar) && input.baseAmountSar > 0 ? roundSarClient(input.baseAmountSar) : 0;
  const exempt =
    Number.isFinite(input.exemptGovFeesSar) && input.exemptGovFeesSar > 0
      ? roundSarClient(input.exemptGovFeesSar)
      : 0;
  const rate = Number.isFinite(input.vatRate) ? Math.min(50, Math.max(0, input.vatRate)) : 15;
  const vatAmountSar = input.vatIncluded ? roundSarClient(base * (rate / 100)) : 0;
  const totalAmountSar = roundSarClient(base + vatAmountSar + exempt);
  return { baseAmountSar: base, exemptGovFeesSar: exempt, vatRate: rate, vatAmountSar, totalAmountSar };
}

export function formatSarAmount(amount: number, masked = false): string {
  if (masked) return "•••";
  return Number(amount || 0).toLocaleString("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
}

export function isInvoiceOverdue(inv: InvoiceRecord): boolean {
  if (inv.status === "PAID" || inv.status === "VOIDED" || inv.status === "REFUNDED") return false;
  if (inv.totalAmountSar - inv.paidAmountSar <= 0.01) return false;
  const dueMs = Date.parse(inv.dueDate);
  return Number.isFinite(dueMs) && dueMs <= Date.now();
}

export function renderFinanceTemplate(
  template: string,
  vars: {
    customerName: string;
    requestCode: string;
    code: string;
    amountSar: number;
    remainingSar?: number;
    dueDate?: string;
    validUntil?: string;
    officeName: string;
    officeIban?: string | null;
  }
): string {
  const ibanLine = vars.officeIban ? ` رقم الآيبان (IBAN): ${vars.officeIban}` : "";
  return template
    .replace(/\{customerName\}/g, vars.customerName || "-")
    .replace(/\{requestCode\}/g, vars.requestCode || "-")
    .replace(/\{code\}/g, vars.code || "-")
    .replace(/\{amountSar\}/g, Number(vars.amountSar || 0).toLocaleString("en-US"))
    .replace(/\{remainingSar\}/g, Number(vars.remainingSar ?? vars.amountSar ?? 0).toLocaleString("en-US"))
    .replace(/\{dueDate\}/g, (vars.dueDate || "").slice(0, 10))
    .replace(/\{validUntil\}/g, (vars.validUntil || "").slice(0, 10))
    .replace(/\{officeName\}/g, vars.officeName || "وسيط التعاون للاستقدام")
    .replace(/\{ibanLine\}/g, ibanLine);
}

export function buildFinanceWhatsAppHref(phoneRaw: string | null | undefined, message: string): string | null {
  const digits = (phoneRaw || "").replace(/\D/g, "");
  if (digits.length < 8) return null;
  const normalized = digits.startsWith("05") ? `966${digits.slice(1)}` : digits;
  return `https://wa.me/${normalized}?text=${encodeURIComponent(message)}`;
}

function normAr(val: string | null | undefined): string {
  return (val || "")
    .toLowerCase()
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .trim();
}

export function matchesFinanceQuery(query: string, fields: Array<string | null | undefined>): boolean {
  const q = normAr(query);
  if (!q) return true;
  // Support natural Arabic/English intent tokens gracefully
  const tokens = q.split(/\s+/).filter(Boolean);
  const haystack = normAr(fields.filter(Boolean).join(" "));
  return tokens.every((tok) => haystack.includes(tok));
}

export function detectNaturalPreset(query: string): FinanceSmartPreset | null {
  const q = normAr(query);
  if (!q) return null;
  if (q === "متاخره" || q === "متاخرة" || q === "overdue" || q === "مستحقه") return "OVERDUE";
  if (q === "جزئي" || q === "جزئيا" || q === "partial") return "PARTIAL";
  if (q === "عكس" || q === "استرداد" || q === "reversal" || q === "refund") return "REVERSALS";
  if (q === "عامه" || q === "عامة" || q === "general") return "GENERAL_EXPENSES";
  return null;
}

function escapeCsvFormulaCell(value: unknown): string {
  const raw = String(value ?? "");
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function exportFinanceCsv(params: {
  filename: string;
  headers: string[];
  rows: Array<Array<string | number | null | undefined>>;
}): void {
  const lines = [
    params.headers.map(escapeCsvFormulaCell).join(","),
    ...params.rows.map((row) => row.map(escapeCsvFormulaCell).join(",")),
  ];
  const csvContent = "\uFEFF" + lines.join("\r\n");
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = params.filename.endsWith(".csv") ? params.filename : `${params.filename}.csv`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
