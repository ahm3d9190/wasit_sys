import crypto from "crypto";
import type {
  CandidateRecord,
  IdempotencyRecord,
  MatchSuggestion,
  QuantityMetrics,
  RecruitmentRequest,
  RequestLineItem,
  RequestStatus,
} from "../src/shared/types.ts";
import { isProfessionMatch } from "../src/shared/referenceCatalog.ts";
import { ConcurrencyConflictError, ValidationError } from "./security.ts";

// ---------------------------------------------------------------------------
// 1. Canonical Lock Ordering Engine (Prevents Deadlocks & Double Booking)
// Order: Customer -> RecruitmentRequest -> RequestLineItem -> RequestQuantityTracker
//        -> Candidate -> CandidateReservation -> CandidateOffer -> ExternalProcedure
// ---------------------------------------------------------------------------
const LOCK_PRIORITY: Record<string, number> = {
  Customer: 1,
  RecruitmentRequest: 2,
  RequestLineItem: 3,
  RequestQuantityTracker: 4,
  Candidate: 5,
  CandidateReservation: 6,
  CandidateOffer: 7,
  ExternalProcedure: 8,
  Finance: 9,
  GeneralManagerSeat: 10,
};

const activeLocks = new Map<string, Promise<void>>();

export async function withOrderedLocks<T>(
  resources: Array<{ entity: keyof typeof LOCK_PRIORITY; id: string }>,
  work: () => Promise<T>
): Promise<T> {
  // Deduplicate and sort strictly by canonical lock order
  const uniqueMap = new Map<string, { entity: string; id: string; order: number }>();
  for (const res of resources) {
    const key = `${res.entity}:${res.id}`;
    if (!uniqueMap.has(key)) {
      uniqueMap.set(key, {
        entity: res.entity,
        id: res.id,
        order: LOCK_PRIORITY[res.entity] ?? 99,
      });
    }
  }
  const sortedKeys = Array.from(uniqueMap.entries())
    .sort((a, b) => a[1].order - b[1].order || a[0].localeCompare(b[0]))
    .map(([k]) => k);

  const releases: Array<() => void> = [];
  for (const key of sortedKeys) {
    while (activeLocks.has(key)) {
      await activeLocks.get(key);
    }
    let release!: () => void;
    const lockPromise = new Promise<void>((resolve) => {
      release = resolve;
    });
    activeLocks.set(key, lockPromise);
    releases.push(() => {
      activeLocks.delete(key);
      release();
    });
  }

  try {
    return await work();
  } finally {
    for (let i = releases.length - 1; i >= 0; i--) {
      releases[i]();
    }
  }
}

// ---------------------------------------------------------------------------
// 2. Unified Quantity Engine — Single Source of Truth
// Invariants:
//   ERQ = ORQ - CQ
//   AAQ = ActiveReservations + CompletedHiredReservations
//   IPQ = AAQ - DHQ
//   RUQ = ERQ - AAQ
//   0 <= DHQ <= AAQ <= ERQ <= ORQ
// ---------------------------------------------------------------------------
export function buildInitialQuantities(orq: number): QuantityMetrics {
  if (!Number.isInteger(orq) || orq < 1) {
    throw new ValidationError("الكمية الأصلية (ORQ) يجب أن تكون عدداً صحيحاً موجباً");
  }
  return {
    orq,
    cq: 0,
    erq: orq,
    aaq: 0,
    dhq: 0,
    ipq: 0,
    ruq: orq,
  };
}

export function assertQuantityInvariants(q: QuantityMetrics): void {
  const erq = q.orq - q.cq;
  const ipq = q.aaq - q.dhq;
  const ruq = erq - q.aaq;
  if (q.erq !== erq || q.ipq !== ipq || q.ruq !== ruq) {
    throw new ValidationError("انتهاك معادلات محرك الكميات (Quantity Engine Consistency Error)");
  }
  if (!(0 <= q.dhq && q.dhq <= q.aaq && q.aaq <= q.erq && q.erq <= q.orq)) {
    throw new ValidationError(
      `انتهاك قيد الاتساق: 0 <= DHQ(${q.dhq}) <= AAQ(${q.aaq}) <= ERQ(${q.erq}) <= ORQ(${q.orq})`
    );
  }
}

