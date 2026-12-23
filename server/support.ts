import crypto from "crypto";
import {
  DEFAULT_SUPPORT_SETTINGS,
  type InAppNotification,
  type PermissionCode,
  type SupportAttachmentMeta,
  type SupportGuideArticle,
  type SupportLinkedRecord,
  type SupportLinkedRecordType,
  type SupportSettings,
  type SupportTicket,
} from "../src/shared/types.ts";
import { ValidationError, resolveSafeMimeType } from "./security.ts";
import type { DatabaseState, InternalProtectedDocument, InternalUser } from "./store.ts";

export interface SupportAuthContext {
  userId: string;
  user: InternalUser;
  isOwner: boolean;
  roles: string[];
  permissions: PermissionCode[];
}

export interface SupportCapabilities {
  canView: boolean;
  canCreate: boolean;
  canReply: boolean;
  canAssign: boolean;
  canClose: boolean;
  canManageGuide: boolean;
  canManageSettings: boolean;
  canReopenClosed: boolean;
}

const SUPPORT_ALLOWED_EXT_MIME: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".pdf": "application/pdf",
};

const MAX_SUPPORT_ATTACHMENT_BYTES = 8 * 1024 * 1024; // 8 MB

export function createDefaultSupportGuideArticles(): SupportGuideArticle[] {
  const baseDate = new Date(Date.now() - 40 * 86400_000).toISOString();
  return [
    {
      id: "sop-core-1",
      titleAr: "1. محرك الكميات الموحد",
      titleEn: "1. Unified Quantity Engine",
      category: "GOVERNANCE",
      bodyAr:
        "الكمية الفعلية = المطلوب أصلاً − الملغي، والمحجوز = قيد الإجراء + المسلّم. عند إتمام التسليم ينتقل العدد من «قيد الإجراء» إلى «المسلّم» دون نقصان المحجوز.",
      bodyEn:
        "Net Needed = Requested − Cancelled; Allocated = In Progress + Delivered. Official handover moves 1 from In Progress to Delivered without reducing Allocated.",
      order: 1,
      isCoreGovernance: true,
      createdByUserId: "user-owner",
      createdByName: "إدارة المكتب",
      createdAt: baseDate,
      updatedAt: baseDate,
    },
    {
      id: "sop-core-2",
      titleAr: "2. فصل الإفادة عن الاعتماد الرسمي",
      titleEn: "2. Feedback vs Atomic Acceptance",
      category: "GOVERNANCE",
      bodyAr:
        "خدمة العملاء توثّق إفادة العميل فقط، بينما الحجز الرسمي وتحديث الكميات واستبعاد العروض المتعارضة حصري لصلاحية إدارة الطلبات.",
      bodyEn:
        "Customer Service records verbal feedback only; atomic reservation & auto-superseding strictly require operations approval.",
      order: 2,
      isCoreGovernance: true,
      createdByUserId: "user-owner",
      createdByName: "إدارة المكتب",
      createdAt: baseDate,
      updatedAt: baseDate,
    },
    {
      id: "sop-core-3",
      titleAr: "3. بوابة التسليم الرسمي واعتماد التوظيف",
      titleEn: "3. Official Handover Verification Gate",
      category: "GOVERNANCE",
      bodyAr:
        "لا يُعد العامل مسلّماً بمجرد وصوله؛ يجب استيفاء إثبات الوصول وتوقيع ورفع محضر التسليم ومطابقة هوية المستلم.",
      bodyEn:
        "Arrival alone never marks a candidate delivered; requires arrival proof, signed minutes uploaded to vault, and verified recipient ID.",
      order: 3,
      isCoreGovernance: true,
      createdByUserId: "user-owner",
      createdByName: "إدارة المكتب",
      createdAt: baseDate,
      updatedAt: baseDate,
    },
    {
      id: "sop-core-4",
      titleAr: "4. عدم حذف القيود المالية",
      titleEn: "4. Non-Deletable Financial Ledger",
      category: "GOVERNANCE",
      bodyAr:
        "الدفعات والمصروفات محمية ضد التكرار والحذف؛ أي تصحيح يتم عبر قيد عكسي تعويضي من مالك المكتب أو المدير العام.",
      bodyEn:
        "Payments & expenses are never deleted; corrections use compensating reversals by Owner or GM.",
      order: 4,
      isCoreGovernance: true,
      createdByUserId: "user-owner",
      createdByName: "إدارة المكتب",
      createdAt: baseDate,
      updatedAt: baseDate,
    },
    {
      id: "sop-musaned-1",
      titleAr: "توثيق رقم عقد مساند ومراحل التأشيرة",
      titleEn: "Musaned Contract & Visa Stage Verification",
      category: "RECRUITMENT_MUSANED",
      bodyAr:
        "يجب مطابقة رقم عقد مساند ورقم التأشيرة في طلب الاستقدام قبل انتقال ملف الإجراءات الخارجية إلى مرحلة حجز التذكرة، مع رفع نسخة التأشيرة المعتمدة.",
      bodyEn:
        "Verify the Musaned contract number and visa number against the recruitment request before moving an external procedure to Ticket Booked, with the visa PDF attached.",
      order: 5,
      isCoreGovernance: false,
      createdByUserId: "user-gm",
      createdByName: "الإدارة التشغيلية",
      createdAt: baseDate,
      updatedAt: baseDate,
    },
    {
      id: "sop-interviews-1",
      titleAr: "تنسيق مقابلات واتساب ومنع التعارض الزمني",
      titleEn: "WhatsApp Interview Coordination & Conflict Guard",
      category: "CLIENTS_INTERVIEWS",
      bodyAr:
        "قبل تأكيد موعد المقابلة مع العميل، تأكد من عدم وجود مقابلة أخرى لنفس المرشحة أو العميل خلال نفس النافذة الزمنية، وأرسل التذكير قبل الموعد بـ 30 دقيقة.",
      bodyEn:
        "Before confirming an interview slot, verify no overlapping slot exists for the candidate or customer and trigger the 30-minute reminder alert.",
      order: 6,
      isCoreGovernance: false,
      createdByUserId: "user-gm",
      createdByName: "الإدارة التشغيلية",
      createdAt: baseDate,
      updatedAt: baseDate,
    },
    {
      id: "sop-finance-1",
      titleAr: "فحص الرسوم الحكومية المعفاة وضريبة القيمة المضافة 15%",
      titleEn: "Exempt Gov Fees & 15% VAT Separation",
      category: "FINANCE_BILLING",
      bodyAr:
        "عند إصدار عرض سعر أو فاتورة ضريبية، يتم احتساب ضريبة القيمة المضافة (15%) على أتعاب المكتب الأساسية فقط، مع إدراج الرسوم الحكومية المعفاة في حقلها المستقل.",
      bodyEn:
        "When issuing quotes or tax invoices, calculate 15% VAT exclusively on agency service fees while recording exempt government fees separately.",
      order: 7,
      isCoreGovernance: false,
      createdByUserId: "user-gm",
      createdByName: "الإدارة التشغيلية",
      createdAt: baseDate,
      updatedAt: baseDate,
    },
    {
      id: "sop-general-1",
      titleAr: "ربط تذاكر الدعم بالسجل وإرفاق لقطات الشاشة",
      titleEn: "Linking Records & Screenshots in Support Tickets",
      category: "GENERAL",
      bodyAr:
        "لتسريع معالجة أي بلاغ تشغيلي أو مالي، يُنصح بربط التذكرة برقم الطلب أو الفاتورة أو المرشحة مباشرة وإرفاق لقطة شاشة أو ملف PDF يوضح الحالة.",
      bodyEn:
        "To speed up ticket resolution, link the relevant REQ, INV, CND, or EXT record directly and attach a clear screenshot or PDF document.",
      order: 8,
      isCoreGovernance: false,
      createdByUserId: "user-gm",
      createdByName: "الإدارة التشغيلية",
      createdAt: baseDate,
      updatedAt: baseDate,
    },
  ];
}

