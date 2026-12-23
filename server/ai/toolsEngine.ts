import crypto from "crypto";
import { Type, type FunctionDeclaration } from "@google/genai";
import { z } from "zod";
import type {
  ExternalProcedureStage,
  PermissionCode,
} from "../../src/shared/types.ts";
import type {
  AiActionProposal,
  AiCandidateCardItem,
  AiContextPointer,
  AiProcedureCardItem,
  AiRequestCardItem,
  AiRichCard,
  AiToolTrace,
} from "../../src/shared/aiTypes.ts";
import {
  AuthorizationError,
  ValidationError,
  assertSafeNotificationPayload,
} from "../security.ts";
import { assertNotProtectedRecord } from "../core/security/protectedRecords.ts";
import {
  assertQuantityInvariants,
  evaluateCandidateMatch,
} from "../engine.ts";
import {
  appendAuditLog,
  getStore,
  sanitizeCandidate,
  type DatabaseState,
} from "../store.ts";
import {
  computeEntityVersionHash,
  sanitizeForLlm,
  scrubSensitiveText,
  wrapUntrustedData,
} from "./securityScrubber.ts";
import {
  assertAiPerm,
  buildLocalizedRefusal,
  canActorAccessFinance,
  computeActorRbacBoundaries,
  hasAllAiPerms,
  hasAiPerm,
  isSectionPermitted,
  matchesActorCountryScope,
  type AiAuthActor,
} from "./rbacPolicy.ts";

export { assertAiPerm, hasAllAiPerms, hasAiPerm, type AiAuthActor };

export function getEntityActivityContext(
  actor: AiAuthActor,
  entityType: "candidate" | "client" | "employee",
  entityId: string,
  limit = 10
) {
  if (!actor.isOwner && !hasAiPerm(actor, ["can_view_entity_audit_log"])) {
    return null;
  }
  const store = getStore();
  return (store.entityActivityLogs || [])
    .filter((l) => l.entityType === entityType && l.entityId === entityId)
    .slice(0, limit)
    .map((l) => ({
      importance: l.importance,
      actionType: l.actionType,
      summaryAr: l.summaryAr,
      notes: l.notes ? wrapUntrustedData("entity_activity_note", l.notes) : null,
      actorName: l.actorName,
      createdAt: l.createdAt,
    }));
}

const STAGE_LABELS_AR: Record<ExternalProcedureStage, string> = {
  INITIATED: "بدء الإجراءات",
  GOV_AUTH_PENDING: "بانتظار التفويض الحكومي",
  MEDICAL_CHECK: "الفحص الطبي",
  MEDICAL_FAILED: "غير لائق طبياً",
  VISA_ISSUED: "تم إصدار التأشيرة",
  TICKET_BOOKED: "تم حجز التذكرة",
  TRAVELLED: "غادر في طريقه للمملكة",
  ARRIVED_PENDING_HANDOVER: "وصل — بانتظار محضر التسليم",
  HANDED_OVER: "تم التسليم الرسمي",
  FILE_CANCELLED: "إلغاء الملف أو المرشحة",
  CANCELLED: "ملغى",
};

const STAGE_LABELS_EN: Record<ExternalProcedureStage, string> = {
  INITIATED: "Initiated",
  GOV_AUTH_PENDING: "Gov Auth Pending",
  MEDICAL_CHECK: "Medical Check",
  MEDICAL_FAILED: "Medical Failed",
  VISA_ISSUED: "Visa Issued",
  TICKET_BOOKED: "Ticket Booked",
  TRAVELLED: "Travelled",
  ARRIVED_PENDING_HANDOVER: "Arrived — Pending Handover",
  HANDED_OVER: "Officially Handed Over",
  FILE_CANCELLED: "Cancel File / Candidate",
  CANCELLED: "Cancelled",
};

export function getProcedureStageLabel(stage: ExternalProcedureStage, lang: "ar" | "en"): string {
  return lang === "ar" ? STAGE_LABELS_AR[stage] || stage : STAGE_LABELS_EN[stage] || stage;
}

/**
 * Server-side Context Hydrator:
 * Never trusts client-supplied data snapshots or unauthorized section pointers;
 * hydrates live counts & optional pinned record strictly after verifying RBAC permissions.
 */
export function hydrateContextSummary(
  actor: AiAuthActor,
  pointer?: AiContextPointer | null
): string {
  const store = getStore();
  const requestedSection = pointer?.section || "dashboard";
  const sectionAllowed = isSectionPermitted(actor, requestedSection);
  const boundaries = computeActorRbacBoundaries(actor);

  const summary: Record<string, unknown> = {
    section: sectionAllowed ? requestedSection : "restricted",
    subView: sectionAllowed ? pointer?.subView || null : null,
    allowedModuleKeys: boundaries.allowedModules.map((m) => m.moduleKey),
    restrictedModuleKeys: boundaries.restrictedModules.map((m) => m.moduleKey),
  };

  // High-level safe operational counters filtered strictly by verified role permissions & regional scope
  const counters: Record<string, number> = {};
  if (hasAiPerm(actor, ["candidates:view", "candidates:manage"])) {
    const scopedCandidates = store.candidates.filter((c) =>
      matchesActorCountryScope(c.nationality, actor)
    );
    counters.totalCandidates = scopedCandidates.length;
    counters.availableCandidates = scopedCandidates.filter(
      (c) => c.status === "AVAILABLE_FOR_MATCHING" && !c.hasOperationalBlock
    ).length;
  }
  if (hasAiPerm(actor, ["requests:view", "requests:manage"])) {
    const scopedRequests = store.requests.filter(
      (r) =>
        !actor.assignedCountry ||
        r.lineItems.some((li) => matchesActorCountryScope(li.nationality, actor))
    );
    counters.openRequests = scopedRequests.filter(
      (r) => r.status !== "COMPLETED" && r.status !== "CANCELLED"
    ).length;
  }
  if (hasAiPerm(actor, ["external:procedures:view", "external:procedures:manage", "external:view"])) {
    const scopedProcedures = store.procedures.filter((p) => {
      if (!actor.assignedCountry) return true;
      const cand = store.candidates.find((c) => c.id === p.candidateId);
      return cand ? matchesActorCountryScope(cand.nationality, actor) : false;
    });
    counters.activeProcedures = scopedProcedures.filter(
      (p) => p.stage !== "HANDED_OVER" && p.stage !== "CANCELLED" && p.stage !== "FILE_CANCELLED"
    ).length;
  }
  if (hasAiPerm(actor, ["customers:view", "customers:manage"])) {
    counters.totalCustomers = store.customers.length;
  }
  if (canActorAccessFinance(actor)) {
    counters.unpaidInvoices = store.invoices.filter(
      (i) => i.status === "ISSUED" || i.status === "PARTIALLY_PAID"
    ).length;
  }
  summary.visibleModuleCounters = counters;
  if (actor.assignedCountry) {
    summary.assignedCountryScope = actor.assignedCountry;
  }

  const scrubOpts = { maskPhones: actor.maskPhones };

  // Hydrate optional pinned record strictly after RBAC + country scope verification
  if (pointer?.activeRecord?.entityId) {
    const { entityType, entityId } = pointer.activeRecord;
    if (entityType === "CANDIDATE" && hasAiPerm(actor, ["candidates:view", "candidates:manage"])) {
      const cand = store.candidates.find((c) => c.id === entityId || c.code === entityId);
      if (cand && matchesActorCountryScope(cand.nationality, actor)) {
        const cleanCand = sanitizeCandidate(cand);
        summary.pinnedRecord = sanitizeForLlm(
          {
            ...cleanCand,
            internalInterviewNotes: cleanCand.internalInterviewNotes
              ? wrapUntrustedData("candidate_notes", cleanCand.internalInterviewNotes, scrubOpts)
              : null,
          },
          0,
          scrubOpts
        );
      }
    } else if (entityType === "REQUEST" && hasAiPerm(actor, ["requests:view", "requests:manage"])) {
      const req = store.requests.find((r) => r.id === entityId || r.code === entityId);
      if (
        req &&
        (!actor.assignedCountry ||
          req.lineItems.some((li) => matchesActorCountryScope(li.nationality, actor)))
      ) {
        summary.pinnedRecord = sanitizeForLlm(req, 0, scrubOpts);
      }
    } else if (
      entityType === "PROCEDURE" &&
      hasAiPerm(actor, ["external:procedures:view", "external:procedures:manage", "external:view"])
    ) {
      const proc = store.procedures.find((p) => p.id === entityId || p.code === entityId);
      const procCand = proc ? store.candidates.find((c) => c.id === proc.candidateId) : undefined;
      if (proc && (!actor.assignedCountry || (procCand && matchesActorCountryScope(procCand.nationality, actor)))) {
        summary.pinnedRecord = sanitizeForLlm(proc, 0, scrubOpts);
      }
    } else if (entityType === "CUSTOMER" && hasAiPerm(actor, ["customers:view", "customers:manage"])) {
      const cust = store.customers.find((c) => c.id === entityId || c.code === entityId);
      if (cust) {
        summary.pinnedRecord = sanitizeForLlm(
          {
            ...cust,
            interactions: cust.interactions.slice(0, 3).map((it) => ({
              ...it,
              note: wrapUntrustedData("customer_interaction", it.note, scrubOpts),
            })),
          },
          0,
          scrubOpts
        );
      }
    } else if (entityType === "INVOICE" && canActorAccessFinance(actor)) {
      const inv = store.invoices.find((i) => i.id === entityId || i.code === entityId);
      if (inv) summary.pinnedRecord = sanitizeForLlm(inv, 0, scrubOpts);
    } else if (entityType === "REMINDER") {
      // Strictly scoped to current authenticated actor.userId (row-level isolation)
      const rem = store.reminders.find(
        (r) => r.id === entityId && r.userId === actor.userId
      );
      if (rem) summary.pinnedRecord = sanitizeForLlm(rem, 0, scrubOpts);
    }
  }

  return JSON.stringify(sanitizeForLlm(summary, 0, scrubOpts), null, 2);
}

interface ToolDefinition {
  declaration: FunctionDeclaration;
  requiredPerms: PermissionCode[];
  requireAllPerms?: boolean;
}

