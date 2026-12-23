import React, { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Download,
  Eye,
  FileCheck2,
  Paperclip,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Upload,
} from "lucide-react";
import { useI18n } from "../../i18n";
import { isOfflineQueuedError } from "../../lib/api";
import type {
  ExpenseRecord,
  FinanceLineItem,
  FinanceSettings,
  InvoiceRecord,
  PaymentMethod,
  PaymentRecord,
  PaymentType,
  QuoteRecord,
  TaxMode,
  TreasuryAccountRecord,
} from "../../shared/types";
import {
  formatSarAmount,
  type FinanceAttachmentItem,
  type FinanceDelegateOption,
  type FinanceRequestOption,
} from "../../lib/financeSmartFilter";
import { calculateAccountingTotals } from "../../shared/taxCalculator";
import { sanitizeLatinNumberInput, toLatinDigits } from "../../shared/latinDigits";
import {
  createDefaultLineItem,
  SmartTaxLineItemsBuilder,
} from "./SmartTaxLineItemsBuilder";
import { Modal } from "../ui";
import { SmartCombobox } from "../ui/SmartCombobox";
import { LatinDateInput } from "../ui/LatinDateTimeInput";
import { useProtectedModalState } from "../../hooks/useProtectedModalState";
import { addLineItemTagsBatch } from "../../shared/lineItemTagsStore";
import { STANDARD_EXPENSE_CATEGORIES } from "../../shared/referenceCatalog";

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("فشل قراءة الملف"));
    reader.readAsDataURL(file);
  });
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

