import crypto from "crypto";
import {
  DEFAULT_RECYCLE_BIN_SETTINGS,
  type CustomOfficeReport,
  type CustomerRecord,
  type ExpenseRecord,
  type InvoiceRecord,
  type ManualReminder,
  type QuoteRecord,
  type RecruitmentRequest,
  type RecycleBinEntityType,
  type RecycleBinItem,
  type RecycleBinRetentionDays,
  type RecycleBinSettings,
  type SupportTicket,
  type UserFieldMasking,
} from "../src/shared/types.ts";
import type { DailyBackupRecord } from "../src/shared/dailyReportsTypes.ts";
import { computeAgeFromDob, deriveRequestStatus } from "./engine.ts";
import { decryptSensitiveField } from "./security.ts";
import { appendAuditLog, type DatabaseState, type InternalCandidate, type InternalProtectedDocument } from "./store.ts";

export type RecycleCategoryTab =
  | "ALL"
  | "FINANCE"
  | "CANDIDATE"
  | "CUSTOMER"
  | "REQUEST"
  | "DOCUMENT"
  | "CUSTOM_REPORT"
  | "MANUAL_REMINDER"
  | "SUPPORT_TICKET"
  | "DAILY_BACKUP";

export interface MissingParentDependency {
  recycleId: string;
  entityType: RecycleBinEntityType;
  entityId: string;
  displayTitle: string;
}

export interface PassportConflictInfo {
  candidateId: string;
  code: string;
  fullName: string;
  reasonAr: string;
  reasonEn: string;
}

export interface PreviewFieldRow {
  labelAr: string;
  labelEn: string;
  value: string;
  isLtr?: boolean;
  isMasked?: boolean;
}

export interface RecycleBinPreviewPayload {
  id: string;
  entityType: RecycleBinEntityType;
  categoryTab: Exclude<RecycleCategoryTab, "ALL">;
  entityId: string;
  displayTitle: string;
  displaySubtitle: string;
  deletionReason: string | null;
  deletedByName: string;
  deletedAt: string;
  remainingDays: number | null;
  fields: PreviewFieldRow[];
  duplicatePassportConflict: PassportConflictInfo | null;
  parentDependencies: MissingParentDependency[];
}

export function sanitizeRecycleSubtitle(raw: string | null | undefined): string {
  const input = String(raw || "").trim();
  if (!input) return "";
  return input.replace(
    /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?/g,
    (iso) => {
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return iso;
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, "0");
      const day = String(d.getDate()).padStart(2, "0");
      const hh = String(d.getHours()).padStart(2, "0");
      const mm = String(d.getMinutes()).padStart(2, "0");
      return `${y}-${m}-${day} ${hh}:${mm}`;
    }
  );
}

export function getRecycleCategoryTab(entityType: RecycleBinEntityType): Exclude<RecycleCategoryTab, "ALL"> {
  if (
    entityType === "FINANCE_QUOTE" ||
    entityType === "FINANCE_INVOICE" ||
    entityType === "FINANCE_EXPENSE"
  ) {
    return "FINANCE";
  }
  return entityType;
}

export function getRecycleBinSettings(store: DatabaseState): RecycleBinSettings {
  const saved = store.office?.settings?.recycleBinSettings;
  const allowedDays = new Set<number>([0, 30, 60, 90]);
  const retentionDays: RecycleBinRetentionDays =
    saved && typeof saved.retentionDays === "number" && allowedDays.has(saved.retentionDays)
      ? (saved.retentionDays as RecycleBinRetentionDays)
      : DEFAULT_RECYCLE_BIN_SETTINGS.retentionDays;
  return {
    retentionDays,
    requirePasswordForPurge:
      typeof saved?.requirePasswordForPurge === "boolean"
        ? saved.requirePasswordForPurge
        : DEFAULT_RECYCLE_BIN_SETTINGS.requirePasswordForPurge,
    updatedAt: saved?.updatedAt,
  };
}

export function computeRemainingRetentionDays(
  deletedAt: string,
  retentionDays: RecycleBinRetentionDays
): number | null {
  if (retentionDays === 0) return null;
  const deletedMs = Date.parse(deletedAt);
  if (!Number.isFinite(deletedMs)) return retentionDays;
  const expiresAtMs = deletedMs + retentionDays * 86_400_000;
  return Math.max(0, Math.ceil((expiresAtMs - Date.now()) / 86_400_000));
}