const ALL_TOOL_DEFINITIONS: ToolDefinition[] = [
  {
    requiredPerms: ["candidates:view", "candidates:manage"],
    declaration: {
      name: "search_candidates",
      description:
        "Search and filter recruitment candidates by nationality, profession, status, GCC experience, max salary, or text query. Passport numbers are always masked.",
      parameters: {
        type: Type.OBJECT,
        properties: {
          query: { type: Type.STRING, description: "Optional search text matching name, code, profession, or nationality" },
          nationality: { type: Type.STRING, description: "Filter by nationality (Arabic or English)" },
          profession: { type: Type.STRING, description: "Filter by profession" },
          status: {
            type: Type.STRING,
            description: "Candidate status: NEW, UNDER_REVIEW, INTERVIEWED_INTERNALLY, AVAILABLE_FOR_MATCHING, RESERVED, HIRED, REJECTED_INTERNALLY, WITHDRAWN",
          },
          onlyAvailable: { type: Type.BOOLEAN, description: "If true, return only candidates available for matching without operational blocks" },
          gccExperience: { type: Type.BOOLEAN, description: "If true, filter candidates with GCC experience" },
          maxSalarySar: { type: Type.NUMBER, description: "Maximum expected monthly salary in SAR" },
          limit: { type: Type.INTEGER, description: "Maximum results to return (default 8, max 15)" },
        },
      },
    },
  },
  {
    requiredPerms: ["candidates:view", "candidates:manage"],
    declaration: {
      name: "get_candidate_summary",
      description:
        "Get complete sanitized profile, internal evaluation, document completeness status, and active offers/procedures for a single candidate by code (e.g. CND-2026-101) or name.",
      parameters: {
        type: Type.OBJECT,
        properties: {
          candidateRef: { type: Type.STRING, description: "Candidate code (CND-...) or full/partial name" },
        },
        required: ["candidateRef"],
      },
    },
  },
  {
    requiredPerms: ["candidates:view", "candidates:manage"],
    declaration: {
      name: "compare_candidates",
      description:
        "Generate a side-by-side comparison table of 2 to 5 candidates by their codes (e.g. ['CND-2026-101', 'CND-2026-102']) or top available candidates.",
      parameters: {
        type: Type.OBJECT,
        properties: {
          candidateCodes: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: "Array of 2 to 5 candidate codes or names to compare",
          },
        },
      },
    },
  },
  {
    requiredPerms: ["requests:view", "requests:manage"],
    declaration: {
      name: "search_requests",
      description:
        "Search recruitment requests and inspect live Quantity Engine metrics (ORQ, CQ, ERQ, AAQ, DHQ, IPQ, RUQ). Can filter for unfilled requests.",
      parameters: {
        type: Type.OBJECT,
        properties: {
          query: { type: Type.STRING, description: "Optional request code (REQ-...), customer name, or profession" },
          status: { type: Type.STRING, description: "OPEN, IN_PROGRESS, PARTIALLY_FULFILLED, COMPLETED, CANCELLED" },
          onlyUnfilled: { type: Type.BOOLEAN, description: "If true, return only requests with remaining unfilled quantity (RUQ > 0)" },
          limit: { type: Type.INTEGER, description: "Maximum number of requests (default 8)" },
        },
      },
    },
  },
  {
    requiredPerms: ["requests:view", "candidates:view"],
    requireAllPerms: true,
    declaration: {
      name: "recommend_candidates_for_request",
      description:
        "Run the official ESNAD 2 deterministic Matching Engine (evaluateCandidateMatch) to rank the best available candidates for a specific recruitment request code (e.g. REQ-2026-101).",
      parameters: {
        type: Type.OBJECT,
        properties: {
          requestRef: { type: Type.STRING, description: "Request code (REQ-...) or customer name" },
          limit: { type: Type.INTEGER, description: "Top candidates to return (default 5)" },
        },
        required: ["requestRef"],
      },
    },
  },
  {
    requiredPerms: ["customers:view", "customers:manage"],
    declaration: {
      name: "search_customers",
      description: "Search agency customers (individuals and companies), their linked requests, and latest interaction notes.",
      parameters: {
        type: Type.OBJECT,
        properties: {
          query: { type: Type.STRING, description: "Customer code (CUS-...), full name, company name, or city" },
          limit: { type: Type.INTEGER, description: "Max results (default 8)" },
        },
      },
    },
  },
  {
    requiredPerms: ["external:procedures:view", "external:procedures:manage", "external:view"],
    declaration: {
      name: "list_procedures_status",
      description:
        "Inspect external recruitment procedures (medical, visa, ticket, arrival, handover, cancellation) and highlight delayed files (>48h without update or >24h after arrival).",
      parameters: {
        type: Type.OBJECT,
        properties: {
          onlyDelayed: { type: Type.BOOLEAN, description: "If true, return only delayed procedures" },
          stage: { type: Type.STRING, description: "Optional ExternalProcedureStage filter" },
          query: { type: Type.STRING, description: "Optional procedure code (PRC-...), candidate name, or customer name" },
        },
      },
    },
  },
  {
    requiredPerms: ["interviews:view", "interviews:schedule", "requests:view"],
    declaration: {
      name: "get_interviews_schedule",
      description: "Retrieve WhatsApp interview records, scheduled dates, attempts, and outcomes.",
      parameters: {
        type: Type.OBJECT,
        properties: {
          onlyScheduled: { type: Type.BOOLEAN, description: "If true, return only upcoming/scheduled interviews" },
        },
      },
    },
  },
  {
    requiredPerms: ["finance:view", "reports:view"],
    declaration: {
      name: "get_finance_summary",
      description:
        "Retrieve authoritative agency financial summary: total invoiced, total collected, remaining receivable, expenses, net operational surplus, and unpaid/overdue invoices. Strictly requires finance/reports permission without financial masking.",
      parameters: {
        type: Type.OBJECT,
        properties: {
          includeOverdueOnly: { type: Type.BOOLEAN, description: "Focus list on unpaid/overdue invoices" },
        },
      },
    },
  },
  {
    requiredPerms: ["auth:login"],
    declaration: {
      name: "list_my_reminders_alerts",
      description: "List the current user's personal reminders and unread in-app operational notifications.",
      parameters: {
        type: Type.OBJECT,
        properties: {
          onlyUnread: { type: Type.BOOLEAN, description: "Filter unread notifications only" },
        },
      },
    },
  },
  {
    requiredPerms: [
      "customers:view",
      "customers:manage",
      "external:procedures:view",
      "external:procedures:manage",
      "external:view",
    ],
    declaration: {
      name: "draft_customer_message",
      description:
        "Generate a clean, ready-to-copy WhatsApp or email follow-up message draft within the user's permitted scope. NEVER sends automatically; automatically scrubs passports, IBANs, external agencies, and masked phone numbers.",
      parameters: {
        type: Type.OBJECT,
        properties: {
          customerRef: { type: Type.STRING, description: "Customer/candidate/procedure reference name or code" },
          channel: { type: Type.STRING, description: "WHATSAPP or EMAIL" },
          topic: { type: Type.STRING, description: "Brief topic such as procedure follow-up, medical/visa update, interview reminder, or arrival update" },
          draftBody: {
            type: Type.STRING,
            description: "The polished message text written strictly in the active system language (Arabic in Arabic mode, English in English mode)",
          },
        },
        required: ["customerRef", "channel", "draftBody"],
      },
    },
  },
  {
    requiredPerms: ["auth:login"],
    declaration: {
      name: "propose_create_reminder",
      description:
        "Create a Level-3 approval proposal to add a personal operational reminder for the current user. Does NOT execute until the user clicks Approve.",
      parameters: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING, description: "Short clear reminder title" },
          notes: { type: Type.STRING, description: "Reminder details" },
          remindAtIso: { type: Type.STRING, description: "ISO 8601 datetime string for the reminder (e.g. 2026-11-22T10:00:00Z)" },
          linkedType: { type: Type.STRING, description: "GENERAL, CUSTOMER, or CANDIDATE" },
          linkedRef: { type: Type.STRING, description: "Optional customer/candidate code" },
        },
        required: ["title", "remindAtIso"],
      },
    },
  },
  {
    requiredPerms: ["customers:manage"],
    declaration: {
      name: "propose_add_customer_interaction",
      description:
        "Create a Level-3 approval proposal to log a new customer interaction note. Does NOT execute until approved by the user.",
      parameters: {
        type: Type.OBJECT,
        properties: {
          customerRef: { type: Type.STRING, description: "Customer code (CUS-...) or name" },
          channel: { type: Type.STRING, description: "Communication channel: WhatsApp, Phone, In-Office, Email" },
          note: { type: Type.STRING, description: "Interaction summary note to record" },
        },
        required: ["customerRef", "channel", "note"],
      },
    },
  },
  {
    requiredPerms: ["external:procedures:manage"],
    declaration: {
      name: "propose_update_procedure_stage",
      description:
        "Create an approval proposal to update an external procedure stage (Level-3 for normal stage progression, Level-4 with mandatory justification & code confirmation for FILE_CANCELLED or CANCELLED). Does NOT execute until approved.",
      parameters: {
        type: Type.OBJECT,
        properties: {
          procedureRef: { type: Type.STRING, description: "Procedure code (PRC-...) or candidate name" },
          nextStage: {
            type: Type.STRING,
            description:
              "Target ExternalProcedureStage: INITIATED, GOV_AUTH_PENDING, MEDICAL_CHECK, MEDICAL_FAILED, VISA_ISSUED, TICKET_BOOKED, TRAVELLED, ARRIVED_PENDING_HANDOVER, FILE_CANCELLED, CANCELLED",
          },
          note: { type: Type.STRING, description: "Operational update note" },
          visaNumber: { type: Type.STRING, description: "Optional visa number if updating to VISA_ISSUED" },
          flightNumber: { type: Type.STRING, description: "Optional flight number if updating to TICKET_BOOKED or TRAVELLED" },
        },
        required: ["procedureRef", "nextStage"],
      },
    },
  },
  {
    requiredPerms: ["requests:manage"],
    declaration: {
      name: "propose_adjust_request_quantity",
      description:
        "Create a Level-4 sensitive approval proposal to increase (ADDITION) or reduce (REDUCTION) a recruitment request line item's quantity, validated against Quantity Engine invariants. Does NOT execute until approved with reason and confirmation code.",
      parameters: {
        type: Type.OBJECT,
        properties: {
          requestRef: { type: Type.STRING, description: "Request code (REQ-...)" },
          mode: { type: Type.STRING, description: "ADDITION or REDUCTION" },
          amount: { type: Type.INTEGER, description: "Positive integer quantity delta" },
          reason: { type: Type.STRING, description: "Documented operational reason" },
        },
        required: ["requestRef", "mode", "amount", "reason"],
      },
    },
  },
  {
    requiredPerms: ["auth:login"],
    declaration: {
      name: "query_system_data",
      description:
        "Universal RBAC-scoped analytics and query tool across customers, candidates, requests, procedures, finance, employees, and watchdog findings.",
      parameters: {
        type: Type.OBJECT,
        properties: {
          domain: {
            type: Type.STRING,
            description: "finance | procedures | requests | candidates | employees | watchdog | customers",
          },
          operation: { type: Type.STRING, description: "list | rank | bottlenecks | group_by" },
          status: { type: Type.STRING, description: "Optional status or stage filter" },
          country: { type: Type.STRING, description: "Optional nationality/country filter" },
          profession: { type: Type.STRING, description: "Optional profession filter" },
          limit: { type: Type.INTEGER, description: "Max rows (default 20)" },
        },
        required: ["domain"],
      },
    },
  },
  {
    requiredPerms: ["customers:manage"],
    declaration: {
      name: "execute_customer_crud",
      description:
        "Create, update, or soft-delete (move to Recycle Bin) a customer record directly with full audit trail.",
      parameters: {
        type: Type.OBJECT,
        properties: {
          action: { type: Type.STRING, description: "CREATE | UPDATE | DELETE" },
          customerRef: { type: Type.STRING, description: "Customer ID, code (CUS-...), phone, or fullName (for UPDATE/DELETE)" },
          fullName: { type: Type.STRING, description: "Customer full name" },
          phone: { type: Type.STRING, description: "Customer phone number" },
          nationalId: { type: Type.STRING, description: "Optional National ID / Iqama" },
          city: { type: Type.STRING, description: "Optional city" },
          notes: { type: Type.STRING, description: "Optional notes" },
          reason: { type: Type.STRING, description: "Reason for update/delete" },
        },
        required: ["action"],
      },
    },
  },
  {
    requiredPerms: ["candidates:manage"],
    declaration: {
      name: "execute_candidate_crud",
      description:
        "Create, update, or soft-delete (move to Recycle Bin) a candidate record directly within countryScope and full audit trail.",
      parameters: {
        type: Type.OBJECT,
        properties: {
          action: { type: Type.STRING, description: "CREATE | UPDATE | DELETE" },
          candidateRef: { type: Type.STRING, description: "Candidate ID, code (CND-...), or fullName (for UPDATE/DELETE)" },
          fullName: { type: Type.STRING, description: "Candidate full name" },
          nationality: { type: Type.STRING, description: "Candidate nationality/country" },
          profession: { type: Type.STRING, description: "Candidate profession" },
          status: { type: Type.STRING, description: "AVAILABLE | RESERVED | IN_PROCEDURE | DEPLOYED | UNAVAILABLE" },
          salarySar: { type: Type.NUMBER, description: "Optional expected salary in SAR" },
          notes: { type: Type.STRING, description: "Optional notes" },
          reason: { type: Type.STRING, description: "Reason for update/delete" },
        },
        required: ["action"],
      },
    },
  },
  {
    requiredPerms: ["requests:manage"],
    declaration: {
      name: "execute_request_crud",
      description:
        "Create, update status/notes, or soft-delete (move to Recycle Bin) a recruitment request directly with full audit trail.",
      parameters: {
        type: Type.OBJECT,
        properties: {
          action: { type: Type.STRING, description: "CREATE | UPDATE | DELETE" },
          requestRef: { type: Type.STRING, description: "Request ID or code (REQ-...) for UPDATE/DELETE" },
          customerRef: { type: Type.STRING, description: "Customer ID, code, or name (for CREATE)" },
          profession: { type: Type.STRING, description: "Requested profession (for CREATE)" },
          nationality: { type: Type.STRING, description: "Preferred nationality (for CREATE)" },
          quantity: { type: Type.INTEGER, description: "Requested quantity (for CREATE, default 1)" },
          status: { type: Type.STRING, description: "OPEN | IN_PROGRESS | COMPLETED | CANCELLED" },
          notes: { type: Type.STRING, description: "Optional notes" },
          reason: { type: Type.STRING, description: "Reason for update/delete" },
        },
        required: ["action"],
      },
    },
  },
  {
    requiredPerms: ["interviews:schedule"],
    declaration: {
      name: "execute_interview_crud",
      description:
        "Schedule, update, or cancel an interview directly (enforces mandatory isProfessionMatch between candidate and request).",
      parameters: {
        type: Type.OBJECT,
        properties: {
          action: { type: Type.STRING, description: "CREATE | UPDATE | CANCEL" },
          interviewRef: { type: Type.STRING, description: "Interview ID or code (for UPDATE/CANCEL)" },
          requestRef: { type: Type.STRING, description: "Request code or ID" },
          candidateRef: { type: Type.STRING, description: "Candidate code, ID, or name" },
          scheduledAt: { type: Type.STRING, description: "ISO datetime string for interview" },
          status: { type: Type.STRING, description: "SCHEDULED | COMPLETED | CANCELLED | NO_SHOW" },
          notes: { type: Type.STRING, description: "Optional interview notes" },
        },
        required: ["action"],
      },
    },
  },
  {
    requiredPerms: ["auth:login"],
    declaration: {
      name: "execute_reminder_or_task",
      description:
        "Create, complete, or delete a manual reminder or bot employee task directly.",
      parameters: {
        type: Type.OBJECT,
        properties: {
          action: {
            type: Type.STRING,
            description: "CREATE_REMINDER | COMPLETE_REMINDER | DELETE_REMINDER | CREATE_BOT_TASK | COMPLETE_BOT_TASK",
          },
          targetId: { type: Type.STRING, description: "Reminder or Task ID (for COMPLETE/DELETE)" },
          title: { type: Type.STRING, description: "Title of reminder or task" },
          dueDate: { type: Type.STRING, description: "Optional ISO date/time" },
          assigneeUserId: { type: Type.STRING, description: "Optional target employee user ID" },
          priority: { type: Type.STRING, description: "LOW | MEDIUM | HIGH | URGENT" },
          notes: { type: Type.STRING, description: "Optional notes or completion evidence" },
        },
        required: ["action"],
      },
    },
  },
  {
    requiredPerms: ["auth:login"],
    declaration: {
      name: "send_staff_notification",
      description:
        "Send an immediate in-app notification to a staff member, manager, or owner.",
      parameters: {
        type: Type.OBJECT,
        properties: {
          titleAr: { type: Type.STRING, description: "Notification title in Arabic" },
          bodyAr: { type: Type.STRING, description: "Notification body in Arabic" },
          targetUserId: { type: Type.STRING, description: "Optional specific user ID (defaults to caller/manager)" },
          priority: { type: Type.STRING, description: "NORMAL | HIGH | URGENT" },
          linkedSection: { type: Type.STRING, description: "Optional ERP section key" },
        },
        required: ["titleAr", "bodyAr"],
      },
    },
  },
  {
    requiredPerms: ["customers:manage"],
    declaration: {
      name: "send_whatsapp_message",
      description:
        "Send a governed WhatsApp message immediately (enforces Opt-Out, rate limits, and systemFrozen).",
      parameters: {
        type: Type.OBJECT,
        properties: {
          phone: { type: Type.STRING, description: "Recipient phone number" },
          text: { type: Type.STRING, description: "Message body text" },
          chatId: { type: Type.STRING, description: "Optional existing WhatsApp chatId" },
        },
        required: ["phone", "text"],
      },
    },
  },
  {
    requiredPerms: ["customers:manage"],
    declaration: {
      name: "schedule_whatsapp_message",
      description:
        "Schedule a WhatsApp message for future delivery.",
      parameters: {
        type: Type.OBJECT,
        properties: {
          phone: { type: Type.STRING, description: "Recipient phone number" },
          text: { type: Type.STRING, description: "Message body text" },
          scheduledAt: { type: Type.STRING, description: "ISO datetime string for scheduled delivery" },
          chatId: { type: Type.STRING, description: "Optional chatId" },
        },
        required: ["phone", "text", "scheduledAt"],
      },
    },
  },
  {
    requiredPerms: ["customers:view"],
    declaration: {
      name: "add_whatsapp_internal_note",
      description:
        "Add an internal staff-only note to a WhatsApp conversation (never sent externally to clients).",
      parameters: {
        type: Type.OBJECT,
        properties: {
          chatId: { type: Type.STRING, description: "WhatsApp chatId" },
          note: { type: Type.STRING, description: "Internal note text" },
        },
        required: ["chatId", "note"],
      },
    },
  },
  {
    requiredPerms: ["auth:login"],
    declaration: {
      name: "save_taught_memory",
      description:
        "Save an operational rule or preference to the bot's persistent memory.",
      parameters: {
        type: Type.OBJECT,
        properties: {
          content: { type: Type.STRING, description: "Rule or preference text to remember" },
          scope: { type: Type.STRING, description: "USER or OFFICE_POLICY (Owner/Manager)" },
        },
        required: ["content"],
      },
    },
  },
];

