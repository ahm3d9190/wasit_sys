import type { SectionKey } from "../../i18n.tsx";
import type { NavigationFilter } from "../../lib/navFocus.ts";
import type { SupportLinkedRecord, SupportLinkedRecordType } from "../../shared/types.ts";

export function mapLinkedRecordToNavigation(rec: SupportLinkedRecord): {
  section: SectionKey;
  filter: NavigationFilter;
} {
  switch (rec.entityType) {
    case "REQUEST":
      return {
        section: "requests",
        filter: { highlight: rec.code, requestId: rec.entityId },
      };
    case "INVOICE":
    case "QUOTE":
      return {
        section: "finance",
        filter: { highlight: rec.code },
      };
    case "CANDIDATE":
      return {
        section: "candidates",
        filter: { highlight: rec.code },
      };
    case "CUSTOMER":
      return {
        section: "customers",
        filter: { highlight: rec.code },
      };
    case "OFFER":
      return {
        section: "matching",
        filter: { tab: "offers", highlight: rec.code },
      };
    case "PROCEDURE":
      return {
        section: "procedures",
        filter: { highlight: rec.code },
      };
  }
}

export function localizeLinkedType(type: SupportLinkedRecordType, lang: "ar" | "en"): string {
  const map: Record<SupportLinkedRecordType, { ar: string; en: string }> = {
    REQUEST: { ar: "طلب استقدام", en: "Recruitment Request" },
    INVOICE: { ar: "فاتورة مالية", en: "Invoice" },
    QUOTE: { ar: "عرض سعر", en: "Quote" },
    CANDIDATE: { ar: "مرشح", en: "Candidate" },
    CUSTOMER: { ar: "عميل", en: "Customer" },
    OFFER: { ar: "عرض ترشيح", en: "Offer" },
    PROCEDURE: { ar: "إجراء خارجي", en: "External Procedure" },
  };
  return lang === "ar" ? map[type].ar : map[type].en;
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 KB";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function isSupportedUploadFile(file: File): { ok: boolean; errorAr?: string; errorEn?: string } {
  const ext = file.name.toLowerCase().split(".").pop() || "";
  if (!["png", "jpg", "jpeg", "webp", "pdf"].includes(ext)) {
    return {
      ok: false,
      errorAr: "يسمح فقط بصور (PNG, JPG, WEBP) أو ملفات PDF",
      errorEn: "Only PNG, JPG, WEBP images or PDF files are allowed",
    };
  }
  if (file.size > 8 * 1024 * 1024) {
    return {
      ok: false,
      errorAr: "الحد الأقصى لحجم المرفق هو 8 ميجابايت",
      errorEn: "Maximum attachment size is 8 MB",
    };
  }
  return { ok: true };
}