export function purgeExpiredRecycleBinItems(
  store: DatabaseState,
  actorUserId: string | null = null
): number {
  const settings = getRecycleBinSettings(store);
  if (settings.retentionDays === 0 || !Array.isArray(store.recycleBin) || store.recycleBin.length === 0) {
    return 0;
  }
  const cutoffMs = Date.now() - settings.retentionDays * 86_400_000;
  const expired: RecycleBinItem[] = [];
  const kept: RecycleBinItem[] = [];
  for (const item of store.recycleBin) {
    const ms = Date.parse(item.deletedAt);
    if (Number.isFinite(ms) && ms < cutoffMs) {
      expired.push(item);
    } else {
      kept.push(item);
    }
  }
  if (expired.length === 0) return 0;
  store.recycleBin = kept;
  appendAuditLog({
    actorUserId,
    action: "RECYCLE_BIN_AUTO_PURGED",
    entityName: "RecycleBin",
    entityId: "auto-retention",
    newValues: {
      purgedCount: expired.length,
      retentionDays: settings.retentionDays,
      purgedIds: expired.slice(0, 20).map((i) => i.entityId),
    },
  });
  return expired.length;
}

function maskPhoneStr(phone: string | null | undefined): string {
  const clean = (phone || "").trim();
  if (!clean) return "••••••";
  return clean.length > 4 ? `••••••${clean.slice(-2)}` : "••••••";
}

function formatSarVal(amount: number | null | undefined, hideFinancialAmounts: boolean): string {
  if (hideFinancialAmounts) return "•••••• ر.س";
  const num = Number(amount ?? 0);
  return `${Number.isFinite(num) ? num.toLocaleString("en-US", { maximumFractionDigits: 2 }) : "0"} ر.س`;
}

export function inferRecycleItemCountryHint(
  entityType: RecycleBinEntityType,
  payload: Record<string, unknown>,
  store: DatabaseState
): string | null {
  if (entityType === "CANDIDATE") {
    return typeof payload.nationality === "string" ? payload.nationality : null;
  }
  if (entityType === "REQUEST") {
    const req = payload as unknown as RecruitmentRequest;
    const nats = Array.from(
      new Set([
        ...(req.lineItems || []).map((li) => li.nationality).filter(Boolean),
        ...(req.stageRows || []).map((sr) => sr.nationality).filter(Boolean),
      ])
    );
    return nats.length > 0 ? nats.join("، ") : null;
  }
  if (entityType === "FINANCE_QUOTE" || entityType === "FINANCE_INVOICE" || entityType === "FINANCE_EXPENSE") {
    const reqId = typeof payload.requestId === "string" ? payload.requestId : null;
    if (reqId) {
      const activeReq = store.requests.find((r) => r.id === reqId);
      if (activeReq) {
        const nats = activeReq.lineItems.map((li) => li.nationality).filter(Boolean);
        return nats.length > 0 ? nats.join("، ") : null;
      }
      const binReq = store.recycleBin.find((b) => b.entityType === "REQUEST" && b.entityId === reqId);
      if (binReq) return binReq.countryHint || inferRecycleItemCountryHint("REQUEST", binReq.payload, store);
    }
  }
  if (entityType === "DOCUMENT") {
    const doc = payload as unknown as InternalProtectedDocument;
    if (doc.entityType === "CANDIDATE") {
      const c = store.candidates.find((x) => x.id === doc.entityId);
      if (c) return c.nationality;
      const binC = store.recycleBin.find((b) => b.entityType === "CANDIDATE" && b.entityId === doc.entityId);
      if (binC && typeof binC.payload.nationality === "string") return binC.payload.nationality;
    }
    if (doc.entityType === "REQUEST") {
      const r = store.requests.find((x) => x.id === doc.entityId);
      if (r) return r.lineItems.map((li) => li.nationality).filter(Boolean).join("، ") || null;
    }
    if (doc.entityType === "PROCEDURE_HANDOVER") {
      const p = store.procedures.find((x) => x.id === doc.entityId);
      if (p) {
        const c = store.candidates.find((x) => x.id === p.candidateId);
        if (c) return c.nationality;
      }
    }
    if (doc.entityType === "FINANCE") {
      const [kind, rawId] = String(doc.entityId || "").split(":");
      if (rawId) {
        let reqId: string | null = null;
        if (kind === "INVOICE") reqId = store.invoices.find((i) => i.id === rawId)?.requestId || null;
        if (kind === "QUOTE") reqId = store.quotes.find((q) => q.id === rawId)?.requestId || null;
        if (kind === "EXPENSE") reqId = store.expenses.find((e) => e.id === rawId)?.requestId || null;
        if (kind === "PAYMENT") reqId = store.payments.find((p) => p.id === rawId)?.requestId || null;
        if (reqId) {
          const r = store.requests.find((x) => x.id === reqId);
          if (r) return r.lineItems.map((li) => li.nationality).filter(Boolean).join("، ") || null;
        }
      }
    }
  }
  return null;
}