// ---------------------------------------------------------------------------
// 1. New Quote Modal (Interactive VAT 15% Calculator + Exempt Gov Fees)
// ---------------------------------------------------------------------------
export function NewQuoteModal(props: {
  open: boolean;
  onClose: () => void;
  requests: FinanceRequestOption[];
  settings: FinanceSettings;
  onSubmit: (payload: {
    requestId: string;
    baseAmountSar: number;
    exemptGovFeesSar: number;
    vatIncluded: boolean;
    vatRate: number;
    amountSar: number;
    lineItems: FinanceLineItem[];
    taxMode: TaxMode;
    customPerItemVat: boolean;
    originalEnteredTotalSar: number;
    validDays: number;
    clientTaxNumber: string | null;
    notes: string | null;
  }) => Promise<void>;
}) {
  const { open, onClose, requests, settings, onSubmit } = props;
  const { t } = useI18n();
  const [requestId, setRequestId] = useState("");
  const [lineItems, setLineItems] = useState<FinanceLineItem[]>(() => [
    createDefaultLineItem(0, ""),
  ]);
  const [taxMode, setTaxMode] = useState<TaxMode>("ADD_VAT");
  const [customPerItemVat, setCustomPerItemVat] = useState(false);
  const [validDays, setValidDays] = useState(String(settings.defaultQuoteValidityDays || 14));
  const [clientTaxNumber, setClientTaxNumber] = useState("");
  const [taxAutoFilled, setTaxAutoFilled] = useState(false);
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const selectedReq = requests.find((r) => r.id === requestId);
  const defaultVatRate = settings.defaultVatRate ?? 15;

  useProtectedModalState(open, () => {
    const firstId = requests[0]?.id || "";
    setRequestId(firstId);
    setLineItems([createDefaultLineItem(0, "")]);
    setTaxMode("ADD_VAT");
    setCustomPerItemVat(false);
    setValidDays(String(settings.defaultQuoteValidityDays || 14));
    const initTax = requests[0]?.customerTaxNumber ? toLatinDigits(requests[0].customerTaxNumber) : "";
    setClientTaxNumber(initTax);
    setTaxAutoFilled(Boolean(initTax));
    setNotes("");
  });

  useEffect(() => {
    if (selectedReq) {
      const nextTax = selectedReq.customerTaxNumber ? toLatinDigits(selectedReq.customerTaxNumber) : "";
      setClientTaxNumber(nextTax);
      setTaxAutoFilled(Boolean(nextTax));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedReq?.id]);

  const summary = calculateAccountingTotals(
    lineItems,
    taxMode,
    defaultVatRate,
    taxMode === "INCLUSIVE_VAT" ? true : customPerItemVat
  );

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!requestId || summary.grandTotal <= 0) return;
    setSubmitting(true);
    try {
      addLineItemTagsBatch(summary.items.map((item) => item.note));
      await onSubmit({
        requestId,
        baseAmountSar: summary.netBeforeVat,
        exemptGovFeesSar: 0,
        vatIncluded: !summary.hideVatBreakdown,
        vatRate: summary.hideVatBreakdown ? 0 : Math.round(summary.vatRate * 100),
        amountSar: summary.grandTotal,
        lineItems: summary.items.map((item) => ({
          id: item.id,
          amount: item.amount,
          note: item.note.trim(),
          addVatOverride: item.addVatOverride,
        })),
        taxMode: summary.taxMode,
        customPerItemVat: summary.taxMode === "INCLUSIVE_VAT" ? true : false,
        originalEnteredTotalSar: summary.originalEnteredTotal,
        validDays: Math.max(1, Math.min(90, Number(validDays) || 14)),
        clientTaxNumber: clientTaxNumber.trim() || null,
        notes: notes.trim() || null,
      });
      onClose();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t("إنشاء عرض سعر مالي جديد (ريال سعودي)", "Create Financial Quote (SAR)")}
      maxWidth="max-w-5xl"
    >
      <form onSubmit={handleSubmit}>
        <SmartTaxLineItemsBuilder
          layout="two-column"
          items={lineItems}
          taxMode={taxMode}
          customPerItemVat={customPerItemVat}
          vatRate={defaultVatRate}
          onChange={(next) => {
            setLineItems(next.items);
            setTaxMode(next.taxMode);
            setCustomPerItemVat(next.customPerItemVat);
          }}
          rightTopSlot={
            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">
                {t("طلب الاستقدام المرتبط", "Linked Recruitment Request")} *
              </label>
              <SmartCombobox
                required
                value={requestId}
                onChange={setRequestId}
                options={requests.map((r) => ({
                  value: r.id,
                  label: `${r.code} — ${r.customerName}`,
                  subtitle: r.customerPhone || undefined,
                  keywords: [r.code, r.customerName, r.customerPhone || ""],
                }))}
                placeholder={t("ابحث برقم الطلب أو اسم العميل...", "Search request or client...")}
              />
              {selectedReq && (
                <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[11px] text-[#475569] bg-[#F8FAFC] rounded-lg px-3 py-1.5 border border-[#E2E8F0]">
                  <span>
                    {t("العميل:", "Client:")} <strong className="text-[#0F2933]">{selectedReq.customerName}</strong>
                  </span>
                  {selectedReq.customerPhone && (
                    <span className="font-mono" dir="ltr">
                      {toLatinDigits(selectedReq.customerPhone)}
                    </span>
                  )}
                  {selectedReq.customerTaxNumber && (
                    <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-bold text-[#047857] font-mono" dir="ltr">
                      VAT: {toLatinDigits(selectedReq.customerTaxNumber)}
                    </span>
                  )}
                </div>
              )}
            </div>
          }
          rightBottomSlot={
            <div className="space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#334155] mb-1">
                    {t("مدة صلاحية العرض (أيام)", "Validity (Days)")}
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    lang="en"
                    dir="ltr"
                    value={toLatinDigits(validDays)}
                    onChange={(e) => setValidDays(sanitizeLatinNumberInput(e.target.value, false))}
                    className="w-full rounded-lg border border-[#CBD5E1] px-3 py-1.5 text-sm tabular-nums focus:border-[#0F766E] focus:outline-none"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between gap-1 mb-1">
                    <label className="block text-xs font-semibold text-[#334155]">
                      {t("الرقم الضريبي للعميل", "Client Tax Reg No")}
                    </label>
                    {taxAutoFilled && (
                      <span className="rounded-full bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 text-[9px] font-bold text-[#047857]">
                        {t("تم الجلب تلقائياً من ملف العميل", "Auto-filled")}
                      </span>
                    )}
                  </div>
                  <input
                    type="text"
                    dir="ltr"
                    placeholder="3XXXXXXXXXXXXXX"
                    value={toLatinDigits(clientTaxNumber)}
                    onChange={(e) => {
                      setClientTaxNumber(toLatinDigits(e.target.value));
                      setTaxAutoFilled(false);
                    }}
                    className="w-full rounded-lg border border-[#CBD5E1] px-3 py-1.5 text-sm font-mono tabular-nums focus:border-[#0F766E] focus:outline-none"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1">
                  {t("ملاحظات وشروط عرض السعر", "Quote Terms & Notes")}
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={t("ملاحظات أو شروط إضافية...", "Optional quote terms or notes...")}
                  className="w-full rounded-lg border border-[#CBD5E1] px-3 py-1.5 text-xs sm:text-sm focus:border-[#0F766E] focus:outline-none"
                />
              </div>
            </div>
          }
          leftActionsSlot={
            <div className="flex justify-end gap-2 pt-3 border-t border-[#E2E8F0]">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-[#CBD5E1] bg-white px-4 py-2 text-xs font-semibold text-[#334155] hover:bg-slate-50"
              >
                {t("إلغاء", "Cancel")}
              </button>
              <button
                type="submit"
                disabled={submitting || !requestId || summary.grandTotal <= 0}
                className="flex-1 rounded-xl bg-[#0F766E] hover:bg-[#115E59] px-4 py-2 text-xs font-bold text-white shadow-sm transition disabled:opacity-50"
              >
                {submitting ? t("جاري الحفظ...", "Saving...") : t("إصدار عرض السعر", "Create Quote")}
              </button>
            </div>
          }
        />
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// 2. New Invoice Modal (Interactive VAT 15% Calculator + Exempt Gov Fees)
// ---------------------------------------------------------------------------
export function NewInvoiceModal(props: {
  open: boolean;
  onClose: () => void;
  requests: FinanceRequestOption[];
  expenses?: ExpenseRecord[];
  settings: FinanceSettings;
  onSubmit: (payload: {
    requestId: string;
    baseAmountSar: number;
    exemptGovFeesSar: number;
    vatIncluded: boolean;
    vatRate: number;
    totalAmountSar: number;
    lineItems: FinanceLineItem[];
    taxMode: TaxMode;
    customPerItemVat: boolean;
    originalEnteredTotalSar: number;
    dueDays: number;
    clientTaxNumber: string | null;
    notes: string | null;
  }) => Promise<void>;
}) {
  const { open, onClose, requests, expenses = [], settings, onSubmit } = props;
  const { t } = useI18n();
  const [requestId, setRequestId] = useState("");
  const [lineItems, setLineItems] = useState<FinanceLineItem[]>(() => [
    createDefaultLineItem(0, ""),
  ]);
  const [taxMode, setTaxMode] = useState<TaxMode>("ADD_VAT");
  const [customPerItemVat, setCustomPerItemVat] = useState(false);
  const [dueDays, setDueDays] = useState(String(settings.defaultInvoiceDueDays || 7));
  const [clientTaxNumber, setClientTaxNumber] = useState("");
  const [taxAutoFilled, setTaxAutoFilled] = useState(false);
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const selectedReq = requests.find((r) => r.id === requestId);
  const defaultVatRate = settings.defaultVatRate ?? 15;
  const billableTotalForSelected = selectedReq
    ? expenses
      .filter(
        (e) =>
          e.chargeToClient &&
          e.approvalStatus !== "REJECTED" &&
          (e.requestId === selectedReq.id || e.customerId === selectedReq.customerId)
      )
      .reduce((s, e) => s + (e.isReversal ? -e.amountSar : e.amountSar), 0)
    : 0;

  useProtectedModalState(open, () => {
    const firstId = requests[0]?.id || "";
    setRequestId(firstId);
    setLineItems([createDefaultLineItem(0, "")]);
    setTaxMode("ADD_VAT");
    setCustomPerItemVat(false);
    setDueDays(String(settings.defaultInvoiceDueDays || 7));
    const initTax = requests[0]?.customerTaxNumber ? toLatinDigits(requests[0].customerTaxNumber) : "";
    setClientTaxNumber(initTax);
    setTaxAutoFilled(Boolean(initTax));
    setNotes("");
  });

  useEffect(() => {
    if (selectedReq) {
      const nextTax = selectedReq.customerTaxNumber ? toLatinDigits(selectedReq.customerTaxNumber) : "";
      setClientTaxNumber(nextTax);
      setTaxAutoFilled(Boolean(nextTax));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedReq?.id]);

  const summary = calculateAccountingTotals(
    lineItems,
    taxMode,
    defaultVatRate,
    taxMode === "INCLUSIVE_VAT" ? true : customPerItemVat
  );

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!requestId || summary.grandTotal <= 0) return;
    setSubmitting(true);
    try {
      addLineItemTagsBatch(summary.items.map((item) => item.note));
      await onSubmit({
        requestId,
        baseAmountSar: summary.netBeforeVat,
        exemptGovFeesSar: 0,
        vatIncluded: !summary.hideVatBreakdown,
        vatRate: summary.hideVatBreakdown ? 0 : Math.round(summary.vatRate * 100),
        totalAmountSar: summary.grandTotal,
        lineItems: summary.items.map((item) => ({
          id: item.id,
          amount: item.amount,
          note: item.note.trim(),
          addVatOverride: item.addVatOverride,
        })),
        taxMode: summary.taxMode,
        customPerItemVat: summary.taxMode === "INCLUSIVE_VAT" ? true : false,
        originalEnteredTotalSar: summary.originalEnteredTotal,
        dueDays: Math.max(1, Math.min(90, Number(dueDays) || 7)),
        clientTaxNumber: clientTaxNumber.trim() || null,
        notes: notes.trim() || null,
      });
      onClose();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t("إصدار فاتورة / مطالبة مالية جديدة (ريال سعودي)", "Issue New Tax Invoice (SAR)")}
      maxWidth="max-w-5xl"
    >
      <form onSubmit={handleSubmit}>
        <SmartTaxLineItemsBuilder
          layout="two-column"
          items={lineItems}
          taxMode={taxMode}
          customPerItemVat={customPerItemVat}
          vatRate={defaultVatRate}
          onChange={(next) => {
            setLineItems(next.items);
            setTaxMode(next.taxMode);
            setCustomPerItemVat(next.customPerItemVat);
          }}
          rightTopSlot={
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-[#334155]">
                {t("طلب الاستقدام المرتبط", "Linked Recruitment Request")} *
              </label>
              <SmartCombobox
                required
                value={requestId}
                onChange={setRequestId}
                options={requests.map((r) => ({
                  value: r.id,
                  label: `${r.code} — ${r.customerName}`,
                  subtitle: r.customerPhone || undefined,
                  keywords: [r.code, r.customerName, r.customerPhone || ""],
                }))}
                placeholder={t("ابحث برقم الطلب أو اسم العميل...", "Search request or client...")}
              />
              {selectedReq && (
                <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#475569] bg-[#F8FAFC] rounded-lg px-3 py-1.5 border border-[#E2E8F0]">
                  <span>
                    {t("العميل:", "Client:")} <strong className="text-[#0F2933]">{selectedReq.customerName}</strong>
                  </span>
                  {selectedReq.customerPhone && (
                    <span className="font-mono" dir="ltr">
                      {toLatinDigits(selectedReq.customerPhone)}
                    </span>
                  )}
                  {selectedReq.customerTaxNumber && (
                    <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-bold text-[#047857] font-mono" dir="ltr">
                      VAT: {toLatinDigits(selectedReq.customerTaxNumber)}
                    </span>
                  )}
                </div>
              )}
              {billableTotalForSelected > 0 && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-[11px] text-amber-900">
                  {t(
                    `تنبيه: توجد مصروفات محمّلة على هذا العميل بقيمة (${formatSarAmount(billableTotalForSelected)} SAR) — تأكد من عدم الازدواجية.`,
                    `Notice: Client has ${formatSarAmount(billableTotalForSelected)} SAR in billable expenses.`
                  )}
                </div>
              )}
            </div>
          }
          rightBottomSlot={
            <div className="space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#334155] mb-1">
                    {t("مهلة السداد (أيام)", "Due In (Days)")}
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    lang="en"
                    dir="ltr"
                    value={toLatinDigits(dueDays)}
                    onChange={(e) => setDueDays(sanitizeLatinNumberInput(e.target.value, false))}
                    className="w-full rounded-lg border border-[#CBD5E1] px-3 py-1.5 text-sm tabular-nums focus:border-[#0F766E] focus:outline-none"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between gap-1 mb-1">
                    <label className="block text-xs font-semibold text-[#334155]">
                      {t("الرقم الضريبي للعميل", "Client Tax Reg No")}
                    </label>
                    {taxAutoFilled && (
                      <span className="rounded-full bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 text-[9px] font-bold text-[#047857]">
                        {t("تم الجلب تلقائياً من ملف العميل", "Auto-filled")}
                      </span>
                    )}
                  </div>
                  <input
                    type="text"
                    dir="ltr"
                    placeholder="3XXXXXXXXXXXXXX"
                    value={toLatinDigits(clientTaxNumber)}
                    onChange={(e) => {
                      setClientTaxNumber(toLatinDigits(e.target.value));
                      setTaxAutoFilled(false);
                    }}
                    className="w-full rounded-lg border border-[#CBD5E1] px-3 py-1.5 text-sm font-mono tabular-nums focus:border-[#0F766E] focus:outline-none"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1">
                  {t("البيان / ملاحظات الفاتورة", "Invoice Description / Notes")}
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={t("بيان أو ملاحظات إضافية...", "Optional description or notes...")}
                  className="w-full rounded-lg border border-[#CBD5E1] px-3 py-1.5 text-xs sm:text-sm focus:border-[#0F766E] focus:outline-none"
                />
              </div>
            </div>
          }
          leftActionsSlot={
            <div className="flex justify-end gap-2 pt-3 border-t border-[#E2E8F0]">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-[#CBD5E1] bg-white px-4 py-2 text-xs font-semibold text-[#334155] hover:bg-slate-50"
              >
                {t("إلغاء", "Cancel")}
              </button>
              <button
                type="submit"
                disabled={submitting || !requestId || summary.grandTotal <= 0}
                className="flex-1 rounded-xl bg-[#0F766E] px-4 py-2 text-xs font-bold text-white hover:bg-[#115E59] shadow-sm transition disabled:opacity-50"
              >
                {submitting ? t("جاري الإصدار...", "Issuing...") : t("إصدار الفاتورة الرسمية", "Issue Official Invoice")}
              </button>
            </div>
          }
        />
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// 3. Record Payment Modal (Duplicate Ref Guard + Overpayment Guard + Inline Proof Upload)
// ---------------------------------------------------------------------------
export function FinanceMethodFields(props: {
  method: PaymentMethod;
  onMethodChange: (m: PaymentMethod) => void;
  referenceNo: string;
  onReferenceNoChange: (v: string) => void;
  methodNote: string;
  onMethodNoteChange: (v: string) => void;
  responsibleEmployeeName: string;
  onResponsibleEmployeeNameChange: (v: string) => void;
  treasuryAccountId: string;
  onTreasuryAccountIdChange: (v: string) => void;
  treasuryAccounts: TreasuryAccountRecord[];
  staffOptions?: Array<{ id: string; fullName: string; roleLabel?: string }>;
  currentUserName?: string;
  methodLabel: string;
  treasuryLabel: string;
}) {
  const {
    method,
    onMethodChange,
    referenceNo,
    onReferenceNoChange,
    methodNote,
    onMethodNoteChange,
    responsibleEmployeeName,
    onResponsibleEmployeeNameChange,
    treasuryAccountId,
    onTreasuryAccountIdChange,
    treasuryAccounts,
    staffOptions = [],
    currentUserName = "",
    methodLabel,
    treasuryLabel,
  } = props;
  const { t } = useI18n();

  useEffect(() => {
    if (method === "CASH" && !responsibleEmployeeName && currentUserName) {
      onResponsibleEmployeeNameChange(currentUserName);
    }
  }, [method, responsibleEmployeeName, currentUserName, onResponsibleEmployeeNameChange]);

  const handleMethodSelect = (nextMethod: PaymentMethod) => {
    onMethodChange(nextMethod);
    const active = treasuryAccounts.filter((a) => a.isActive);
    if (nextMethod === "BANK_TRANSFER") {
      const defBank = active.find((a) => a.type === "BANK");
      if (defBank) onTreasuryAccountIdChange(defBank.id);
    } else if (nextMethod === "CASH") {
      const defCash = active.find((a) => a.type === "CASH");
      if (defCash) onTreasuryAccountIdChange(defCash.id);
      if (!responsibleEmployeeName && currentUserName) {
        onResponsibleEmployeeNameChange(currentUserName);
      }
    }
  };

  const autoOpPreview =
    method === "BANK_TRANSFER"
      ? t("توليد تلقائي (OP-BNK-...)", "Auto (OP-BNK-...)")
      : method === "CASH"
        ? t("توليد تلقائي (OP-CSH-...)", "Auto (OP-CSH-...)")
        : t("توليد تلقائي (OP-OTH-...)", "Auto (OP-OTH-...)");

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-semibold text-[#334155] mb-1">
            {methodLabel}
          </label>
          <select
            value={method}
            onChange={(e) => handleMethodSelect(e.target.value as PaymentMethod)}
            className="w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-sm focus:border-[#0F766E] focus:outline-none"
          >
            <option value="BANK_TRANSFER">{t("تحويل بنكي", "Bank Transfer")}</option>
            <option value="CASH">{t("نقداً", "Cash")}</option>
            <option value="OTHER">{t("أخرى", "Other")}</option>
          </select>
        </div>

        {method === "BANK_TRANSFER" ? (
          <div>
            <label className="block text-xs font-semibold text-[#334155] mb-1">
              {t("الرقم المرجعي / رقم الحوالة *", "Reference / Transfer No *")}
            </label>
            <input
              type="text"
              required
              dir="ltr"
              placeholder="TRF-2026-..."
              value={referenceNo}
              onChange={(e) => onReferenceNoChange(e.target.value)}
              className="w-full rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm font-mono focus:border-[#0F766E] focus:outline-none"
            />
          </div>
        ) : (
          <div>
            <label className="block text-xs font-semibold text-[#334155] mb-1">
              {t("رقم المعاملة التلقائي", "Auto Transaction No")}
            </label>
            <input
              type="text"
              readOnly
              disabled
              value={autoOpPreview}
              className="w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-xs font-mono font-bold text-[#0F766E]"
            />
          </div>
        )}
      </div>

      {method === "BANK_TRANSFER" && (
        <div>
          <label className="block text-[11px] font-semibold text-[#64748B] mb-1">
            {t("رقم المعاملة التلقائي", "Auto Transaction No")}
          </label>
          <input
            type="text"
            readOnly
            disabled
            value={autoOpPreview}
            className="w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1.5 text-xs font-mono font-bold text-[#0F766E]"
          />
        </div>
      )}

      {method === "CASH" && (
        <div>
          <label className="block text-xs font-semibold text-[#334155] mb-1">
            {t("الموظف المسؤول عن العملية (أمين العهدة / الصندوق)", "Responsible Employee / Custodian")}
          </label>
          <SmartCombobox
            required
            value={responsibleEmployeeName}
            onChange={onResponsibleEmployeeNameChange}
            allowCustom
            options={staffOptions.map((s) => ({
              value: s.fullName,
              label: s.fullName,
              subtitle: s.roleLabel || undefined,
            }))}
            placeholder={currentUserName || t("ابحث أو اختر الموظف المسؤول...", "Select custodian...")}
          />
        </div>
      )}

      {treasuryAccounts.length > 0 && (
        <div>
          <label className="block text-xs font-semibold text-[#334155] mb-1">
            {treasuryLabel}
          </label>
          <select
            value={treasuryAccountId}
            onChange={(e) => onTreasuryAccountIdChange(e.target.value)}
            className="w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-sm focus:border-[#0F766E] focus:outline-none"
          >
            <option value="">{t("تلقائي حسب الطريقة المختارة", "Auto by selected method")}</option>
            {treasuryAccounts
              .filter((a) => a.isActive)
              .map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({a.code})
                </option>
              ))}
          </select>
        </div>
      )}

      <div>
        <label className="block text-xs font-semibold text-[#334155] mb-1">
          {method === "OTHER"
            ? t("توضيح / ملاحظة طريقة الصرف *", "Method Explanation / Note *")
            : t("ملاحظات إضافية (اختياري)", "Additional Notes (Optional)")}
        </label>
        <input
          type="text"
          required={method === "OTHER"}
          value={methodNote}
          onChange={(e) => onMethodNoteChange(e.target.value)}
          placeholder={
            method === "OTHER"
              ? t("إلزامي — مثال: شيك، محفظة إلكترونية، مقاصة...", "Required — e.g. check, e-wallet, offset...")
              : t("ملاحظة اختيارية تظهر في السند والسجل", "Optional note for voucher & audit")
          }
          className={`w-full rounded-lg border px-3 py-2 text-sm focus:border-[#0F766E] focus:outline-none ${method === "OTHER" ? "border-amber-300 bg-amber-50/30" : "border-[#CBD5E1]"
            }`}
        />
      </div>
    </div>
  );
}

export function RecordPaymentModal(props: {
  open: boolean;
  onClose: () => void;
  invoices: InvoiceRecord[];
  preselectedInvoiceId?: string;
  requestMap: Map<string, FinanceRequestOption>;
  treasuryAccounts?: TreasuryAccountRecord[];
  staffOptions?: Array<{ id: string; fullName: string; roleLabel?: string }>;
  currentUserName?: string;
  nextVoucherCode: string;
  attachmentsEnabled: boolean;
  onSubmit: (payload: {
    invoiceId: string;
    amountSar: number;
    paymentType: PaymentType;
    method: PaymentMethod;
    treasuryAccountId?: string | null;
    referenceNo?: string;
    paymentNotes?: string;
    methodNote?: string;
    responsibleEmployeeName?: string;
    proofFileName?: string;
    proofFileBase64?: string;
  }) => Promise<void>;
}) {
  const {
    open,
    onClose,
    invoices,
    preselectedInvoiceId,
    requestMap,
    treasuryAccounts = [],
    staffOptions = [],
    currentUserName = "",
    nextVoucherCode,
    attachmentsEnabled,
    onSubmit,
  } = props;
  const { t } = useI18n();
  const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
  const openInvoices = invoices.filter(
    (i) => i.status !== "PAID" && i.status !== "VOIDED" && round2(i.totalAmountSar - i.paidAmountSar) > 0
  );

  const [invoiceId, setInvoiceId] = useState("");
  const [amountSar, setAmountSar] = useState("");
  const [paymentType, setPaymentType] = useState<PaymentType>("PARTIAL");
  const [method, setMethod] = useState<PaymentMethod>("BANK_TRANSFER");
  const [treasuryAccountId, setTreasuryAccountId] = useState<string>("");
  const [referenceNo, setReferenceNo] = useState("");
  const [paymentNotes, setPaymentNotes] = useState("");
  const [responsibleEmployeeName, setResponsibleEmployeeName] = useState("");
  const [proofFile, setProofFile] = useState<{ name: string; base64: string; size: number } | null>(null);
  const [fileError, setFileError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const selectedInvoice =
    openInvoices.find((i) => i.id === invoiceId) ||
    invoices.find((i) => i.id === invoiceId);
  const remainingSar = selectedInvoice
    ? Math.max(0, round2(selectedInvoice.totalAmountSar - selectedInvoice.paidAmountSar))
    : 0;
  const enteredAmount = round2(Number(amountSar) || 0);
  const isZeroRemaining = Boolean(selectedInvoice && remainingSar <= 0);
  const isOverpaying = Boolean(selectedInvoice && remainingSar > 0 && enteredAmount > remainingSar);
  const afterPaymentSar = Math.max(0, round2(remainingSar - enteredAmount));

  useProtectedModalState(open, () => {
    const targetId =
      preselectedInvoiceId && openInvoices.some((i) => i.id === preselectedInvoiceId)
        ? preselectedInvoiceId
        : openInvoices[0]?.id || "";
    setInvoiceId(targetId);
    const target = openInvoices.find((i) => i.id === targetId);
    const rem = target ? Math.max(0, round2(target.totalAmountSar - target.paidAmountSar)) : 0;
    setAmountSar(rem > 0 ? String(rem) : "");
    setPaymentType("FULL");
    setMethod("BANK_TRANSFER");
    const defBank = treasuryAccounts.find((a) => a.isActive && a.type === "BANK");
    setTreasuryAccountId(defBank?.id || "");
    setReferenceNo("");
    setPaymentNotes("");
    setResponsibleEmployeeName(currentUserName || "");
    setProofFile(null);
    setFileError("");
  }, preselectedInvoiceId);

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    setFileError("");
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) {
      setFileError(t("حجم الملف يتجاوز 8 ميجابايت", "File exceeds 8 MB limit"));
      return;
    }
    const base64 = await readFileAsBase64(file);
    setProofFile({ name: file.name, base64, size: file.size });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!invoiceId || remainingSar <= 0 || enteredAmount <= 0 || isOverpaying) return;
    if (method === "OTHER" && paymentNotes.trim().length < 3) return;
    setSubmitting(true);
    try {
      await onSubmit({
        invoiceId,
        amountSar: enteredAmount,
        paymentType,
        method,
        treasuryAccountId: treasuryAccountId || null,
        referenceNo: method === "BANK_TRANSFER" ? referenceNo.trim() : undefined,
        paymentNotes: paymentNotes.trim() || undefined,
        methodNote: paymentNotes.trim() || undefined,
        responsibleEmployeeName: method === "CASH" ? (responsibleEmployeeName.trim() || currentUserName || undefined) : undefined,
        proofFileName: proofFile?.name,
        proofFileBase64: proofFile?.base64,
      });
      onClose();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t("تسجيل دفعة وإصدار سند قبض رسمي", "Record Payment & Issue Receipt Voucher")}
      maxWidth="max-w-4xl"
    >
      {openInvoices.length === 0 ? (
        <div className="py-6 text-center text-sm text-[#64748B]">
          {t("جميع الفواتير مسددة بالكامل حالياً.", "All invoices are currently fully paid.")}
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Right Column: Target Invoice, Amount, Method & Proof */}
          <div className="lg:col-span-7 space-y-3">
            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">
                {t("الفاتورة المستحقة", "Target Invoice")} *
              </label>
              <SmartCombobox
                required
                value={invoiceId}
                onChange={(val) => {
                  setInvoiceId(val);
                  const inv = openInvoices.find((x) => x.id === val);
                  if (inv) {
                    const rem = Math.max(0, Math.round((inv.totalAmountSar - inv.paidAmountSar) * 100) / 100);
                    setAmountSar(String(rem));
                    setPaymentType("FULL");
                  }
                }}
                options={openInvoices.map((inv) => {
                  const reqInfo = requestMap.get(inv.requestId);
                  const rem = Math.max(0, inv.totalAmountSar - inv.paidAmountSar);
                  return {
                    value: inv.id,
                    label: `${inv.code} — ${reqInfo?.customerName || "-"}`,
                    subtitle: `${t("المتبقي", "Remaining")}: ${formatSarAmount(rem)} SAR`,
                    keywords: [inv.code, reqInfo?.customerName || "", reqInfo?.code || ""],
                  };
                })}
                placeholder={t("ابحث برقم الفاتورة أو اسم العميل...", "Search invoice or client...")}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1">
                  {t("المبلغ المستلم (ر.س)", "Amount Received (SAR)")} *
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  lang="en"
                  required
                  dir="ltr"
                  value={toLatinDigits(amountSar)}
                  onFocus={(e) => e.currentTarget.select()}
                  onChange={(e) => {
                    const clean = sanitizeLatinNumberInput(e.target.value, true);
                    setAmountSar(clean);
                    const num = round2(Number(clean) || 0);
                    if (remainingSar > 0) {
                      if (num >= remainingSar) {
                        setPaymentType("FULL");
                      } else if (num > 0 && paymentType === "FULL") {
                        setPaymentType("PARTIAL");
                      }
                    }
                  }}
                  className={`w-full rounded-lg border px-3 py-1.5 text-sm tabular-nums focus:outline-none ${
                    isOverpaying || isZeroRemaining
                      ? "border-[#DC2626] bg-[#FEF2F2]"
                      : "border-[#CBD5E1] focus:border-[#0F766E]"
                  }`}
                />
                {isZeroRemaining && (
                  <p role="alert" className="mt-1 text-[11px] font-semibold text-[#DC2626]">
                    {t(
                      "لا يوجد رصيد متبقٍ مستحق على هذه الفاتورة (0.00 ر.س)",
                      "No remaining balance due on this invoice (0.00 SAR)"
                    )}
                  </p>
                )}
                {isOverpaying && (
                  <p role="alert" className="mt-1 text-[11px] font-semibold text-[#DC2626]">
                    {t(
                      `المبلغ يتجاوز المتبقي على الفاتورة (${formatSarAmount(remainingSar)} ر.س)`,
                      `Amount exceeds remaining invoice balance (${formatSarAmount(remainingSar)} SAR)`
                    )}
                  </p>
                )}
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1">
                  {t("نوع الدفعة", "Payment Type")}
                </label>
                <select
                  value={paymentType}
                  onChange={(e) => setPaymentType(e.target.value as PaymentType)}
                  className="w-full rounded-lg border border-[#CBD5E1] px-3 py-1.5 text-sm focus:border-[#0F766E] focus:outline-none"
                >
                  <option value="FULL">{t("سداد كامل", "Full Payment")}</option>
                  <option value="PARTIAL">{t("دفعة جزئية", "Partial Payment")}</option>
                  <option value="ADVANCE">{t("دفعة مقدمة", "Advance")}</option>
                  <option value="MILESTONE">{t("دفعة مرحلية", "Milestone")}</option>
                </select>
              </div>
            </div>

            <FinanceMethodFields
              method={method}
              onMethodChange={setMethod}
              referenceNo={referenceNo}
              onReferenceNoChange={setReferenceNo}
              methodNote={paymentNotes}
              onMethodNoteChange={setPaymentNotes}
              responsibleEmployeeName={responsibleEmployeeName}
              onResponsibleEmployeeNameChange={setResponsibleEmployeeName}
              treasuryAccountId={treasuryAccountId}
              onTreasuryAccountIdChange={setTreasuryAccountId}
              treasuryAccounts={treasuryAccounts}
              staffOptions={staffOptions}
              currentUserName={currentUserName}
              methodLabel={t("طريقة الدفع", "Payment Method")}
              treasuryLabel={t("الخزينة / الحساب البنكي المستلم", "Receiving Treasury / Bank Account")}
            />
          </div>

          {/* Left Column: 4-Metric Vertical Summary + Proof + Actions */}
          <div className="lg:col-span-5 flex flex-col justify-between gap-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 h-full">
            <div className="space-y-3">
              {selectedInvoice && (
                <div className="grid grid-cols-2 gap-2.5 rounded-xl border border-[#E2E8F0] bg-white p-3 text-xs">
                  <div className="flex flex-col gap-1">
                    <span className="text-[11px] font-semibold text-[#64748B]">
                      {t("إجمالي الفاتورة", "Invoice Total")}
                    </span>
                    <span className="font-extrabold text-[#0F2933] tabular-nums text-sm" dir="ltr">
                      {formatSarAmount(selectedInvoice.totalAmountSar)} SAR
                    </span>
                  </div>
                  <div className="flex flex-col gap-1">
                    <span className="text-[11px] font-semibold text-[#64748B]">
                      {t("المدفوع سابقاً", "Paid So Far")}
                    </span>
                    <span className="font-extrabold text-[#047857] tabular-nums text-sm" dir="ltr">
                      {formatSarAmount(selectedInvoice.paidAmountSar)} SAR
                    </span>
                  </div>
                  <div className="flex flex-col gap-1">
                    <span className="text-[11px] font-semibold text-[#64748B]">
                      {t("المتبقي الحالي", "Current Remaining")}
                    </span>
                    <span className="font-extrabold text-[#B45309] tabular-nums text-sm" dir="ltr">
                      {formatSarAmount(remainingSar)} SAR
                    </span>
                  </div>
                  <div
                    className={`flex flex-col gap-1 rounded-lg px-2 py-1 border ${
                      isOverpaying || isZeroRemaining
                        ? "border-rose-300 bg-rose-50"
                        : afterPaymentSar <= 0 && enteredAmount > 0
                          ? "border-emerald-300 bg-emerald-50"
                          : "border-amber-300 bg-amber-50/70"
                    }`}
                  >
                    <span className="text-[11px] font-bold text-[#334155]">
                      {t("المتبقي بعد الدفعة", "After Payment")}
                    </span>
                    <span
                      className={`font-black tabular-nums text-sm ${
                        isOverpaying || isZeroRemaining
                          ? "text-rose-700"
                          : afterPaymentSar <= 0 && enteredAmount > 0
                            ? "text-[#047857]"
                            : "text-[#B45309]"
                      }`}
                      dir="ltr"
                    >
                      {isOverpaying
                        ? `-${formatSarAmount(Math.abs(round2(remainingSar - enteredAmount)))} SAR`
                        : `${formatSarAmount(afterPaymentSar)} SAR`}
                    </span>
                  </div>
                </div>
              )}

              {attachmentsEnabled && (
                <div className="rounded-xl border border-dashed border-[#CBD5E1] bg-white p-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-semibold text-[#17243A]">
                      <Paperclip className="h-4 w-4 text-[#0F766E] shrink-0" />
                      <span className="truncate">{t("إيصال التحويل البنكي", "Transfer Receipt")}</span>
                    </div>
                    <label className="cursor-pointer rounded-lg border border-[#0F766E] bg-white px-2.5 py-1 text-xs font-semibold text-[#0F766E] hover:bg-[#F0FDFA] whitespace-nowrap shrink-0">
                      {t("اختر ملف", "Choose File")}
                      <input
                        type="file"
                        accept=".pdf,.png,.jpg,.jpeg,.webp"
                        onChange={handleFileSelect}
                        className="hidden"
                      />
                    </label>
                  </div>
                  {proofFile && (
                    <div className="mt-2 flex items-center justify-between rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] px-2.5 py-1.5 text-xs">
                      <span className="inline-flex items-center gap-1.5 text-[#047857] font-medium truncate">
                        <FileCheck2 className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{proofFile.name}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setProofFile(null)}
                        className="text-[#DC2626] hover:underline text-[11px] font-semibold"
                      >
                        {t("إزالة", "Remove")}
                      </button>
                    </div>
                  )}
                  {fileError && <p className="mt-1 text-[11px] text-[#DC2626]">{fileError}</p>}
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-[#E2E8F0]">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-[#CBD5E1] bg-white px-4 py-2 text-xs font-semibold text-[#334155] hover:bg-slate-50"
              >
                {t("إلغاء", "Cancel")}
              </button>
              <button
                type="submit"
                disabled={submitting || !invoiceId || remainingSar <= 0 || enteredAmount <= 0 || isOverpaying}
                className="flex-1 rounded-xl bg-[#0F766E] px-4 py-2 text-xs font-bold text-white hover:bg-[#115E59] disabled:opacity-50"
              >
                {submitting ? t("جاري الترحيل...", "Posting...") : t("اعتماد الدفعة وإصدار السند", "Post Payment & Issue Receipt")}
              </button>
            </div>
          </div>
        </form>
      )}
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// 4. Record Expense Modal (Request / Delegate Link + Duplicate Ref Guard + Proof Upload)
// ---------------------------------------------------------------------------
export function RecordExpenseModal(props: {
  open: boolean;
  onClose: () => void;
  requests: FinanceRequestOption[];
  delegates: FinanceDelegateOption[];
  candidates?: Array<{ id: string; code: string; fullName: string; currentDebtSar: number }>;
  invoices?: InvoiceRecord[];
  quotes?: QuoteRecord[];
  expenses?: ExpenseRecord[];
  treasuryAccounts?: TreasuryAccountRecord[];
  staffOptions?: Array<{ id: string; fullName: string; roleLabel?: string }>;
  currentUserName?: string;
  preselectedRequestId?: string | null;
  preselectedDelegate?: { userId: string; procedureId: string; category: string; description: string } | null;
  attachmentsEnabled: boolean;
  onSubmit: (payload: {
    requestId: string | null;
    chargeToClient?: boolean;
    chargeToCandidate?: boolean;
    candidateId?: string | null;
    delegateUserId: string | null;
    procedureId: string | null;
    category: string;
    description: string;
    amountSar: number;
    method: PaymentMethod;
    treasuryAccountId?: string | null;
    referenceNo?: string;
    methodNote?: string;
    responsibleEmployeeName?: string;
    proofFileName?: string;
    proofFileBase64?: string;
  }) => Promise<void>;
}) {
  const {
    open,
    onClose,
    requests,
    delegates,
    candidates = [],
    invoices = [],
    quotes = [],
    expenses = [],
    treasuryAccounts = [],
    staffOptions = [],
    currentUserName = "",
    preselectedRequestId,
    preselectedDelegate,
    attachmentsEnabled,
    onSubmit,
  } = props;
  const { t } = useI18n();

  const [requestId, setRequestId] = useState<string>("");
  const [bearer, setBearer] = useState<"OFFICE" | "CLIENT" | "CANDIDATE">("OFFICE");
  const [bearerAutoTag, setBearerAutoTag] = useState(false);
  const [manualBearerOverride, setManualBearerOverride] = useState(false);
  const [candidateId, setCandidateId] = useState<string>("");
  const [delegateUserId, setDelegateUserId] = useState<string>("");
  const [procedureId, setProcedureId] = useState<string | null>(null);
  const [category, setCategory] = useState("تذاكر طيران");
  const [description, setDescription] = useState("");
  const [amountSar, setAmountSar] = useState("");
  const [method, setMethod] = useState<PaymentMethod>("BANK_TRANSFER");
  const [treasuryAccountId, setTreasuryAccountId] = useState<string>("");
  const [referenceNo, setReferenceNo] = useState("");
  const [methodNote, setMethodNote] = useState("");
  const [responsibleEmployeeName, setResponsibleEmployeeName] = useState("");
  const [proofFile, setProofFile] = useState<{ name: string; base64: string; size: number } | null>(null);
  const [fileError, setFileError] = useState("");
  const [submitError, setSubmitError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useProtectedModalState(open, () => {
    const initReqId = preselectedRequestId || "";
    setRequestId(initReqId);
    setBearer(initReqId ? "CLIENT" : "OFFICE");
    setBearerAutoTag(Boolean(initReqId));
    setManualBearerOverride(false);
    setCandidateId("");
    setDelegateUserId(preselectedDelegate?.userId || "");
    setProcedureId(preselectedDelegate?.procedureId || null);
    setCategory(preselectedDelegate?.category || "تذاكر طيران");
    setDescription(preselectedDelegate?.description || "");
    setAmountSar("");
    setMethod("BANK_TRANSFER");
    const defBank = treasuryAccounts.find((a) => a.isActive && a.type === "BANK");
    setTreasuryAccountId(defBank?.id || "");
    setReferenceNo("");
    setMethodNote("");
    setResponsibleEmployeeName(currentUserName || "");
    setProofFile(null);
    setFileError("");
    setSubmitError("");
  }, `${preselectedRequestId || ""}:${preselectedDelegate?.procedureId || ""}`);

  const handleRequestSelect = (nextReqId: string) => {
    setRequestId(nextReqId);
    if (!manualBearerOverride) {
      if (nextReqId) {
        setBearer("CLIENT");
        setBearerAutoTag(true);
      } else if (!candidateId) {
        setBearer("OFFICE");
        setBearerAutoTag(false);
      }
    }
  };

  const handleCandidateSelect = (nextCandId: string) => {
    setCandidateId(nextCandId);
    if (!manualBearerOverride) {
      if (nextCandId) {
        setBearer("CANDIDATE");
        setBearerAutoTag(true);
      } else if (requestId) {
        setBearer("CLIENT");
        setBearerAutoTag(true);
      } else {
        setBearer("OFFICE");
        setBearerAutoTag(false);
      }
    }
  };

  const selectedRequest = requests.find((r) => r.id === requestId) || null;
  const selectedCandidate = candidates.find((c) => c.id === candidateId) || null;
  const selectedDelegate = delegates.find((d) => d.id === delegateUserId) || null;
  const typedExpenseAmt = Math.max(0, Number(amountSar) || 0);

  const requestFinancialSnapshot = selectedRequest
    ? (() => {
        const reqInvoices = invoices.filter(
          (inv) => inv.requestId === selectedRequest.id && inv.status !== "VOIDED"
        );
        const invoicedTotal = reqInvoices.reduce((s, inv) => s + inv.totalAmountSar, 0);
        const collectedTotal = reqInvoices.reduce((s, inv) => s + inv.paidAmountSar, 0);
        const fallbackQuote =
          invoicedTotal > 0
            ? 0
            : quotes
                .filter((q) => q.requestId === selectedRequest.id && q.status !== "REJECTED" && q.status !== "EXPIRED")
                .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]?.amountSar || 0;
        const contractValue = invoicedTotal > 0 ? invoicedTotal : fallbackQuote;
        const remainingClient = Math.max(0, Math.round((contractValue - collectedTotal) * 100) / 100);
        const priorExpenses = expenses
          .filter((e) => e.requestId === selectedRequest.id && e.approvalStatus !== "REJECTED")
          .reduce((s, e) => s + (e.isReversal ? -e.amountSar : e.amountSar), 0);
        const netAfterExpense = Math.round((contractValue - priorExpenses - typedExpenseAmt) * 100) / 100;
        return {
          contractValue,
          collectedTotal,
          remainingClient,
          priorExpenses,
          netAfterExpense,
        };
      })()
    : null;

  const delegatePriorExpenses = selectedDelegate
    ? expenses
        .filter((e) => e.delegateUserId === selectedDelegate.id && e.approvalStatus !== "REJECTED")
        .reduce((s, e) => s + (e.isReversal ? -e.amountSar : e.amountSar), 0)
    : 0;

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    setFileError("");
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) {
      setFileError(t("حجم الملف يتجاوز 8 ميجابايت", "File exceeds 8 MB limit"));
      return;
    }
    const base64 = await readFileAsBase64(file);
    setProofFile({ name: file.name, base64, size: file.size });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitError("");
    const amt = Number(amountSar);
    if (!Number.isFinite(amt) || amt <= 0) {
      setSubmitError(t("يرجى إدخال مبلغ مصروف صحيح أكبر من صفر.", "Please enter a valid positive expense amount."));
      return;
    }
    if (!category.trim()) {
      setSubmitError(t("يرجى إدخال تصنيف المصروف.", "Please enter an expense category."));
      return;
    }
    if (!description.trim()) {
      setSubmitError(t("يرجى إدخال البيان التفصيلي للمصروف.", "Please enter an expense description."));
      return;
    }
    if (method === "BANK_TRANSFER" && !referenceNo.trim()) {
      setSubmitError(t("يرجى إدخال الرقم المرجعي / رقم الحوالة.", "Please enter a reference / transfer number."));
      return;
    }
    if (method === "OTHER" && methodNote.trim().length < 3) {
      setSubmitError(t("يرجى كتابة توضيح / ملاحظة طريقة الصرف عند اختيار (أخرى).", "Please explain the method when selecting Other."));
      return;
    }
    if (bearer === "CANDIDATE" && !candidateId) {
      setSubmitError(t("يرجى اختيار المرشح لتحميل المصروف على ذمته.", "Please select a candidate."));
      return;
    }
    setSubmitting(true);
    try {
      await onSubmit({
        requestId: requestId || null,
        chargeToClient: bearer === "CLIENT",
        chargeToCandidate: bearer === "CANDIDATE",
        candidateId: bearer === "CANDIDATE" ? candidateId : null,
        delegateUserId: delegateUserId || null,
        procedureId,
        category: category.trim(),
        description: description.trim(),
        amountSar: amt,
        method,
        treasuryAccountId: treasuryAccountId || null,
        referenceNo: method === "BANK_TRANSFER" ? referenceNo.trim() : undefined,
        methodNote: methodNote.trim() || undefined,
        responsibleEmployeeName: method === "CASH" ? (responsibleEmployeeName.trim() || currentUserName || undefined) : undefined,
        proofFileName: proofFile?.name,
        proofFileBase64: proofFile?.base64,
      });
      onClose();
    } catch (err: unknown) {
      if (isOfflineQueuedError(err)) {
        onClose();
        return;
      }
      setSubmitError(
        err instanceof Error ? err.message : t("تعذر تسجيل المصروف، يرجى التحقق من البيانات.", "Failed to record expense.")
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t("تسجيل مصروف تشغيلي وإصدار سند صرف", "Record Operational Expense & Disbursement")}
      maxWidth="max-w-4xl"
    >
      <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Right Column: Request, Delegate, Category, Amount, Snapshot & Bearer */}
        <div className="lg:col-span-7 space-y-3">
          {submitError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{submitError}</span>
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">
                {t("ربط بطلب استقدام (أو مصروف عام)", "Link to Request (or General)")}
              </label>
              <SmartCombobox
                value={requestId}
                onChange={handleRequestSelect}
                options={[
                  { value: "", label: t("مصروف تشغيلي عام للمكتب", "General Office Expense") },
                  ...requests.map((r) => ({
                    value: r.id,
                    label: `${r.code} — ${r.customerName}`,
                    subtitle: r.customerPhone || undefined,
                  })),
                ]}
                placeholder={t("ابحث برقم الطلب أو مصروف عام...", "Search request or general...")}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">
                {t("المندوب المستفيد (اختياري للعمولات)", "External Delegate (Optional)")}
              </label>
              <SmartCombobox
                value={delegateUserId}
                onChange={setDelegateUserId}
                options={[
                  { value: "", label: t("بدون ربط بمندوب", "None") },
                  ...delegates.map((d) => ({
                    value: d.id,
                    label: d.fullName,
                    subtitle: d.delegateCountry || undefined,
                  })),
                ]}
                placeholder={t("ابحث عن المندوب...", "Search delegate...")}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">
                {t("تصنيف المصروف", "Expense Category")} *
              </label>
              <SmartCombobox
                required
                allowCustom
                value={category}
                onChange={setCategory}
                options={STANDARD_EXPENSE_CATEGORIES}
                placeholder={t("اختر أو اكتب التصنيف...", "Select category...")}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">
                {t("قيمة المصروف (ر.س)", "Amount (SAR)")} *
              </label>
              <input
                type="text"
                inputMode="decimal"
                lang="en"
                required
                dir="ltr"
                placeholder="0.00"
                value={toLatinDigits(amountSar)}
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => setAmountSar(sanitizeLatinNumberInput(e.target.value, true))}
                className="w-full rounded-lg border border-[#CBD5E1] px-3 py-1.5 text-sm tabular-nums focus:border-[#0F766E] focus:outline-none"
              />
            </div>
          </div>

          {/* Live Financial Position Strip directly beneath Amount (SAR) */}
          {(requestFinancialSnapshot || selectedDelegate || selectedCandidate) && (
            <div className="rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] p-2.5 space-y-1.5 text-[11px]">
              {requestFinancialSnapshot && (
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  <div className="flex flex-col">
                    <span className="text-[#64748B]">{t("قيمة العقد/الفواتير", "Contract")}</span>
                    <span className="font-bold text-[#0F2933] tabular-nums" dir="ltr">
                      {formatSarAmount(requestFinancialSnapshot.contractValue)} SAR
                    </span>
                  </div>
                  <div className="flex flex-col">
                    <span className="text-[#64748B]">{t("المحصّل", "Collected")}</span>
                    <span className="font-bold text-[#047857] tabular-nums" dir="ltr">
                      {formatSarAmount(requestFinancialSnapshot.collectedTotal)} SAR
                    </span>
                  </div>
                  <div className="flex flex-col">
                    <span className="text-[#64748B]">{t("المتبقي", "Remaining")}</span>
                    <span className="font-bold text-[#B45309] tabular-nums" dir="ltr">
                      {formatSarAmount(requestFinancialSnapshot.remainingClient)} SAR
                    </span>
                  </div>
                  <div className="flex flex-col">
                    <span className="text-[#64748B]">{t("مصروفات سابقة", "Prior Exp.")}</span>
                    <span className="font-bold text-[#0F2933] tabular-nums" dir="ltr">
                      {formatSarAmount(requestFinancialSnapshot.priorExpenses)} SAR
                    </span>
                  </div>
                  <div
                    className={`flex flex-col rounded-lg px-2 py-0.5 border ${
                      requestFinancialSnapshot.netAfterExpense < 0
                        ? "border-rose-300 bg-rose-50"
                        : requestFinancialSnapshot.netAfterExpense < 1000
                          ? "border-amber-300 bg-amber-50"
                          : "border-emerald-300 bg-emerald-50"
                    }`}
                  >
                    <span className="font-bold text-[#334155]">
                      {t("الرصيد بعد المصروف", "Net After")}
                    </span>
                    <span
                      className={`font-black tabular-nums ${
                        requestFinancialSnapshot.netAfterExpense < 0
                          ? "text-rose-700"
                          : requestFinancialSnapshot.netAfterExpense < 1000
                            ? "text-[#B45309]"
                            : "text-[#047857]"
                      }`}
                      dir="ltr"
                    >
                      {formatSarAmount(requestFinancialSnapshot.netAfterExpense)} SAR
                    </span>
                  </div>
                </div>
              )}

              {selectedDelegate && (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-200/70">
                  <span className="text-slate-600">
                    {t("مدفوعات/سلف سابقة للمندوب", "Prior Delegate Payouts")}:{" "}
                    <strong className="text-[#0F2933] tabular-nums" dir="ltr">
                      {formatSarAmount(delegatePriorExpenses)} SAR
                    </strong>
                  </span>
                  <span className="text-[#0F766E] font-bold tabular-nums" dir="ltr">
                    {t("بعد الصرف:", "After Expense:")}{" "}
                    {formatSarAmount(delegatePriorExpenses + typedExpenseAmt)} SAR
                  </span>
                </div>
              )}

              {selectedCandidate && (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-200/70">
                  <span className="text-slate-600">
                    {t("الذمة الحالية للمرشح:", "Candidate Debt:")}{" "}
                    <strong className="text-[#0F2933] tabular-nums" dir="ltr">
                      {formatSarAmount(selectedCandidate.currentDebtSar)} SAR
                    </strong>
                  </span>
                  <span className="text-[#0F766E] font-bold tabular-nums" dir="ltr">
                    {t("الذمة بعد الصرف:", "Debt After:")}{" "}
                    {formatSarAmount(selectedCandidate.currentDebtSar + typedExpenseAmt)} SAR
                  </span>
                </div>
              )}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-[#334155] mb-1">
              {t("البيان التفصيلي للمصروف", "Expense Description")} *
            </label>
            <input
              type="text"
              required
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded-lg border border-[#CBD5E1] px-3 py-1.5 text-sm focus:border-[#0F766E] focus:outline-none"
            />
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold text-[#334155]">
                {t("جهة تحمّل المصروف:", "Expense Bearing Party:")}
              </p>
              {bearerAutoTag && (
                <span className="rounded-full bg-teal-50 border border-teal-200 px-2 py-0.5 text-[10px] font-bold text-[#0F766E]">
                  {t("تحديد تلقائي", "Auto-selected")}
                </span>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {(
                [
                  { id: "OFFICE", label: t("مصروف على المكتب", "Office Expense") },
                  { id: "CLIENT", label: t("تُحمّل على ذمة العميل", "Charge to Client") },
                  { id: "CANDIDATE", label: t("تُحمّل على ذمة المرشح", "Charge to Candidate") },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setBearer(opt.id);
                    setBearerAutoTag(false);
                    setManualBearerOverride(true);
                  }}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-bold border transition-colors text-center ${bearer === opt.id
                    ? "bg-[#0F766E] text-white border-[#0F766E]"
                    : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                    }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {bearer === "CANDIDATE" && (
              <div className="pt-1">
                <SmartCombobox
                  required
                  value={candidateId}
                  onChange={handleCandidateSelect}
                  options={candidates.map((c) => ({
                    value: c.id,
                    label: `${c.code} — ${c.fullName}`,
                    subtitle: `${t("الذمة:", "Debt:")} ${formatSarAmount(c.currentDebtSar)} SAR`,
                  }))}
                  placeholder={t("ابحث باسم المرشح أو الكود...", "Search candidate...")}
                />
              </div>
            )}
          </div>
        </div>

        {/* Left Column: Payment Method, Proof Upload & Actions */}
        <div className="lg:col-span-5 flex flex-col justify-between gap-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 h-full">
          <div className="space-y-3">
            <FinanceMethodFields
              method={method}
              onMethodChange={setMethod}
              referenceNo={referenceNo}
              onReferenceNoChange={setReferenceNo}
              methodNote={methodNote}
              onMethodNoteChange={setMethodNote}
              responsibleEmployeeName={responsibleEmployeeName}
              onResponsibleEmployeeNameChange={setResponsibleEmployeeName}
              treasuryAccountId={treasuryAccountId}
              onTreasuryAccountIdChange={setTreasuryAccountId}
              treasuryAccounts={treasuryAccounts}
              staffOptions={staffOptions}
              currentUserName={currentUserName}
              methodLabel={t("طريقة الصرف", "Disbursement Method")}
              treasuryLabel={t("الخزينة / الحساب البنكي للصرف", "Disbursing Treasury / Bank Account")}
            />

            {attachmentsEnabled && (
              <div className="rounded-xl border border-dashed border-[#CBD5E1] bg-white p-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#17243A]">
                    <Paperclip className="h-4 w-4 text-[#0F766E] shrink-0" />
                    <span className="truncate">{t("فاتورة المورد / إيصال الصرف", "Supplier Bill / Proof")}</span>
                  </div>
                  <label className="cursor-pointer rounded-lg border border-[#0F766E] bg-white px-2.5 py-1 text-xs font-semibold text-[#0F766E] hover:bg-[#F0FDFA] whitespace-nowrap shrink-0">
                    {t("اختر ملف", "Choose File")}
                    <input
                      type="file"
                      accept=".pdf,.png,.jpg,.jpeg,.webp"
                      onChange={handleFileSelect}
                      className="hidden"
                    />
                  </label>
                </div>
                {proofFile && (
                  <div className="mt-2 flex items-center justify-between rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] px-2.5 py-1.5 text-xs">
                    <span className="inline-flex items-center gap-1.5 text-[#047857] font-medium truncate">
                      <FileCheck2 className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{proofFile.name}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setProofFile(null)}
                      className="text-[#DC2626] hover:underline text-[11px] font-semibold"
                    >
                      {t("إزالة", "Remove")}
                    </button>
                  </div>
                )}
                {fileError && <p className="mt-1 text-[11px] text-[#DC2626]">{fileError}</p>}
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-[#E2E8F0]">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-[#CBD5E1] bg-white px-4 py-2 text-xs font-semibold text-[#334155] hover:bg-slate-50"
            >
              {t("إلغاء", "Cancel")}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="flex-1 rounded-xl bg-[#0F766E] hover:bg-[#115E59] px-4 py-2 text-xs font-bold text-white shadow-sm transition disabled:opacity-50"
            >
              {submitting ? t("جاري الترحيل...", "Posting...") : t("اعتماد المصروف وإصدار سند الصرف", "Post Expense & Disbursement")}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// 5. Compensating Reversal / Refund Modal (Owner & General Manager ONLY)
// ---------------------------------------------------------------------------
export function ReversalModal(props: {
  payment: PaymentRecord | null;
  onClose: () => void;
  onSubmit: (paymentId: string, reason: string) => Promise<void>;
}) {
  const { payment, onClose, onSubmit } = props;
  const { t } = useI18n();
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (payment) setReason("");
  }, [payment]);

  if (!payment) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!payment || reason.trim().length < 4) return;
    setSubmitting(true);
    try {
      await onSubmit(payment.id, reason.trim());
      onClose();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal
      open={Boolean(payment)}
      onClose={onClose}
      title={t("إصدار قيد عكسي / استرداد مالي", "Issue Compensating Reversal / Refund")}
      maxWidth="max-w-lg"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="flex items-start gap-2.5 rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] p-3 text-xs text-[#991B1B]">
          <ShieldAlert className="h-4.5 w-4.5 shrink-0 mt-0.5" />
          <div>
            {t(
              "سياسة النزاهة المحاسبية: لا يتم حذف الدفعة الأصلية أبداً، بل يُنشأ قيد عكسي معوض بقيمة سالبة وسند صرف استرداد مع توثيق السبب في سجل التدقيق وإرسال تنبيه فوري للإدارة.",
              "Accounting Integrity Rule: The original posted payment is never deleted. A compensating reversal entry and refund disbursement voucher will be posted and audited."
            )}
          </div>
        </div>

        <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-xs grid grid-cols-2 gap-2">
          <div>
            <span className="text-[#64748B]">{t("رقم الدفعة الأصلية:", "Original Payment:")} </span>
            <strong className="font-mono text-[#17243A]" dir="ltr">{payment.code}</strong>
          </div>
          <div>
            <span className="text-[#64748B]">{t("القيمة المعكوسة:", "Reversal Amount:")} </span>
            <strong className="font-mono text-[#B91C1C] tabular-nums" dir="ltr">
              -{formatSarAmount(payment.amountSar)} SAR
            </strong>
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-[#334155] mb-1">
            {t("سبب العكس أو الاسترداد (إلزامي — 4 أحرف على الأقل)", "Reversal / Refund Reason *")}
          </label>
          <textarea
            required
            minLength={4}
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={t("مثال: إلغاء الطلب بناءً على رغبة العميل واسترداد الدفعة المقدمة", "e.g. Client requested cancellation & advance refund")}
            className="w-full rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm focus:border-[#DC2626] focus:outline-none"
          />
        </div>

        <div className="flex justify-end gap-2 pt-2 border-t border-[#E2E8F0]">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[#CBD5E1] px-4 py-2 text-xs font-semibold text-[#334155]"
          >
            {t("إلغاء", "Cancel")}
          </button>
          <button
            type="submit"
            disabled={submitting || reason.trim().length < 4}
            className="rounded-lg bg-[#DC2626] px-4 py-2 text-xs font-bold text-white hover:bg-[#B91C1C] disabled:opacity-50"
          >
            {submitting ? t("جاري التنفيذ...", "Processing...") : t("تأكيد القيد العكسي والاسترداد", "Confirm Reversal & Refund")}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// 6. Non-Monetary Metadata Edit Modal (Strictly locks posted monetary amounts!)
// ---------------------------------------------------------------------------
export type MetadataEditTarget =
  | { type: "INVOICE"; record: InvoiceRecord }
  | { type: "QUOTE"; record: QuoteRecord }
  | { type: "PAYMENT"; record: PaymentRecord }
  | { type: "EXPENSE"; record: ExpenseRecord };

export function MetadataEditModal(props: {
  target: MetadataEditTarget | null;
  onClose: () => void;
  onSave: (
    entityType: "INVOICE" | "QUOTE" | "PAYMENT" | "EXPENSE",
    id: string,
    payload: Record<string, string | null>
  ) => Promise<void>;
}) {
  const { target, onClose, onSave } = props;
  const { t } = useI18n();
  const [notes, setNotes] = useState("");
  const [dateVal, setDateVal] = useState("");
  const [clientTaxNumber, setClientTaxNumber] = useState("");
  const [category, setCategory] = useState("");
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!target) return;
    if (target.type === "INVOICE") {
      setNotes(target.record.notes || "");
      setDateVal((target.record.dueDate || "").slice(0, 10));
      setClientTaxNumber(target.record.clientTaxNumber || "");
    } else if (target.type === "QUOTE") {
      setNotes(target.record.notes || "");
      setDateVal((target.record.validUntil || "").slice(0, 10));
      setClientTaxNumber(target.record.clientTaxNumber || "");
    } else if (target.type === "PAYMENT") {
      setNotes(target.record.paymentNotes || "");
    } else if (target.type === "EXPENSE") {
      setCategory(target.record.category);
      setDescription(target.record.description);
    }
  }, [target]);

  if (!target) return null;

  const canEditDueDate =
    target.type === "INVOICE" && target.record.status !== "PAID" && target.record.status !== "VOIDED";

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!target) return;
    setSaving(true);
    try {
      if (target.type === "INVOICE") {
        const body: Record<string, string | null> = {
          notes: notes.trim() || null,
          clientTaxNumber: clientTaxNumber.trim() || null,
        };
        if (canEditDueDate && dateVal) body.dueDate = dateVal;
        await onSave("INVOICE", target.record.id, body);
      } else if (target.type === "QUOTE") {
        const body: Record<string, string | null> = {
          notes: notes.trim() || null,
          clientTaxNumber: clientTaxNumber.trim() || null,
        };
        if (dateVal) body.validUntil = dateVal;
        await onSave("QUOTE", target.record.id, body);
      } else if (target.type === "PAYMENT") {
        await onSave("PAYMENT", target.record.id, { paymentNotes: notes.trim() || null });
      } else if (target.type === "EXPENSE") {
        await onSave("EXPENSE", target.record.id, {
          category: category.trim(),
          description: description.trim(),
        });
      }
      onClose();
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={Boolean(target)}
      onClose={onClose}
      title={`${t("تعديل البيانات الوصفية —", "Edit Non-Ledger Metadata —")} ${target.record.code}`}
      maxWidth="max-w-lg"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="flex items-start gap-2 rounded-lg border border-[#FCD34D] bg-[#FFFBEB] p-2.5 text-xs text-[#92400E]">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>
            {t(
              "المبالغ المالية المرحلة وأرقام السندات مقفلة تماماً لحماية نزاهة القيود. يُسمح هنا بتعديل البيانات الوصفية فقط وتُسجّل جميع التعديلات في سجل التدقيق.",
              "Posted monetary amounts and voucher codes are permanently locked. Only non-ledger descriptive metadata can be updated here."
            )}
          </span>
        </div>

        {(target.type === "INVOICE" || target.type === "QUOTE") && (
          <>
            {(target.type === "QUOTE" || canEditDueDate) && (
              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1">
                  {target.type === "INVOICE"
                    ? t("تاريخ الاستحقاق", "Due Date")
                    : t("تاريخ انتهاء الصلاحية", "Valid Until")}
                </label>
                <LatinDateInput
                  value={dateVal}
                  onChange={setDateVal}
                />
              </div>
            )}
            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">
                {t("الرقم الضريبي للعميل", "Client Tax Reg No")}
              </label>
              <input
                type="text"
                dir="ltr"
                value={clientTaxNumber}
                onChange={(e) => setClientTaxNumber(e.target.value)}
                className="w-full rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm tabular-nums focus:border-[#0F766E] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">
                {t("الملاحظات والبيان", "Notes")}
              </label>
              <textarea
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm focus:border-[#0F766E] focus:outline-none"
              />
            </div>
          </>
        )}

        {target.type === "PAYMENT" && (
          <div>
            <label className="block text-xs font-semibold text-[#334155] mb-1">
              {t("ملاحظات الدفعة والسند", "Payment & Receipt Notes")}
            </label>
            <textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm focus:border-[#0F766E] focus:outline-none"
            />
          </div>
        )}

        {target.type === "EXPENSE" && (
          <>
            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">
                {t("تصنيف المصروف", "Expense Category")} *
              </label>
              <input
                type="text"
                required
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm focus:border-[#0F766E] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">
                {t("البيان التفصيلي", "Description")} *
              </label>
              <textarea
                required
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm focus:border-[#0F766E] focus:outline-none"
              />
            </div>
          </>
        )}

        <div className="flex justify-end gap-2 pt-2 border-t border-[#E2E8F0]">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[#CBD5E1] px-4 py-2 text-xs font-semibold text-[#334155]"
          >
            {t("إلغاء", "Cancel")}
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded-xl bg-teal-700 hover:bg-teal-800 active:bg-teal-900 px-4 py-2 text-xs font-bold text-white shadow-sm transition-all duration-150 active:scale-[0.98] disabled:opacity-50"
          >
            {saving ? t("جاري الحفظ...", "Saving...") : t("حفظ التعديل الوصفي", "Save Metadata")}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// 7. Finance Proof Attachments Manager Modal (Upload / Preview / Replace / Delete)
// ---------------------------------------------------------------------------
export interface AttachmentModalTarget {
  targetType: "PAYMENT" | "EXPENSE" | "INVOICE" | "QUOTE";
  targetId: string;
  code: string;
  label: string;
}

export function FinanceAttachmentsModal(props: {
  target: AttachmentModalTarget | null;
  attachments: FinanceAttachmentItem[];
  canManage: boolean;
  canUpload: boolean;
  onClose: () => void;
  onUpload: (targetType: AttachmentModalTarget["targetType"], targetId: string, fileName: string, contentBase64: string) => Promise<void>;
  onReplace: (docId: string, fileName: string, contentBase64: string) => Promise<void>;
  onDelete: (docId: string) => Promise<void>;
}) {
  const { target, attachments, canManage, canUpload, onClose, onUpload, onReplace, onDelete } = props;
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [previewDoc, setPreviewDoc] = useState<FinanceAttachmentItem | null>(null);
  const [errorMsg, setErrorMsg] = useState("");
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const [replaceDocId, setReplaceDocId] = useState<string | null>(null);

  useEffect(() => {
    if (target) {
      setPreviewDoc(null);
      setErrorMsg("");
    }
  }, [target]);

  if (!target) return null;

  async function handleNewFile(e: React.ChangeEvent<HTMLInputElement>) {
    setErrorMsg("");
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !target) return;
    if (file.size > 8 * 1024 * 1024) {
      setErrorMsg(t("حجم الملف يتجاوز 8 ميجابايت", "File exceeds 8 MB limit"));
      return;
    }
    setBusy(true);
    try {
      const b64 = await readFileAsBase64(file);
      await onUpload(target.targetType, target.targetId, file.name, b64);
    } finally {
      setBusy(false);
    }
  }

  async function handleReplaceFile(e: React.ChangeEvent<HTMLInputElement>) {
    setErrorMsg("");
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !replaceDocId) return;
    if (file.size > 8 * 1024 * 1024) {
      setErrorMsg(t("حجم الملف يتجاوز 8 ميجابايت", "File exceeds 8 MB limit"));
      return;
    }
    setBusy(true);
    try {
      const b64 = await readFileAsBase64(file);
      await onReplace(replaceDocId, file.name, b64);
      setReplaceDocId(null);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={Boolean(target)}
      onClose={onClose}
      title={`${t("مرفقات الإثبات المالي —", "Financial Proof Attachments —")} ${target.code}`}
      subtitle={target.label}
      maxWidth="max-w-2xl"
    >
      <div className="space-y-4">
        <input
          ref={replaceInputRef}
          type="file"
          accept=".pdf,.png,.jpg,.jpeg,.webp"
          onChange={handleReplaceFile}
          className="hidden"
        />

        {(canUpload || canManage) && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-3">
            <div className="text-xs text-[#475569]">
              {t("ارفع إيصال التحويل البنكي أو فاتورة المورد (PDF, PNG, JPG, WEBP — حتى 8MB)", "Upload bank transfer receipt or supplier bill (PDF/Image, max 8MB)")}
            </div>
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#0F766E] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#12666B] whitespace-nowrap shrink-0">
              <Upload className="h-3.5 w-3.5" />
              {busy ? t("جاري الرفع...", "Uploading...") : t("رفع مرفق جديد", "Upload Proof")}
              <input
                type="file"
                disabled={busy}
                accept=".pdf,.png,.jpg,.jpeg,.webp"
                onChange={handleNewFile}
                className="hidden"
              />
            </label>
          </div>
        )}

        {errorMsg && <div className="rounded-lg bg-[#FEF2F2] px-3 py-2 text-xs text-[#DC2626]">{errorMsg}</div>}

        {attachments.length === 0 ? (
          <div className="rounded-xl border border-[#E2E8F0] py-8 text-center text-xs text-[#64748B]">
            {t("لا توجد مرفقات إثبات مسجلة لهذا السجل المالي بعد.", "No proof attachments uploaded for this financial record yet.")}
          </div>
        ) : (
          <div className="divide-y divide-[#EEF2F6] rounded-xl border border-[#E2E8F0]">
            {attachments.map((doc) => {
              const inlineUrl = `/api/documents/${doc.id}/download?inline=1`;
              const downloadUrl = `/api/documents/${doc.id}/download`;
              return (
                <div key={doc.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-xs">
                  <div className="min-w-0">
                    <div className="font-semibold text-[#17243A] truncate">{doc.fileName}</div>
                    <div className="text-[11px] text-[#64748B] flex flex-wrap gap-2 mt-0.5">
                      <span dir="ltr" className="tabular-nums">{formatFileSize(doc.sizeBytes)}</span>
                      <span>·</span>
                      <span>{doc.uploadedByName}</span>
                      <span>·</span>
                      <span dir="ltr" className="tabular-nums">{doc.createdAt.slice(0, 10)}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setPreviewDoc(previewDoc?.id === doc.id ? null : doc)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#D8E1EB] px-2.5 py-1 text-xs font-semibold text-[#17243A] hover:bg-[#F8FAFC] whitespace-nowrap shrink-0"
                    >
                      <Eye className="h-3.5 w-3.5 text-[#0F766E]" />
                      {t("معاينة", "Preview")}
                    </button>
                    <a
                      href={downloadUrl}
                      download={doc.fileName}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#D8E1EB] px-2.5 py-1 text-xs font-semibold text-[#17243A] hover:bg-[#F8FAFC] whitespace-nowrap shrink-0"
                    >
                      <Download className="h-3.5 w-3.5 text-[#475569]" />
                      {t("تحميل", "Download")}
                    </a>
                    {canManage && (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            setReplaceDocId(doc.id);
                            replaceInputRef.current?.click();
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#D8E1EB] px-2.5 py-1 text-xs font-semibold text-[#17243A] hover:bg-[#F8FAFC] whitespace-nowrap shrink-0"
                        >
                          <RefreshCw className="h-3.5 w-3.5 text-[#D69A36]" />
                          {t("استبدال", "Replace")}
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={async () => {
                            setBusy(true);
                            try {
                              await onDelete(doc.id);
                              if (previewDoc?.id === doc.id) setPreviewDoc(null);
                            } finally {
                              setBusy(false);
                            }
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#FECACA] px-2 py-1 text-xs font-semibold text-[#DC2626] hover:bg-[#FEF2F2] whitespace-nowrap shrink-0"
                          title={t("حذف المرفق", "Delete Attachment")}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {previewDoc && (
          <div className="rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] p-3 space-y-2">
            <div className="flex items-center justify-between text-xs font-bold text-[#17243A]">
              <span>{previewDoc.fileName}</span>
              <button
                type="button"
                onClick={() => setPreviewDoc(null)}
                className="text-[#64748B] hover:text-[#17243A]"
              >
                {t("إغلاق المعاينة", "Close Preview")}
              </button>
            </div>
            {previewDoc.mimeType.startsWith("image/") ? (
              <img
                src={`/api/documents/${previewDoc.id}/download?inline=1`}
                alt={previewDoc.fileName}
                className="max-h-80 mx-auto rounded-lg border border-[#E2E8F0] object-contain bg-white"
              />
            ) : (
              <iframe
                src={`/api/documents/${previewDoc.id}/download?inline=1`}
                title={previewDoc.fileName}
                className="h-80 w-full rounded-lg border border-[#E2E8F0] bg-white"
              />
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
