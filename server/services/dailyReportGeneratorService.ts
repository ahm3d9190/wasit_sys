import crypto from "crypto";
import {
  ALL_DAILY_REPORT_FORMATS,
  ALL_DAILY_REPORT_ITEM_IDS,
  DAILY_REPORT_CATALOG,
  type DailyAutomationTrigger,
  type DailyReportChannel,
  type DailyReportChannelDelivery,
  type DailyReportFormat,
  type DailyReportLanguageMode,
  type DailyReportPayload,
  type DailyReportRenderedMetric,
  type DailyReportRunRecord,
  type DailyReportSectionBlock,
  type DailyReportSectionKey,
} from "../../src/shared/dailyReportsTypes.ts";
import type { InAppNotification } from "../../src/shared/types.ts";
import { appendAuditLog, getStore, saveStore, type DatabaseState } from "../store.ts";
import {
  ensureDailyReportConfig,
  getRiyadhDateYmd,
  getRiyadhTimeHm,
  runDailyBackupSnapshot,
} from "./dailyBackupService.ts";
import { renderDailyReportPdfBase64 } from "./dailyReportPdfService.ts";
import { validateSafeOutboundHttpUrl } from "../core/security/serverHardening.ts";
import type { RecruitmentRequest } from "../../src/shared/types.ts";

function computeRequestTotalQuantity(req: RecruitmentRequest): number {
  return (req.lineItems || []).reduce((acc, li) => acc + (li.quantities?.erq ?? li.quantities?.orq ?? 0), 0);
}

function computeRequestFulfilledCount(req: RecruitmentRequest): number {
  return (req.lineItems || []).reduce((acc, li) => acc + (li.quantities?.dhq ?? 0), 0);
}

function computeRequestRemainingRuq(req: RecruitmentRequest): number {
  return (req.lineItems || []).reduce((acc, li) => acc + Math.max(0, li.quantities?.ruq ?? 0), 0);
}

function formatSar(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return `${Math.round(safe).toLocaleString("en-US")} SAR`;
}

function formatSarAr(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return `${Math.round(safe).toLocaleString("en-US")} ر.س`;
}

