export type TaxMode = "ADD_VAT" | "INCLUSIVE_VAT" | "NO_BREAKDOWN";
export type TaxModeInput = TaxMode | "ADD_TAX" | "INCLUSIVE";

export interface FinanceLineItem {
  id: string;
  amount: number;
  note: string;
  addVatOverride?: boolean;
}

export interface FinanceLineItemComputed extends FinanceLineItem {
  net: number;
  vat: number;
  total: number;
  isVatAddedOnRow: boolean;
}

export interface FinanceTaxSummary {
  originalEnteredTotal: number;
  netBeforeVat: number;
  vatAmount: number;
  grandTotal: number;
  hasExtractedVat: boolean;
  hideVatBreakdown: boolean;
  taxMode: TaxMode;
  customPerItemVat: boolean;
  vatRate: number;
  items: FinanceLineItemComputed[];
}

export function round2(value: number): number {
  const safe = Number.isFinite(value) ? value : 0;
  return Math.round((safe + Number.EPSILON) * 100) / 100;
}

/**
 * Normalizes any persisted or client-supplied tax mode alias into the canonical
 * TaxMode union while remaining fully backward-compatible with legacy records.
 */
export function normalizeTaxMode(mode?: TaxModeInput | string | null): TaxMode {
  if (mode === "NO_BREAKDOWN") return "NO_BREAKDOWN";
  if (mode === "INCLUSIVE_VAT" || mode === "INCLUSIVE") return "INCLUSIVE_VAT";
  return "ADD_VAT";
}

/**
 * Pure, deterministic Saudi VAT (default 15%) calculation engine shared between
 * frontend, backend, modals, and print/PDF templates with exact 2-decimal reconciliation.
 * Supports:
 * - "ADD_VAT": adds VAT on top of each entered amount
 * - "INCLUSIVE_VAT": extracts VAT from each entered amount (or adds per-row if overridden)
 * - "NO_BREAKDOWN": keeps entered line-item amounts untouched with zero VAT breakdown
 */
export function calculateFinanceTaxSummary(
  items: FinanceLineItem[],
  taxModeInput: TaxModeInput = "ADD_VAT",
  customPerItemVat = false,
  vatRate = 0.15
): FinanceTaxSummary {
  const taxMode = normalizeTaxMode(taxModeInput);
  const effectiveRate =
    taxMode === "NO_BREAKDOWN"
      ? 0
      : vatRate > 1
        ? vatRate / 100
        : Math.max(0, vatRate);
  const isCustomActive = taxMode === "INCLUSIVE_VAT" && Boolean(customPerItemVat);

  let originalEnteredTotal = 0;
  let netBeforeVat = 0;
  let vatAmount = 0;
  let grandTotal = 0;

  const computedItems: FinanceLineItemComputed[] = (items || []).map((item, idx) => {
    const amount = round2(Math.max(0, Number(item?.amount) || 0));
    const addVatOverride = isCustomActive ? Boolean(item?.addVatOverride) : false;

    let net = 0;
    let vat = 0;
    let total = 0;
    let isVatAddedOnRow = false;

    if (taxMode === "NO_BREAKDOWN") {
      // Case 0: Preserve exact entered amounts with no VAT multiplication or division
      net = amount;
      vat = 0;
      total = amount;
      isVatAddedOnRow = false;
    } else if (taxMode === "ADD_VAT") {
      // Case 1: Add VAT on top of entered amount
      net = amount;
      vat = round2(net * effectiveRate);
      total = round2(net + vat);
      isVatAddedOnRow = true;
    } else if (isCustomActive && addVatOverride) {
      // Case 3: Inclusive mode with per-row "+ 15% VAT" override enabled for this row only
      net = amount;
      vat = round2(net * effectiveRate);
      total = round2(net + vat);
      isVatAddedOnRow = true;
    } else {
      // Case 2: Inclusive VAT — extract net & vat cleanly so net + vat === total
      total = amount;
      net = effectiveRate > 0 ? round2(amount / (1 + effectiveRate)) : total;
      vat = round2(total - net);
      isVatAddedOnRow = false;
    }

    originalEnteredTotal = round2(originalEnteredTotal + amount);
    netBeforeVat = round2(netBeforeVat + net);
    vatAmount = round2(vatAmount + vat);
    grandTotal = round2(grandTotal + total);

    return {
      id: item?.id || `item-${idx + 1}`,
      amount,
      note: String(item?.note ?? ""),
      addVatOverride,
      net,
      vat,
      total,
      isVatAddedOnRow,
    };
  });

  // Final reconciliation guard to guarantee netBeforeVat + vatAmount === grandTotal
  grandTotal = round2(netBeforeVat + vatAmount);

  return {
    originalEnteredTotal,
    netBeforeVat,
    vatAmount,
    grandTotal,
    hasExtractedVat: taxMode === "INCLUSIVE_VAT",
    hideVatBreakdown: taxMode === "NO_BREAKDOWN",
    taxMode,
    customPerItemVat: isCustomActive,
    vatRate: effectiveRate,
    items: computedItems,
  };
}

/**
 * Ergonomic shared helper for quotes, invoices, modals, and print/PDF views.
 * Delegates directly to `calculateFinanceTaxSummary` so calculations never diverge.
 */
export function calculateAccountingTotals(
  items: FinanceLineItem[],
  taxMode: TaxModeInput = "ADD_VAT",
  vatRate = 0.15,
  customPerItemVat = false
): FinanceTaxSummary {
  return calculateFinanceTaxSummary(items, taxMode, customPerItemVat, vatRate);
}