export function getSupportSettings(store: DatabaseState): SupportSettings {
  return {
    ...DEFAULT_SUPPORT_SETTINGS,
    ...(store.office.settings.supportSettings || {}),
  };
}

export function getSupportCapabilities(auth: SupportAuthContext, store: DatabaseState): SupportCapabilities {
  const settings = getSupportSettings(store);
  const perms = new Set<PermissionCode>(auth.permissions);
  const isOwner = auth.isOwner;
  const isManagerRole =
    isOwner ||
    perms.has("office:manage") ||
    auth.roles.includes("General Manager") ||
    auth.roles.includes("Operations Manager");
  const isSupervisorOnly = auth.roles.includes("Supervisor") && !isManagerRole;

  const canView =
    isOwner ||
    perms.has("support:view") ||
    perms.has("support:tickets:create") ||
    perms.has("support:create") ||
    perms.has("support:reply") ||
    perms.has("support:assign") ||
    perms.has("support:close") ||
    perms.has("support:guide:manage") ||
    perms.has("support:settings:manage");

  const canCreate =
    isOwner ||
    perms.has("support:create") ||
    perms.has("support:tickets:create");

  const canReply =
    isOwner ||
    perms.has("support:reply") ||
    perms.has("support:assign") ||
    perms.has("support:close") ||
    perms.has("office:manage") ||
    canCreate;

  const canAssign =
    isOwner ||
    perms.has("support:assign") ||
    perms.has("office:manage") ||
    perms.has("office:profile:update");

  const canClose =
    isOwner ||
    perms.has("support:close") ||
    perms.has("office:manage") ||
    perms.has("office:profile:update");

  const hasGuidePerm = isOwner || perms.has("support:guide:manage") || perms.has("office:manage");
  const canManageGuide = isSupervisorOnly
    ? Boolean(settings.allowSupervisorsEditGuide && hasGuidePerm)
    : hasGuidePerm;

  const canManageSettings =
    isOwner ||
    perms.has("support:settings:manage") ||
    perms.has("office:manage");

  const canReopenClosed =
    isOwner ||
    canClose ||
    canAssign ||
    Boolean(settings.allowStaffReopenClosed && (canReply || canCreate));

  return {
    canView,
    canCreate,
    canReply,
    canAssign,
    canClose,
    canManageGuide,
    canManageSettings,
    canReopenClosed,
  };
}

