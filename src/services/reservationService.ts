import type { CandidateRecord, CandidateReservation, RequestLineItem } from "../shared/types.ts";
import { canAllocateSlot } from "./quantityService.ts";

/**
 * Decoupled Atomic Reservation Validation Service.
 * Ensures a candidate cannot be double-booked across active reservations
 * and that the target request line item still has vacant RUQ slots.
 */

export interface ReservationEligibilityResult {
  allowed: boolean;
  reasonCode: "OK" | "CANDIDATE_UNAVAILABLE" | "ALREADY_RESERVED" | "NO_REMAINING_SLOTS";
  messageAr: string;
}

export function evaluateReservationEligibility(params: {
  candidate: Pick<CandidateRecord, "id" | "status">;
  lineItem: Pick<RequestLineItem, "quantities">;
  existingReservations: Array<Pick<CandidateReservation, "candidateId" | "status">>;
}): ReservationEligibilityResult {
  const { candidate, lineItem, existingReservations } = params;

  const hasActiveLock = existingReservations.some(
    (r) => r.candidateId === candidate.id && r.status === "ACTIVE"
  );
  if (hasActiveLock) {
    return {
      allowed: false,
      reasonCode: "ALREADY_RESERVED",
      messageAr: "المرشحة محجوزة بالفعل ضمن حجز نشط ولا يمكن حجزها مرتين في نفس الوقت.",
    };
  }

  if (candidate.status !== "AVAILABLE_FOR_MATCHING") {
    return {
      allowed: false,
      reasonCode: "CANDIDATE_UNAVAILABLE",
      messageAr: "حالة المرشحة الحالية لا تسمح بالحجز الذري.",
    };
  }

  if (!canAllocateSlot(lineItem)) {
    return {
      allowed: false,
      reasonCode: "NO_REMAINING_SLOTS",
      messageAr: "لا توجد مقاعد شاغرة متبقية (RUQ = 0) على بند الطلب المحدد.",
    };
  }

  return {
    allowed: true,
    reasonCode: "OK",
    messageAr: "المرشحة مؤهلة للحجز الذري الفوري.",
  };
}