function escapeHtml(raw: string): string {
  return String(raw || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function escapeCsvCell(val: string | number | undefined | null): string {
  const str = String(val ?? "");
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function isSameRiyadhDate(iso: string | null | undefined, targetYmd: string): boolean {
  if (!iso) return false;
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return false;
  return getRiyadhDateYmd(dt) === targetYmd;
}

function buildSectionMetrics(
  store: DatabaseState,
  sectionKey: DailyReportSectionKey,
  selectedSet: Set<string>,
  dateYmd: string
): DailyReportRenderedMetric[] {
  const metrics: DailyReportRenderedMetric[] = [];
  const nowMs = Date.now();
  const customersById = new Map(store.customers.map((c) => [c.id, c]));
  const requestsById = new Map(store.requests.map((r) => [r.id, r]));

  if (sectionKey === "candidates") {
    const activeCandidates = store.candidates;

    if (selectedSet.has("candidates.new_profiles")) {
      const addedToday = activeCandidates.filter((c) => isSameRiyadhDate(c.createdAt, dateYmd));
      metrics.push({
        itemId: "candidates.new_profiles",
        section: "candidates",
        labelAr: "ملفات المرشحين الجديدة اليوم",
        labelEn: "New Candidate Profiles Today",
        primaryValue: `${addedToday.length}`,
        secondaryValue: `إجمالي النشطين: ${activeCandidates.length}`,
        rows: addedToday.slice(0, 12).map((c) => ({
          code: c.code,
          titleAr: `${c.fullName} (${c.nationality || "—"})`,
          titleEn: `${c.fullName} (${c.nationality || "—"})`,
          value: c.status,
          note: c.profession || undefined,
        })),
      });
    }

    if (selectedSet.has("candidates.status_breakdown")) {
      const statusCounts = new Map<string, number>();
      for (const c of activeCandidates) {
        statusCounts.set(c.status, (statusCounts.get(c.status) || 0) + 1);
      }
      const statusLabels: Record<string, [string, string]> = {
        NEW: ["ملفات جديدة", "New"],
        UNDER_REVIEW: ["قيد المراجعة", "Under Review"],
        INTERVIEWED_INTERNALLY: ["مقابلة داخلية", "Internal Interview"],
        AVAILABLE_FOR_MATCHING: ["جاهز للمطابقة", "Available for Matching"],
        RESERVED: ["محجوز", "Reserved"],
        HIRED: ["تم التوظيف", "Hired"],
        REJECTED_INTERNALLY: ["مرفوض داخلياً", "Rejected Internally"],
        WITHDRAWN: ["منسحب", "Withdrawn"],
      };
      metrics.push({
        itemId: "candidates.status_breakdown",
        section: "candidates",
        labelAr: "توزيع حالات المرشحين",
        labelEn: "Candidate Status Breakdown",
        primaryValue: `${activeCandidates.length} ملف`,
        rows: Array.from(statusCounts.entries()).map(([status, cnt]) => ({
          titleAr: statusLabels[status]?.[0] || status,
          titleEn: statusLabels[status]?.[1] || status,
          value: `${cnt}`,
        })),
      });
    }

    if (selectedSet.has("candidates.ready_matched")) {
      const ready = activeCandidates.filter((c) => c.status === "AVAILABLE_FOR_MATCHING");
      const reserved = activeCandidates.filter((c) => c.status === "RESERVED");
      metrics.push({
        itemId: "candidates.ready_matched",
        section: "candidates",
        labelAr: "الجاهز للمطابقة والمحجوز حالياً",
        labelEn: "Ready for Matching & Reserved",
        primaryValue: `${ready.length} متاح | ${reserved.length} محجوز`,
        rows: ready.slice(0, 10).map((c) => ({
          code: c.code,
          titleAr: `${c.fullName} — ${c.nationality}`,
          titleEn: `${c.fullName} — ${c.nationality}`,
          value: c.profession,
        })),
      });
    }

    if (selectedSet.has("candidates.archived_rejected")) {
      const rejected = activeCandidates.filter(
        (c) => c.status === "REJECTED_INTERNALLY" || c.status === "WITHDRAWN"
      );
      const deletedCount = (store.recycleBin || []).filter((r) => r.entityType === "CANDIDATE").length;
      metrics.push({
        itemId: "candidates.archived_rejected",
        section: "candidates",
        labelAr: "المرفوض والمخفي والمؤرشف",
        labelEn: "Rejected, Hidden & Archived",
        primaryValue: `${rejected.length} مرفوض/منسحب`,
        secondaryValue: `في سلة المحذوفات: ${deletedCount}`,
        rows: rejected.slice(0, 8).map((c) => ({
          code: c.code,
          titleAr: c.fullName,
          titleEn: c.fullName,
          value: c.status,
        })),
      });
    }
  }

  if (sectionKey === "customersRequests") {
    const activeCustomers = store.customers;
    const activeReqs = store.requests;

    if (selectedSet.has("customersRequests.new_customers")) {
      const todayCustomers = activeCustomers.filter((c) => isSameRiyadhDate(c.createdAt, dateYmd));
      metrics.push({
        itemId: "customersRequests.new_customers",
        section: "customersRequests",
        labelAr: "العملاء الجدد اليوم",
        labelEn: "New Customers Added Today",
        primaryValue: `${todayCustomers.length} اليوم`,
        secondaryValue: `إجمالي العملاء: ${activeCustomers.length}`,
        rows: todayCustomers.slice(0, 12).map((c) => ({
          code: c.code,
          titleAr: c.fullName,
          titleEn: c.fullName,
          value: c.city || "—",
          note: c.customerType,
        })),
      });
    }

    if (selectedSet.has("customersRequests.active_requests")) {
      const openReqs = activeReqs.filter((r) =>
        ["OPEN", "IN_PROGRESS", "PARTIALLY_FULFILLED"].includes(r.status)
      );
      const completedReqs = activeReqs.filter((r) => r.status === "COMPLETED");
      metrics.push({
        itemId: "customersRequests.active_requests",
        section: "customersRequests",
        labelAr: "طلبات الاستقدام النشطة والمنفذة",
        labelEn: "Active & Fulfilled Requests",
        primaryValue: `${openReqs.length} نشط | ${completedReqs.length} مكتمل`,
        rows: openReqs.slice(0, 12).map((r) => {
          const cust = customersById.get(r.customerId);
          const total = computeRequestTotalQuantity(r);
          const done = computeRequestFulfilledCount(r);
          return {
            code: r.code,
            titleAr: cust?.fullName || r.customerId,
            titleEn: cust?.fullName || r.customerId,
            value: `${done}/${total} (${r.status})`,
          };
        }),
      });
    }

    if (selectedSet.has("customersRequests.overdue_requests")) {
      const staleThresholdMs = 7 * 24 * 60 * 60 * 1000;
      const overdue = activeReqs.filter((r) => {
        if (!["OPEN", "IN_PROGRESS", "PARTIALLY_FULFILLED"].includes(r.status)) return false;
        const refMs = Date.parse(r.updatedAt || r.createdAt);
        return Number.isFinite(refMs) && nowMs - refMs > staleThresholdMs;
      });
      metrics.push({
        itemId: "customersRequests.overdue_requests",
        section: "customersRequests",
        labelAr: "الطلبات المتأخرة أو المعلقة",
        labelEn: "Overdue & Stalled Requests",
        primaryValue: `${overdue.length} طلب متأخر (> 7 أيام)`,
        rows: overdue.slice(0, 12).map((r) => {
          const cust = customersById.get(r.customerId);
          const days = Math.floor((nowMs - Date.parse(r.updatedAt || r.createdAt)) / 86_400_000);
          return {
            code: r.code,
            titleAr: cust?.fullName || r.customerId,
            titleEn: cust?.fullName || r.customerId,
            value: `${days}d`,
          };
        }),
      });
    }

    if (selectedSet.has("customersRequests.open_ruq")) {
      const openReqs = activeReqs.filter((r) =>
        ["OPEN", "IN_PROGRESS", "PARTIALLY_FULFILLED"].includes(r.status)
      );
      let totalRemaining = 0;
      const reqRows: DailyReportRenderedMetric["rows"] = [];
      for (const r of openReqs) {
        const rem = computeRequestRemainingRuq(r);
        totalRemaining += rem;
        if (rem > 0) {
          const cust = customersById.get(r.customerId);
          reqRows.push({
            code: r.code,
            titleAr: cust?.fullName || r.customerId,
            titleEn: cust?.fullName || r.customerId,
            value: `${rem} شاغر`,
          });
        }
      }
      metrics.push({
        itemId: "customersRequests.open_ruq",
        section: "customersRequests",
        labelAr: "الكميات المتبقية المفتوحة (RUQ)",
        labelEn: "Remaining Open Units (RUQ)",
        primaryValue: `${totalRemaining} شاغر مفتوح`,
        rows: reqRows.slice(0, 12),
      });
    }
  }

  if (sectionKey === "matchingInterviews") {
    if (selectedSet.has("matchingInterviews.offers_activity")) {
      const activeOffers = store.offers.filter((o) => o.status === "OFFERED" || o.status === "INTERVIEW_SCHEDULED");
      const acceptedOffers = store.offers.filter((o) => o.status === "ACCEPTED_BY_CUSTOMER" || o.status === "COMPLETED");
      const rejectedOffers = store.offers.filter((o) => o.status === "REJECTED_BY_CUSTOMER" || o.status === "EXPIRED");
      metrics.push({
        itemId: "matchingInterviews.offers_activity",
        section: "matchingInterviews",
        labelAr: "العروض المرسلة والمقبولة والمنتهية",
        labelEn: "Offers Sent, Accepted & Expiring",
        primaryValue: `${activeOffers.length} نشط | ${acceptedOffers.length} مقبول | ${rejectedOffers.length} مرفوض/منتهي`,
        rows: activeOffers.slice(0, 10).map((o) => ({
          code: o.code,
          titleAr: customersById.get(o.customerId)?.fullName || o.customerId,
          titleEn: customersById.get(o.customerId)?.fullName || o.customerId,
          value: o.status,
        })),
      });
    }

    if (selectedSet.has("matchingInterviews.reservations_summary")) {
      const activeRes = store.reservations.filter((r) => r.status === "ACTIVE");
      const hiredRes = store.reservations.filter((r) => r.status === "COMPLETED_HIRED");
      metrics.push({
        itemId: "matchingInterviews.reservations_summary",
        section: "matchingInterviews",
        labelAr: "الحجوزات النشطة وبانتظار الاعتماد",
        labelEn: "Active & Pending Reservations",
        primaryValue: `${activeRes.length} نشط | ${hiredRes.length} مكتمل`,
        rows: activeRes.slice(0, 10).map((r) => ({
          code: r.code,
          titleAr: customersById.get(r.customerId)?.fullName || r.customerId,
          titleEn: customersById.get(r.customerId)?.fullName || r.customerId,
          value: r.status,
        })),
      });
    }

    if (selectedSet.has("matchingInterviews.today_interviews")) {
      const scheduledAttempts = store.interviews.flatMap((inv) =>
        inv.attempts
          .filter((a) => a.status === "SCHEDULED" || a.status === "RESCHEDULED")
          .map((a) => ({ inv, attempt: a }))
      );
      const todayAttempts = scheduledAttempts.filter((x) =>
        isSameRiyadhDate(x.attempt.scheduledAt, dateYmd)
      );
      metrics.push({
        itemId: "matchingInterviews.today_interviews",
        section: "matchingInterviews",
        labelAr: "مقابلات اليوم والمجدولة قريباً",
        labelEn: "Today's & Upcoming Interviews",
        primaryValue: `${todayAttempts.length} اليوم | ${scheduledAttempts.length} مجدول`,
        rows: scheduledAttempts.slice(0, 10).map((x) => ({
          titleAr: customersById.get(x.inv.customerId)?.fullName || x.inv.customerId,
          titleEn: customersById.get(x.inv.customerId)?.fullName || x.inv.customerId,
          value: x.attempt.scheduledAt.slice(0, 16).replace("T", " "),
        })),
      });
    }

    if (selectedSet.has("matchingInterviews.pending_outcomes")) {
      const overdueOutcomes = store.interviews.flatMap((inv) =>
        inv.attempts
          .filter((a) => {
            if (a.status === "PENDING_DECISION") return true;
            if (a.status === "SCHEDULED" || a.status === "RESCHEDULED") {
              const schedMs = Date.parse(a.scheduledAt);
              return Number.isFinite(schedMs) && schedMs < nowMs;
            }
            return false;
          })
          .map((a) => ({ inv, attempt: a }))
      );
      metrics.push({
        itemId: "matchingInterviews.pending_outcomes",
        section: "matchingInterviews",
        labelAr: "المقابلات بانتظار تسجيل النتيجة",
        labelEn: "Interviews Awaiting Outcome",
        primaryValue: `${overdueOutcomes.length} بانتظار النتيجة`,
        rows: overdueOutcomes.slice(0, 10).map((x) => ({
          titleAr: customersById.get(x.inv.customerId)?.fullName || x.inv.customerId,
          titleEn: customersById.get(x.inv.customerId)?.fullName || x.inv.customerId,
          value: x.attempt.status,
        })),
      });
    }
  }

  if (sectionKey === "externalProcedures") {
    const procs = store.procedures;

    if (selectedSet.has("externalProcedures.stage_pipeline")) {
      const counts = new Map<string, number>();
      for (const p of procs) {
        counts.set(p.stage, (counts.get(p.stage) || 0) + 1);
      }
      metrics.push({
        itemId: "externalProcedures.stage_pipeline",
        section: "externalProcedures",
        labelAr: "توزيع مراحل الإجراءات الخارجية",
        labelEn: "External Stage Pipeline",
        primaryValue: `${procs.length} ملف خارجي`,
        rows: Array.from(counts.entries()).map(([stage, count]) => ({
          titleAr: stage,
          titleEn: stage,
          value: `${count}`,
        })),
      });
    }

    if (selectedSet.has("externalProcedures.arrivals_handovers")) {
      const pendingHandover = procs.filter((p) => p.stage === "ARRIVED_PENDING_HANDOVER");
      const handedOver = procs.filter((p) => p.stage === "HANDED_OVER");
      metrics.push({
        itemId: "externalProcedures.arrivals_handovers",
        section: "externalProcedures",
        labelAr: "الوصول والتسليم الرسمي (HIRED)",
        labelEn: "Arrivals & Official Handovers",
        primaryValue: `${pendingHandover.length} بانتظار التسليم | ${handedOver.length} مكتمل`,
        rows: pendingHandover.slice(0, 10).map((p) => ({
          code: p.code,
          titleAr: customersById.get(p.customerId)?.fullName || p.customerId,
          titleEn: customersById.get(p.customerId)?.fullName || p.customerId,
          value: p.flightNumber || p.stage,
        })),
      });
    }

    if (selectedSet.has("externalProcedures.sla_delays")) {
      const thresholdMs = 5 * 24 * 60 * 60 * 1000;
      const delayed = procs.filter((p) => {
        if (["HANDED_OVER", "FILE_CANCELLED", "CANCELLED"].includes(p.stage)) return false;
        const ms = Date.parse(p.updatedAt || p.createdAt);
        return Number.isFinite(ms) && nowMs - ms > thresholdMs;
      });
      metrics.push({
        itemId: "externalProcedures.sla_delays",
        section: "externalProcedures",
        labelAr: "تأخرات المراحل وتنبيهات المندوبين",
        labelEn: "SLA Delays & Delegate Alerts",
        primaryValue: `${delayed.length} ملف متأخر (> 5 أيام)`,
        rows: delayed.slice(0, 10).map((p) => ({
          code: p.code,
          titleAr: `${p.stage}`,
          titleEn: `${p.stage}`,
          value: `${Math.floor((nowMs - Date.parse(p.updatedAt || p.createdAt)) / 86_400_000)}d`,
        })),
      });
    }

    if (selectedSet.has("externalProcedures.cancellations_rescue")) {
      const cancelled = procs.filter(
        (p) => p.stage === "FILE_CANCELLED" || p.stage === "CANCELLED" || p.stage === "MEDICAL_FAILED"
      );
      metrics.push({
        itemId: "externalProcedures.cancellations_rescue",
        section: "externalProcedures",
        labelAr: "الإلغاءات وطلبات الإنقاذ",
        labelEn: "Cancellations & Order Rescue",
        primaryValue: `${cancelled.length} ملف ملغى/مرفوض طبياً`,
        rows: cancelled.slice(0, 10).map((p) => ({
          code: p.code,
          titleAr: customersById.get(p.customerId)?.fullName || p.customerId,
          titleEn: customersById.get(p.customerId)?.fullName || p.customerId,
          value: p.stage,
        })),
      });
    }
  }

  if (sectionKey === "accounts") {
    const validInvoices = store.invoices.filter((i) => i.status !== "VOIDED" && i.status !== "REFUNDED");
    const unpaidInvoices = validInvoices
      .map((inv) => ({
        inv,
        remaining: Math.max(0, (inv.totalAmountSar || 0) - (inv.paidAmountSar || 0)),
      }))
      .filter((x) => x.remaining > 0.01);

    if (selectedSet.has("accounts.receivables_debt")) {
      const totalReceivables = unpaidInvoices.reduce((acc, x) => acc + x.remaining, 0);
      metrics.push({
        itemId: "accounts.receivables_debt",
        section: "accounts",
        labelAr: "المديونية (الذمم المستحقة على العملاء)",
        labelEn: "Receivables / Client Debt",
        primaryValue: formatSarAr(totalReceivables),
        secondaryValue: `${unpaidInvoices.length} فاتورة ذات رصيد متبقٍ`,
        rows: unpaidInvoices
          .sort((a, b) => b.remaining - a.remaining)
          .slice(0, 20)
          .map(({ inv, remaining }) => {
            const cust = customersById.get(inv.customerId);
            const reqObj = requestsById.get(inv.requestId);
            return {
              code: inv.code,
              titleAr: `${cust?.fullName || inv.customerId}${reqObj ? ` (${reqObj.code})` : ""}`,
              titleEn: `${cust?.fullName || inv.customerId}${reqObj ? ` (${reqObj.code})` : ""}`,
              value: formatSar(remaining),
              note: `إجمالي ${formatSar(inv.totalAmountSar)} | مدفوع ${formatSar(inv.paidAmountSar)} | الاستحقاق ${inv.dueDate?.slice(0, 10) || "—"}`,
            };
          }),
      });
    }

    if (selectedSet.has("accounts.overdue_invoices")) {
      const overdue = unpaidInvoices.filter(({ inv }) => {
        const dueMs = Date.parse(inv.dueDate);
        return Number.isFinite(dueMs) && dueMs < nowMs;
      });
      const overdueTotal = overdue.reduce((acc, x) => acc + x.remaining, 0);
      metrics.push({
        itemId: "accounts.overdue_invoices",
        section: "accounts",
        labelAr: "الفواتير المتأخرة عن السداد",
        labelEn: "Overdue Invoices",
        primaryValue: `${overdue.length} فاتورة (${formatSarAr(overdueTotal)})`,
        rows: overdue.slice(0, 15).map(({ inv, remaining }) => ({
          code: inv.code,
          titleAr: customersById.get(inv.customerId)?.fullName || inv.customerId,
          titleEn: customersById.get(inv.customerId)?.fullName || inv.customerId,
          value: formatSar(remaining),
          note: `استحقاق: ${inv.dueDate?.slice(0, 10) || "—"}`,
        })),
      });
    }

    if (selectedSet.has("accounts.collections_payments")) {
      const validPayments = store.payments.filter((p) => !p.isReversal && p.paymentType !== "REFUND");
      const todayPayments = validPayments.filter((p) => isSameRiyadhDate(p.createdAt, dateYmd));
      const todaySum = todayPayments.reduce((acc, p) => acc + (p.amountSar || 0), 0);
      const totalSum = validPayments.reduce((acc, p) => acc + (p.amountSar || 0), 0);
      metrics.push({
        itemId: "accounts.collections_payments",
        section: "accounts",
        labelAr: "التحصيل والمدفوعات وسندات القبض",
        labelEn: "Collections, Payments & Receipts",
        primaryValue: `اليوم: ${formatSarAr(todaySum)}`,
        secondaryValue: `الإجمالي التراكمي: ${formatSarAr(totalSum)} (${validPayments.length} دفعة)`,
        rows: todayPayments.slice(0, 12).map((p) => ({
          code: p.code,
          titleAr: customersById.get(p.customerId)?.fullName || p.customerId,
          titleEn: customersById.get(p.customerId)?.fullName || p.customerId,
          value: formatSar(p.amountSar),
          note: p.method,
        })),
      });
    }

    if (selectedSet.has("accounts.expenses")) {
      const validExpenses = store.expenses.filter(
        (e) => !e.isReversal && e.approvalStatus !== "REJECTED"
      );
      const todayExpenses = validExpenses.filter((e) => isSameRiyadhDate(e.createdAt, dateYmd));
      const todaySum = todayExpenses.reduce((acc, e) => acc + (e.amountSar || 0), 0);
      const totalSum = validExpenses.reduce((acc, e) => acc + (e.amountSar || 0), 0);
      metrics.push({
        itemId: "accounts.expenses",
        section: "accounts",
        labelAr: "المصروفات التشغيلية وسندات الصرف",
        labelEn: "Operational Expenses & Disbursements",
        primaryValue: `اليوم: ${formatSarAr(todaySum)}`,
        secondaryValue: `الإجمالي التراكمي: ${formatSarAr(totalSum)} (${validExpenses.length} سند)`,
        rows: validExpenses.slice(0, 10).map((e) => ({
          code: e.code,
          titleAr: e.description || e.category,
          titleEn: e.description || e.category,
          value: formatSar(e.amountSar),
        })),
      });
    }

    if (selectedSet.has("accounts.quotes_summary")) {
      const acceptedQuotes = store.quotes.filter((q) => q.status === "ACCEPTED");
      const openQuotes = store.quotes.filter((q) => q.status === "SENT" || q.status === "DRAFT");
      const acceptedTotal = acceptedQuotes.reduce((acc, q) => acc + (q.amountSar || 0), 0);
      metrics.push({
        itemId: "accounts.quotes_summary",
        section: "accounts",
        labelAr: "عروض الأسعار المالية",
        labelEn: "Financial Quotes Summary",
        primaryValue: `${store.quotes.length} عرض | ${acceptedQuotes.length} معتمد`,
        secondaryValue: `قيمة المعتمد: ${formatSarAr(acceptedTotal)} | قيد المتابعة: ${openQuotes.length}`,
        rows: store.quotes.slice(0, 10).map((q) => ({
          code: q.code,
          titleAr: customersById.get(q.customerId)?.fullName || q.customerId,
          titleEn: customersById.get(q.customerId)?.fullName || q.customerId,
          value: `${formatSar(q.amountSar)} (${q.status})`,
        })),
      });
    }

    if (selectedSet.has("accounts.cash_surplus")) {
      const totalCollected = store.payments
        .filter((p) => !p.isReversal && p.paymentType !== "REFUND")
        .reduce((acc, p) => acc + (p.amountSar || 0), 0);
      const totalExpenses = store.expenses
        .filter((e) => !e.isReversal && e.approvalStatus !== "REJECTED")
        .reduce((acc, e) => acc + (e.amountSar || 0), 0);
      const netSurplus = totalCollected - totalExpenses;
      metrics.push({
        itemId: "accounts.cash_surplus",
        section: "accounts",
        labelAr: "صافي الفائض النقدي التشغيلي",
        labelEn: "Net Operational Cash Surplus",
        primaryValue: formatSarAr(netSurplus),
        secondaryValue: `المتحصلات: ${formatSarAr(totalCollected)} − المصروفات: ${formatSarAr(totalExpenses)}`,
        rows: [
          {
            titleAr: "إجمالي المتحصلات المعتمدة",
            titleEn: "Total Approved Receipts",
            value: formatSar(totalCollected),
          },
          {
            titleAr: "إجمالي المصروفات التشغيلية",
            titleEn: "Total Operational Expenses",
            value: formatSar(totalExpenses),
          },
          {
            titleAr: "صافي الفائض التقديري",
            titleEn: "Estimated Net Cash Surplus",
            value: formatSar(netSurplus),
          },
        ],
      });
    }
  }

  if (sectionKey === "whatsappAlerts") {
    const waAccounts = store.whatsappAccounts || [];
    const waChats = store.whatsappChats || [];
    const waMsgs = store.whatsappMessages || [];
    const waFollowups = store.whatsappFollowupTasks || [];
    const waPromises = store.whatsappPaymentPromises || [];

    if (selectedSet.has("whatsappAlerts.messages_activity")) {
      const todayMsgs = waMsgs.filter((m) => isSameRiyadhDate(m.createdAt, dateYmd));
      const connectedCount = waAccounts.filter((a) => a.status === "CONNECTED").length;
      metrics.push({
        itemId: "whatsappAlerts.messages_activity",
        section: "whatsappAlerts",
        labelAr: "نشاط رسائل واتساب اليومية",
        labelEn: "Daily WhatsApp Message Activity",
        primaryValue: `${todayMsgs.length} رسالة اليوم`,
        secondaryValue: `حسابات متصلة: ${connectedCount}/${waAccounts.length}`,
        rows: [],
      });
    }

    if (selectedSet.has("whatsappAlerts.unread_threads")) {
      const unreadThreads = waChats.filter((c) => (c.unreadCount || 0) > 0);
      metrics.push({
        itemId: "whatsappAlerts.unread_threads",
        section: "whatsappAlerts",
        labelAr: "المحادثات غير المقروءة والمعلقة",
        labelEn: "Unread & Pending Threads",
        primaryValue: `${unreadThreads.length} محادثة غير مقروءة`,
        rows: unreadThreads.slice(0, 10).map((c) => ({
          titleAr: c.displayName || c.phone,
          titleEn: c.displayName || c.phone,
          value: `${c.unreadCount} unread`,
        })),
      });
    }

    if (selectedSet.has("whatsappAlerts.followups_promises")) {
      const openTasks = waFollowups.filter((t) => t.status !== "COMPLETED" && t.status !== "CANCELLED");
      const openPromises = waPromises.filter(
        (p) => p.status === "PENDING" || p.status === "PARTIALLY_FULFILLED" || p.status === "BROKEN"
      );
      metrics.push({
        itemId: "whatsappAlerts.followups_promises",
        section: "whatsappAlerts",
        labelAr: "متابعات ووعود السداد عبر واتساب",
        labelEn: "WhatsApp Follow-ups & Payment Promises",
        primaryValue: `${openTasks.length} متابعة | ${openPromises.length} وعد سداد`,
        rows: [],
      });
    }

    if (selectedSet.has("whatsappAlerts.critical_alerts")) {
      const urgentNotifs = store.notifications.filter(
        (n) => !n.isRead && (n.priority === "URGENT" || n.priority === "HIGH")
      );
      metrics.push({
        itemId: "whatsappAlerts.critical_alerts",
        section: "whatsappAlerts",
        labelAr: "تنبيهات الإدارة ومهام النظام",
        labelEn: "Critical System Alerts & Tasks",
        primaryValue: `${urgentNotifs.length} تنبيه عاجل/هام غير مقروء`,
        rows: urgentNotifs.slice(0, 10).map((n) => ({
          titleAr: n.titleAr,
          titleEn: n.titleEn,
          value: n.priority,
        })),
      });
    }
  }

  return metrics;
}

export function buildDailyReportPayload(params: {
  selectedItems: string[];
  reportCode: string;
  dateYmd: string;
  recipientName: string;
}): DailyReportPayload {
  const store = getStore();
  const validIds = new Set(ALL_DAILY_REPORT_ITEM_IDS);
  const selectedFiltered = Array.from(
    new Set((params.selectedItems || []).filter((id) => validIds.has(id)))
  );
  const selectedSet = new Set(selectedFiltered);

  const sections: DailyReportSectionBlock[] = [];
  for (const catalogSection of DAILY_REPORT_CATALOG) {
    const metrics = buildSectionMetrics(store, catalogSection.key, selectedSet, params.dateYmd);
    if (metrics.length > 0) {
      sections.push({
        section: catalogSection.key,
        labelAr: catalogSection.labelAr,
        labelEn: catalogSection.labelEn,
        selectedItemCount: metrics.length,
        totalCatalogItemCount: catalogSection.items.length,
        metrics,
      });
    }
  }

  return {
    reportCode: params.reportCode,
    generatedAt: new Date().toISOString(),
    dateYmd: params.dateYmd,
    officeNameAr: store.office?.nameAr || "مكتب وسيط للاستقدام",
    officeNameEn: store.office?.nameEn || "WASIT Recruitment Office",
    ownerName: params.recipientName || store.office?.managerName || "مالك المكتب",
    selectedItems: selectedFiltered,
    omittedSectionsCount: DAILY_REPORT_CATALOG.length - sections.length,
    sections,
  };
}

function buildSummaryText(payload: DailyReportPayload, lang: DailyReportLanguageMode): string {
  const lines: string[] = [];
  if (lang === "EN") {
    lines.push(`Daily Executive Report — ${payload.officeNameEn}`);
    lines.push(`Code: ${payload.reportCode} | Date: ${payload.dateYmd}`);
    lines.push(`Scope: ${payload.selectedItems.length} selected items across ${payload.sections.length} section(s)`);
    lines.push("");
    for (const sec of payload.sections) {
      lines.push(`[${sec.labelEn}] (${sec.selectedItemCount}/${sec.totalCatalogItemCount})`);
      for (const m of sec.metrics) {
        lines.push(`- ${m.labelEn}: ${m.primaryValue}${m.secondaryValue ? ` (${m.secondaryValue})` : ""}`);
      }
      lines.push("");
    }
    return lines.join("\n").trim();
  }

  lines.push(`📊 التقرير اليومي — ${payload.officeNameAr}`);
  lines.push(`المرجع: ${payload.reportCode} | التاريخ: ${payload.dateYmd}`);
  lines.push(`النطاق المحدد: ${payload.selectedItems.length} بند ضمن ${payload.sections.length} قسم`);
  lines.push("");
  for (const sec of payload.sections) {
    lines.push(`▪ ${sec.labelAr} (${sec.selectedItemCount}/${sec.totalCatalogItemCount})`);
    for (const m of sec.metrics) {
      lines.push(`  • ${m.labelAr}: ${m.primaryValue}${m.secondaryValue ? ` (${m.secondaryValue})` : ""}`);
      for (const r of m.rows.slice(0, 5)) {
        lines.push(`     - ${r.code ? `[${r.code}] ` : ""}${r.titleAr}: ${r.value}`);
      }
    }
    lines.push("");
  }
  return lines.join("\n").trim();
}

function buildCsvText(payload: DailyReportPayload): string {
  const header = ["Section_AR", "Section_EN", "Metric_ID", "Metric_AR", "Primary_Value", "Detail_Code", "Detail_Title", "Detail_Value", "Note"];
  const lines = [header.map(escapeCsvCell).join(",")];

  for (const sec of payload.sections) {
    for (const m of sec.metrics) {
      lines.push(
        [
          sec.labelAr,
          sec.labelEn,
          m.itemId,
          m.labelAr,
          m.primaryValue,
          "",
          "",
          "",
          m.secondaryValue || "",
        ]
          .map(escapeCsvCell)
          .join(",")
      );
      for (const r of m.rows) {
        lines.push(
          [
            sec.labelAr,
            sec.labelEn,
            m.itemId,
            m.labelAr,
            m.primaryValue,
            r.code || "",
            r.titleAr,
            r.value,
            r.note || "",
          ]
            .map(escapeCsvCell)
            .join(",")
        );
      }
    }
  }
  return "\uFEFF" + lines.join("\r\n");
}

function buildHtmlText(payload: DailyReportPayload): string {
  const sectionHtml = payload.sections
    .map((sec) => {
      const metricBlocks = sec.metrics
        .map((m) => {
          const rowsHtml =
            m.rows.length > 0
              ? `<table style="width:100%;border-collapse:collapse;margin-top:8px;font-size:13px;">
                  <thead>
                    <tr style="background:#f8fafc;border-bottom:1px solid #cbd5e1;color:#475569;">
                      <th style="text-align:right;padding:6px 8px;">الرمز</th>
                      <th style="text-align:right;padding:6px 8px;">التفصيل</th>
                      <th style="text-align:left;padding:6px 8px;">القيمة</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${m.rows
                      .map(
                        (r) => `<tr style="border-bottom:1px solid #f1f5f9;">
                          <td style="padding:6px 8px;font-family:monospace;color:#64748b;">${escapeHtml(r.code || "—")}</td>
                          <td style="padding:6px 8px;color:#0f2933;">${escapeHtml(r.titleAr)}${r.note ? `<div style="font-size:11px;color:#64748b;">${escapeHtml(r.note)}</div>` : ""}</td>
                          <td style="padding:6px 8px;text-align:left;font-weight:700;color:#0f766e;">${escapeHtml(r.value)}</td>
                        </tr>`
                      )
                      .join("")}
                  </tbody>
                </table>`
              : "";

          return `<div style="border:1px solid #e2e8f0;border-radius:10px;padding:12px 14px;margin-bottom:12px;background:#ffffff;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;">
              <div style="font-weight:700;color:#0f2933;font-size:14px;">${escapeHtml(m.labelAr)}</div>
              <div style="font-weight:800;color:#0f766e;font-size:15px;">${escapeHtml(m.primaryValue)}</div>
            </div>
            ${m.secondaryValue ? `<div style="font-size:12px;color:#64748b;margin-top:4px;">${escapeHtml(m.secondaryValue)}</div>` : ""}
            ${rowsHtml}
          </div>`;
        })
        .join("");

      return `<section style="margin-bottom:22px;">
        <div style="background:#f0fdfa;border:1px solid #99f6e4;border-radius:10px;padding:10px 14px;margin-bottom:10px;display:flex;justify-content:space-between;align-items:center;">
          <h2 style="margin:0;font-size:16px;color:#0f2933;">${escapeHtml(sec.labelAr)} — ${escapeHtml(sec.labelEn)}</h2>
          <span style="font-size:12px;font-weight:700;color:#0f766e;">${sec.selectedItemCount}/${sec.totalCatalogItemCount}</span>
        </div>
        ${metricBlocks}
      </section>`;
    })
    .join("");

  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(payload.reportCode)} — ${escapeHtml(payload.officeNameAr)}</title>
</head>
<body style="font-family:Tahoma,Arial,sans-serif;background:#f8fafc;color:#0f2933;margin:0;padding:24px;">
  <div style="max-width:860px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:14px;overflow:hidden;">
    <header style="background:#0f2933;color:#ffffff;padding:20px 24px;border-bottom:4px solid #c9a227;">
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;">
        <div>
          <h1 style="margin:0;font-size:20px;">التقرير اليومي للإدارة — ${escapeHtml(payload.officeNameAr)}</h1>
          <div style="font-size:12px;color:#cbd5e1;margin-top:4px;">${escapeHtml(payload.officeNameEn)} | المستلم: ${escapeHtml(payload.ownerName)}</div>
        </div>
        <div style="text-align:left;font-size:12px;font-family:monospace;color:#e2e8f0;">
          <div>${escapeHtml(payload.reportCode)}</div>
          <div>${escapeHtml(payload.dateYmd)}</div>
        </div>
      </div>
    </header>
    <main style="padding:22px 24px;">
      ${sectionHtml || '<p style="color:#64748b;">لم يتم تحديد بنود في التقرير.</p>'}
    </main>
  </div>
</body>
</html>`;
}

async function dispatchToChannels(params: {
  run: DailyReportRunRecord;
  channels: DailyReportChannel[];
  recipientName: string;
  recipientEmail: string;
  recipientWhatsapp: string;
  recipientUserIds: string[];
}): Promise<DailyReportChannelDelivery[]> {
  const store = getStore();
  const results: DailyReportChannelDelivery[] = [];
  const nowIso = new Date().toISOString();

  for (const ch of params.channels) {
    if (ch === "SYSTEM") {
      const targetIds = new Set<string>(params.recipientUserIds || []);
      if (store.office?.ownerId) targetIds.add(store.office.ownerId);
      const activeUsers = store.users.filter((u) => !u.deletedAt && u.status === "ACTIVE");
      for (const u of activeUsers) {
        if (targetIds.size === 0 && u.roleIds.includes("role-gm")) {
          targetIds.add(u.id);
        }
      }

      if (targetIds.size === 0) {
        results.push({
          channel: "SYSTEM",
          status: "failed",
          recipient: null,
          detail: "لا يوجد مستخدم مالك/مدير نشط لاستلام الإشعار",
          deliveredAt: null,
        });
        continue;
      }

      const sectionNames = params.run.reportData.sections.map((s) => s.labelAr).join("، ");
      for (const userId of targetIds) {
        const notif: InAppNotification = {
          id: crypto.randomUUID(),
          userId,
          titleAr: `التقرير اليومي للإدارة (${params.run.code})`,
          titleEn: `Daily Management Report (${params.run.code})`,
          bodyAr: `جاهز للمعاينة والتحميل — يشمل ${params.run.selectedItems.length} بنداً (${sectionNames || "مخصص"}).`,
          bodyEn: `Ready to view & download (${params.run.selectedItems.length} selected items).`,
          priority: "HIGH",
          category: "DAILY_OWNER_REPORT",
          linkedSection: "office",
          isRead: false,
          isSystemSmartAlert: true,
          soundType: "standard",
          sourceKey: `daily-owner-report:${params.run.id}:${userId}`,
          actionTarget: {
            section: "office",
            tab: "dailyReports",
            highlight: params.run.id,
          },
          createdAt: nowIso,
        };
        store.notifications.unshift(notif);
      }
      if (store.notifications.length > 600) {
        store.notifications = store.notifications.slice(0, 600);
      }

      results.push({
        channel: "SYSTEM",
        status: "sent",
        recipient: `${targetIds.size} مستلم داخل النظام`,
        detail: "تم تسليم الإشعار وإتاحة ملفات التقرير في مركز التقارير اليومية",
        deliveredAt: nowIso,
      });
      continue;
    }

    if (ch === "EMAIL") {
      const email = (params.recipientEmail || store.office?.email || "").trim();
      const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
      if (!emailValid) {
        results.push({
          channel: "EMAIL",
          status: "failed",
          recipient: email || null,
          detail: "يرجى إدخال بريد إلكتروني صحيح للمستلم في إعدادات التقارير اليومية",
          deliveredAt: null,
        });
        continue;
      }

      const resendKey = (process.env.RESEND_API_KEY || "").trim();
      const emailFrom = (process.env.EMAIL_FROM || "").trim();
      const webhookUrl = (process.env.DAILY_REPORT_EMAIL_WEBHOOK_URL || "").trim();

      if (resendKey && emailFrom) {
        try {
          const attachments: Array<{ filename: string; content: string }> = [];
          if (params.run.pdfBase64) {
            attachments.push({
              filename: `${params.run.code}.pdf`,
              content: params.run.pdfBase64,
            });
          }
          if (params.run.csvText) {
            attachments.push({
              filename: `${params.run.code}.csv`,
              content: Buffer.from(params.run.csvText, "utf8").toString("base64"),
            });
          }
          const resp = await fetch("https://api.resend.com/emails", {
            method: "POST",
            headers: {
              Authorization: `Bearer ${resendKey}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              from: emailFrom,
              to: [email],
              subject: `التقرير اليومي للإدارة — ${params.run.reportData.officeNameAr} (${params.run.dateYmd})`,
              html: params.run.htmlText || buildHtmlText(params.run.reportData),
              text: params.run.summaryText,
              attachments,
            }),
          });
          if (!resp.ok) {
            const errTxt = await resp.text().catch(() => "");
            throw new Error(`HTTP ${resp.status}: ${errTxt.slice(0, 140)}`);
          }
          results.push({
            channel: "EMAIL",
            status: "sent",
            recipient: email,
            detail: "تم إرسال التقرير والمرفقات بنجاح عبر مزود البريد",
            deliveredAt: nowIso,
          });
        } catch (err) {
          results.push({
            channel: "EMAIL",
            status: "failed",
            recipient: email,
            detail: err instanceof Error ? err.message : "تعذر إرسال البريد الإلكتروني",
            deliveredAt: null,
          });
        }
        continue;
      }

      if (webhookUrl) {
        try {
          const safeWebhook = validateSafeOutboundHttpUrl(webhookUrl, {
            allowHttpLocalhost: false,
            label: "Daily Report Email Webhook",
          }).toString();
          const resp = await fetch(safeWebhook, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              to: email,
              subject: `Daily Report ${params.run.code}`,
              summaryText: params.run.summaryText,
              reportCode: params.run.code,
              dateYmd: params.run.dateYmd,
            }),
          });
          if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
          results.push({
            channel: "EMAIL",
            status: "sent",
            recipient: email,
            detail: "تم إرسال البريد عبر بوابة Webhook المعتمدة",
            deliveredAt: nowIso,
          });
        } catch (err) {
          results.push({
            channel: "EMAIL",
            status: "failed",
            recipient: email,
            detail: err instanceof Error ? err.message : "فشل إرسال Webhook البريد",
            deliveredAt: null,
          });
        }
        continue;
      }

      results.push({
        channel: "EMAIL",
        status: "unconfigured",
        recipient: email,
        detail: "مزود البريد (RESEND_API_KEY / EMAIL_FROM) غير مهيأ في متغيرات البيئة بعد",
        deliveredAt: null,
      });
      continue;
    }

    if (ch === "WHATSAPP") {
      const phone = (params.recipientWhatsapp || store.office?.phone || "").trim();
      const digits = phone.replace(/[^\d]/g, "");
      if (digits.length < 9) {
        results.push({
          channel: "WHATSAPP",
          status: "failed",
          recipient: phone || null,
          detail: "يرجى إدخال رقم واتساب صحيح للمستلم في إعدادات التقارير اليومية",
          deliveredAt: null,
        });
        continue;
      }

      const connectedAcc = (store.whatsappAccounts || []).find((a) => a.status === "CONNECTED");
      if (!connectedAcc) {
        results.push({
          channel: "WHATSAPP",
          status: "unconfigured",
          recipient: phone,
          detail: "لا يوجد حساب واتساب متصل حالياً — يرجى ربط الواتساب أولاً من مركز واتساب",
          deliveredAt: null,
        });
        continue;
      }

      try {
        const { sendWhatsAppMessage } = await import("../whatsapp/whatsappManager.ts");
        await sendWhatsAppMessage({
          accountId: connectedAcc.id,
          phone,
          text: params.run.summaryText,
          ...(params.run.pdfBase64
            ? {
                attachment: {
                  fileName: `${params.run.code}.pdf`,
                  mimeType: "application/pdf",
                  contentBase64: params.run.pdfBase64,
                },
              }
            : {}),
          senderName: "النظام الآلي للتقارير اليومية",
          idempotencyKey: `daily-owner-report:${params.run.id}:${digits}`,
          enforceQuietHours: false,
          initiatingEvent: "DAILY_OWNER_REPORT",
        });

        results.push({
          channel: "WHATSAPP",
          status: "sent",
          recipient: phone,
          detail: params.run.pdfBase64
            ? "تم إرسال ملخص التقرير مع ملف PDF عبر واتساب"
            : "تم إرسال ملخص التقرير عبر واتساب",
          deliveredAt: nowIso,
        });
      } catch (err) {
        results.push({
          channel: "WHATSAPP",
          status: "failed",
          recipient: phone,
          detail: err instanceof Error ? err.message : "تعذر إرسال التقرير عبر واتساب",
          deliveredAt: null,
        });
      }
    }
  }

  return results;
}