function normCountry(val: string | null | undefined): string {
  return (val || "")
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/\s+/g, " ");
}

const COUNTRY_ALIASES: string[][] = [
  ["الفلبين", "فلبين", "فلبينية", "فلبيني", "philippines", "filipino"],
  ["إندونيسيا", "اندونيسيا", "إندونيسية", "اندونيسية", "indonesia", "indonesian"],
  ["أوغندا", "اوغندا", "أوغندية", "اوغندية", "uganda", "ugandan"],
  ["كينيا", "كينية", "كيني", "kenya", "kenyan"],
  ["إثيوبيا", "اثيوبيا", "إثيوبية", "اثيوبية", "ethiopia", "ethiopian"],
  ["بنغلاديش", "بنجلاديش", "بنغلاديشي", "bangladesh", "bangladeshi"],
  ["باكستان", "باكستاني", "pakistan", "pakistani"],
  ["الهند", "هندي", "هندية", "india", "indian"],
  ["سريلانكا", "سيريلانكا", "سريلانكية", "sri lanka", "srilanka"],
  ["نيبال", "نيبالي", "nepal", "nepalese"],
];

function matchesCountry(nationality: string | null | undefined, delegateCountry: string | null | undefined): boolean {
  const a = normCountry(nationality);
  const b = normCountry(delegateCountry);
  if (!a || !b) return false;
  if (a === b || a.includes(b) || b.includes(a)) return true;
  for (const grp of COUNTRY_ALIASES) {
    const nGrp = grp.map(normCountry);
    if (nGrp.some((g) => a.includes(g)) && nGrp.some((g) => b.includes(g))) return true;
  }
  return false;
}