export function isRecycleItemInCountryScope(
  item: RecycleBinItem,
  store: DatabaseState,
  countryScope: string | null,
  matchesCountryScope: (nat: string | null | undefined, scope: string | null | undefined) => boolean,
  userId: string
): boolean {
  if (!countryScope) return true;
  if (item.entityType === "CANDIDATE") {
    return matchesCountryScope(String(item.payload.nationality || ""), countryScope);
  }
  if (item.entityType === "REQUEST") {
    const req = item.payload as unknown as RecruitmentRequest;
    return (
      (req.lineItems || []).some((li) => matchesCountryScope(li.nationality, countryScope)) ||
      (req.stageRows || []).some((sr) => matchesCountryScope(sr.nationality, countryScope))
    );
  }
  const resolvedHint = item.countryHint || inferRecycleItemCountryHint(item.entityType, item.payload, store);
  if (resolvedHint) {
    return resolvedHint
      .split("،")
      .some((part) => matchesCountryScope(part.trim(), countryScope));
  }
  // Personal items deleted by the delegate themselves (e.g. own reminder/ticket) remain accessible
  if (item.deletedByUserId === userId && (item.entityType === "MANUAL_REMINDER" || item.entityType === "SUPPORT_TICKET")) {
    return true;
  }
  return false;
}

export function checkCandidatePassportConflict(
  item: RecycleBinItem,
  store: DatabaseState
): PassportConflictInfo | null {
  if (item.entityType !== "CANDIDATE") return null;
  const payload = item.payload as unknown as Partial<InternalCandidate>;
  let cleanTargetPass = "";
  if (payload.encryptedPassport) {
    try {
      cleanTargetPass = decryptSensitiveField(payload.encryptedPassport)
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, "");
    } catch {
      cleanTargetPass = "";
    }
  }

  for (const activeCand of store.candidates) {
    if (activeCand.id === item.entityId) continue;
    if (cleanTargetPass && cleanTargetPass.length >= 6 && !cleanTargetPass.startsWith("AUTO")) {
      try {
        const activePass = decryptSensitiveField(activeCand.encryptedPassport)
          .trim()
          .toUpperCase()
          .replace(/[^A-Z0-9]/g, "");
        if (activePass && activePass === cleanTargetPass) {
          return {
            candidateId: activeCand.id,
            code: activeCand.code,
            fullName: activeCand.fullName,
            reasonAr: `رقم جواز السفر لهذا المرشح مسجل حالياً لمرشح نشط (${activeCand.fullName} — ${activeCand.code}) ولا يمكن استعادة سجل مكرر`,
            reasonEn: `Passport number already belongs to active candidate (${activeCand.fullName} — ${activeCand.code}); duplicate restore blocked`,
          };
        }
      } catch {
        // Ignore decryption failure on legacy entry
      }
    }
    if (payload.code && activeCand.code === payload.code) {
      return {
        candidateId: activeCand.id,
        code: activeCand.code,
        fullName: activeCand.fullName,
        reasonAr: `كود المرشح (${activeCand.code}) مستخدم حالياً من قبل (${activeCand.fullName})`,
        reasonEn: `Candidate code (${activeCand.code}) is currently assigned to (${activeCand.fullName})`,
      };
    }
  }
  return null;
}

