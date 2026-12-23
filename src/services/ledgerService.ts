import type { InvoiceRecord, PaymentRecord } from "../shared/types.ts";

/**
 * Decoupled Operational Accounts & ZATCA SAR Ledger Service.
 * Preserves immutable ledger accounting rules:
 *  - 15% VAT on taxable agency fees
 *  - 0% VAT on pass-through government / visa fees
 *  - Settled invoices and posted receipts are never hard-deleted (use compensating reversals)
 */

export const SAUDI_VAT_RATE = 0.15;

export interface InvoiceTaxBreakdown {
  taxableSubtotal: number;
  exemptSubtotal: number;
  vatAmount: number;
  grandTotal: number;
}

export function roundSar(amount: number): number {
  return Math.round((Number(amount) || 0) * 100) / 100;
}

export function computeInvoiceBreakdown(taxableFeesSar: number, exemptGovFeesSar = 0, vatRate = SAUDI_VAT_RATE): InvoiceTaxBreakdown {
  const taxableSubtotal = roundSar(Math.max(0, taxableFeesSar));
  const exemptSubtotal = roundSar(Math.max(0, exemptGovFeesSar));
  const vatAmount = roundSar(taxableSubtotal * vatRate);
  const grandTotal = roundSar(taxableSubtotal + exemptSubtotal + vatAmount);
  return { taxableSubtotal, exemptSubtotal, vatAmount, grandTotal };
}

export function computeInvoiceBalance(
  invoice: Pick<InvoiceRecord, "id" | "totalAmountSar">,
  payments: PaymentRecord[]
): {
  paidAmountSar: number;
  remainingBalanceSar: number;
  isFullySettled: boolean;
} {
  const paidAmountSar = roundSar(
    payments
      .filter((p) => p.invoiceId === invoice.id)
      .reduce((sum, p) => sum + (Number(p.amountSar) || 0), 0)
  );
  const remainingBalanceSar = roundSar(Math.max(0, (Number(invoice.totalAmountSar) || 0) - paidAmountSar));
  return {
    paidAmountSar,
    remainingBalanceSar,
    isFullySettled: remainingBalanceSar <= 0.01 && (Number(invoice.totalAmountSar) || 0) > 0,
  };
}

export function canSoftDeleteInvoice(invoice: Pick<InvoiceRecord, "status">, paidAmountSar: number): boolean {
  if (paidAmountSar > 0) return false;
  return invoice.status === "DRAFT" || invoice.status === "ISSUED";
}
