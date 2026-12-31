import { AuthorizationError } from "../../security.ts";
import type { DatabaseState } from "../../store.ts";

export const PROTECTED_RECORD_CODES = ["CUS-2026-005", "REQ-2026-090"] as const;

const PROTECTED_CODE_SET = new Set<string>(PROTECTED_RECORD_CODES.map((c) => c.toUpperCase()));

export interface ProtectedRecordCheckTarget {
  id?: string | null;
  code?: string | null;
  customerId?: string | null;
  requestId?: string | null;
  tableName?: string | null;
  row?: Record<string, unknown> | null;
}

export interface ProtectedRecordCheckResult {
  isProtected: boolean;
  matchedCode: string | null;
  reasonAr: string;
  reasonEn: string;
}

export function resolveProtectedLinks(store: DatabaseState): {
  protectedCustomerIds: Set<string>;
  protectedRequestIds: Set<string>;
} {
  const protectedCustomerIds = new Set<string>();
  const protectedRequestIds = new Set<string>();

  for (const c of store.customers || []) {
    if (c.code && c.code.trim().toUpperCase() === "CUS-2026-005") {
      protectedCustomerIds.add(c.id);
    }
  }

  for (const r of store.requests || []) {
    const codeUpper = (r.code || "").trim().toUpperCase();
    if (codeUpper === "REQ-2026-090" || (r.customerId && protectedCustomerIds.has(r.customerId))) {
      protectedRequestIds.add(r.id);
    }
  }

  return { protectedCustomerIds, protectedRequestIds };
}

export function checkProtectedRecord(
  store: DatabaseState,
  target: ProtectedRecordCheckTarget,
  actionLabelAr = "تعديل أو حذف"
): ProtectedRecordCheckResult {
  const { protectedCustomerIds, protectedRequestIds } = resolveProtectedLinks(store);

  const row = target.row || null;
  const codeCandidates = [
    target.code,
    row?.code as string | undefined,
    row?.customerCode as string | undefined,
    row?.requestCode as string | undefined,
  ]
    .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
    .map((v) => v.trim().toUpperCase());

  for (const c of codeCandidates) {
    if (PROTECTED_CODE_SET.has(c)) {
      return {
        isProtected: true,
        matchedCode: c,
        reasonAr: `السجل المحمي (${c}) محظور أمنياً من ${actionLabelAr} بموجب سياسة حماية السجلات المرجعية للنظام.`,
        reasonEn: `Protected record (${c}) cannot be modified, archived, or deleted.`,
      };
    }
  }

  const idVal = String(target.id || row?.id || "").trim();
  const custIdVal = String(target.customerId || row?.customerId || "").trim();
  const reqIdVal = String(target.requestId || row?.requestId || "").trim();

  if (idVal && protectedCustomerIds.has(idVal)) {
    return {
      isProtected: true,
      matchedCode: "CUS-2026-005",
      reasonAr: `السجل المحمي (CUS-2026-005) محظور أمنياً من ${actionLabelAr} بموجب سياسة حماية السجلات المرجعية.`,
      reasonEn: "Protected customer record (CUS-2026-005) cannot be modified or deleted.",
    };
  }

  if (idVal && protectedRequestIds.has(idVal)) {
    const reqObj = (store.requests || []).find((r) => r.id === idVal);
    const matchedCode = reqObj?.code || "REQ-2026-090";
    return {
      isProtected: true,
      matchedCode,
      reasonAr: `الطلب المحمي (${matchedCode}) مرتبط بالسجلات المرجعية المحمية ومحظور أمنياً من ${actionLabelAr}.`,
      reasonEn: `Protected request record (${matchedCode}) cannot be modified or deleted.`,
    };
  }

  if (custIdVal && protectedCustomerIds.has(custIdVal)) {
    return {
      isProtected: true,
      matchedCode: "CUS-2026-005",
      reasonAr: `هذا السجل مرتبط بالعميل المحمي (CUS-2026-005) ولا يمكن ${actionLabelAr}ه أو المساس بارتباطاته.`,
      reasonEn: "This record is linked to protected customer CUS-2026-005 and cannot be altered.",
    };
  }

  if (reqIdVal && protectedRequestIds.has(reqIdVal)) {
    return {
      isProtected: true,
      matchedCode: "REQ-2026-090",
      reasonAr: `هذا السجل مرتبط بالطلب المحمي (REQ-2026-090 / CUS-2026-005) ولا يمكن ${actionLabelAr}ه أو المساس بارتباطاته.`,
      reasonEn: "This record is linked to protected request REQ-2026-090 / CUS-2026-005 and cannot be altered.",
    };
  }

  // Also protect candidate/recycle-bin/document references pointing directly to CUS-2026-005 or REQ-2026-090
  const serializedHint = row ? JSON.stringify(row).toUpperCase() : "";
  if (serializedHint && (serializedHint.includes("CUS-2026-005") || serializedHint.includes("REQ-2026-090"))) {
    const matchedCode = serializedHint.includes("CUS-2026-005") ? "CUS-2026-005" : "REQ-2026-090";
    return {
      isProtected: true,
      matchedCode,
      reasonAr: `هذا السجل يحتوي على ارتباط مباشر بالسجل المحمي (${matchedCode}) ومحظور من ${actionLabelAr}.`,
      reasonEn: `This row references protected record (${matchedCode}) and cannot be altered.`,
    };
  }

  return {
    isProtected: false,
    matchedCode: null,
    reasonAr: "",
    reasonEn: "",
  };
}

export function assertNotProtectedRecord(
  store: DatabaseState,
  target: ProtectedRecordCheckTarget,
  actionLabelAr = "التعديل أو الحذف"
): void {
  const res = checkProtectedRecord(store, target, actionLabelAr);
  if (res.isProtected) {
    throw new AuthorizationError(res.reasonAr);
  }
}

export function assertBulkDeleteSafety(
  args: Record<string, unknown>,
  countHint = 1
): void {
  const isBulkFlag =
    Boolean(args.bulk) ||
    Boolean(args.deleteAll) ||
    Boolean(args.purge) ||
    Boolean(args.wipe) ||
    (Array.isArray(args.ids) && args.ids.length > 1) ||
    countHint > 1;

  if (!isBulkFlag) return;

  const confirmed = args.confirmBulkDelete === true;
  const phrase = typeof args.confirmationPhrase === "string" ? args.confirmationPhrase.trim() : "";
  if (!confirmed || phrase.length < 4) {
    throw new AuthorizationError(
      "الحذف الجماعي أو المسح الشامل يتطلب تأكيداً بشرياً صريحاً (confirmBulkDelete: true + عبارة تأكيد واضحة)، مع استثناء السجلات المحمية CUS-2026-005 وREQ-2026-090."
    );
  }
}