export function findMissingParentDependencies(
  item: RecycleBinItem,
  store: DatabaseState,
  visited = new Set<string>()
): MissingParentDependency[] {
  if (visited.has(item.id)) return [];
  visited.add(item.id);
  const deps: MissingParentDependency[] = [];
  const seenIds = new Set<string>();

  const addIfInBin = (types: RecycleBinEntityType[], entityId: string | null | undefined) => {
    if (!entityId) return;
    const binMatch = store.recycleBin.find(
      (b) => types.includes(b.entityType) && b.entityId === entityId && b.id !== item.id
    );
    if (!binMatch || seenIds.has(binMatch.id) || visited.has(binMatch.id)) return;
    // Also recursively include parent's parent (e.g. Request's Customer before Request)
    const upperDeps = findMissingParentDependencies(binMatch, store, visited);
    for (const u of upperDeps) {
      if (!seenIds.has(u.recycleId)) {
        seenIds.add(u.recycleId);
        deps.push(u);
      }
    }
    if (!seenIds.has(binMatch.id)) {
      seenIds.add(binMatch.id);
      deps.push({
        recycleId: binMatch.id,
        entityType: binMatch.entityType,
        entityId: binMatch.entityId,
        displayTitle: binMatch.displayTitle,
      });
    }
  };

  if (item.entityType === "REQUEST") {
    const req = item.payload as unknown as RecruitmentRequest;
    if (req.customerId && !store.customers.some((c) => c.id === req.customerId)) {
      addIfInBin(["CUSTOMER"], req.customerId);
    }
  } else if (
    item.entityType === "FINANCE_QUOTE" ||
    item.entityType === "FINANCE_INVOICE" ||
    item.entityType === "FINANCE_EXPENSE"
  ) {
    const customerId = typeof item.payload.customerId === "string" ? item.payload.customerId : null;
    const requestId = typeof item.payload.requestId === "string" ? item.payload.requestId : null;
    if (customerId && !store.customers.some((c) => c.id === customerId)) {
      addIfInBin(["CUSTOMER"], customerId);
    }
    if (requestId && !store.requests.some((r) => r.id === requestId)) {
      addIfInBin(["REQUEST"], requestId);
    }
    if (item.entityType === "FINANCE_INVOICE") {
      const quoteId = typeof item.payload.quoteId === "string" ? item.payload.quoteId : null;
      if (quoteId && !store.quotes.some((q) => q.id === quoteId)) {
        addIfInBin(["FINANCE_QUOTE"], quoteId);
      }
    }
  } else if (item.entityType === "DOCUMENT") {
    const doc = item.payload as unknown as InternalProtectedDocument;
    if (doc.entityType === "CANDIDATE" && !store.candidates.some((c) => c.id === doc.entityId)) {
      addIfInBin(["CANDIDATE"], doc.entityId);
    } else if (doc.entityType === "CUSTOMER" && !store.customers.some((c) => c.id === doc.entityId)) {
      addIfInBin(["CUSTOMER"], doc.entityId);
    } else if (doc.entityType === "REQUEST" && !store.requests.some((r) => r.id === doc.entityId)) {
      addIfInBin(["REQUEST"], doc.entityId);
    } else if (doc.entityType === "FINANCE") {
      const [kind, rawId] = String(doc.entityId || "").split(":");
      if (kind === "QUOTE" && rawId && !store.quotes.some((q) => q.id === rawId)) {
        addIfInBin(["FINANCE_QUOTE"], rawId);
      } else if (kind === "INVOICE" && rawId && !store.invoices.some((i) => i.id === rawId)) {
        addIfInBin(["FINANCE_INVOICE"], rawId);
      } else if (kind === "EXPENSE" && rawId && !store.expenses.some((e) => e.id === rawId)) {
        addIfInBin(["FINANCE_EXPENSE"], rawId);
      }
    }
  } else if (item.entityType === "MANUAL_REMINDER") {
    const rem = item.payload as unknown as ManualReminder;
    if (rem.linkedType === "CUSTOMER" && rem.linkedId && !store.customers.some((c) => c.id === rem.linkedId)) {
      addIfInBin(["CUSTOMER"], rem.linkedId);
    } else if (rem.linkedType === "CANDIDATE" && rem.linkedId && !store.candidates.some((c) => c.id === rem.linkedId)) {
      addIfInBin(["CANDIDATE"], rem.linkedId);
    }
  }

  return deps;
}