function getCountryScope(auth: SupportAuthContext): string | null {
  if (auth.isOwner) return null;
  if (auth.user.countryScopedAccess && auth.user.delegateCountry?.trim()) {
    return auth.user.delegateCountry.trim();
  }
  return null;
}

export interface LinkableRecordOption {
  entityType: SupportLinkedRecordType;
  entityId: string;
  code: string;
  label: string;
  sublabel: string;
}

export function searchLinkableRecords(
  store: DatabaseState,
  auth: SupportAuthContext,
  queryRaw: string,
  typeFilter?: SupportLinkedRecordType | "ALL"
): LinkableRecordOption[] {
  const q = (queryRaw || "").trim().toLowerCase();
  const scope = getCountryScope(auth);
  const hideFinance = !auth.isOwner && Boolean(auth.user.fieldMasking?.hideFinancialAmounts);
  const hidePhones = !auth.isOwner && Boolean(auth.user.fieldMasking?.hideClientPhones);
  const results: LinkableRecordOption[] = [];

  const pushIfMatch = (item: LinkableRecordOption) => {
    if (
      !q ||
      item.code.toLowerCase().includes(q) ||
      item.label.toLowerCase().includes(q) ||
      item.sublabel.toLowerCase().includes(q)
    ) {
      results.push(item);
    }
  };

  if (!typeFilter || typeFilter === "ALL" || typeFilter === "REQUEST") {
    for (const r of store.requests) {
      if (scope && !r.lineItems.some((li) => matchesCountry(li.nationality, scope))) continue;
      const cust = store.customers.find((c) => c.id === r.customerId);
      const summary = r.lineItems.map((li) => `${li.profession} (${li.nationality})`).join("، ");
      pushIfMatch({
        entityType: "REQUEST",
        entityId: r.id,
        code: r.code,
        label: `${r.code} — ${cust?.fullName || "عميل"}`,
        sublabel: summary || r.status,
      });
    }
  }

  if (!typeFilter || typeFilter === "ALL" || typeFilter === "INVOICE") {
    for (const inv of store.invoices) {
      const cust = store.customers.find((c) => c.id === inv.customerId);
      const reqObj = store.requests.find((r) => r.id === inv.requestId);
      if (scope && reqObj && !reqObj.lineItems.some((li) => matchesCountry(li.nationality, scope))) continue;
      pushIfMatch({
        entityType: "INVOICE",
        entityId: inv.id,
        code: inv.code,
        label: `${inv.code} — ${cust?.fullName || "فاتورة عميل"}`,
        sublabel: hideFinance ? `${reqObj?.code || ""}` : `${inv.totalAmountSar.toLocaleString("en-US")} SAR · ${reqObj?.code || ""}`,
      });
    }
  }

  if (!typeFilter || typeFilter === "ALL" || typeFilter === "QUOTE") {
    for (const quo of store.quotes) {
      const cust = store.customers.find((c) => c.id === quo.customerId);
      const reqObj = store.requests.find((r) => r.id === quo.requestId);
      if (scope && reqObj && !reqObj.lineItems.some((li) => matchesCountry(li.nationality, scope))) continue;
      pushIfMatch({
        entityType: "QUOTE",
        entityId: quo.id,
        code: quo.code,
        label: `${quo.code} — ${cust?.fullName || "عرض سعر"}`,
        sublabel: hideFinance ? `${reqObj?.code || ""}` : `${quo.amountSar.toLocaleString("en-US")} SAR · ${reqObj?.code || ""}`,
      });
    }
  }

  if (!typeFilter || typeFilter === "ALL" || typeFilter === "CANDIDATE") {
    for (const cand of store.candidates) {
      if (scope && !matchesCountry(cand.nationality, scope)) continue;
      pushIfMatch({
        entityType: "CANDIDATE",
        entityId: cand.id,
        code: cand.code,
        label: `${cand.code} — ${cand.fullName}`,
        sublabel: `${cand.profession} · ${cand.nationality}`,
      });
    }
  }

  if (!typeFilter || typeFilter === "ALL" || typeFilter === "CUSTOMER") {
    for (const cust of store.customers) {
      pushIfMatch({
        entityType: "CUSTOMER",
        entityId: cust.id,
        code: cust.code,
        label: `${cust.code} — ${cust.fullName}`,
        sublabel: hidePhones ? cust.city || cust.customerType : `${cust.city || ""} · ${cust.phone}`,
      });
    }
  }

  if (!typeFilter || typeFilter === "ALL" || typeFilter === "OFFER") {
    for (const off of store.offers) {
      const reqObj = store.requests.find((r) => r.id === off.requestId);
      const cand = store.candidates.find((c) => c.id === off.candidateId);
      if (scope && cand && !matchesCountry(cand.nationality, scope)) continue;
      pushIfMatch({
        entityType: "OFFER",
        entityId: off.id,
        code: off.code,
        label: `${off.code} — ${cand?.fullName || "مرشح"}`,
        sublabel: `${reqObj?.code || ""} · ${off.status}`,
      });
    }
  }

  if (!typeFilter || typeFilter === "ALL" || typeFilter === "PROCEDURE") {
    for (const proc of store.procedures) {
      const cand = store.candidates.find((c) => c.id === proc.candidateId);
      if (scope && cand && !matchesCountry(cand.nationality, scope)) continue;
      const reqObj = store.requests.find((r) => r.id === proc.requestId);
      pushIfMatch({
        entityType: "PROCEDURE",
        entityId: proc.id,
        code: proc.code,
        label: `${proc.code} — ${cand?.fullName || "إجراء خارجي"}`,
        sublabel: `${reqObj?.code || ""} · ${proc.stage}`,
      });
    }
  }

  return results.slice(0, 40);
}