export async function generateAndDispatchDailyReport(params: {
  trigger: DailyAutomationTrigger;
  selectedItemsOverride?: string[];
  formatsOverride?: DailyReportFormat[];
  channelsOverride?: DailyReportChannel[];
  languageOverride?: DailyReportLanguageMode;
  recipientNameOverride?: string;
  recipientEmailOverride?: string;
  recipientWhatsappOverride?: string;
  actorUserId?: string | null;
  actorName?: string;
  ipAddress?: string;
}): Promise<DailyReportRunRecord> {
  const store = getStore();
  const cfg = ensureDailyReportConfig(store);
  if (!Array.isArray(store.dailyReportRuns)) {
    store.dailyReportRuns = [];
  }

  const now = new Date();
  const nowIso = now.toISOString();
  const dateYmd = getRiyadhDateYmd(now);
  const code = `RPT-${dateYmd.replace(/-/g, "")}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;

  const selectedItems =
    Array.isArray(params.selectedItemsOverride) && params.selectedItemsOverride.length > 0
      ? params.selectedItemsOverride
      : cfg.selectedItems?.length
        ? cfg.selectedItems
        : [...ALL_DAILY_REPORT_ITEM_IDS];

  const validFormatsSet = new Set<DailyReportFormat>(ALL_DAILY_REPORT_FORMATS);
  const rawFormats =
    Array.isArray(params.formatsOverride) && params.formatsOverride.length > 0
      ? params.formatsOverride
      : cfg.formats?.length
        ? cfg.formats
        : (["PDF"] as DailyReportFormat[]);
  const formats = Array.from(new Set(rawFormats.filter((f) => validFormatsSet.has(f))));
  if (formats.length === 0) formats.push("PDF");

  const rawChannels =
    Array.isArray(params.channelsOverride) && params.channelsOverride.length > 0
      ? params.channelsOverride
      : cfg.channels?.length
        ? cfg.channels
        : (["SYSTEM"] as DailyReportChannel[]);
  const channels = Array.from(new Set(rawChannels));

  const language = params.languageOverride || cfg.language || "BILINGUAL";
  const recipientName = (params.recipientNameOverride ?? cfg.recipientName) || store.office?.managerName || "مالك المكتب";
  const recipientEmail = (params.recipientEmailOverride ?? cfg.recipientEmail) || store.office?.email || "";
  const recipientWhatsapp = (params.recipientWhatsappOverride ?? cfg.recipientWhatsapp) || store.office?.phone || "";

  const reportData = buildDailyReportPayload({
    selectedItems,
    reportCode: code,
    dateYmd,
    recipientName,
  });

  const needsPdfAttachment = formats.includes("PDF") || channels.includes("WHATSAPP") || channels.includes("EMAIL");
  const pdfBase64 = needsPdfAttachment ? renderDailyReportPdfBase64(reportData, language) : null;
  const summaryText = buildSummaryText(reportData, language);
  const csvText = formats.includes("CSV") ? buildCsvText(reportData) : null;
  const htmlText = formats.includes("HTML") || channels.includes("EMAIL") ? buildHtmlText(reportData) : null;
  const jsonText = formats.includes("JSON") ? JSON.stringify(reportData, null, 2) : null;

  const run: DailyReportRunRecord = {
    id: crypto.randomUUID(),
    code,
    trigger: params.trigger,
    status: "SUCCESS",
    dateYmd,
    createdAt: nowIso,
    createdByUserId: params.actorUserId ?? store.office?.ownerId ?? null,
    createdByName:
      params.actorName || (params.trigger === "MANUAL" ? "إدارة المكتب" : "الجدولة اليومية التلقائية"),
    selectedItems: reportData.selectedItems,
    selectedSectionKeys: reportData.sections.map((s) => s.section),
    formats,
    channels,
    deliveries: [],
    summaryText,
    pdfBase64: formats.includes("PDF") ? pdfBase64 : pdfBase64,
    csvText,
    htmlText: formats.includes("HTML") ? htmlText : null,
    jsonText,
    reportData,
  };

  run.deliveries = await dispatchToChannels({
    run,
    channels,
    recipientName,
    recipientEmail,
    recipientWhatsapp,
    recipientUserIds: cfg.recipientUserIds || [],
  });

  const sentCount = run.deliveries.filter((d) => d.status === "sent" || d.status === "queued").length;
  if (sentCount === 0 && run.deliveries.length > 0) {
    run.status = "FAILED";
  } else if (sentCount < run.deliveries.length) {
    run.status = "PARTIAL";
  } else {
    run.status = "SUCCESS";
  }

  store.dailyReportRuns.unshift(run);
  if (store.dailyReportRuns.length > 30) {
    store.dailyReportRuns = store.dailyReportRuns.slice(0, 30);
  }

  cfg.lastAutoReportAt = nowIso;
  cfg.lastAutoReportDate = dateYmd;
  cfg.lastAutoReportStatus = run.status;

  appendAuditLog({
    actorUserId: run.createdByUserId,
    action: "DAILY_OWNER_REPORT_DISPATCHED",
    entityName: "DailyReport",
    entityId: run.id,
    ipAddress: params.ipAddress || "127.0.0.1",
    newValues: {
      code: run.code,
      trigger: params.trigger,
      status: run.status,
      selectedItemsCount: run.selectedItems.length,
      formats,
      channels,
      deliveries: run.deliveries.map((d) => ({ channel: d.channel, status: d.status })),
    },
  });

  saveStore();
  return run;
}

export function listDailyReportRunsMetadata(): Array<
  Omit<DailyReportRunRecord, "pdfBase64" | "csvText" | "htmlText" | "jsonText"> & {
    hasPdf: boolean;
    hasCsv: boolean;
    hasHtml: boolean;
    hasJson: boolean;
  }
> {
  const store = getStore();
  const runs = Array.isArray(store.dailyReportRuns) ? store.dailyReportRuns : [];
  return [...runs]
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .map(({ pdfBase64, csvText, htmlText, jsonText, ...rest }) => ({
      ...rest,
      hasPdf: Boolean(pdfBase64),
      hasCsv: Boolean(csvText),
      hasHtml: Boolean(htmlText),
      hasJson: Boolean(jsonText),
    }));
}

function isTimeReachedToday(targetHm: string, nowHm: string): boolean {
  const [th, tm] = (targetHm || "18:00").split(":").map((n) => Number(n));
  const [nh, nm] = nowHm.split(":").map((n) => Number(n));
  if (!Number.isFinite(th) || !Number.isFinite(tm) || !Number.isFinite(nh) || !Number.isFinite(nm)) {
    return false;
  }
  return nh * 60 + nm >= th * 60 + tm;
}

export async function checkAndRunScheduledDailyAutomation(options?: {
  forceCron?: boolean;
}): Promise<{
  checkedAt: string;
  dateYmd: string;
  backupTriggered: boolean;
  reportTriggered: boolean;
}> {
  const store = getStore();
  const cfg = ensureDailyReportConfig(store);
  const now = new Date();
  const dateYmd = getRiyadhDateYmd(now);
  const nowHm = getRiyadhTimeHm(now);
  const trigger: DailyAutomationTrigger = options?.forceCron ? "AUTO_CRON" : "AUTO_SCHEDULED";

  let backupTriggered = false;
  let reportTriggered = false;

  if (
    cfg.backupEnabled &&
    cfg.lastAutoBackupDate !== dateYmd &&
    (options?.forceCron || isTimeReachedToday(cfg.backupTime || "23:30", nowHm))
  ) {
    runDailyBackupSnapshot({
      trigger,
      actorUserId: store.office?.ownerId ?? null,
      actorName: options?.forceCron ? "مجدول Cron التلقائي" : "المجدول اليومي التلقائي",
    });
    backupTriggered = true;
  }

  if (
    cfg.reportEnabled &&
    cfg.lastAutoReportDate !== dateYmd &&
    (options?.forceCron || isTimeReachedToday(cfg.reportTime || "18:00", nowHm))
  ) {
    await generateAndDispatchDailyReport({
      trigger,
      actorUserId: store.office?.ownerId ?? null,
      actorName: options?.forceCron ? "مجدول Cron التلقائي" : "المجدول اليومي التلقائي",
    });
    reportTriggered = true;
  }

  return {
    checkedAt: now.toISOString(),
    dateYmd,
    backupTriggered,
    reportTriggered,
  };
}
