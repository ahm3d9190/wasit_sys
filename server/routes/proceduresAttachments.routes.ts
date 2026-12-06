import express from "express";
import crypto from "crypto";
import { z } from "zod";
import {
  AuthorizationError,
  NotFoundError,
  ValidationError,
  resolveSafeMimeType,
} from "../security.ts";
import { appendAuditLog, getStore, saveStore } from "../store.ts";
import { assertPerm, getClientIp, requireAuth } from "../middleware/auth.ts";
import {
  getExternalProcedureSettings,
  isProcedureInCountryScope,
  moveToRecycleBin,
  readOptionalDeleteReason,
} from "../helpers/domainHelpers.ts";

export function registerProcedureAttachmentRoutes(router: express.Router): void {
  // Upload Stage Proof Attachment
  router.post("/procedures/:id/attachments", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, [
        "external:attachments:manage",
        "external:stage:update",
        "external:procedures:manage",
      ]);
      const schema = z.object({
        fileName: z.string().trim().min(3).max(240),
        fileBase64: z.string().min(10),
        category: z.string().trim().min(2).max(120).optional(),
        docType: z.enum(["MEDICAL", "HANDOVER_MINUTES", "OTHER"]).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) throw new ValidationError("بيانات مرفق الإثبات غير صالحة");

      const store = getStore();
      const settings = getExternalProcedureSettings(store);
      if (!settings.features.stageProofAttachmentsEnabled) {
        throw new ValidationError("ميزة مرفقات إثبات المراحل معطّلة حالياً من إعدادات الإدارة");
      }

      const proc = store.procedures.find((p) => p.id === req.params.id);
      if (!proc) throw new NotFoundError("الإجراء الخارجي");
      if (!isProcedureInCountryScope(proc, store, req.auth!)) {
        throw new AuthorizationError("هذا الإجراء الخارجي خارج النطاق الجغرافي المصرح لحسابك");
      }

      const safeMime = resolveSafeMimeType(parsed.data.fileName);
      if (!safeMime) {
        throw new ValidationError("نوع الملف غير مدعوم. يُسمح بملفات PDF والصور والمستندات المعتمدة فقط.");
      }
      const sizeBytes = Buffer.from(parsed.data.fileBase64, "base64").length;
      if (sizeBytes > 8 * 1024 * 1024) {
        throw new ValidationError("حجم الملف يتجاوز الحد الأقصى المسموح (8 ميجابايت)");
      }

      const now = new Date().toISOString();
      const docId = crypto.randomUUID();
      const docCategory = parsed.data.category || proc.stage;
      const docType =
        parsed.data.docType ||
        (docCategory === "MEDICAL_CHECK" || docCategory === "MEDICAL_FAILED" ? "MEDICAL" : "OTHER");

      store.documents.unshift({
        id: docId,
        entityType: "PROCEDURE_HANDOVER",
        entityId: proc.id,
        docType,
        category: docCategory,
        fileName: parsed.data.fileName,
        mimeType: safeMime,
        sizeBytes,
        uploadedByUserId: req.auth!.userId,
        contentBase64: parsed.data.fileBase64,
        createdAt: now,
      });
      store.documentAccessLogs.unshift({
        id: crypto.randomUUID(),
        documentId: docId,
        userId: req.auth!.userId,
        userName: req.auth!.user.fullName,
        action: "UPLOAD",
        ipAddress: getClientIp(req),
        createdAt: now,
      });

      proc.timeline.unshift({
        id: crypto.randomUUID(),
        stage: proc.stage,
        note: `تم رفع مرفق إثبات (${docCategory}): ${parsed.data.fileName}`,
        actorUserId: req.auth!.userId,
        timestamp: now,
        entryType: "ATTACHMENT",
      });
      proc.updatedAt = now;

      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "EXTERNAL_PROCEDURE_ATTACHMENT_UPLOADED",
        entityName: "ExternalProcedure",
        entityId: proc.id,
        ipAddress: getClientIp(req),
        newValues: { documentId: docId, fileName: parsed.data.fileName, category: docCategory, sizeBytes },
      });
      saveStore();

      res.status(201).json({
        attachment: {
          id: docId,
          docType,
          category: docCategory,
          fileName: parsed.data.fileName,
          mimeType: safeMime,
          sizeBytes,
          uploadedByUserId: req.auth!.userId,
          uploadedByName: req.auth!.user.fullName,
          createdAt: now,
          isHandoverPrimary: false,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  // Rename or Replace Attachment (Manager / Supervisor)
  router.patch("/procedures/:id/attachments/:docId", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["external:attachments:manage"]);
      const schema = z.object({
        fileName: z.string().trim().min(3).max(240).optional(),
        category: z.string().trim().min(2).max(120).optional(),
        fileBase64: z.string().min(10).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) throw new ValidationError("بيانات تحديث المرفق غير صالحة");

      const store = getStore();
      const proc = store.procedures.find((p) => p.id === req.params.id);
      if (!proc) throw new NotFoundError("الإجراء الخارجي");
      if (!isProcedureInCountryScope(proc, store, req.auth!)) {
        throw new AuthorizationError("هذا الإجراء الخارجي خارج النطاق الجغرافي المصرح لحسابك");
      }

      const doc = store.documents.find(
        (d) =>
          d.id === req.params.docId &&
          d.entityType === "PROCEDURE_HANDOVER" &&
          d.entityId === proc.id
      );
      if (!doc) throw new NotFoundError("المرفق");

      const oldValues = {
        fileName: doc.fileName,
        category: doc.category || doc.docType,
        sizeBytes: doc.sizeBytes,
      };

      const nextName = parsed.data.fileName || doc.fileName;
      if (parsed.data.fileName) {
        const safeMime = resolveSafeMimeType(nextName);
        if (!safeMime) {
          throw new ValidationError("امتداد اسم الملف الجديد غير مسموح به");
        }
        doc.fileName = nextName;
        doc.mimeType = safeMime;
      }
      if (parsed.data.category) {
        doc.category = parsed.data.category;
      }
      if (parsed.data.fileBase64) {
        const sizeBytes = Buffer.from(parsed.data.fileBase64, "base64").length;
        if (sizeBytes > 8 * 1024 * 1024) {
          throw new ValidationError("حجم الملف البديل يتجاوز الحد الأقصى (8 ميجابايت)");
        }
        doc.contentBase64 = parsed.data.fileBase64;
        doc.sizeBytes = sizeBytes;
        store.documentAccessLogs.unshift({
          id: crypto.randomUUID(),
          documentId: doc.id,
          userId: req.auth!.userId,
          userName: req.auth!.user.fullName,
          action: "UPLOAD",
          ipAddress: getClientIp(req),
          createdAt: new Date().toISOString(),
        });
      }

      const now = new Date().toISOString();
      proc.timeline.unshift({
        id: crypto.randomUUID(),
        stage: proc.stage,
        note: `تحديث مرفق (${doc.fileName})${parsed.data.fileBase64 ? " — تم استبدال نسخة الملف" : ""}`,
        actorUserId: req.auth!.userId,
        timestamp: now,
        entryType: "ATTACHMENT",
      });
      proc.updatedAt = now;

      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "EXTERNAL_PROCEDURE_ATTACHMENT_UPDATED",
        entityName: "ExternalProcedure",
        entityId: proc.id,
        ipAddress: getClientIp(req),
        oldValues,
        newValues: {
          documentId: doc.id,
          fileName: doc.fileName,
          category: doc.category || doc.docType,
          sizeBytes: doc.sizeBytes,
          replacedBytes: Boolean(parsed.data.fileBase64),
        },
      });
      saveStore();

      res.json({
        attachment: {
          id: doc.id,
          docType: doc.docType,
          category: doc.category || doc.docType,
          fileName: doc.fileName,
          mimeType: doc.mimeType,
          sizeBytes: doc.sizeBytes,
          uploadedByUserId: doc.uploadedByUserId,
          createdAt: doc.createdAt,
          isHandoverPrimary: proc.handover?.handoverProofDocumentId === doc.id,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  // Delete Attachment (Manager / Supervisor; preserves primary signed handover proof integrity)
  router.delete("/procedures/:id/attachments/:docId", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["external:attachments:manage"]);
      const store = getStore();
      const proc = store.procedures.find((p) => p.id === req.params.id);
      if (!proc) throw new NotFoundError("الإجراء الخارجي");
      if (!isProcedureInCountryScope(proc, store, req.auth!)) {
        throw new AuthorizationError("هذا الإجراء الخارجي خارج النطاق الجغرافي المصرح لحسابك");
      }

      const idx = store.documents.findIndex(
        (d) =>
          d.id === req.params.docId &&
          d.entityType === "PROCEDURE_HANDOVER" &&
          d.entityId === proc.id
      );
      if (idx === -1) throw new NotFoundError("المرفق");

      const doc = store.documents[idx];
      if (proc.stage === "HANDED_OVER" && proc.handover?.handoverProofDocumentId === doc.id) {
        throw new ValidationError(
          "لا يمكن حذف محضر التسليم الرسمي الأساسي لملف مكتمل التوظيف — يمكنك استبدال النسخة بدلاً من الحذف للحفاظ على سلامة التدقيق"
        );
      }

      store.documents.splice(idx, 1);
      const candForProc = store.candidates.find((c) => c.id === proc.candidateId);
      const deletionReason = readOptionalDeleteReason(req);
      moveToRecycleBin(store, {
        entityType: "DOCUMENT",
        entityId: doc.id,
        displayTitle: `${doc.fileName}`,
        displaySubtitle: `مرفق إجراء خارجي (${proc.code})`,
        deletionReason: deletionReason || `حذف مرفق من الإجراء الخارجي ${proc.code}`,
        countryHint: candForProc?.nationality || null,
        deletedByUserId: req.auth!.userId,
        deletedByName: req.auth!.user.fullName,
        payload: doc as unknown as Record<string, unknown>,
      });
      const now = new Date().toISOString();
      proc.timeline.unshift({
        id: crypto.randomUUID(),
        stage: proc.stage,
        note: `تم نقل مرفق إلى سلة المهملات: ${doc.fileName}`,
        actorUserId: req.auth!.userId,
        timestamp: now,
        entryType: "ATTACHMENT",
      });
      proc.updatedAt = now;

      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "EXTERNAL_PROCEDURE_ATTACHMENT_SOFT_DELETED",
        entityName: "ExternalProcedure",
        entityId: proc.id,
        ipAddress: getClientIp(req),
        oldValues: { documentId: doc.id, fileName: doc.fileName, category: doc.category || doc.docType },
      });
      saveStore();

      res.json({ deletedId: doc.id });
    } catch (err) {
      next(err);
    }
  });
}