export function applyReservationToLineItem(
  item: RequestLineItem,
  actorUserId: string,
  reason: string
): void {
  if (item.quantities.ruq <= 0) {
    throw new ConcurrencyConflictError("لا توجد كمية متاحة متبقية (RUQ = 0) لهذا البند");
  }
  const next: QuantityMetrics = {
    ...item.quantities,
    aaq: item.quantities.aaq + 1,
    ipq: item.quantities.ipq + 1,
    ruq: item.quantities.ruq - 1,
  };
  assertQuantityInvariants(next);
  item.quantities = next;
  item.quantityHistory.unshift({
    id: crypto.randomUUID(),
    delta: 1,
    type: "RESERVATION",
    reason,
    actorUserId,
    createdAt: new Date().toISOString(),
  });
}

export function applyCancellationReleaseToLineItem(
  item: RequestLineItem,
  actorUserId: string,
  reason: string
): void {
  if (item.quantities.ipq <= 0 || item.quantities.aaq <= item.quantities.dhq) {
    throw new ValidationError("لا يوجد حجز نشط قابل لتحرير الكمية في هذا البند");
  }
  const next: QuantityMetrics = {
    ...item.quantities,
    aaq: item.quantities.aaq - 1,
    ipq: item.quantities.ipq - 1,
    ruq: item.quantities.ruq + 1,
  };
  assertQuantityInvariants(next);
  item.quantities = next;
  item.quantityHistory.unshift({
    id: crypto.randomUUID(),
    delta: -1,
    type: "CANCELLATION_RELEASE",
    reason,
    actorUserId,
    createdAt: new Date().toISOString(),
  });
}

/**
 * Handover to HIRED:
 * CRITICAL RULE: AAQ NEVER DECREASES on handover! Candidate moves from IPQ to DHQ.
 */
export function applyHandoverHiredToLineItem(
  item: RequestLineItem,
  actorUserId: string,
  reason: string
): void {
  if (item.quantities.ipq <= 0) {
    throw new ValidationError("لا توجد حالة قيد الإجراء (IPQ) لتحويلها إلى مسلمة وموظفة (DHQ)");
  }
  const next: QuantityMetrics = {
    ...item.quantities,
    dhq: item.quantities.dhq + 1,
    ipq: item.quantities.ipq - 1,
  };
  assertQuantityInvariants(next);
  item.quantities = next;
  item.quantityHistory.unshift({
    id: crypto.randomUUID(),
    delta: 1,
    type: "HANDOVER_HIRED",
    reason,
    actorUserId,
    createdAt: new Date().toISOString(),
  });
}

export function adjustLineItemQuantity(params: {
  item: RequestLineItem;
  mode: "REDUCTION" | "ADDITION";
  amount: number;
  reason: string;
  actorUserId: string;
}): void {
  const { item, mode, amount, reason, actorUserId } = params;
  if (!Number.isInteger(amount) || amount < 1) {
    throw new ValidationError("مقدار تعديل الكمية يجب أن يكون عدداً صحيحاً موجباً");
  }
  if (!reason || reason.trim().length < 4) {
    throw new ValidationError("يجب توثيق سبب تعديل الكمية بشكل واضح");
  }

  if (mode === "REDUCTION") {
    const newCq = item.quantities.cq + amount;
    const newErq = item.quantities.orq - newCq;
    if (newErq < item.quantities.aaq) {
      throw new ValidationError(
        `لا يمكن خفض الكمية الفعالة (${newErq}) لتصبح أقل من الكمية المقبولة/المحجوزة (${item.quantities.aaq})`
      );
    }
    const next: QuantityMetrics = {
      ...item.quantities,
      cq: newCq,
      erq: newErq,
      ruq: newErq - item.quantities.aaq,
    };
    assertQuantityInvariants(next);
    item.quantities = next;
    item.quantityHistory.unshift({
      id: crypto.randomUUID(),
      delta: -amount,
      type: "REDUCTION",
      reason: reason.trim(),
      actorUserId,
      createdAt: new Date().toISOString(),
    });
  } else {
    // Documented quantity addition (increases ORQ & ERQ & RUQ transparently with audit entry)
    const newOrq = item.quantities.orq + amount;
    const newErq = newOrq - item.quantities.cq;
    const next: QuantityMetrics = {
      ...item.quantities,
      orq: newOrq,
      erq: newErq,
      ruq: newErq - item.quantities.aaq,
    };
    assertQuantityInvariants(next);
    item.quantities = next;
    item.quantityHistory.unshift({
      id: crypto.randomUUID(),
      delta: amount,
      type: "ADDITION",
      reason: reason.trim(),
      actorUserId,
      createdAt: new Date().toISOString(),
    });
  }
}