export function buildMaskedRecyclePreview(
  item: RecycleBinItem,
  store: DatabaseState,
  masking: UserFieldMasking
): RecycleBinPreviewPayload {
  const settings = getRecycleBinSettings(store);
  const fields: PreviewFieldRow[] = [];
  const p = item.payload || {};

  if (item.entityType === "CANDIDATE") {
    const c = p as unknown as InternalCandidate;
    fields.push(
      { labelAr: "الكود", labelEn: "Code", value: c.code || "-", isLtr: true },
      { labelAr: "الاسم الكامل", labelEn: "Full Name", value: c.fullName || "-" },
      { labelAr: "الجنسية", labelEn: "Nationality", value: c.nationality || "-" },
      { labelAr: "المهنة", labelEn: "Profession", value: c.profession || "-" },
      { labelAr: "الديانة", labelEn: "Religion", value: c.religion || "-" },
      { labelAr: "رقم الجواز (محجوب)", labelEn: "Passport (Masked)", value: c.passportMasked || "••••••", isLtr: true, isMasked: true },
      { labelAr: "سنوات الخبرة", labelEn: "Experience", value: `${c.experienceYears ?? 0}` },
      { labelAr: "خبرة خليجية", labelEn: "GCC Exp.", value: c.gccExperience ? "نعم / Yes" : "لا / No" },
      {
        labelAr: "الراتب المتوقع",
        labelEn: "Expected Salary",
        value: formatSarVal(c.expectedSalarySar, masking.hideFinancialAmounts),
        isLtr: true,
        isMasked: masking.hideFinancialAmounts,
      },
      { labelAr: "مصدر السيرة الذاتية", labelEn: "CV Source", value: c.cvSource || "-" }
    );
  } else if (item.entityType === "CUSTOMER") {
    const cust = p as unknown as CustomerRecord;
    fields.push(
      { labelAr: "كود العميل", labelEn: "Customer Code", value: cust.code || "-", isLtr: true },
      { labelAr: "نوع العميل", labelEn: "Type", value: cust.customerType === "COMPANY" ? "شركة / منشأة" : "فرد" },
      { labelAr: "الاسم / المنشأة", labelEn: "Name / Company", value: cust.companyName || cust.fullName || "-" },
      {
        labelAr: "الهوية / السجل التجاري",
        labelEn: "ID / CR",
        value: masking.hideSponsorDetails ? "••••••••••" : cust.nationalIdOrIqama || cust.crNumber || "-",
        isLtr: true,
        isMasked: masking.hideSponsorDetails,
      },
      {
        labelAr: "رقم الجوال",
        labelEn: "Phone",
        value: masking.hideClientPhones ? maskPhoneStr(cust.phone) : cust.phone || "-",
        isLtr: true,
        isMasked: masking.hideClientPhones,
      },
      { labelAr: "المدينة", labelEn: "City", value: cust.city || "-" },
      {
        labelAr: "العنوان",
        labelEn: "Address",
        value: masking.hideSponsorDetails ? "••••••" : cust.address || "-",
        isMasked: masking.hideSponsorDetails,
      },
      { labelAr: "عدد التفاعلات المسجلة", labelEn: "Logged Interactions", value: String((cust.interactions || []).length) }
    );
  } else if (item.entityType === "REQUEST") {
    const reqObj = p as unknown as RecruitmentRequest;
    const cust = store.customers.find((c) => c.id === reqObj.customerId);
    const totalOrq = (reqObj.lineItems || []).reduce((s, li) => s + (li.quantities?.orq || 0), 0);
    const totalErq = (reqObj.lineItems || []).reduce((s, li) => s + (li.quantities?.erq || 0), 0);
    const totalRuq = (reqObj.lineItems || []).reduce((s, li) => s + (li.quantities?.ruq || 0), 0);
    fields.push(
      { labelAr: "كود الطلب", labelEn: "Request Code", value: reqObj.code || "-", isLtr: true },
      { labelAr: "العميل", labelEn: "Client", value: cust ? `${cust.companyName || cust.fullName} (${cust.code})` : "عميل محذوف" },
      { labelAr: "الحالة عند الحذف", labelEn: "Status at Deletion", value: reqObj.status || "-" },
      { labelAr: "عدد البنود", labelEn: "Line Items", value: String((reqObj.lineItems || []).length) },
      { labelAr: "المطلوب أصلاً / الفعلي / المتبقي", labelEn: "ORQ / ERQ / RUQ", value: `${totalOrq} / ${totalErq} / ${totalRuq}`, isLtr: true },
      {
        labelAr: "الجنسيات والمهن",
        labelEn: "Professions & Nationalities",
        value:
          (reqObj.lineItems || [])
            .map((li) => `${li.profession} (${li.nationality})`)
            .join(" · ") || "-",
      },
      { labelAr: "ملاحظات", labelEn: "Notes", value: reqObj.notes || "-" }
    );
  } else if (item.entityType === "FINANCE_QUOTE") {
    const q = p as unknown as QuoteRecord;
    const cust = store.customers.find((c) => c.id === q.customerId);
    fields.push(
      { labelAr: "رقم عرض السعر", labelEn: "Quote Code", value: q.code || "-", isLtr: true },
      { labelAr: "العميل", labelEn: "Client", value: cust ? cust.companyName || cust.fullName : "عميل غير موجود / محذوف" },
      { labelAr: "الحالة", labelEn: "Status", value: q.status || "-" },
      {
        labelAr: "المبلغ الخاضع للضريبة",
        labelEn: "Taxable Base",
        value: formatSarVal(q.baseAmountSar ?? q.amountSar, masking.hideFinancialAmounts),
        isLtr: true,
        isMasked: masking.hideFinancialAmounts,
      },
      {
        labelAr: "ضريبة القيمة المضافة",
        labelEn: "VAT Amount",
        value: formatSarVal(q.vatAmountSar ?? 0, masking.hideFinancialAmounts),
        isLtr: true,
        isMasked: masking.hideFinancialAmounts,
      },
      {
        labelAr: "الإجمالي شامل الضريبة",
        labelEn: "Total SAR",
        value: formatSarVal(q.amountSar, masking.hideFinancialAmounts),
        isLtr: true,
        isMasked: masking.hideFinancialAmounts,
      },
      { labelAr: "ملاحظات", labelEn: "Notes", value: q.notes || "-" }
    );
  } else if (item.entityType === "FINANCE_INVOICE") {
    const inv = p as unknown as InvoiceRecord;
    const cust = store.customers.find((c) => c.id === inv.customerId);
    fields.push(
      { labelAr: "رقم الفاتورة", labelEn: "Invoice Code", value: inv.code || "-", isLtr: true },
      { labelAr: "العميل", labelEn: "Client", value: cust ? cust.companyName || cust.fullName : "عميل غير موجود / محذوف" },
      { labelAr: "الحالة", labelEn: "Status", value: inv.status || "-" },
      {
        labelAr: "إجمالي الفاتورة",
        labelEn: "Total Amount",
        value: formatSarVal(inv.totalAmountSar, masking.hideFinancialAmounts),
        isLtr: true,
        isMasked: masking.hideFinancialAmounts,
      },
      {
        labelAr: "المسدد",
        labelEn: "Paid Amount",
        value: formatSarVal(inv.paidAmountSar, masking.hideFinancialAmounts),
        isLtr: true,
        isMasked: masking.hideFinancialAmounts,
      },
      {
        labelAr: "تاريخ الاستحقاق",
        labelEn: "Due Date",
        value: sanitizeRecycleSubtitle(inv.dueDate) || "-",
        isLtr: true,
      },
      { labelAr: "ملاحظات", labelEn: "Notes", value: inv.notes || "-" }
    );
  } else if (item.entityType === "FINANCE_EXPENSE") {
    const exp = p as unknown as ExpenseRecord;
    fields.push(
      { labelAr: "كود المصروف", labelEn: "Expense Code", value: exp.code || "-", isLtr: true },
      { labelAr: "الفئة", labelEn: "Category", value: exp.category || "-" },
      { labelAr: "الوصف", labelEn: "Description", value: exp.description || "-" },
      {
        labelAr: "المبلغ",
        labelEn: "Amount",
        value: formatSarVal(exp.amountSar, masking.hideFinancialAmounts),
        isLtr: true,
        isMasked: masking.hideFinancialAmounts,
      },
      { labelAr: "المرجع", labelEn: "Reference", value: exp.referenceNo || "-", isLtr: true }
    );
  } else if (item.entityType === "DOCUMENT") {
    const doc = p as unknown as InternalProtectedDocument;
    const kb = Math.max(1, Math.round((doc.sizeBytes || 0) / 1024));
    fields.push(
      { labelAr: "اسم الملف", labelEn: "File Name", value: doc.fileName || "-", isLtr: true },
      { labelAr: "نوع المستند", labelEn: "Doc Type", value: `${doc.docType || "-"}${doc.category ? ` · ${doc.category}` : ""}` },
      { labelAr: "القسم المرتبط", labelEn: "Linked Module", value: doc.entityType || "-" },
      { labelAr: "الحجم", labelEn: "File Size", value: `${kb} KB`, isLtr: true },
      { labelAr: "نوع MIME", labelEn: "MIME Type", value: doc.mimeType || "-", isLtr: true }
    );
  } else if (item.entityType === "CUSTOM_REPORT") {
    const rep = p as unknown as CustomOfficeReport;
    fields.push(
      { labelAr: "الرقم المرجعي", labelEn: "Ref Number", value: rep.refNumber || "-", isLtr: true },
      { labelAr: "عنوان التقرير", labelEn: "Report Title", value: rep.title || "-" },
      { labelAr: "تاريخ التقرير", labelEn: "Report Date", value: rep.reportDate || "-", isLtr: true },
      { labelAr: "الموجه إليه", labelEn: "Recipient", value: rep.recipient || "-" },
      { labelAr: "الموضوع", labelEn: "Subject", value: rep.subject || "-" },
      { labelAr: "عدد الفقرات", labelEn: "Blocks Count", value: String((rep.blocks || []).length) }
    );
  } else if (item.entityType === "MANUAL_REMINDER") {
    const rem = p as unknown as ManualReminder;
    fields.push(
      { labelAr: "عنوان التذكير", labelEn: "Title", value: rem.title || "-" },
      { labelAr: "الموعد المحدد", labelEn: "Remind At", value: sanitizeRecycleSubtitle(rem.remindAt) || "-", isLtr: true },
      { labelAr: "مرتبط بـ", labelEn: "Linked To", value: rem.linkedName || "عام / General" },
      { labelAr: "الملاحظات", labelEn: "Notes", value: rem.notes || "-" }
    );
  } else if (item.entityType === "SUPPORT_TICKET") {
    const t = p as unknown as SupportTicket;
    fields.push(
      { labelAr: "كود التذكرة", labelEn: "Ticket Code", value: t.code || "-", isLtr: true },
      { labelAr: "العنوان", labelEn: "Title", value: t.title || "-" },
      { labelAr: "التصنيف / الأولوية", labelEn: "Category / Priority", value: `${t.category} · ${t.priority}` },
      { labelAr: "الوصف", labelEn: "Description", value: t.description || "-" }
    );
  } else if (item.entityType === "DAILY_BACKUP") {
    const b = p as unknown as DailyBackupRecord;
    const kb = Math.max(1, Math.round((b.sizeBytes || 0) / 1024));
    const triggerText =
      b.trigger === "MANUAL"
        ? "يدوي / Manual"
        : b.trigger === "AUTO_CRON"
          ? "مجدول Cron / Auto Cron"
          : "تلقائي مجدول / Scheduled";
    fields.push(
      { labelAr: "رمز النسخة", labelEn: "Backup Code", value: b.code || "-", isLtr: true },
      { labelAr: "الحالة", labelEn: "Status", value: b.status === "SUCCESS" ? "ناجحة / Success" : "فشلت / Failed" },
      { labelAr: "طريقة الإنشاء", labelEn: "Trigger", value: triggerText },
      { labelAr: "حجم اللقطة", labelEn: "Snapshot Size", value: `${kb} KB`, isLtr: true },
      { labelAr: "تاريخ النسخة", labelEn: "Backup Timestamp", value: sanitizeRecycleSubtitle(b.createdAt) || "-", isLtr: true },
      { labelAr: "أنشئت بواسطة", labelEn: "Created By", value: b.createdByName || "-" },
      {
        labelAr: "محتويات اللقطة",
        labelEn: "Entity Counts",
        value: b.entityCounts
          ? `${b.entityCounts.customers} عميل · ${b.entityCounts.candidates} مرشح · ${b.entityCounts.requests} طلب · ${b.entityCounts.invoices} فاتورة · ${b.entityCounts.procedures} إجراء`
          : "-",
      }
    );
  }

  return {
    id: item.id,
    entityType: item.entityType,
    categoryTab: getRecycleCategoryTab(item.entityType),
    entityId: item.entityId,
    displayTitle: item.displayTitle,
    displaySubtitle: sanitizeRecycleSubtitle(item.displaySubtitle),
    deletionReason: item.deletionReason || null,
    deletedByName: item.deletedByName,
    deletedAt: item.deletedAt,
    remainingDays: computeRemainingRetentionDays(item.deletedAt, settings.retentionDays),
    fields,
    duplicatePassportConflict: checkCandidatePassportConflict(item, store),
    parentDependencies: findMissingParentDependencies(item, store),
  };
}