export function resolveLinkableRecord(
  store: DatabaseState,
  auth: SupportAuthContext,
  entityType: SupportLinkedRecordType,
  entityIdOrCode: string
): SupportLinkedRecord {
  const key = (entityIdOrCode || "").trim().toLowerCase();
  if (!key) throw new ValidationError("معرف السجل المرتبط مطلوب");
  const all = searchLinkableRecords(store, auth, "", entityType);
  const found = all.find(
    (item) => item.entityId.toLowerCase() === key || item.code.toLowerCase() === key
  );
  if (!found) {
    throw new ValidationError("السجل المحدد للربط غير موجود أو خارج نطاق الصلاحية");
  }
  return {
    entityType: found.entityType,
    entityId: found.entityId,
    code: found.code,
    label: found.label,
  };
}

export function attachSupportDocument(params: {
  store: DatabaseState;
  auth: SupportAuthContext;
  ticketId: string;
  fileName: string;
  contentBase64: string;
  ipAddress: string;
}): SupportAttachmentMeta {
  const { store, auth, ticketId, fileName, contentBase64, ipAddress } = params;
  const cleanName = (fileName || "").trim();
  const dotIdx = cleanName.lastIndexOf(".");
  const ext = dotIdx >= 0 ? cleanName.slice(dotIdx).toLowerCase() : "";
  const allowedMime = SUPPORT_ALLOWED_EXT_MIME[ext];
  const fallbackMime = resolveSafeMimeType(cleanName);
  if (!allowedMime || !fallbackMime) {
    throw new ValidationError("يسمح فقط بإرفاق صور (PNG, JPG, WEBP) أو ملفات PDF في تذاكر الدعم");
  }

  const normalizedB64 = (contentBase64 || "").replace(/^data:[^;]+;base64,/i, "").trim();
  if (!normalizedB64) {
    throw new ValidationError("محتوى الملف المرفق فارغ");
  }
  const buf = Buffer.from(normalizedB64, "base64");
  if (!buf.length || buf.length > MAX_SUPPORT_ATTACHMENT_BYTES) {
    throw new ValidationError("حجم الملف المرفق يجب أن يكون بين 1 بايت و 8 ميجابايت");
  }

  const now = new Date().toISOString();
  const doc: InternalProtectedDocument = {
    id: crypto.randomUUID(),
    entityType: "SUPPORT_TICKET",
    entityId: ticketId,
    docType: "SUPPORT_ATTACHMENT",
    category: "OTHER",
    fileName: cleanName.replace(/[/\\]/g, "_"),
    mimeType: allowedMime,
    sizeBytes: buf.length,
    contentSha256: crypto.createHash("sha256").update(buf).digest("hex"),
    contentBase64: normalizedB64,
    uploadedByUserId: auth.userId,
    createdAt: now,
  };
  store.documents.unshift(doc);
  store.documentAccessLogs.unshift({
    id: crypto.randomUUID(),
    documentId: doc.id,
    userId: auth.userId,
    userName: auth.user.fullName,
    action: "UPLOAD",
    ipAddress,
    createdAt: now,
  });

  return {
    id: doc.id,
    fileName: doc.fileName,
    mimeType: doc.mimeType,
    sizeBytes: doc.sizeBytes,
    uploadedByUserId: doc.uploadedByUserId,
    createdAt: doc.createdAt,
  };
}

