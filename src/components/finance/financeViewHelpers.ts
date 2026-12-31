import {
  buildFinanceWhatsAppHref,
  formatFinanceDateTime,
  renderFinanceTemplate,
  type FinancePayload,
  type FinanceRequestOption,
} from "../../lib/financeSmartFilter.ts";
import { localizeStatus } from "../../i18n.tsx";
import { escapeHtml } from "../../core/security/sanitizers.ts";
import type {
  ExpenseRecord,
  FinanceSettings,
  InvoiceRecord,
  PaymentRecord,
  QuoteRecord,
  VoucherRecord,
} from "../../shared/types.ts";

export interface FinancePdfReportParams {
  tab: string;
  lang: "ar" | "en";
  officeName: string;
  summary: FinancePayload["summary"];
  filteredInvoices: InvoiceRecord[];
  filteredPayments: PaymentRecord[];
  filteredExpenses: ExpenseRecord[];
  filteredQuotes: QuoteRecord[];
  filteredVouchers: VoucherRecord[];
  profitability: FinancePayload["profitability"];
  requestMap: Map<string, FinanceRequestOption>;
  invoiceMap: Map<string, InvoiceRecord>;
}

export function buildFinanceTabPdfReport(params: FinancePdfReportParams): {
  title: string;
  html: string;
  fileName: string;
} {
  const {
    tab,
    lang,
    officeName,
    summary,
    filteredInvoices,
    filteredPayments,
    filteredExpenses,
    filteredQuotes,
    filteredVouchers,
    profitability,
    requestMap,
    invoiceMap,
  } = params;
  const isAr = lang === "ar";
  const stamp = new Date().toISOString().slice(0, 10);
  let reportTitle = isAr ? "تقرير الحسابات" : "Finance Report";
  let headers: string[] = [];
  let rows: Array<Array<string | number>> = [];

  if (tab === "invoices") {
    reportTitle = isAr ? "تقرير الفواتير والمستحقات" : "Invoices Report";
    headers = ["رقم الفاتورة", "رقم الطلب", "العميل", "الضريبة", "الإجمالي ر.س", "المدفوع ر.س", "المتبقي ر.س", "الحالة"];
    rows = filteredInvoices.map((inv) => {
      const reqInfo = requestMap.get(inv.requestId);
      return [
        inv.code,
        reqInfo?.code || "-",
        reqInfo?.customerName || "-",
        inv.vatAmountSar ?? 0,
        inv.totalAmountSar,
        inv.paidAmountSar,
        Math.max(0, inv.totalAmountSar - inv.paidAmountSar),
        localizeStatus(inv.status, lang),
      ];
    });
  } else if (tab === "payments") {
    reportTitle = isAr ? "تقرير الدفعات والقيود العكسية" : "Payments & Reversals Report";
    headers = ["رقم الدفعة", "الفاتورة", "العميل", "الطريقة", "المرجع", "المبلغ ر.س", "التاريخ"];
    rows = filteredPayments.map((p) => {
      const inv = invoiceMap.get(p.invoiceId);
      const reqInfo = requestMap.get(p.requestId);
      return [
        p.code,
        inv?.code || "-",
        reqInfo?.customerName || "-",
        localizeStatus(p.method, lang),
        p.referenceNo,
        p.isReversal ? -p.amountSar : p.amountSar,
        formatFinanceDateTime(p.createdAt),
      ];
    });
  } else if (tab === "expenses") {
    reportTitle = isAr ? "تقرير المصروفات التشغيلية" : "Operational Expenses Report";
    headers = ["رقم المصروف", "الطلب", "التصنيف", "البيان", "الحالة", "المبلغ ر.س", "التاريخ والوقت"];
    rows = filteredExpenses.map((e) => {
      const reqInfo = e.requestId ? requestMap.get(e.requestId) : undefined;
      return [
        e.code,
        reqInfo?.code || "عام",
        e.category,
        e.description,
        e.approvalStatus === "PENDING_APPROVAL" ? "بانتظار الاعتماد" : e.approvalStatus === "REJECTED" ? "مرفوض" : "معتمد",
        e.amountSar,
        formatFinanceDateTime(e.createdAt),
      ];
    });
  } else if (tab === "quotes") {
    reportTitle = isAr ? "تقرير عروض الأسعار" : "Quotes Report";
    headers = ["رقم العرض", "رقم الطلب", "العميل", "الإجمالي ر.س", "صالح حتى", "الحالة"];
    rows = filteredQuotes.map((q) => {
      const reqInfo = requestMap.get(q.requestId);
      return [q.code, reqInfo?.code || "-", reqInfo?.customerName || "-", q.amountSar, q.validUntil.slice(0, 10), localizeStatus(q.status, lang)];
    });
  } else if (tab === "vouchers") {
    reportTitle = isAr ? "تقرير سندات القبض والصرف" : "Vouchers Report";
    headers = ["رقم السند", "النوع", "الطرف", "البيان", "المبلغ ر.س", "التاريخ والوقت"];
    rows = filteredVouchers.map((v) => [
      v.code,
      v.type === "RECEIPT" ? "سند قبض" : "سند صرف",
      v.partyName,
      v.description,
      v.amountSar,
      formatFinanceDateTime(v.createdAt),
    ]);
  } else if (tab === "profitability") {
    reportTitle = isAr ? "تقرير ربحية الطلبات" : "Profitability Report";
    headers = ["رقم الطلب", "العميل", "المفوتر", "المحصّل", "المصاريف المباشرة", "الصافي", "الهامش %"];
    rows = (profitability || []).map((r) => [
      r.requestCode,
      r.customerName,
      r.invoicedSar,
      r.collectedSar,
      r.directExpensesSar,
      r.netOperationalMarginSar,
      `${r.marginPercent}%`,
    ]);
  } else {
    reportTitle = isAr ? "ملخص الحسابات العامة" : "Finance Summary Report";
    headers = ["البند", "القيمة (ر.س)"];
    rows = [
      ["إجمالي المفوتر", summary.totalInvoicedSar],
      ["إجمالي المحصّل", summary.totalCollectedSar],
      ["المستحقات المتبقية", summary.outstandingReceivablesSar],
      ["المصروفات التشغيلية", summary.totalExpensesSar],
      ["الفائض النقدي التشغيلي", summary.operationalCashSurplusSar],
    ];
  }

  const esc = (v: string | number | null | undefined) => escapeHtml(String(v ?? ""));
  const thHtml = headers
    .map((h) => `<th style="background:#0F2933;color:#fff;padding:6px 8px;text-align:right;font-size:11px">${esc(h)}</th>`)
    .join("");
  const trHtml = rows
    .map(
      (r) =>
        `<tr style="page-break-inside:avoid">${r
          .map((cell) => `<td style="border-bottom:1px solid #e2e8f0;padding:6px 8px;font-size:11px">${esc(cell)}</td>`)
          .join("")}</tr>`
    )
    .join("");
  const html = `<div dir="rtl" style="font-family:Tahoma,Arial,sans-serif;padding:18px;color:#17243A"><div style="display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #0F766E;padding-bottom:10px;margin-bottom:14px"><div><div style="font-size:16px;font-weight:bold">${esc(officeName)}</div><div style="font-size:13px;color:#0F766E;font-weight:bold;margin-top:2px">${esc(reportTitle)}</div></div><div style="font-size:11px;color:#64748B;direction:ltr">${esc(new Date().toLocaleString("en-GB"))}</div></div><table style="width:100%;border-collapse:collapse"><thead><tr>${thHtml}</tr></thead><tbody>${trHtml}</tbody></table></div>`;

  return {
    title: `${reportTitle} (${stamp})`,
    html,
    fileName: `wasit-finance-${tab}-${stamp}.pdf`,
  };
}

