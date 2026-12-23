import {
  DEFAULT_FINANCE_FEATURES,
  DEFAULT_FINANCE_SETTINGS,
  DEFAULT_FINANCE_TEMPLATES,
  type FinanceSettings,
} from "../../src/shared/types.ts";
import { getStore } from "../store.ts";

export function getFinanceSettings(store: ReturnType<typeof getStore>): FinanceSettings {
  const saved = store.office?.settings?.financeSettings;
  return {
    features: {
      ...DEFAULT_FINANCE_FEATURES,
      ...(saved?.features || {}),
    },
    defaultVatRate:
      typeof saved?.defaultVatRate === "number" && Number.isFinite(saved.defaultVatRate)
        ? Math.min(50, Math.max(0, saved.defaultVatRate))
        : DEFAULT_FINANCE_SETTINGS.defaultVatRate,
    defaultInvoiceDueDays:
      typeof saved?.defaultInvoiceDueDays === "number" && Number.isFinite(saved.defaultInvoiceDueDays)
        ? Math.min(90, Math.max(1, Math.round(saved.defaultInvoiceDueDays)))
        : DEFAULT_FINANCE_SETTINGS.defaultInvoiceDueDays,
    defaultQuoteValidityDays:
      typeof saved?.defaultQuoteValidityDays === "number" && Number.isFinite(saved.defaultQuoteValidityDays)
        ? Math.min(90, Math.max(1, Math.round(saved.defaultQuoteValidityDays)))
        : DEFAULT_FINANCE_SETTINGS.defaultQuoteValidityDays,
    officeTaxNumber: saved?.officeTaxNumber ?? null,
    officeIban: saved?.officeIban ?? null,
    templates: {
      ...DEFAULT_FINANCE_TEMPLATES,
      ...(saved?.templates || {}),
    },
  };
}