export function applySinglePayloadRestore(
  item: RecycleBinItem,
  store: DatabaseState
): { recalculatedSummaryAr: string; recalculatedSummaryEn: string } {
  if (item.entityType === "CANDIDATE") {
    const cand = { ...(item.payload as unknown as InternalCandidate) };
    cand.age = computeAgeFromDob(cand.dateOfBirth);
    cand.updatedAt = new Date().toISOString();
    if (!store.candidates.some((c) => c.id === cand.id)) {
      store.candidates.unshift(cand);
    }
    return {
      recalculatedSummaryAr: "تمت استعادة ملف المرشح وتحديث رصيد المرشحين في لوحة التحكم",
      recalculatedSummaryEn: "Candidate restored and Dashboard pool counts updated",
    };
  }
  if (item.entityType === "CUSTOMER") {
    const cust = item.payload as unknown as CustomerRecord;
    if (!store.customers.some((c) => c.id === cust.id)) {
      store.customers.unshift(cust);
    }
    return {
      recalculatedSummaryAr: "تمت استعادة ملف العميل وإعادة ربط أرصدته وإجماليات فواتيره في ملف 360°",
      recalculatedSummaryEn: "Customer restored and Client 360° financial totals recalculated",
    };
  }
  if (item.entityType === "REQUEST") {
    const originalPayload = structuredClone(item.payload as unknown as RecruitmentRequest);
    const originalCode = typeof originalPayload.code === "string" ? originalPayload.code.trim() : "";
    const reqObj: RecruitmentRequest = {
      ...originalPayload,
      id: originalPayload.id || item.entityId,
      code: originalCode,
      status: deriveRequestStatus(originalPayload),
      updatedAt: new Date().toISOString(),
    };
    if (!store.requests.some((x) => x.id === reqObj.id || (reqObj.code && x.code === reqObj.code))) {
      store.requests.unshift(reqObj);
    }
    const erq = (reqObj.lineItems || []).reduce((s, li) => s + (li.quantities?.erq || 0), 0);
    const ruq = (reqObj.lineItems || []).reduce((s, li) => s + (li.quantities?.ruq || 0), 0);
    return {
      recalculatedSummaryAr: `تمت استعادة الطلب (${reqObj.code}) وإعادة احتساب الأعداد (${erq} فعلي · ${ruq} متبقي)`,
      recalculatedSummaryEn: `Request (${reqObj.code}) restored and quantities recalculated (${erq} net · ${ruq} remaining)`,
    };
  }
  if (item.entityType === "FINANCE_QUOTE") {
    const quote = { ...(item.payload as unknown as QuoteRecord), updatedAt: new Date().toISOString() };
    if (!store.quotes.some((q) => q.id === quote.id)) {
      store.quotes.unshift(quote);
    }
    return {
      recalculatedSummaryAr: "تمت استعادة عرض السعر المالي وإعادة احتساب إجمالي العروض",
      recalculatedSummaryEn: "Quote restored and Finance totals recalculated",
    };
  }
  if (item.entityType === "FINANCE_INVOICE") {
    const inv = { ...(item.payload as unknown as InvoiceRecord), updatedAt: new Date().toISOString() };
    if (!store.invoices.some((i) => i.id === inv.id)) {
      store.invoices.unshift(inv);
    }
    if (inv.quoteId) {
      const q = store.quotes.find((x) => x.id === inv.quoteId);
      if (q && !q.convertedInvoiceId) {
        q.convertedInvoiceId = inv.id;
      }
    }
    return {
      recalculatedSummaryAr: "تمت استعادة الفاتورة وتحديث أرصدة العميل ولوحة الإيرادات",
      recalculatedSummaryEn: "Invoice restored and Customer & Revenue KPIs recalculated",
    };
  }
  if (item.entityType === "FINANCE_EXPENSE") {
    const exp = { ...(item.payload as unknown as ExpenseRecord), updatedAt: new Date().toISOString() };
    if (!store.expenses.some((e) => e.id === exp.id)) {
      store.expenses.unshift(exp);
    }
    return {
      recalculatedSummaryAr: "تمت استعادة المصروف وإعادة احتساب صافي الأرباح التشغيلية",
      recalculatedSummaryEn: "Expense restored and net operational profitability recalculated",
    };
  }
  if (item.entityType === "DOCUMENT") {
    const doc = item.payload as unknown as InternalProtectedDocument;
    if (!store.documents.some((d) => d.id === doc.id)) {
      store.documents.unshift(doc);
    }
    if (doc.entityType === "CANDIDATE") {
      const cand = store.candidates.find((c) => c.id === doc.entityId);
      if (cand && !cand.documentIds.includes(doc.id)) {
        cand.documentIds.push(doc.id);
      }
    }
    return {
      recalculatedSummaryAr: "تمت استعادة المستند إلى الخزينة المحمية وربطه بسجله الأصلي",
      recalculatedSummaryEn: "Document restored into the Protected Vault and relinked to its record",
    };
  }
  if (item.entityType === "CUSTOM_REPORT") {
    const rep = item.payload as unknown as CustomOfficeReport;
    if (!store.customReports.some((x) => x.id === rep.id)) {
      store.customReports.unshift(rep);
    }
    return {
      recalculatedSummaryAr: "تمت استعادة التقرير الرسمي إلى محرر التقارير",
      recalculatedSummaryEn: "Official report restored to the Reports Editor",
    };
  }
  if (item.entityType === "MANUAL_REMINDER") {
    const rem = item.payload as unknown as ManualReminder;
    if (!store.reminders.some((x) => x.id === rem.id)) {
      store.reminders.unshift(rem);
    }
    return {
      recalculatedSummaryAr: "تمت استعادة التذكير إلى قائمة التنبيهات",
      recalculatedSummaryEn: "Reminder restored to notifications schedule",
    };
  }
  if (item.entityType === "SUPPORT_TICKET") {
    const ticket = item.payload as unknown as SupportTicket;
    if (!store.supportTickets.some((x) => x.id === ticket.id)) {
      store.supportTickets.unshift(ticket);
    }
    return {
      recalculatedSummaryAr: "تمت استعادة تذكرة الدعم الفني",
      recalculatedSummaryEn: "Support ticket restored",
    };
  }
  if (item.entityType === "DAILY_BACKUP") {
    const backup = item.payload as unknown as DailyBackupRecord;
    if (!Array.isArray(store.dailyBackups)) {
      store.dailyBackups = [];
    }
    if (!store.dailyBackups.some((b) => b.id === backup.id)) {
      store.dailyBackups.unshift(backup);
      store.dailyBackups.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    }
    return {
      recalculatedSummaryAr: `تمت استعادة النسخة الاحتياطية (${backup.code}) إلى سجل النسخ الاحتياطية`,
      recalculatedSummaryEn: `Daily backup (${backup.code}) restored to the backups log`,
    };
  }
  return {
    recalculatedSummaryAr: "تمت استعادة السجل بنجاح",
    recalculatedSummaryEn: "Record restored successfully",
  };
}

export function createRestoreAuditId(): string {
  return crypto.randomUUID();
}