/**
 * Pre-Prompt Tool Filtering:
 * Exposes ONLY tools the authenticated actor has permission to invoke.
 */
export function getAllowedFunctionDeclarations(actor: AiAuthActor): FunctionDeclaration[] {
  return ALL_TOOL_DEFINITIONS.filter((def) => {
    if (def.declaration.name === "get_finance_summary" && !canActorAccessFinance(actor)) {
      return false;
    }
    return def.requireAllPerms
      ? hasAllAiPerms(actor, def.requiredPerms)
      : hasAiPerm(actor, def.requiredPerms);
  }).map((def) => def.declaration);
}

function findCandidateByRef(store: DatabaseState, ref: string) {
  const clean = ref.trim().toLowerCase();
  return store.candidates.find(
    (c) =>
      c.id.toLowerCase() === clean ||
      c.code.toLowerCase() === clean ||
      c.fullName.toLowerCase().includes(clean)
  );
}

function findCustomerByRef(store: DatabaseState, ref: string) {
  const clean = ref.trim().toLowerCase();
  return store.customers.find(
    (c) =>
      c.id.toLowerCase() === clean ||
      c.code.toLowerCase() === clean ||
      c.fullName.toLowerCase().includes(clean) ||
      (c.companyName && c.companyName.toLowerCase().includes(clean))
  );
}