export function enrichTicketWithAttachments(
  store: DatabaseState,
  ticket: SupportTicket
): SupportTicket {
  const docIds = new Set<string>(ticket.attachmentDocumentIds || []);
  for (const rep of ticket.replies || []) {
    if (rep.attachmentDocumentId) docIds.add(rep.attachmentDocumentId);
  }
  const attachments: SupportAttachmentMeta[] = [];
  for (const doc of store.documents) {
    if (doc.entityType === "SUPPORT_TICKET" && (doc.entityId === ticket.id || docIds.has(doc.id))) {
      attachments.push({
        id: doc.id,
        fileName: doc.fileName,
        mimeType: doc.mimeType,
        sizeBytes: doc.sizeBytes,
        uploadedByUserId: doc.uploadedByUserId,
        createdAt: doc.createdAt,
      });
    }
  }
  return {
    ...ticket,
    assignedToUserId: ticket.assignedToUserId ?? null,
    assignedToName: ticket.assignedToName ?? null,
    linkedRecord: ticket.linkedRecord ?? null,
    attachmentDocumentIds: Array.from(docIds),
    attachments,
    replies: Array.isArray(ticket.replies) ? ticket.replies : [],
    updatedAt: ticket.updatedAt || ticket.createdAt,
  };
}

export function notifyUrgentSupportTicket(params: {
  store: DatabaseState;
  ticket: SupportTicket;
  actorUserId: string;
  actorName: string;
  isEscalation: boolean;
}): void {
  const { store, ticket, actorUserId, actorName, isEscalation } = params;
  const gmRoleIds = new Set(
    store.roles
      .filter((r) => r.name === "General Manager" || r.name === "Operations Manager")
      .map((r) => r.id)
  );
  const recipients = store.users.filter((u) => {
    if (u.status !== "ACTIVE") return false;
    const isOwner = store.office.ownerId === u.id;
    const isGm = u.roleIds.some((rid) => gmRoleIds.has(rid));
    return isOwner || isGm;
  });

  // Notify Owner/GMs (or even if actor is GM, still notify Owner)
  const targets = recipients.filter((u) => u.id !== actorUserId);
  const effectiveTargets = targets.length > 0 ? targets : recipients;
  const now = new Date().toISOString();

  for (const user of effectiveTargets) {
    const notif: InAppNotification = {
      id: crypto.randomUUID(),
      userId: user.id,
      titleAr: isEscalation
        ? `تصعيد عاجل لتذكرة الدعم (${ticket.code})`
        : `تذكرة دعم عاجلة جديدة (${ticket.code})`,
      titleEn: isEscalation
        ? `Urgent Support Escalation (${ticket.code})`
        : `New Urgent Support Ticket (${ticket.code})`,
      bodyAr: `${isEscalation ? "تم تصعيد التذكرة كعاجلة" : "تم فتح تذكرة عاجلة"} بواسطة ${actorName}: «${ticket.title}»${
        ticket.linkedRecord ? ` — السجل المرتبط: ${ticket.linkedRecord.code}` : ""
      }.`,
      bodyEn: `${isEscalation ? "Ticket escalated to urgent" : "Urgent ticket opened"} by ${actorName}: "${ticket.title}"${
        ticket.linkedRecord ? ` — Linked: ${ticket.linkedRecord.code}` : ""
      }.`,
      priority: "URGENT",
      category: "SUPPORT_URGENT_TICKET",
      linkedSection: "support",
      isRead: false,
      isSystemSmartAlert: true,
      sourceKey: `support-urgent-${ticket.id}-${isEscalation ? "esc" : "open"}-${user.id}`,
      actionTarget: {
        section: "support",
        highlight: ticket.code,
      },
      createdAt: now,
    };
    store.notifications.unshift(notif);
  }
}

