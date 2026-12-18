import crypto from "crypto";
import type { ExternalProcedureStage } from "../../src/shared/types.ts";
import type { AiActionProposal } from "../../src/shared/aiTypes.ts";
import {
  AuthorizationError,
  ConcurrencyConflictError,
  NotFoundError,
  ValidationError,
} from "../security.ts";
import {
  adjustLineItemQuantity,
  deriveRequestStatus,
  runWithIdempotency,
  withOrderedLocks,
} from "../engine.ts";
import { appendAuditLog, getStore, saveStore } from "../store.ts";
import { computeEntityVersionHash, scrubSensitiveText } from "./securityScrubber.ts";
import { recordBotForensicAudit } from "../services/wasitBotAudit.ts";
import { getBotActionPolicy } from "../services/wasitBotActionRegistry.ts";
import {
  assertAiPerm,
  getProcedureStageLabel,
  type AiAuthActor,
} from "./toolsEngine.ts";
import { assertNotProtectedRecord } from "../core/security/protectedRecords.ts";

export type NotifyManagementFn = (params: {
  titleAr: string;
  titleEn: string;
  bodyAr: string;
  bodyEn: string;
  priority: "LOW" | "MEDIUM" | "HIGH" | "URGENT";
  category: string;
  linkedSection: string;
}) => void;

export interface ApproveProposalInput {
  proposalId: string;
  actor: AiAuthActor;
  language?: "ar" | "en";
  idempotencyKey?: string;
  reason?: string;
  confirmedCode?: string;
  notifyManagement: NotifyManagementFn;
}