export function buildInvoiceWhatsAppHrefHelper(
  inv: InvoiceRecord,
  reqInfo: FinanceRequestOption | undefined,
  settings: FinanceSettings,
  office: { nameAr: string; iban?: string | null },
  masked: boolean
): string | null {
  if (!settings.features.whatsappFinanceRemindersEnabled || masked) return null;
  if (!reqInfo?.customerPhoneRaw || reqInfo.customerConsentNotifications === false) return null;
  const remaining = Math.max(0, inv.totalAmountSar - inv.paidAmountSar);
  if (remaining <= 0.01) return null;
  const msg = renderFinanceTemplate(settings.templates.PAYMENT_REMINDER, {
    customerName: reqInfo.customerName,
    requestCode: reqInfo.code,
    code: inv.code,
    amountSar: inv.totalAmountSar,
    remainingSar: remaining,
    dueDate: inv.dueDate,
    officeName: office.nameAr,
    officeIban: office.iban,
  });
  return buildFinanceWhatsAppHref(reqInfo.customerPhoneRaw, msg);
}

export function buildQuoteWhatsAppHrefHelper(
  q: QuoteRecord,
  reqInfo: FinanceRequestOption | undefined,
  settings: FinanceSettings,
  office: { nameAr: string; iban?: string | null },
  masked: boolean
): string | null {
  if (!settings.features.whatsappFinanceRemindersEnabled || masked) return null;
  if (!reqInfo?.customerPhoneRaw || reqInfo.customerConsentNotifications === false) return null;
  const msg = renderFinanceTemplate(settings.templates.QUOTE_SHARE, {
    customerName: reqInfo.customerName,
    requestCode: reqInfo.code,
    code: q.code,
    amountSar: q.amountSar,
    validUntil: q.validUntil,
    officeName: office.nameAr,
    officeIban: office.iban,
  });
  return buildFinanceWhatsAppHref(reqInfo.customerPhoneRaw, msg);
}

export function buildReceiptWhatsAppHrefHelper(
  v: VoucherRecord,
  pay: PaymentRecord | undefined,
  reqInfo: FinanceRequestOption | undefined,
  settings: FinanceSettings,
  office: { nameAr: string; iban?: string | null },
  masked: boolean
): string | null {
  if (v.type !== "RECEIPT" || !pay) return null;
  if (!settings.features.whatsappFinanceRemindersEnabled || masked) return null;
  if (!reqInfo?.customerPhoneRaw || reqInfo.customerConsentNotifications === false) return null;
  const msg = renderFinanceTemplate(settings.templates.RECEIPT_DELIVERY, {
    customerName: reqInfo.customerName,
    requestCode: reqInfo.code,
    code: v.code,
    amountSar: v.amountSar,
    officeName: office.nameAr,
    officeIban: office.iban,
  });
  return buildFinanceWhatsAppHref(reqInfo.customerPhoneRaw, msg);
}