export function deriveRequestStatus(req: RecruitmentRequest): RequestStatus {
  if (req.status === "CANCELLED") return "CANCELLED";
  const totals = req.lineItems.reduce(
    (acc, item) => {
      acc.erq += item.quantities.erq;
      acc.aaq += item.quantities.aaq;
      acc.dhq += item.quantities.dhq;
      acc.ruq += item.quantities.ruq;
      return acc;
    },
    { erq: 0, aaq: 0, dhq: 0, ruq: 0 }
  );

  if (totals.erq === 0) return "CANCELLED";
  // Request is ONLY completed when all effective slots are delivered (DHQ === ERQ)
  if (totals.dhq === totals.erq) return "COMPLETED";
  if (totals.dhq > 0 || (totals.aaq > 0 && totals.ruq > 0)) return "PARTIALLY_FULFILLED";
  if (totals.aaq > 0) return "IN_PROGRESS";
  return "OPEN";
}

// ---------------------------------------------------------------------------
// 3. Derived Candidate Age from DOB
// ---------------------------------------------------------------------------
export function computeAgeFromDob(dobStr: string): number {
  const dob = new Date(dobStr);
  if (Number.isNaN(dob.getTime())) return 0;
  const today = new Date();
  let age = today.getFullYear() - dob.getFullYear();
  const m = today.getMonth() - dob.getMonth();
  if (m < 0 || (m === 0 && today.getDate() < dob.getDate())) {
    age--;
  }
  return Math.max(0, age);
}

// ---------------------------------------------------------------------------
// 4. Transparent Candidate Matching Engine (Explainable Match & Mismatch Reasons)
// ---------------------------------------------------------------------------
export interface OptionalPhysicalPreferences {
  minHeightCm?: number | null;
  maxHeightCm?: number | null;
  minWeightKg?: number | null;
  maxWeightKg?: number | null;
}