function findRequestByRef(store: DatabaseState, ref: string) {
  const clean = ref.trim().toLowerCase();
  return store.requests.find((r) => {
    if (r.id.toLowerCase() === clean || r.code.toLowerCase() === clean) return true;
    const cust = store.customers.find((c) => c.id === r.customerId);
    return cust ? cust.fullName.toLowerCase().includes(clean) : false;
  });
}

function findProcedureByRef(store: DatabaseState, ref: string) {
  const clean = ref.trim().toLowerCase();
  return store.procedures.find((p) => {
    if (p.id.toLowerCase() === clean || p.code.toLowerCase() === clean) return true;
    const cand = store.candidates.find((c) => c.id === p.candidateId);
    return cand ? cand.fullName.toLowerCase().includes(clean) : false;
  });
}

function toCandidateCard(c: ReturnType<typeof sanitizeCandidate>): AiCandidateCardItem {
  return {
    id: c.id,
    code: c.code,
    fullName: c.fullName,
    nationality: c.nationality,
    profession: c.profession,
    age: c.age,
    experienceYears: c.experienceYears,
    gccExperience: c.gccExperience,
    expectedSalarySar: c.expectedSalarySar,
    passportMasked: c.passportMasked,
    status: c.status,
    medicalStatus: c.medicalStatus ?? undefined,
    internalInterviewScore: c.internalInterviewScore,
    heightCm: c.heightCm,
    weightKg: c.weightKg,
  };
}

export interface ToolRunContext {
  actor: AiAuthActor;
  threadId: string;
  messageId: string;
  language: "ar" | "en";
  richCards: AiRichCard[];
  proposals: AiActionProposal[];
  traces: AiToolTrace[];
}

