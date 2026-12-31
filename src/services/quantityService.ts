import type { QuantityMetrics, RequestLineItem } from "../shared/types.ts";

/**
 * Decoupled Unified Quantity Invariants Service (WASIT Core Formula).
 *   ERQ = ORQ - CQ
 *   AAQ = IPQ + DHQ
 *   RUQ = ERQ - AAQ
 * Enforces non-negative bounds and detects invariant drift cleanly.
 */

export interface QuantitySnapshot {
  orq: number;
  cq: number;
  erq: number;
  ipq: number;
  dhq: number;
  aaq: number;
  ruq: number;
  isBalanced: boolean;
}

export function computeLineItemQuantities(
  input: Pick<QuantityMetrics, "orq" | "cq" | "ipq" | "dhq">
): QuantitySnapshot {
  const orq = Math.max(0, Math.floor(Number(input.orq) || 0));
  const cq = Math.max(0, Math.min(orq, Math.floor(Number(input.cq) || 0)));
  const erq = Math.max(0, orq - cq);
  const ipq = Math.max(0, Math.floor(Number(input.ipq) || 0));
  const dhq = Math.max(0, Math.floor(Number(input.dhq) || 0));
  const aaq = ipq + dhq;
  const ruq = Math.max(0, erq - aaq);

  return {
    orq,
    cq,
    erq,
    ipq,
    dhq,
    aaq,
    ruq,
    isBalanced: aaq <= erq && erq === orq - cq && ruq === erq - aaq,
  };
}

export function aggregateRequestQuantities(items: RequestLineItem[]): QuantitySnapshot {
  const totals = items.reduce(
    (acc, item) => ({
      orq: acc.orq + (item.quantities?.orq || 0),
      cq: acc.cq + (item.quantities?.cq || 0),
      ipq: acc.ipq + (item.quantities?.ipq || 0),
      dhq: acc.dhq + (item.quantities?.dhq || 0),
    }),
    { orq: 0, cq: 0, ipq: 0, dhq: 0 }
  );
  return computeLineItemQuantities(totals);
}

export function canAllocateSlot(lineItem: Pick<RequestLineItem, "quantities">): boolean {
  const q = computeLineItemQuantities(lineItem.quantities);
  return q.ruq > 0;
}