export function evaluateCandidateMatch(
  candidate: CandidateRecord,
  lineItem: RequestLineItem,
  overrides?: OptionalPhysicalPreferences
): MatchSuggestion {
  const matchReasonsAr: string[] = [];
  const matchReasonsEn: string[] = [];
  const mismatchReasonsAr: string[] = [];
  const mismatchReasonsEn: string[] = [];

  // 1. Mandatory Profession Hard Gate (never allow mismatched professions into pool)
  if (!isProfessionMatch(lineItem.profession, candidate.profession)) {
    return {
      candidate,
      matchScore: 0,
      isEligible: false,
      matchReasonsAr: [],
      matchReasonsEn: [],
      mismatchReasonsAr: [
        `اختلاف المهنة: المرشح (${candidate.profession}) والمطلوب (${lineItem.profession}) — المهنة شرط أساسي`,
      ],
      mismatchReasonsEn: [
        `Profession mismatch: candidate is ${candidate.profession}, requested ${lineItem.profession} — profession is mandatory`,
      ],
    };
  }

  let score = 35;
  matchReasonsAr.push(`تطابق المهنة المطلوبة (${candidate.profession})`);
  matchReasonsEn.push(`Profession matches (${candidate.profession})`);

  // 2. Nationality (25 pts)
  if (candidate.nationality.toLowerCase() === lineItem.nationality.toLowerCase()) {
    score += 25;
    matchReasonsAr.push(`تطابق الجنسية (${candidate.nationality})`);
    matchReasonsEn.push(`Nationality matches (${candidate.nationality})`);
  } else {
    mismatchReasonsAr.push(
      `اختلاف الجنسية: ${candidate.nationality} مقابل ${lineItem.nationality} — نفس المهنة المطلوبة`
    );
    mismatchReasonsEn.push(`Nationality differs: ${candidate.nationality} vs ${lineItem.nationality}`);
  }

  // 3. Age Range (15 pts)
  const age = computeAgeFromDob(candidate.dateOfBirth);
  const minOk = lineItem.minAge === null || age >= lineItem.minAge;
  const maxOk = lineItem.maxAge === null || age <= lineItem.maxAge;
  if (minOk && maxOk) {
    score += 15;
    matchReasonsAr.push(`العمر ضمن النطاق المطلوب (${age} سنة)`);
    matchReasonsEn.push(`Age within requested range (${age} yrs)`);
  } else {
    mismatchReasonsAr.push(
      `العمر (${age}) خارج النطاق (${lineItem.minAge ?? "-"} إلى ${lineItem.maxAge ?? "-"})`
    );
    mismatchReasonsEn.push(
      `Age (${age}) outside range (${lineItem.minAge ?? "-"} to ${lineItem.maxAge ?? "-"})`
    );
  }

  // 4. Salary (10 pts)
  if (lineItem.maxSalarySar === null || candidate.expectedSalarySar <= lineItem.maxSalarySar) {
    score += 10;
    matchReasonsAr.push(`الراتب المتوقع (${candidate.expectedSalarySar} ر.س) ضمن الميزانية`);
    matchReasonsEn.push(`Expected salary (${candidate.expectedSalarySar} SAR) within budget`);
  } else {
    mismatchReasonsAr.push(
      `الراتب المتوقع (${candidate.expectedSalarySar} ر.س) أعلى من الحد (${lineItem.maxSalarySar} ر.س)`
    );
    mismatchReasonsEn.push(
      `Expected salary (${candidate.expectedSalarySar} SAR) exceeds cap (${lineItem.maxSalarySar} SAR)`
    );
  }

  // 5. Religion (10 pts if specified)
  if (!lineItem.religion || lineItem.religion === "أي ديانة" || lineItem.religion === "Any") {
    score += 10;
    matchReasonsAr.push("لا يوجد اشتراط محدد للديانة");
    matchReasonsEn.push("No specific religion requirement");
  } else if (candidate.religion.toLowerCase() === lineItem.religion.toLowerCase()) {
    score += 10;
    matchReasonsAr.push(`تطابق الديانة (${candidate.religion})`);
    matchReasonsEn.push(`Religion matches (${candidate.religion})`);
  } else {
    mismatchReasonsAr.push(`اختلاف الديانة: ${candidate.religion} مقابل ${lineItem.religion}`);
    mismatchReasonsEn.push(`Religion differs: ${candidate.religion} vs ${lineItem.religion}`);
  }

  // 6. GCC Experience (5 pts)
  if (!lineItem.requireGccExperience || candidate.gccExperience) {
    score += 5;
    if (candidate.gccExperience) {
      matchReasonsAr.push("يمتلك خبرة خليجية/محلية سابقة");
      matchReasonsEn.push("Has prior GCC/local experience");
    }
  } else {
    mismatchReasonsAr.push("الطلب يشترط خبرة خليجية غير متوفرة لدى المرشح");
    mismatchReasonsEn.push("Request requires GCC experience");
  }

  // 7. Optional Height Preference (Only evaluated if client specified min/max height)
  const minHeightCm = overrides?.minHeightCm !== undefined ? overrides.minHeightCm : (lineItem.minHeightCm ?? null);
  const maxHeightCm = overrides?.maxHeightCm !== undefined ? overrides.maxHeightCm : (lineItem.maxHeightCm ?? null);
  if (minHeightCm !== null || maxHeightCm !== null) {
    if (candidate.heightCm !== null && candidate.heightCm !== undefined) {
      const hMinOk = minHeightCm === null || candidate.heightCm >= minHeightCm;
      const hMaxOk = maxHeightCm === null || candidate.heightCm <= maxHeightCm;
      if (hMinOk && hMaxOk) {
        score = Math.min(100, score + 5);
        matchReasonsAr.push(`الطول (${candidate.heightCm} سم) مطابق لتفضيل العميل`);
        matchReasonsEn.push(`Height (${candidate.heightCm} cm) matches client preference`);
      } else {
        score = Math.max(0, score - 8);
        mismatchReasonsAr.push(
          `الطول (${candidate.heightCm} سم) خارج التفضيل (${minHeightCm ?? "-"} إلى ${maxHeightCm ?? "-"} سم)`
        );
        mismatchReasonsEn.push(
          `Height (${candidate.heightCm} cm) outside preference (${minHeightCm ?? "-"} to ${maxHeightCm ?? "-"} cm)`
        );
      }
    } else {
      score = Math.max(0, score - 3);
      mismatchReasonsAr.push("الطول غير مسجل في السيرة الذاتية للمرشح");
      mismatchReasonsEn.push("Height not recorded on candidate profile");
    }
  }

  // 8. Optional Weight Preference (Only evaluated if client specified min/max weight)
  const minWeightKg = overrides?.minWeightKg !== undefined ? overrides.minWeightKg : (lineItem.minWeightKg ?? null);
  const maxWeightKg = overrides?.maxWeightKg !== undefined ? overrides.maxWeightKg : (lineItem.maxWeightKg ?? null);
  if (minWeightKg !== null || maxWeightKg !== null) {
    if (candidate.weightKg !== null && candidate.weightKg !== undefined) {
      const wMinOk = minWeightKg === null || candidate.weightKg >= minWeightKg;
      const wMaxOk = maxWeightKg === null || candidate.weightKg <= maxWeightKg;
      if (wMinOk && wMaxOk) {
        score = Math.min(100, score + 5);
        matchReasonsAr.push(`الوزن (${candidate.weightKg} كجم) مطابق لتفضيل العميل`);
        matchReasonsEn.push(`Weight (${candidate.weightKg} kg) matches client preference`);
      } else {
        score = Math.max(0, score - 8);
        mismatchReasonsAr.push(
          `الوزن (${candidate.weightKg} كجم) خارج التفضيل (${minWeightKg ?? "-"} إلى ${maxWeightKg ?? "-"} كجم)`
        );
        mismatchReasonsEn.push(
          `Weight (${candidate.weightKg} kg) outside preference (${minWeightKg ?? "-"} to ${maxWeightKg ?? "-"} kg)`
        );
      }
    } else {
      score = Math.max(0, score - 3);
      mismatchReasonsAr.push("الوزن غير مسجل في السيرة الذاتية للمرشح");
      mismatchReasonsEn.push("Weight not recorded on candidate profile");
    }
  }

  return {
    candidate: { ...candidate, age },
    matchScore: Math.max(0, Math.min(100, score)),
    matchReasonsAr,
    matchReasonsEn,
    mismatchReasonsAr,
    mismatchReasonsEn,
    isEligible: candidate.status === "AVAILABLE_FOR_MATCHING" && !candidate.hasOperationalBlock && !candidate.isHidden,
  };
}