export async function executeAiTool(
  toolName: string,
  rawArgs: Record<string, unknown>,
  ctx: ToolRunContext
): Promise<Record<string, unknown>> {
  const store = getStore();
  const { actor } = ctx;

  // 1. Hard-block forbidden administrative / sensitive override tool attempts
  if (
    toolName.includes("passport_reveal") ||
    toolName.includes("transfer_ownership") ||
    toolName.includes("role") ||
    toolName.includes("purge") ||
    toolName.includes("sql") ||
    toolName.includes("admin_override")
  ) {
    ctx.traces.push({
      toolName,
      approvalLevel: "L4",
      status: "DENIED",
      summaryAr: "أداة محظورة أمنياً على المساعد الذكي",
      summaryEn: "Security-blocked tool",
    });
    appendAuditLog({
      actorUserId: actor.userId,
      action: "AI_TOOL_BLOCKED",
      entityName: "AiAssistant",
      entityId: ctx.threadId,
      ipAddress: actor.ipAddress,
      newValues: { toolName },
    });
    return {
      ok: false,
      accessDenied: true,
      error:
        ctx.language === "ar"
          ? "هذه العملية محظورة أمنياً عبر المساعد الذكي ولا يمكن تنفيذها إلا عبر الشاشات الرسمية المصرح بها."
          : "This operation is security-restricted in the AI assistant and can only be performed via authorized official screens.",
    };
  }

  // 2. Centralized Hard RBAC Gate (Defense-in-Depth): re-verify permissions against server-resolved actor
  //    even if a prompt injection or model hallucination attempts to invoke an unauthorized tool.
  const toolDef = ALL_TOOL_DEFINITIONS.find((d) => d.declaration.name === toolName);
  if (toolDef) {
    const permitted = toolDef.requireAllPerms
      ? hasAllAiPerms(actor, toolDef.requiredPerms)
      : hasAiPerm(actor, toolDef.requiredPerms);
    if (!permitted) {
      ctx.traces.push({
        toolName,
        approvalLevel: toolName.startsWith("propose_") ? "L3" : "L1",
        status: "DENIED",
        summaryAr: "رفض الوصول لعدم توفر الصلاحية",
        summaryEn: "Access denied — insufficient role permissions",
      });
      appendAuditLog({
        actorUserId: actor.userId,
        action: "AI_ACCESS_DENIED",
        entityName: "AiAssistant",
        entityId: ctx.threadId,
        ipAddress: actor.ipAddress,
        newValues: {
          toolName,
          requiredPerms: toolDef.requiredPerms,
          actorRoles: actor.roles,
        },
      });
      return {
        ok: false,
        accessDenied: true,
        error: buildLocalizedRefusal(
          ctx.language,
          "هذه البيانات أو العملية",
          "the requested data or operation"
        ),
      };
    }
  }

  switch (toolName) {
    // -----------------------------------------------------------------------
    // L1: search_candidates
    // -----------------------------------------------------------------------
    case "search_candidates": {
      assertAiPerm(actor, ["candidates:view", "candidates:manage"]);
      const schema = z.object({
        query: z.string().optional(),
        nationality: z.string().optional(),
        profession: z.string().optional(),
        status: z.string().optional(),
        onlyAvailable: z.boolean().optional(),
        gccExperience: z.boolean().optional(),
        maxSalarySar: z.number().optional(),
        limit: z.number().int().min(1).max(15).optional(),
      });
      const args = schema.parse(rawArgs);
      let list = store.candidates
        .filter((c) => matchesActorCountryScope(c.nationality, actor))
        .map(sanitizeCandidate);

      if (args.onlyAvailable) {
        list = list.filter((c) => c.status === "AVAILABLE_FOR_MATCHING" && !c.hasOperationalBlock);
      }
      if (args.status) {
        list = list.filter((c) => c.status === args.status);
      }
      if (args.nationality) {
        const n = args.nationality.trim().toLowerCase();
        list = list.filter((c) => c.nationality.toLowerCase().includes(n));
      }
      if (args.profession) {
        const p = args.profession.trim().toLowerCase();
        list = list.filter((c) => c.profession.toLowerCase().includes(p));
      }
      if (args.gccExperience === true) {
        list = list.filter((c) => c.gccExperience);
      }
      if (typeof args.maxSalarySar === "number") {
        list = list.filter((c) => c.expectedSalarySar <= args.maxSalarySar!);
      }
      if (args.query) {
        const q = args.query.trim().toLowerCase();
        list = list.filter(
          (c) =>
            c.fullName.toLowerCase().includes(q) ||
            c.code.toLowerCase().includes(q) ||
            c.nationality.toLowerCase().includes(q) ||
            c.profession.toLowerCase().includes(q)
        );
      }

      const limit = args.limit ?? 8;
      const sliced = list.slice(0, limit);
      if (sliced.length > 0) {
        ctx.richCards.push({
          type: "CANDIDATE_LIST",
          titleAr: `نتائج المرشحين (${list.length})`,
          titleEn: `Candidate Results (${list.length})`,
          subtitleAr: list.length > limit ? `عرض أول ${limit} من إجمالي ${list.length}` : undefined,
          subtitleEn: list.length > limit ? `Showing first ${limit} of ${list.length}` : undefined,
          items: sliced.map(toCandidateCard),
        });
      }
      ctx.traces.push({
        toolName,
        approvalLevel: "L1",
        status: "OK",
        summaryAr: `البحث في المرشحين (${list.length} سجل)`,
        summaryEn: `Searched candidates (${list.length} found)`,
      });
      return {
        ok: true,
        totalMatched: list.length,
        candidates: sanitizeForLlm(sliced.map(toCandidateCard)),
      };
    }

    // -----------------------------------------------------------------------
    // L1: get_candidate_summary
    // -----------------------------------------------------------------------
    case "get_candidate_summary": {
      assertAiPerm(actor, ["candidates:view", "candidates:manage"]);
      const { candidateRef } = z.object({ candidateRef: z.string().min(1) }).parse(rawArgs);
      const raw = findCandidateByRef(store, candidateRef);
      if (!raw || !matchesActorCountryScope(raw.nationality, actor)) {
        return {
          ok: false,
          error:
            ctx.language === "ar"
              ? `لم يتم العثور على مرشح مطابق ضمن نطاق صلاحياتك: ${candidateRef}`
              : `No candidate found within your authorized scope matching: ${candidateRef}`,
        };
      }
      const cand = sanitizeCandidate(raw);
      const docs = store.documents.filter(
        (d) => d.entityType === "CANDIDATE" && d.entityId === cand.id
      );
      const docTypes = new Set(docs.map((d) => d.docType));
      const missingDocs: string[] = [];
      if (!docTypes.has("CV")) missingDocs.push("CV");
      if (!docTypes.has("PASSPORT")) missingDocs.push("PASSPORT");
      if (!docTypes.has("MEDICAL")) missingDocs.push("MEDICAL");

      const linkedOffers = store.offers
        .filter((o) => o.candidateId === cand.id)
        .map((o) => ({ code: o.code, status: o.status, createdAt: o.createdAt }));
      const linkedProcedures = store.procedures
        .filter((p) => p.candidateId === cand.id)
        .map((p) => ({ code: p.code, stage: p.stage, visaNumber: p.visaNumber }));

      ctx.richCards.push({
        type: "CANDIDATE_LIST",
        titleAr: `ملف المرشح: ${cand.fullName}`,
        titleEn: `Candidate Profile: ${cand.fullName}`,
        items: [toCandidateCard(cand)],
      });
      ctx.traces.push({
        toolName,
        approvalLevel: "L1",
        status: "OK",
        summaryAr: `استعراض ملف ${cand.code}`,
        summaryEn: `Loaded profile ${cand.code}`,
      });

      return {
        ok: true,
        candidate: sanitizeForLlm(cand),
        untrustedNotes: cand.internalInterviewNotes
          ? wrapUntrustedData("candidate_notes", cand.internalInterviewNotes)
          : null,
        documentsUploaded: docs.map((d) => ({ docType: d.docType, fileName: d.fileName })),
        missingRequiredDocs: missingDocs,
        linkedOffers,
        linkedProcedures,
        recentActivityLogs: getEntityActivityContext(actor, "candidate", cand.id, 8),
      };
    }

    // -----------------------------------------------------------------------
    // L2: compare_candidates
    // -----------------------------------------------------------------------
    case "compare_candidates": {
      assertAiPerm(actor, ["candidates:view", "candidates:manage"]);
      const { candidateCodes } = z
        .object({ candidateCodes: z.array(z.string()).optional() })
        .parse(rawArgs);

      let selected =
        candidateCodes && candidateCodes.length > 0
          ? candidateCodes
              .map((ref) => findCandidateByRef(store, ref))
              .filter(
                (x): x is NonNullable<typeof x> =>
                  Boolean(x && matchesActorCountryScope(x.nationality, actor))
              )
              .map(sanitizeCandidate)
          : store.candidates
              .filter(
                (c) =>
                  c.status === "AVAILABLE_FOR_MATCHING" &&
                  !c.hasOperationalBlock &&
                  matchesActorCountryScope(c.nationality, actor)
              )
              .slice(0, 4)
              .map(sanitizeCandidate);

      // Deduplicate by id
      const unique = Array.from(new Map(selected.map((c) => [c.id, c])).values()).slice(0, 5);
      if (unique.length === 0) {
        return {
          ok: false,
          error:
            ctx.language === "ar"
              ? "لا يوجد مرشحون متاحون للمقارنة وفق المعايير المحددة."
              : "No available candidates matched the comparison criteria.",
        };
      }

      const items = unique.map(toCandidateCard);
      ctx.richCards.push({
        type: "CANDIDATE_COMPARE",
        titleAr: `مقارنة تفصيلية (${items.length} مرشحين)`,
        titleEn: `Side-by-Side Comparison (${items.length} Candidates)`,
        items,
      });
      ctx.traces.push({
        toolName,
        approvalLevel: "L2",
        status: "OK",
        summaryAr: `مقارنة ${items.length} مرشحين`,
        summaryEn: `Compared ${items.length} candidates`,
      });
      return { ok: true, candidates: sanitizeForLlm(items) };
    }

    // -----------------------------------------------------------------------
    // L1: search_requests
    // -----------------------------------------------------------------------
    case "search_requests": {
      assertAiPerm(actor, ["requests:view", "requests:manage"]);
      const schema = z.object({
        query: z.string().optional(),
        status: z.string().optional(),
        onlyUnfilled: z.boolean().optional(),
        limit: z.number().int().min(1).max(15).optional(),
      });
      const args = schema.parse(rawArgs);

      const scopedReqs = store.requests.filter(
        (r) =>
          !actor.assignedCountry ||
          r.lineItems.some((li) => matchesActorCountryScope(li.nationality, actor))
      );
      const canSeeCustomers = hasAiPerm(actor, ["customers:view", "customers:manage"]);
      let list = scopedReqs.map((r): AiRequestCardItem => {
        const cust = canSeeCustomers ? store.customers.find((c) => c.id === r.customerId) : undefined;
        const totals = r.lineItems.reduce(
          (acc, li) => ({
            orq: acc.orq + li.quantities.orq,
            erq: acc.erq + li.quantities.erq,
            aaq: acc.aaq + li.quantities.aaq,
            dhq: acc.dhq + li.quantities.dhq,
            ipq: acc.ipq + li.quantities.ipq,
            ruq: acc.ruq + li.quantities.ruq,
          }),
          { orq: 0, erq: 0, aaq: 0, dhq: 0, ipq: 0, ruq: 0 }
        );
        return {
          id: r.id,
          code: r.code,
          customerName: cust ? cust.fullName : "—",
          status: r.status,
          priority: r.priority,
          ...totals,
          lineItemsCount: r.lineItems.length,
          professionsSummary: r.lineItems.map((li) => `${li.profession} (${li.nationality})`).join(" · "),
        };
      });

      if (args.status) list = list.filter((r) => r.status === args.status);
      if (args.onlyUnfilled) list = list.filter((r) => r.ruq > 0 && r.status !== "CANCELLED");
      if (args.query) {
        const q = args.query.trim().toLowerCase();
        list = list.filter(
          (r) =>
            r.code.toLowerCase().includes(q) ||
            r.customerName.toLowerCase().includes(q) ||
            r.professionsSummary.toLowerCase().includes(q)
        );
      }

      const limit = args.limit ?? 8;
      const sliced = list.slice(0, limit);
      if (sliced.length > 0) {
        ctx.richCards.push({
          type: "REQUEST_SUMMARY",
          titleAr: `طلبات الاستقدام (${list.length})`,
          titleEn: `Recruitment Requests (${list.length})`,
          items: sliced,
        });
      }
      ctx.traces.push({
        toolName,
        approvalLevel: "L1",
        status: "OK",
        summaryAr: `استعراض ${list.length} طلب استقدام`,
        summaryEn: `Fetched ${list.length} requests`,
      });
      return { ok: true, total: list.length, requests: sanitizeForLlm(sliced) };
    }

    // -----------------------------------------------------------------------
    // L2: recommend_candidates_for_request (Deterministic Matching Engine!)
    // -----------------------------------------------------------------------
    case "recommend_candidates_for_request": {
      if (!hasAllAiPerms(actor, ["requests:view", "candidates:view"])) {
        throw new AuthorizationError(
          ctx.language === "ar"
            ? "تتطلب هذه الأداة صلاحيتي عرض الطلبات وعرض المرشحين معاً."
            : "This tool requires both requests:view and candidates:view permissions."
        );
      }
      const { requestRef, limit } = z
        .object({
          requestRef: z.string().min(1),
          limit: z.number().int().min(1).max(8).optional(),
        })
        .parse(rawArgs);

      const reqObj = findRequestByRef(store, requestRef);
      if (
        !reqObj ||
        (actor.assignedCountry &&
          !reqObj.lineItems.some((li) => matchesActorCountryScope(li.nationality, actor)))
      ) {
        return {
          ok: false,
          error:
            ctx.language === "ar"
              ? `لم يتم العثور على طلب مطابق ضمن نطاقك: ${requestRef}`
              : `No recruitment request found in your scope matching: ${requestRef}`,
        };
      }

      const openLine = reqObj.lineItems.find((li) => li.quantities.ruq > 0) || reqObj.lineItems[0];
      if (!openLine) {
        return {
          ok: false,
          error:
            ctx.language === "ar"
              ? `الطلب ${reqObj.code} لا يحتوي على بنود نشطة.`
              : `Request ${reqObj.code} has no active line items.`,
        };
      }

      const suggestions = store.candidates
        .filter(
          (c) =>
            c.status === "AVAILABLE_FOR_MATCHING" &&
            !c.hasOperationalBlock &&
            matchesActorCountryScope(c.nationality, actor)
        )
        .map((c) => evaluateCandidateMatch(sanitizeCandidate(c), openLine))
        .sort((a, b) => b.matchScore - a.matchScore)
        .slice(0, limit ?? 5);

      const cardItems: AiCandidateCardItem[] = suggestions.map((s) => ({
        ...toCandidateCard(s.candidate),
        matchScore: s.matchScore,
        matchReasonsAr: s.matchReasonsAr,
        matchReasonsEn: s.matchReasonsEn,
        mismatchReasonsAr: s.mismatchReasonsAr,
        mismatchReasonsEn: s.mismatchReasonsEn,
      }));

      if (cardItems.length > 0) {
        ctx.richCards.push({
          type: "CANDIDATE_LIST",
          titleAr: `ترشيحات المطابقة للطلب ${reqObj.code}`,
          titleEn: `Match Recommendations for ${reqObj.code}`,
          subtitleAr: `${openLine.profession} · ${openLine.nationality} · المتبقي غير المغطى (RUQ): ${openLine.quantities.ruq}`,
          subtitleEn: `${openLine.profession} · ${openLine.nationality} · Remaining Unfilled (RUQ): ${openLine.quantities.ruq}`,
          items: cardItems,
        });
      }
      ctx.traces.push({
        toolName,
        approvalLevel: "L2",
        status: "OK",
        summaryAr: `تشغيل محرك المطابقة لـ ${reqObj.code} (${cardItems.length} مرشحين)`,
        summaryEn: `Ran Matching Engine for ${reqObj.code} (${cardItems.length} matches)`,
      });
      return {
        ok: true,
        requestCode: reqObj.code,
        lineItem: sanitizeForLlm({
          profession: openLine.profession,
          nationality: openLine.nationality,
          quantities: openLine.quantities,
        }),
        suggestions: sanitizeForLlm(cardItems),
      };
    }

    // -----------------------------------------------------------------------
    // L1: search_customers
    // -----------------------------------------------------------------------
    case "search_customers": {
      assertAiPerm(actor, ["customers:view", "customers:manage"]);
      const { query, limit } = z
        .object({ query: z.string().optional(), limit: z.number().int().min(1).max(15).optional() })
        .parse(rawArgs);

      let list = store.customers;
      if (query) {
        const q = query.trim().toLowerCase();
        list = list.filter(
          (c) =>
            c.code.toLowerCase().includes(q) ||
            c.fullName.toLowerCase().includes(q) ||
            (c.companyName && c.companyName.toLowerCase().includes(q)) ||
            c.city.toLowerCase().includes(q)
        );
      }
      const sliced = list.slice(0, limit ?? 8).map((c) => ({
        id: c.id,
        code: c.code,
        customerType: c.customerType,
        fullName: c.fullName,
        companyName: c.companyName,
        city: c.city,
        requestsCount: store.requests.filter((r) => r.customerId === c.id).length,
        latestInteraction: c.interactions[0]
          ? {
              channel: c.interactions[0].channel,
              createdAt: c.interactions[0].createdAt,
              note: wrapUntrustedData("customer_interaction", c.interactions[0].note),
            }
          : null,
        recentActivityLogs: getEntityActivityContext(actor, "client", c.id, 5),
      }));
      ctx.traces.push({
        toolName,
        approvalLevel: "L1",
        status: "OK",
        summaryAr: `البحث في العملاء (${list.length} سجل)`,
        summaryEn: `Searched customers (${list.length} found)`,
      });
      return { ok: true, total: list.length, customers: sanitizeForLlm(sliced) };
    }

    // -----------------------------------------------------------------------
    // L1: list_procedures_status
    // -----------------------------------------------------------------------
    case "list_procedures_status": {
      assertAiPerm(actor, ["external:procedures:view", "external:procedures:manage", "external:view"]);
      const schema = z.object({
        onlyDelayed: z.boolean().optional(),
        stage: z.string().optional(),
        query: z.string().optional(),
      });
      const args = schema.parse(rawArgs);
      const nowMs = Date.now();
      const canSeeCustomers =
        !actor.maskSponsorDetails && hasAiPerm(actor, ["customers:view", "customers:manage"]);

      let items: AiProcedureCardItem[] = store.procedures
        .filter((p) => {
          if (!actor.assignedCountry) return true;
          const cand = store.candidates.find((c) => c.id === p.candidateId);
          return cand ? matchesActorCountryScope(cand.nationality, actor) : false;
        })
        .map((p) => {
          const cand = store.candidates.find((c) => c.id === p.candidateId);
          const cust = canSeeCustomers ? store.customers.find((c) => c.id === p.customerId) : undefined;
          const updatedMs = new Date(p.updatedAt).getTime();
          const hoursSinceUpdate = Math.max(0, Math.round((nowMs - updatedMs) / 3_600_000));
          const isClosed =
            p.stage === "HANDED_OVER" || p.stage === "CANCELLED" || p.stage === "FILE_CANCELLED";
          const isDelayed =
            !isClosed &&
            ((p.stage === "ARRIVED_PENDING_HANDOVER" && hoursSinceUpdate >= 24) ||
              hoursSinceUpdate >= 48);
          return {
            id: p.id,
            code: p.code,
            candidateName: cand ? cand.fullName : "—",
            customerName: canSeeCustomers
              ? cust
                ? cust.fullName
                : "—"
              : ctx.language === "ar"
                ? "مقيد الصلاحية"
                : "Restricted",
            stage: p.stage,
            hoursSinceUpdate,
            isDelayed,
            visaNumber: p.visaNumber,
            arrivalDate: p.arrivalDate,
          };
        });

      if (args.onlyDelayed) items = items.filter((i) => i.isDelayed);
      if (args.stage) items = items.filter((i) => i.stage === args.stage);
      if (args.query) {
        const q = args.query.trim().toLowerCase();
        items = items.filter(
          (i) =>
            i.code.toLowerCase().includes(q) ||
            i.candidateName.toLowerCase().includes(q) ||
            i.customerName.toLowerCase().includes(q)
        );
      }

      if (items.length > 0) {
        ctx.richCards.push({
          type: "PROCEDURE_DELAYS",
          titleAr: args.onlyDelayed
            ? `الإجراءات الخارجية المتأخرة (${items.length})`
            : `متابعة الإجراءات الخارجية (${items.length})`,
          titleEn: args.onlyDelayed
            ? `Delayed External Procedures (${items.length})`
            : `External Procedures Status (${items.length})`,
          items: items.slice(0, 10),
        });
      }
      ctx.traces.push({
        toolName,
        approvalLevel: "L1",
        status: "OK",
        summaryAr: `فحص الإجراءات الخارجية (${items.length} ملف)`,
        summaryEn: `Checked external procedures (${items.length} files)`,
      });
      return {
        ok: true,
        total: items.length,
        delayedCount: items.filter((i) => i.isDelayed).length,
        procedures: sanitizeForLlm(items.slice(0, 10)),
      };
    }

    // -----------------------------------------------------------------------
    // L1: get_interviews_schedule
    // -----------------------------------------------------------------------
    case "get_interviews_schedule": {
      assertAiPerm(actor, ["interviews:view", "interviews:schedule", "requests:view"], ctx.language);
      const { onlyScheduled } = z.object({ onlyScheduled: z.boolean().optional() }).parse(rawArgs);
      const canSeeCandidates = hasAiPerm(actor, ["candidates:view", "candidates:manage"]);
      const canSeeCustomers = hasAiPerm(actor, ["customers:view", "customers:manage"]);
      let list = store.interviews
        .filter((iv) => {
          if (!actor.assignedCountry) return true;
          const cand = store.candidates.find((c) => c.id === iv.candidateId);
          return cand ? matchesActorCountryScope(cand.nationality, actor) : false;
        })
        .map((iv) => {
          const cand = canSeeCandidates
            ? store.candidates.find((c) => c.id === iv.candidateId)
            : undefined;
          const cust = canSeeCustomers
            ? store.customers.find((c) => c.id === iv.customerId)
            : undefined;
          const latest = iv.attempts[iv.attempts.length - 1];
          return {
            id: iv.id,
            candidateName: canSeeCandidates
              ? cand?.fullName || "—"
              : ctx.language === "ar"
                ? "مرشح مقيد الصلاحية"
                : "Restricted Candidate",
            candidateCode: canSeeCandidates ? cand?.code || "—" : "RESTRICTED",
            customerName: canSeeCustomers
              ? cust?.fullName || "—"
              : ctx.language === "ar"
                ? "عميل مقيد الصلاحية"
                : "Restricted Customer",
            latestStatus: latest?.status || "SCHEDULED",
            scheduledAt: latest?.scheduledAt || iv.createdAt,
            attemptsCount: iv.attempts.length,
          };
        });
      if (onlyScheduled) {
        list = list.filter(
          (x) => x.latestStatus === "SCHEDULED" || x.latestStatus === "RESCHEDULED"
        );
      }
      ctx.traces.push({
        toolName,
        approvalLevel: "L1",
        status: "OK",
        summaryAr: `جدول المقابلات (${list.length} مقابلة)`,
        summaryEn: `Interviews schedule (${list.length} records)`,
      });
      return { ok: true, total: list.length, interviews: sanitizeForLlm(list.slice(0, 10), 0, { maskPhones: actor.maskPhones }) };
    }

    // -----------------------------------------------------------------------
    // L1: get_finance_summary (STRICT finance/reports AND !maskFinancials)
    // -----------------------------------------------------------------------
    case "get_finance_summary": {
      if (!canActorAccessFinance(actor)) {
        throw new AuthorizationError(buildLocalizedRefusal(ctx.language));
      }
      const validInvoices = store.invoices.filter((i) => i.status !== "VOIDED");
      const totalInvoicedSar = validInvoices.reduce((s, i) => s + i.totalAmountSar, 0);
      const totalCollectedSar = store.payments.reduce(
        (s, p) => s + (p.isReversal ? -p.amountSar : p.amountSar),
        0
      );
      const totalExpensesSar = store.expenses.reduce(
        (s, e) => s + (e.isReversal ? -e.amountSar : e.amountSar),
        0
      );
      const medicalDeductionExpenses = store.expenses.filter(
        (e) =>
          !e.isReversal &&
          (e.referenceNo?.startsWith("MED-FAIL-") || e.category.includes("فحص طبي"))
      );
      const medicalDeductionsTotalSar = medicalDeductionExpenses.reduce(
        (s, e) => s + e.amountSar,
        0
      );
      const totalOutstandingSar = Math.max(
        0,
        validInvoices.reduce((s, i) => s + Math.max(0, i.totalAmountSar - i.paidAmountSar), 0)
      );
      const netSurplusSar = totalCollectedSar - totalExpensesSar;

      const unpaid = validInvoices
        .filter((i) => i.totalAmountSar - i.paidAmountSar > 0)
        .map((i) => {
          const cust = store.customers.find((c) => c.id === i.customerId);
          return {
            code: i.code,
            customerName: cust ? cust.fullName : "—",
            remainingSar: Math.max(0, i.totalAmountSar - i.paidAmountSar),
            dueDate: i.dueDate,
            status: i.status,
          };
        })
        .sort((a, b) => b.remainingSar - a.remainingSar);

      const snapshot = {
        totalInvoicedSar,
        totalCollectedSar,
        totalOutstandingSar,
        totalExpensesSar,
        netSurplusSar,
        unpaidInvoicesCount: unpaid.length,
        overdueInvoices: unpaid.slice(0, 6),
      };

      ctx.richCards.push({
        type: "FINANCE_SNAPSHOT",
        titleAr: "الملخص المالي والتدفقات التشغيلية",
        titleEn: "Operational Finance Snapshot",
        data: snapshot,
      });
      ctx.traces.push({
        toolName,
        approvalLevel: "L1",
        status: "OK",
        summaryAr: "استخراج الملخص المالي (مصرّح بـ reports:view)",
        summaryEn: "Retrieved financial snapshot (reports:view verified)",
      });
      return {
        ok: true,
        finance: {
          ...snapshot,
          medicalDeductionsCount: medicalDeductionExpenses.length,
          medicalDeductionsTotalSar,
        },
      };
    }

    // -----------------------------------------------------------------------
    // L1: list_my_reminders_alerts (Strictly scoped to current actor.userId)
    // -----------------------------------------------------------------------
    case "list_my_reminders_alerts": {
      const { onlyUnread } = z.object({ onlyUnread: z.boolean().optional() }).parse(rawArgs);
      let notifs = store.notifications.filter((n) => n.userId === actor.userId);
      if (onlyUnread) notifs = notifs.filter((n) => !n.isRead);
      const reminders = store.reminders.filter(
        (r) => r.userId === actor.userId && !r.isCompleted
      );
      ctx.traces.push({
        toolName,
        approvalLevel: "L1",
        status: "OK",
        summaryAr: `تنبيهاتك (${notifs.length}) وتذكيراتك (${reminders.length})`,
        summaryEn: `Your alerts (${notifs.length}) & reminders (${reminders.length})`,
      });
      return {
        ok: true,
        unreadCount: notifs.filter((n) => !n.isRead).length,
        notifications: sanitizeForLlm(notifs.slice(0, 8)),
        activeReminders: sanitizeForLlm(reminders.slice(0, 8)),
      };
    }

    // -----------------------------------------------------------------------
    // L2: draft_customer_message (Copy-only, scrubbed, NEVER auto-sends)
    // -----------------------------------------------------------------------
    case "draft_customer_message": {
      assertAiPerm(actor, [
        "customers:view",
        "customers:manage",
        "external:procedures:view",
        "external:procedures:manage",
        "external:view",
      ]);
      const args = z
        .object({
          customerRef: z.string().min(1),
          channel: z.enum(["WHATSAPP", "EMAIL"]),
          topic: z.string().optional(),
          draftBody: z.string().min(5).max(2000),
        })
        .parse(rawArgs);

      const canSeeCustomers = hasAiPerm(actor, ["customers:view", "customers:manage"]);
      const cust = canSeeCustomers ? findCustomerByRef(store, args.customerRef) : undefined;
      const recipientName = cust ? cust.fullName : args.customerRef;
      const scrubbed = scrubSensitiveText(args.draftBody, { maskPhones: actor.maskPhones });
      assertSafeNotificationPayload(scrubbed);

      ctx.richCards.push({
        type: "MESSAGE_DRAFT",
        titleAr:
          args.channel === "WHATSAPP"
            ? "مسودة رسالة واتساب (للنسخ والمراجعة اليدوية)"
            : "مسودة بريد إلكتروني (للنسخ والمراجعة اليدوية)",
        titleEn:
          args.channel === "WHATSAPP"
            ? "WhatsApp Draft (Manual Review & Copy Only)"
            : "Email Draft (Manual Review & Copy Only)",
        data: {
          channel: args.channel,
          recipientName,
          subject: args.topic,
          body: scrubbed,
          scrubbedClean: true,
        },
      });
      ctx.traces.push({
        toolName,
        approvalLevel: "L2",
        status: "OK",
        summaryAr: `تجهيز مسودة آمنة لـ ${recipientName} (دون إرسال تلقائي)`,
        summaryEn: `Prepared clean draft for ${recipientName} (not auto-sent)`,
      });
      return {
        ok: true,
        autoSent: false,
        recipientName,
        note: "Draft generated for manual review and copy only. Never sent automatically.",
      };
    }

    // -----------------------------------------------------------------------
    // L3 PROPOSAL: propose_create_reminder
    // -----------------------------------------------------------------------
    case "propose_create_reminder": {
      const args = z
        .object({
          title: z.string().min(2).max(160),
          notes: z.string().max(600).optional(),
          remindAtIso: z.string().min(8),
          linkedType: z.enum(["GENERAL", "CUSTOMER", "CANDIDATE"]).optional(),
          linkedRef: z.string().optional(),
        })
        .parse(rawArgs);

      const parsedDate = new Date(args.remindAtIso);
      if (Number.isNaN(parsedDate.getTime())) {
        throw new ValidationError("صيغة تاريخ ووقت التذكير غير صالحة");
      }

      let linkedId: string | null = null;
      let linkedName: string | null = null;
      const linkedType = args.linkedType || "GENERAL";
      if (linkedType === "CUSTOMER" && args.linkedRef) {
        const cust = findCustomerByRef(store, args.linkedRef);
        if (cust) {
          linkedId = cust.id;
          linkedName = `${cust.fullName} (${cust.code})`;
        }
      } else if (linkedType === "CANDIDATE" && args.linkedRef) {
        const cand = findCandidateByRef(store, args.linkedRef);
        if (cand) {
          linkedId = cand.id;
          linkedName = `${cand.fullName} (${cand.code})`;
        }
      }

      const proposal: AiActionProposal = {
        id: crypto.randomUUID(),
        threadId: ctx.threadId,
        messageId: ctx.messageId,
        userId: actor.userId,
        toolName,
        approvalLevel: "L3",
        titleAr: "إنشاء تذكير تشغيلي جديد",
        titleEn: "Create Operational Reminder",
        summaryAr: `إضافة تذكير شخصي بعنوان "${args.title}" بتاريخ ${parsedDate.toLocaleString("ar-SA-u-nu-latn")}`,
        summaryEn: `Add personal reminder "${args.title}" scheduled for ${parsedDate.toISOString()}`,
        targetEntity: "REMINDER",
        targetId: "NEW",
        targetCode: "REMINDER",
        versionHash: computeEntityVersionHash({ userId: actor.userId, count: store.reminders.length }),
        diff: [
          { fieldAr: "العنوان", fieldEn: "Title", before: "—", after: args.title },
          { fieldAr: "الموعد", fieldEn: "Remind At", before: "—", after: parsedDate.toISOString() },
          ...(linkedName
            ? [{ fieldAr: "مرتبط بـ", fieldEn: "Linked To", before: "—", after: linkedName }]
            : []),
        ],
        payload: {
          title: args.title,
          notes: args.notes || "",
          remindAt: parsedDate.toISOString(),
          linkedType,
          linkedId,
          linkedName,
        },
        reasonRequired: false,
        confirmationCodeRequired: false,
        status: "PENDING",
        expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
        createdAt: new Date().toISOString(),
        resolvedAt: null,
        executionResult: null,
      };

      ctx.proposals.push(proposal);
      ctx.traces.push({
        toolName,
        approvalLevel: "L3",
        status: "PROPOSAL_CREATED",
        summaryAr: "تم إنشاء بطاقة موافقة (L3) للتذكير — بانتظار اعتمادك",
        summaryEn: "Created L3 approval proposal — awaiting confirmation",
      });
      appendAuditLog({
        actorUserId: actor.userId,
        action: "AI_PROPOSAL_CREATED",
        entityName: "AiActionProposal",
        entityId: proposal.id,
        ipAddress: actor.ipAddress,
        newValues: { toolName, approvalLevel: "L3", title: args.title },
      });

      return {
        ok: true,
        proposalCreated: true,
        proposalId: proposal.id,
        approvalLevel: "L3",
        status: "PENDING_USER_APPROVAL",
      };
    }

    // -----------------------------------------------------------------------
    // L3 PROPOSAL: propose_add_customer_interaction
    // -----------------------------------------------------------------------
    case "propose_add_customer_interaction": {
      assertAiPerm(actor, ["customers:manage"]);
      const args = z
        .object({
          customerRef: z.string().min(1),
          channel: z.string().min(2).max(40),
          note: z.string().min(3).max(800),
        })
        .parse(rawArgs);

      const cust = findCustomerByRef(store, args.customerRef);
      if (!cust) {
        return {
          ok: false,
          error:
            ctx.language === "ar"
              ? `لم يتم العثور على العميل: ${args.customerRef}`
              : `Customer not found: ${args.customerRef}`,
        };
      }
      assertNotProtectedRecord(store, { id: cust.id, code: cust.code }, "تعديل أو إضافة ملاحظة");

      const cleanNote = scrubSensitiveText(args.note.trim());
      const proposal: AiActionProposal = {
        id: crypto.randomUUID(),
        threadId: ctx.threadId,
        messageId: ctx.messageId,
        userId: actor.userId,
        toolName,
        approvalLevel: "L3",
        titleAr: `توثيق ملاحظة تواصل للعميل ${cust.code}`,
        titleEn: `Log Interaction for Customer ${cust.code}`,
        summaryAr: `إضافة تواصل عبر (${args.channel}) في سجل العميل ${cust.fullName}`,
        summaryEn: `Add (${args.channel}) interaction note to ${cust.fullName}`,
        targetEntity: "CUSTOMER",
        targetId: cust.id,
        targetCode: cust.code,
        versionHash: computeEntityVersionHash({
          id: cust.id,
          interactionsCount: cust.interactions.length,
        }),
        diff: [
          { fieldAr: "العميل", fieldEn: "Customer", before: `${cust.fullName} (${cust.code})`, after: `${cust.fullName} (${cust.code})` },
          { fieldAr: "القناة", fieldEn: "Channel", before: "—", after: args.channel },
          { fieldAr: "نص الملاحظة", fieldEn: "Note", before: "—", after: cleanNote },
        ],
        payload: {
          customerId: cust.id,
          channel: args.channel,
          note: cleanNote,
        },
        reasonRequired: false,
        confirmationCodeRequired: false,
        status: "PENDING",
        expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
        createdAt: new Date().toISOString(),
        resolvedAt: null,
        executionResult: null,
      };

      ctx.proposals.push(proposal);
      ctx.traces.push({
        toolName,
        approvalLevel: "L3",
        status: "PROPOSAL_CREATED",
        summaryAr: `بطاقة موافقة (L3) لتوثيق تواصل مع ${cust.code}`,
        summaryEn: `Created L3 interaction proposal for ${cust.code}`,
      });
      appendAuditLog({
        actorUserId: actor.userId,
        action: "AI_PROPOSAL_CREATED",
        entityName: "AiActionProposal",
        entityId: proposal.id,
        ipAddress: actor.ipAddress,
        newValues: { toolName, approvalLevel: "L3", customerCode: cust.code },
      });
      return {
        ok: true,
        proposalCreated: true,
        proposalId: proposal.id,
        approvalLevel: "L3",
        status: "PENDING_USER_APPROVAL",
      };
    }

    // -----------------------------------------------------------------------
    // L3 / L4 PROPOSAL: propose_update_procedure_stage
    // -----------------------------------------------------------------------
    case "propose_update_procedure_stage": {
      assertAiPerm(actor, ["external:procedures:manage"]);
      const validStages = [
        "INITIATED",
        "GOV_AUTH_PENDING",
        "MEDICAL_CHECK",
        "MEDICAL_FAILED",
        "VISA_ISSUED",
        "TICKET_BOOKED",
        "TRAVELLED",
        "ARRIVED_PENDING_HANDOVER",
        "FILE_CANCELLED",
        "CANCELLED",
      ] as const;

      const args = z
        .object({
          procedureRef: z.string().min(1),
          nextStage: z.enum(validStages),
          note: z.string().max(600).optional(),
          visaNumber: z.string().max(60).optional(),
          flightNumber: z.string().max(60).optional(),
        })
        .parse(rawArgs);

      const proc = findProcedureByRef(store, args.procedureRef);
      const procCand = proc ? store.candidates.find((c) => c.id === proc.candidateId) : undefined;
      if (
        !proc ||
        (actor.assignedCountry && (!procCand || !matchesActorCountryScope(procCand.nationality, actor)))
      ) {
        return {
          ok: false,
          error:
            ctx.language === "ar"
              ? `لم يتم العثور على ملف إجراء خارجي مطابق ضمن نطاقك: ${args.procedureRef}`
              : `No external procedure found in your scope matching: ${args.procedureRef}`,
        };
      }
      if (proc.stage === "HANDED_OVER") {
        return {
          ok: false,
          error:
            ctx.language === "ar"
              ? `الملف ${proc.code} مكتمل ومُسلَّم رسمياً ولا يمكن تعديل مرحلته.`
              : `Procedure ${proc.code} is already officially handed over and cannot be modified.`,
        };
      }
      assertNotProtectedRecord(
        store,
        { id: proc.id, code: proc.code, requestId: proc.requestId },
        "تعديل مرحلة الإجراء"
      );

      const cand = store.candidates.find((c) => c.id === proc.candidateId);
      const isSensitiveCancel = args.nextStage === "FILE_CANCELLED" || args.nextStage === "CANCELLED";
      const level: "L3" | "L4" = isSensitiveCancel ? "L4" : "L3";

      const diff = [
        {
          fieldAr: "المرحلة",
          fieldEn: "Stage",
          before: getProcedureStageLabel(proc.stage, ctx.language),
          after: getProcedureStageLabel(args.nextStage, ctx.language),
        },
      ];
      if (args.visaNumber) {
        diff.push({
          fieldAr: "رقم التأشيرة",
          fieldEn: "Visa Number",
          before: proc.visaNumber || "—",
          after: args.visaNumber,
        });
      }
      if (args.flightNumber) {
        diff.push({
          fieldAr: "رقم الرحلة",
          fieldEn: "Flight Number",
          before: proc.flightNumber || "—",
          after: args.flightNumber,
        });
      }
      if (args.note) {
        diff.push({
          fieldAr: "ملاحظة التحديث",
          fieldEn: "Update Note",
          before: "—",
          after: scrubSensitiveText(args.note),
        });
      }

      const proposal: AiActionProposal = {
        id: crypto.randomUUID(),
        threadId: ctx.threadId,
        messageId: ctx.messageId,
        userId: actor.userId,
        toolName,
        approvalLevel: level,
        titleAr: isSensitiveCancel
          ? `عملية حساسة (L4): إلغاء ملف الإجراء ${proc.code}`
          : `تحديث مرحلة الإجراء الخارجي ${proc.code}`,
        titleEn: isSensitiveCancel
          ? `Sensitive Operation (L4): Cancel Procedure ${proc.code}`
          : `Update External Procedure Stage ${proc.code}`,
        summaryAr: isSensitiveCancel
          ? `إلغاء ملف المرشحة ${cand?.fullName || "—"} مع إشعار تلقائي للمدير العام والمشرف ومدير العمليات.`
          : `تغيير مرحلة ملف ${cand?.fullName || "—"} إلى «${getProcedureStageLabel(args.nextStage, "ar")}» مع إشعار الإدارة.`,
        summaryEn: isSensitiveCancel
          ? `Cancel procedure file for ${cand?.fullName || "—"} and notify GM, Supervisor, and Operations Manager.`
          : `Move ${cand?.fullName || "—"} to "${getProcedureStageLabel(args.nextStage, "en")}" and notify management.`,
        targetEntity: "PROCEDURE",
        targetId: proc.id,
        targetCode: proc.code,
        versionHash: computeEntityVersionHash({
          id: proc.id,
          stage: proc.stage,
          updatedAt: proc.updatedAt,
        }),
        diff,
        payload: {
          procedureId: proc.id,
          nextStage: args.nextStage,
          note: args.note ? scrubSensitiveText(args.note) : "",
          visaNumber: args.visaNumber || null,
          flightNumber: args.flightNumber || null,
        },
        reasonRequired: isSensitiveCancel,
        confirmationCodeRequired: isSensitiveCancel,
        status: "PENDING",
        expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
        createdAt: new Date().toISOString(),
        resolvedAt: null,
        executionResult: null,
      };

      ctx.proposals.push(proposal);
      ctx.traces.push({
        toolName,
        approvalLevel: level,
        status: "PROPOSAL_CREATED",
        summaryAr: `إنشاء بطاقة موافقة (${level}) للملف ${proc.code}`,
        summaryEn: `Created ${level} approval proposal for ${proc.code}`,
      });
      appendAuditLog({
        actorUserId: actor.userId,
        action: "AI_PROPOSAL_CREATED",
        entityName: "AiActionProposal",
        entityId: proposal.id,
        ipAddress: actor.ipAddress,
        newValues: { toolName, approvalLevel: level, procedureCode: proc.code, nextStage: args.nextStage },
      });
      return {
        ok: true,
        proposalCreated: true,
        proposalId: proposal.id,
        approvalLevel: level,
        status: "PENDING_USER_APPROVAL",
      };
    }

    // -----------------------------------------------------------------------
    // L4 PROPOSAL: propose_adjust_request_quantity
    // -----------------------------------------------------------------------
    case "propose_adjust_request_quantity": {
      assertAiPerm(actor, ["requests:manage"]);
      const args = z
        .object({
          requestRef: z.string().min(1),
          mode: z.enum(["ADDITION", "REDUCTION"]),
          amount: z.number().int().min(1).max(50),
          reason: z.string().min(4).max(400),
        })
        .parse(rawArgs);

      const reqObj = findRequestByRef(store, args.requestRef);
      if (!reqObj || reqObj.lineItems.length === 0) {
        return {
          ok: false,
          error:
            ctx.language === "ar"
              ? `لم يتم العثور على الطلب ${args.requestRef}`
              : `Request not found: ${args.requestRef}`,
        };
      }
      assertNotProtectedRecord(
        store,
        { id: reqObj.id, code: reqObj.code, customerId: reqObj.customerId },
        "تعديل كميات الطلب"
      );

      const lineItem = reqObj.lineItems[0];
      // Dry-run Quantity Engine invariants before proposing
      const preview = { ...lineItem.quantities };
      if (args.mode === "REDUCTION") {
        preview.cq += args.amount;
        preview.erq = preview.orq - preview.cq;
        preview.ruq = preview.erq - preview.aaq;
      } else {
        preview.orq += args.amount;
        preview.erq = preview.orq - preview.cq;
        preview.ruq = preview.erq - preview.aaq;
      }
      assertQuantityInvariants(preview);

      const proposal: AiActionProposal = {
        id: crypto.randomUUID(),
        threadId: ctx.threadId,
        messageId: ctx.messageId,
        userId: actor.userId,
        toolName,
        approvalLevel: "L4",
        titleAr: `عملية حساسة (L4): تعديل كمية الطلب ${reqObj.code}`,
        titleEn: `Sensitive Operation (L4): Adjust Quantity on ${reqObj.code}`,
        summaryAr:
          args.mode === "ADDITION"
            ? `زيادة الكمية بمقدار +${args.amount} لبند «${lineItem.profession}»`
            : `تخفيض الكمية الفعالة بمقدار -${args.amount} لبند «${lineItem.profession}»`,
        summaryEn:
          args.mode === "ADDITION"
            ? `Increase quantity by +${args.amount} for "${lineItem.profession}"`
            : `Reduce effective quantity by -${args.amount} for "${lineItem.profession}"`,
        targetEntity: "REQUEST",
        targetId: reqObj.id,
        targetCode: reqObj.code,
        versionHash: computeEntityVersionHash({
          id: reqObj.id,
          updatedAt: reqObj.updatedAt,
          quantities: lineItem.quantities,
        }),
        diff: [
          {
            fieldAr: "الكمية الفعالة (ERQ)",
            fieldEn: "Effective Qty (ERQ)",
            before: String(lineItem.quantities.erq),
            after: String(preview.erq),
          },
          {
            fieldAr: "المتبقي غير المغطى (RUQ)",
            fieldEn: "Remaining Unfilled (RUQ)",
            before: String(lineItem.quantities.ruq),
            after: String(preview.ruq),
          },
          {
            fieldAr: "السبب المقترح",
            fieldEn: "Proposed Reason",
            before: "—",
            after: scrubSensitiveText(args.reason),
          },
        ],
        payload: {
          requestId: reqObj.id,
          lineItemId: lineItem.id,
          mode: args.mode,
          amount: args.amount,
          reason: scrubSensitiveText(args.reason),
        },
        reasonRequired: true,
        confirmationCodeRequired: true,
        status: "PENDING",
        expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
        createdAt: new Date().toISOString(),
        resolvedAt: null,
        executionResult: null,
      };

      ctx.proposals.push(proposal);
      ctx.traces.push({
        toolName,
        approvalLevel: "L4",
        status: "PROPOSAL_CREATED",
        summaryAr: `بطاقة موافقة حساسة (L4) لتعديل كميات ${reqObj.code}`,
        summaryEn: `Created L4 quantity adjustment proposal for ${reqObj.code}`,
      });
      appendAuditLog({
        actorUserId: actor.userId,
        action: "AI_PROPOSAL_CREATED",
        entityName: "AiActionProposal",
        entityId: proposal.id,
        ipAddress: actor.ipAddress,
        newValues: { toolName, approvalLevel: "L4", requestCode: reqObj.code, mode: args.mode, amount: args.amount },
      });

      return {
        ok: true,
        proposalCreated: true,
        proposalId: proposal.id,
        approvalLevel: "L4",
        status: "PENDING_USER_APPROVAL",
      };
    }

    default:
      return {
        ok: false,
        error:
          ctx.language === "ar"
            ? `الأداة غير معروفة: ${toolName}`
            : `Unknown tool: ${toolName}`,
      };
  }
}