export function notifyTicketCreatorOnUpdate(params: {
  store: DatabaseState;
  ticket: SupportTicket;
  kind: "REPLY" | "RESOLVED";
  actorUserId: string;
  actorName: string;
  previewText?: string | null;
}): void {
  const { store, ticket, kind, actorUserId, actorName, previewText } = params;
  if (!ticket.createdByUserId || ticket.createdByUserId === actorUserId) return;
  const creator = store.users.find((u) => u.id === ticket.createdByUserId && u.status === "ACTIVE");
  if (!creator) return;

  const now = new Date().toISOString();
  const notif: InAppNotification = {
    id: crypto.randomUUID(),
    userId: creator.id,
    titleAr:
      kind === "RESOLVED"
        ? `تم حل وإغلاق تذكرتك (${ticket.code})`
        : `رد جديد على تذكرة الدعم (${ticket.code})`,
    titleEn:
      kind === "RESOLVED"
        ? `Your Support Ticket Was Resolved (${ticket.code})`
        : `New Reply on Support Ticket (${ticket.code})`,
    bodyAr:
      kind === "RESOLVED"
        ? `قام ${actorName} بإغلاق التذكرة «${ticket.title}» كمحلولة.${previewText ? ` الملاحظة: ${previewText}` : ""}`
        : `أضاف ${actorName} رداً على التذكرة «${ticket.title}»${previewText ? `: «${previewText.slice(0, 110)}»` : "."}`,
    bodyEn:
      kind === "RESOLVED"
        ? `${actorName} marked ticket "${ticket.title}" as resolved.${previewText ? ` Note: ${previewText}` : ""}`
        : `${actorName} replied to ticket "${ticket.title}"${previewText ? `: "${previewText.slice(0, 110)}"` : "."}`,
    priority: kind === "RESOLVED" ? "HIGH" : "MEDIUM",
    category: kind === "RESOLVED" ? "SUPPORT_TICKET_RESOLVED" : "SUPPORT_TICKET_REPLY",
    linkedSection: "support",
    isRead: false,
    isSystemSmartAlert: true,
    actionTarget: {
      section: "support",
      highlight: ticket.code,
    },
    createdAt: now,
  };
  store.notifications.unshift(notif);
}