// ---------------------------------------------------------------------------
// 5. Idempotency Engine with Lease Expiry & Recovery
// ---------------------------------------------------------------------------
const IDEMPOTENCY_LEASE_MS = 60 * 1000;

export async function runWithIdempotency<T>(params: {
  records: IdempotencyRecord[];
  key: string | undefined;
  endpoint: string;
  userId: string;
  clientTimestamp?: string;
  offlineSynced?: boolean;
  persist: () => void;
  execute: () => Promise<T>;
}): Promise<{ statusCode: number; body: T; replayed: boolean }> {
  const { records, key, endpoint, userId, clientTimestamp, offlineSynced, persist, execute } = params;
  if (!key || !key.trim()) {
    const body = await execute();
    return { statusCode: 200, body, replayed: false };
  }

  const trimmedKey = key.trim().slice(0, 128);
  const now = new Date();
  let existing = records.find(
    (r) => r.key === trimmedKey && r.endpoint === endpoint && r.userId === userId
  );

  if (existing) {
    if (existing.status === "COMPLETED") {
      return {
        statusCode: existing.responseCode ?? 200,
        body: existing.responseBody as T,
        replayed: true,
      };
    }
    // Recover stuck PROCESSING record if lease expired
    const leaseExpired = new Date(existing.leaseExpiresAt) < now;
    if (existing.status === "PROCESSING" && !leaseExpired) {
      throw new ConcurrencyConflictError("العملية قيد التنفيذ حالياً بنفس مفتاح عدم التكرار (Idempotency-Key)");
    }
    // Lease expired or FAILED -> allow clean recovery
    existing.status = "PROCESSING";
    existing.leaseExpiresAt = new Date(now.getTime() + IDEMPOTENCY_LEASE_MS).toISOString();
    existing.clientTimestamp = clientTimestamp || existing.clientTimestamp || null;
    existing.offlineSynced = offlineSynced ?? existing.offlineSynced ?? false;
    existing.updatedAt = now.toISOString();
    persist();
  } else {
    existing = {
      key: trimmedKey,
      endpoint,
      userId,
      status: "PROCESSING",
      leaseExpiresAt: new Date(now.getTime() + IDEMPOTENCY_LEASE_MS).toISOString(),
      responseCode: null,
      responseBody: null,
      clientTimestamp: clientTimestamp || null,
      offlineSynced: Boolean(offlineSynced),
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    };
    records.unshift(existing);
    if (records.length > 500) records.length = 500;
    persist();
  }

  try {
    const result = await execute();
    existing.status = "COMPLETED";
    existing.responseCode = 200;
    existing.responseBody = result;
    existing.updatedAt = new Date().toISOString();
    persist();
    return { statusCode: 200, body: result, replayed: false };
  } catch (err) {
    existing.status = "FAILED";
    existing.updatedAt = new Date().toISOString();
    persist();
    throw err;
  }
}