export async function approveAndExecuteProposal(
  input: ApproveProposalInput
): Promise<AiActionProposal> {
  const lang = input.language || "ar";
  const store = getStore();
  const proposal = store.aiProposals.find((p) => p.id === input.proposalId);
  if (!proposal) throw new NotFoundError(lang === "ar" ? "مقترح الإجراء" : "Action proposal");

  // Strict ownership check: only the exact user who requested the proposal may approve it
  if (proposal.userId !== input.actor.userId) {
    throw new AuthorizationError(
      lang === "ar"
        ? "لا يمكنك اعتماد مقترح إجراء يخص مستخدماً آخر."
        : "You cannot approve an action proposal belonging to another user."
    );
  }

  if (store.office?.settings?.systemFrozen) {
    throw new AuthorizationError(
      lang === "ar"
        ? "النظام في حالة تجميد حالياً — تم إيقاف اعتماد وتنفيذ جميع المقترحات."
        : "System is currently frozen — approving and executing action proposals is blocked."
    );
  }

  if (proposal.status === "EXECUTED") {
    return proposal;
  }
  if (proposal.status !== "PENDING") {
    throw new ValidationError(
      lang === "ar"
        ? "هذا المقترح لم يعد متاحاً للاعتماد (تمت معالجته أو إلغاؤه مسبقاً)."
        : "This proposal is no longer pending approval."
    );
  }
  if (new Date() > new Date(proposal.expiresAt)) {
    proposal.status = "EXPIRED";
    proposal.resolvedAt = new Date().toISOString();
    saveStore();
    throw new ValidationError(
      lang === "ar"
        ? "انتهت مهلة صلاحية بطاقة الموافقة (10 دقائق). يرجى إعادة الطلب للمراجعة."
        : "This approval card has expired (10 minutes). Please request a fresh preview."
    );
  }

  // Level-4 mandatory justification & confirmation code check
  if (proposal.approvalLevel === "L4") {
    const cleanReason = (input.reason || "").trim();
    if (proposal.reasonRequired && cleanReason.length < 4) {
      throw new ValidationError(
        lang === "ar"
          ? "العمليات الحساسة (L4) تتطلب كتابة مبرر واضح لا يقل عن 4 أحرف."
          : "Sensitive operations (L4) require a clear justification of at least 4 characters."
      );
    }
    if (proposal.confirmationCodeRequired) {
      const expected = proposal.targetCode.trim().toUpperCase();
      const got = (input.confirmedCode || "").trim().toUpperCase();
      if (got !== expected) {
        throw new ValidationError(
          lang === "ar"
            ? `للتأكيد الثانوي يرجى كتابة كود السجل بدقة: ${proposal.targetCode}`
            : `For secondary confirmation, please enter the exact record code: ${proposal.targetCode}`
        );
      }
    }
  }

  const idemResult = await runWithIdempotency<AiActionProposal>({
    records: store.idempotencyRecords,
    key: input.idempotencyKey,
    endpoint: `POST /api/ai/proposals/${proposal.id}/approve`,
    userId: input.actor.userId,
    persist: saveStore,
    execute: async () => {
      switch (proposal.toolName) {
        // -------------------------------------------------------------------
        // L3: Create Personal Reminder
        // -------------------------------------------------------------------
        case "propose_create_reminder": {
          const payload = proposal.payload as {
            title: string;
            notes: string;
            remindAt: string;
            linkedType: "GENERAL" | "CUSTOMER" | "CANDIDATE";
            linkedId: string | null;
            linkedName: string | null;
          };
          const now = new Date().toISOString();
          const reminder = {
            id: crypto.randomUUID(),
            userId: input.actor.userId,
            createdByName: input.actor.userName,
            title: payload.title,
            notes: payload.notes || "",
            remindAt: payload.remindAt,
            linkedType: payload.linkedType || "GENERAL",
            linkedId: payload.linkedId || null,
            linkedName: payload.linkedName || null,
            isMuted: false,
            isPaused: false,
            isCompleted: false,
            createdAt: now,
            updatedAt: now,
          };
          store.reminders.unshift(reminder);
          const audit = appendAuditLog({
            actorUserId: input.actor.userId,
            action: "AI_REMINDER_CREATED",
            entityName: "ManualReminder",
            entityId: reminder.id,
            ipAddress: input.actor.ipAddress,
            newValues: { title: reminder.title, remindAt: reminder.remindAt, viaAiProposalId: proposal.id },
          });
          proposal.status = "EXECUTED";
          proposal.resolvedAt = now;
          proposal.executionResult = {
            success: true,
            messageAr: `تم إنشاء التذكير «${reminder.title}» وتوثيقه بنجاح.`,
            messageEn: `Reminder "${reminder.title}" created and audited.`,
            auditLogId: audit.id,
            auditSequenceNumber: audit.sequenceNumber,
            entityCode: "REMINDER",
          };
          saveStore();
          return proposal;
        }

        // -------------------------------------------------------------------
        // L3: Add Customer Interaction
        // -------------------------------------------------------------------
        case "propose_add_customer_interaction": {
          assertAiPerm(input.actor, ["customers:manage"], lang);
          const payload = proposal.payload as {
            customerId: string;
            channel: string;
            note: string;
          };
          return await withOrderedLocks(
            [{ entity: "Customer", id: payload.customerId }],
            async () => {
              const cust = store.customers.find((c) => c.id === payload.customerId);
              if (!cust) throw new NotFoundError("العميل");
              assertNotProtectedRecord(store, { id: cust.id, code: cust.code }, "تعديل سجل العميل");

              const currentHash = computeEntityVersionHash({
                id: cust.id,
                interactionsCount: cust.interactions.length,
              });
              if (currentHash !== proposal.versionHash) {
                proposal.status = "FAILED";
                proposal.resolvedAt = new Date().toISOString();
                saveStore();
                throw new ConcurrencyConflictError(
                  "تم تعديل سجل العميل بواسطة عملية أخرى أثناء انتظار الموافقة. يرجى إعادة الطلب."
                );
              }

              const now = new Date().toISOString();
              cust.interactions.unshift({
                id: crypto.randomUUID(),
                note: scrubSensitiveText(payload.note),
                channel: payload.channel,
                actorUserId: input.actor.userId,
                createdAt: now,
              });
              const audit = appendAuditLog({
                actorUserId: input.actor.userId,
                action: "AI_CUSTOMER_INTERACTION_LOGGED",
                entityName: "Customer",
                entityId: cust.id,
                ipAddress: input.actor.ipAddress,
                newValues: {
                  customerCode: cust.code,
                  channel: payload.channel,
                  viaAiProposalId: proposal.id,
                },
              });
              proposal.status = "EXECUTED";
              proposal.resolvedAt = now;
              proposal.executionResult = {
                success: true,
                messageAr: `تم توثيق ملاحظة التواصل في سجل العميل ${cust.code}.`,
                messageEn: `Interaction logged on customer ${cust.code}.`,
                auditLogId: audit.id,
                auditSequenceNumber: audit.sequenceNumber,
                entityCode: cust.code,
              };
              saveStore();
              return proposal;
            }
          );
        }

        // -------------------------------------------------------------------
        // L3/L4: Update External Procedure Stage (with targeted management alerts)
        // -------------------------------------------------------------------
        case "propose_update_procedure_stage": {
          assertAiPerm(input.actor, ["external:procedures:manage"], lang);
          const payload = proposal.payload as {
            procedureId: string;
            nextStage: ExternalProcedureStage;
            note?: string;
            visaNumber?: string | null;
            flightNumber?: string | null;
          };
          return await withOrderedLocks(
            [{ entity: "ExternalProcedure", id: payload.procedureId }],
            async () => {
              const proc = store.procedures.find((p) => p.id === payload.procedureId);
              if (!proc) throw new NotFoundError("الإجراء الخارجي");
              assertNotProtectedRecord(
                store,
                { id: proc.id, code: proc.code, requestId: proc.requestId },
                "تعديل الإجراء الخارجي"
              );

              const currentHash = computeEntityVersionHash({
                id: proc.id,
                stage: proc.stage,
                updatedAt: proc.updatedAt,
              });
              if (currentHash !== proposal.versionHash) {
                proposal.status = "FAILED";
                proposal.resolvedAt = new Date().toISOString();
                saveStore();
                throw new ConcurrencyConflictError(
                  `تغيّرت حالة الملف ${proc.code} أثناء انتظار الموافقة. يرجى مراجعة أحدث حالة قبل التنفيذ.`
                );
              }

              const oldStage = proc.stage;
              const now = new Date().toISOString();
              const finalNote = [
                payload.note || "",
                input.reason ? `سبب الاعتماد: ${scrubSensitiveText(input.reason.trim())}` : "",
              ]
                .filter(Boolean)
                .join(" — ");

              proc.stage = payload.nextStage;
              if (payload.visaNumber) proc.visaNumber = payload.visaNumber;
              if (payload.flightNumber) proc.flightNumber = payload.flightNumber;
              proc.updatedAt = now;
              proc.timeline.unshift({
                stage: payload.nextStage,
                note: finalNote || `تم التحديث عبر موافقة المساعد الذكي (${proposal.id.slice(0, 8)})`,
                actorUserId: input.actor.userId,
                timestamp: now,
              });

              const cand = store.candidates.find((c) => c.id === proc.candidateId);
              const candLabel = cand ? `${cand.fullName} (${cand.code})` : proc.code;

              // Targeted status-change notifications to General Manager, Supervisor, and Operations Manager
              const newStageAr = getProcedureStageLabel(payload.nextStage, "ar");
              const newStageEn = getProcedureStageLabel(payload.nextStage, "en");
              input.notifyManagement({
                titleAr:
                  payload.nextStage === "FILE_CANCELLED"
                    ? `إلغاء ملف مرشحة — ${proc.code}`
                    : `تحديث حالة إجراء خارجي — ${proc.code}`,
                titleEn:
                  payload.nextStage === "FILE_CANCELLED"
                    ? `Candidate File Cancelled — ${proc.code}`
                    : `External Procedure Updated — ${proc.code}`,
                bodyAr: `قام الموظف ${input.actor.userName} بتحديث ملف المرشحة ${candLabel} إلى الحالة: «${newStageAr}» (عبر موافقة المساعد الذكي).`,
                bodyEn: `Employee ${input.actor.userName} updated candidate file ${candLabel} to status: "${newStageEn}" (via AI approval).`,
                priority: payload.nextStage === "FILE_CANCELLED" ? "URGENT" : "HIGH",
                category: "PROCEDURE_STATUS_CHANGE",
                linkedSection: "procedures",
              });

              const audit = appendAuditLog({
                actorUserId: input.actor.userId,
                action: "AI_PROCEDURE_STAGE_UPDATED",
                entityName: "ExternalProcedure",
                entityId: proc.id,
                ipAddress: input.actor.ipAddress,
                oldValues: { stage: oldStage },
                newValues: {
                  stage: payload.nextStage,
                  reason: input.reason || null,
                  viaAiProposalId: proposal.id,
                },
              });

              proposal.status = "EXECUTED";
              proposal.resolvedAt = now;
              proposal.resolvedReason = input.reason || null;
              proposal.executionResult = {
                success: true,
                messageAr: `تم تحديث الملف ${proc.code} إلى «${newStageAr}» وإشعار الإدارة بنجاح.`,
                messageEn: `Procedure ${proc.code} updated to "${newStageEn}" and management notified.`,
                auditLogId: audit.id,
                auditSequenceNumber: audit.sequenceNumber,
                entityCode: proc.code,
              };
              saveStore();
              return proposal;
            }
          );
        }

        // -------------------------------------------------------------------
        // L4: Adjust Request Quantity (Canonical Lock + Invariant Check)
        // -------------------------------------------------------------------
        case "propose_adjust_request_quantity": {
          assertAiPerm(input.actor, ["requests:manage"], lang);
          const payload = proposal.payload as {
            requestId: string;
            lineItemId: string;
            mode: "ADDITION" | "REDUCTION";
            amount: number;
            reason: string;
          };
          return await withOrderedLocks(
            [
              { entity: "RecruitmentRequest", id: payload.requestId },
              { entity: "RequestLineItem", id: payload.lineItemId },
            ],
            async () => {
              const reqObj = store.requests.find((r) => r.id === payload.requestId);
              if (!reqObj) throw new NotFoundError("طلب الاستقدام");
              assertNotProtectedRecord(
                store,
                { id: reqObj.id, code: reqObj.code, customerId: reqObj.customerId },
                "تعديل كميات الطلب"
              );
              const lineItem = reqObj.lineItems.find((li) => li.id === payload.lineItemId);
              if (!lineItem) throw new NotFoundError("بند الطلب");

              const currentHash = computeEntityVersionHash({
                id: reqObj.id,
                updatedAt: reqObj.updatedAt,
                quantities: lineItem.quantities,
              });
              if (currentHash !== proposal.versionHash) {
                proposal.status = "FAILED";
                proposal.resolvedAt = new Date().toISOString();
                saveStore();
                throw new ConcurrencyConflictError(
                  `تغيّرت كميات الطلب ${reqObj.code} قبل تنفيذ الاعتماد. يرجى مراجعة الأحدث.`
                );
              }

              const oldQ = { ...lineItem.quantities };
              const finalReason = scrubSensitiveText((input.reason || payload.reason).trim());
              adjustLineItemQuantity({
                item: lineItem,
                mode: payload.mode,
                amount: payload.amount,
                reason: finalReason,
                actorUserId: input.actor.userId,
              });
              reqObj.status = deriveRequestStatus(reqObj);
              const now = new Date().toISOString();
              reqObj.updatedAt = now;

              const audit = appendAuditLog({
                actorUserId: input.actor.userId,
                action: "AI_REQUEST_QUANTITY_ADJUSTED",
                entityName: "RecruitmentRequest",
                entityId: reqObj.id,
                ipAddress: input.actor.ipAddress,
                oldValues: { quantities: oldQ },
                newValues: {
                  quantities: lineItem.quantities,
                  reason: finalReason,
                  viaAiProposalId: proposal.id,
                },
              });

              proposal.status = "EXECUTED";
              proposal.resolvedAt = now;
              proposal.resolvedReason = finalReason;
              proposal.executionResult = {
                success: true,
                messageAr: `تم تعديل كميات الطلب ${reqObj.code} وتحديث الحالة إلى ${reqObj.status} بنجاح.`,
                messageEn: `Adjusted quantities for ${reqObj.code} (new status: ${reqObj.status}).`,
                auditLogId: audit.id,
                auditSequenceNumber: audit.sequenceNumber,
                entityCode: reqObj.code,
              };
              saveStore();
              return proposal;
            }
          );
        }

        default:
          throw new ValidationError("نوع المقترح غير مدعوم للتنفيذ.");
      }
    },
  });

  const executed = idemResult.body;
  const policy = getBotActionPolicy(executed.toolName);
  recordBotForensicAudit({
    userId: input.actor.userId,
    userRole: input.actor.roles.join(", ") || (input.actor.isOwner ? "OWNER" : "USER"),
    technicalIdentity: "wasit-approval-engine",
    channel: "WEB_DRAWER",
    toolName: executed.toolName,
    riskTier: policy.riskTier,
    targetEntityType: executed.targetEntity,
    targetEntityId: executed.targetId,
    originalRequest: executed.summaryAr || executed.toolName,
    proposedActionArgs: (executed.payload || {}) as Record<string, unknown>,
    securityDecision: {
      allowed: true,
      reason: input.reason || `Approved (${executed.approvalLevel})`,
      approvalIdentity: input.actor.userId,
    },
    observedEffect: {
      result: "SUCCESS",
      beforeState: { versionHash: executed.versionHash },
      afterState: { status: executed.status, targetCode: executed.targetCode },
    },
  });

  return executed;
}

export function rejectProposal(
  proposalId: string,
  actor: AiAuthActor,
  reason?: string,
  language: "ar" | "en" = "ar"
): AiActionProposal {
  const store = getStore();
  const proposal = store.aiProposals.find((p) => p.id === proposalId);
  if (!proposal) throw new NotFoundError(language === "ar" ? "مقترح الإجراء" : "Action proposal");
  if (proposal.userId !== actor.userId) {
    throw new AuthorizationError(
      language === "ar"
        ? "لا يمكنك رفض مقترح يخص مستخدماً آخر."
        : "You cannot reject a proposal belonging to another user."
    );
  }
  if (proposal.status !== "PENDING") {
    return proposal;
  }

  proposal.status = "REJECTED";
  proposal.resolvedAt = new Date().toISOString();
  proposal.resolvedReason = reason ? scrubSensitiveText(reason.trim()) : null;

  appendAuditLog({
    actorUserId: actor.userId,
    action: "AI_PROPOSAL_REJECTED",
    entityName: "AiActionProposal",
    entityId: proposal.id,
    ipAddress: actor.ipAddress,
    newValues: { toolName: proposal.toolName, targetCode: proposal.targetCode },
  });
  saveStore();
  return proposal;
}