export function roundSar(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function computeVatBreakdown(input: {
  baseAmountSar?: number;
  exemptGovFeesSar?: number;
  vatIncluded?: boolean;
  vatRate?: number;
  fallbackTotalSar?: number;
}): {
  baseAmountSar: number;
  exemptGovFeesSar: number;
  vatRate: number;
  vatAmountSar: number;
  totalAmountSar: number;
  vatIncluded: boolean;
} {
  const rate =
    typeof input.vatRate === "number" && Number.isFinite(input.vatRate)
      ? Math.min(50, Math.max(0, input.vatRate))
      : 15;
  const exempt =
    typeof input.exemptGovFeesSar === "number" && Number.isFinite(input.exemptGovFeesSar) && input.exemptGovFeesSar > 0
      ? roundSar(input.exemptGovFeesSar)
      : 0;
  const vatIncluded = input.vatIncluded !== false;
  if (typeof input.baseAmountSar === "number" && Number.isFinite(input.baseAmountSar) && input.baseAmountSar >= 0) {
    const base = roundSar(input.baseAmountSar);
    const vatAmountSar = vatIncluded ? roundSar(base * (rate / 100)) : 0;
    const totalAmountSar = roundSar(base + vatAmountSar + exempt);
    return { baseAmountSar: base, exemptGovFeesSar: exempt, vatRate: rate, vatAmountSar, totalAmountSar, vatIncluded };
  }
  const total = roundSar(Math.max(0, input.fallbackTotalSar || 0));
  const taxableTotal = Math.max(0, roundSar(total - exempt));
  if (vatIncluded && rate > 0) {
    const base = roundSar(taxableTotal / (1 + rate / 100));
    const vatAmountSar = roundSar(taxableTotal - base);
    return { baseAmountSar: base, exemptGovFeesSar: exempt, vatRate: rate, vatAmountSar, totalAmountSar: total, vatIncluded: true };
  }
  return { baseAmountSar: taxableTotal, exemptGovFeesSar: exempt, vatRate: rate, vatAmountSar: 0, totalAmountSar: total, vatIncluded };
}

export function findDuplicateBankReference(
  store: ReturnType<typeof getStore>,
  referenceNo: string
): { code: string; kind: "PAYMENT" | "EXPENSE" } | null {
  const normRef = referenceNo.trim().toLowerCase();
  if (!normRef) return null;
  const dupPay = store.payments.find(
    (p) => !p.isReversal && p.method === "BANK_TRANSFER" && p.referenceNo.trim().toLowerCase() === normRef
  );
  if (dupPay) return { code: dupPay.code, kind: "PAYMENT" };
  const dupExp = store.expenses.find(
    (e) => !e.isReversal && e.method === "BANK_TRANSFER" && e.referenceNo.trim().toLowerCase() === normRef
  );
  if (dupExp) return { code: dupExp.code, kind: "EXPENSE" };
  return null;
}

export function computeRequestProfitabilityAndDelegateDues(store: ReturnType<typeof getStore>) {
  const profitability = store.requests.map((r) => {
    const cust = store.customers.find((c) => c.id === r.customerId);
    const reqInvoices = store.invoices.filter((i) => i.requestId === r.id && i.status !== "VOIDED");
    const reqPayments = store.payments.filter((p) => p.requestId === r.id);
    const reqExpenses = store.expenses.filter((e) => e.requestId === r.id);
    const reqProcedures = store.procedures.filter((p) => p.requestId === r.id);

    const invoicedSar = roundSar(reqInvoices.reduce((s, i) => s + i.totalAmountSar, 0));
    const collectedSar = roundSar(
      reqPayments.reduce((s, p) => s + (p.isReversal ? -p.amountSar : p.amountSar), 0)
    );
    const outstandingSar = roundSar(Math.max(0, invoicedSar - collectedSar));
    const directExpensesSar = roundSar(
      reqExpenses.reduce((s, e) => s + (e.isReversal ? -e.amountSar : e.amountSar), 0)
    );
    const netOperationalMarginSar = roundSar(collectedSar - directExpensesSar);
    const marginPercent = collectedSar > 0 ? Math.round((netOperationalMarginSar / collectedSar) * 100) : 0;

    const expenseBreakdown = reqExpenses.reduce<Record<string, number>>((acc, e) => {
      const val = e.isReversal ? -e.amountSar : e.amountSar;
      acc[e.category] = roundSar((acc[e.category] || 0) + val);
      return acc;
    }, {});

    return {
      requestId: r.id,
      requestCode: r.code,
      requestStatus: r.status,
      customerId: r.customerId,
      customerName: cust?.companyName || cust?.fullName || "-",
      invoicedSar,
      collectedSar,
      outstandingSar,
      directExpensesSar,
      netOperationalMarginSar,
      marginPercent,
      expenseCount: reqExpenses.length,
      expenseBreakdown,
      proceduresCount: reqProcedures.length,
      arrivedCount: reqProcedures.filter((p) => p.stage === "ARRIVED_PENDING_HANDOVER").length,
      handedOverCount: reqProcedures.filter((p) => p.stage === "HANDED_OVER").length,
    };
  });

  const delegateDues = store.procedures
    .filter((p) => p.stage === "ARRIVED_PENDING_HANDOVER" || p.stage === "HANDED_OVER")
    .map((p) => {
      const reqObj = store.requests.find((r) => r.id === p.requestId);
      const cust = store.customers.find((c) => c.id === p.customerId);
      const cand = store.candidates.find((c) => c.id === p.candidateId);
      const delegate = store.users.find((u) => u.id === p.representativeUserId);

      const linkedCommissions = store.expenses.filter((e) => {
        if (e.isReversal) return false;
        if (e.procedureId && e.procedureId === p.id) return true;
        if (e.delegateUserId && e.delegateUserId === p.representativeUserId && e.requestId === p.requestId) {
          return true;
        }
        const catNorm = `${e.category} ${e.description}`.toLowerCase();
        return (
          e.requestId === p.requestId &&
          (catNorm.includes("مندوب") || catNorm.includes("عمولة") || catNorm.includes("delegate") || catNorm.includes("commission"))
        );
      });
      const paidCommissionSar = roundSar(linkedCommissions.reduce((s, e) => s + e.amountSar, 0));

      return {
        procedureId: p.id,
        procedureCode: p.code,
        requestId: p.requestId,
        requestCode: reqObj?.code || "-",
        candidateName: cand?.fullName || "-",
        candidateNationality: cand?.nationality || "-",
        customerName: cust?.companyName || cust?.fullName || "-",
        delegateUserId: p.representativeUserId,
        delegateName: delegate?.fullName || "-",
        stage: p.stage,
        arrivalDate: p.arrivalDate,
        handoverCompletedAt: p.handover?.completedAt || null,
        paidCommissionSar,
        commissionRecorded: paidCommissionSar > 0,
      };
    });

  return { profitability, delegateDues };
}

