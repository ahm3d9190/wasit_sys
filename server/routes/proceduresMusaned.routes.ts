import express, { type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import { AuthorizationError, NotFoundError, ValidationError } from "../security.ts";
import { appendAuditLog, getStore, saveStore } from "../store.ts";
import { assertPerm, getClientIp, requireAuth } from "../middleware/auth.ts";
import { isProcedureInCountryScope, recordEntityActivity } from "../helpers/domainHelpers.ts";
import { runMusanedAutoVerify } from "../services/musanedAutoCheck.ts";
import { performMusanedLookup } from "../services/musanedLookupService.ts";

export function registerProcedureMusanedRoutes(router: express.Router): void {
  const handleVerifyMusaned = async (req: Request, res: Response, next: NextFunction) => {
    try {
      assertPerm(req.auth!, [
        "external:procedures:view",
        "external:stage:update",
        "external:procedures:manage",
      ]);
      const store = getStore();
      const proc = store.procedures.find((p) => p.id === req.params.id);
      if (!proc) throw new NotFoundError("الإجراء الخارجي");
      if (!isProcedureInCountryScope(proc, store, req.auth!)) {
        throw new AuthorizationError("هذا الإجراء الخارجي خارج النطاق الجغرافي المصرح لحسابك");
      }

      const isExternalDelegate =
        !req.auth!.isOwner &&
        (Boolean(req.auth!.user.countryScopedAccess) ||
          (req.auth!.roles || []).includes("Representative"));
      if (isExternalDelegate) {
        throw new AuthorizationError("التحقق من مساند وبيانات العميل متاح لموظفي المكتب فقط");
      }

      const body = (req.body || {}) as {
        confirmManualStatus?: "VERIFIED" | "NOT_FOUND";
        visaNumber?: string;
        musanedContractNo?: string;
        musanedRequestNo?: string;
        nationalIdOrIqama?: string;
        hijriDobOrIqamaExpiry?: string;
        saveOnly?: boolean;
        note?: string;
      };
      const cust = store.customers.find((c) => c.id === proc.customerId);
      const cand = store.candidates.find((c) => c.id === proc.candidateId);

      if (body.visaNumber?.trim()) proc.visaNumber = body.visaNumber.trim();
      if (body.musanedContractNo?.trim()) proc.musanedContractNo = body.musanedContractNo.trim();
      if (body.musanedRequestNo !== undefined) {
        proc.musanedRequestNo = body.musanedRequestNo.trim() || null;
      }
      if (cust) {
        if (body.nationalIdOrIqama !== undefined && cust.customerType === "INDIVIDUAL") {
          cust.nationalIdOrIqama = body.nationalIdOrIqama.trim() || cust.nationalIdOrIqama;
        }
        if (body.hijriDobOrIqamaExpiry !== undefined) {
          cust.hijriDobOrIqamaExpiry = body.hijriDobOrIqamaExpiry.trim() || null;
        }
      }

      const now = new Date().toISOString();
      if (body.saveOnly) {
        proc.updatedAt = now;
        if (cust) {
          recordEntityActivity({
            entityType: "client",
            entityId: cust.id,
            actionType: "MUSANED_DATA_UPDATED",
            importance: "normal",
            summaryAr: `تحديث بيانات التحقق من مساند للعميل (${proc.code})`,
            actorId: req.auth!.userId,
            actorName: req.auth!.user.fullName,
          });
        }
        if (cand) {
          recordEntityActivity({
            entityType: "candidate",
            entityId: cand.id,
            actionType: "MUSANED_DATA_UPDATED",
            importance: "normal",
            summaryAr: `تحديث رقم طلب مساند للإجراء ${proc.code}`,
            actorId: req.auth!.userId,
            actorName: req.auth!.user.fullName,
          });
        }
        appendAuditLog({
          actorUserId: req.auth!.userId,
          action: "PROCEDURE_MUSANED_DATA_SAVED",
          entityName: "ExternalProcedure",
          entityId: proc.id,
          ipAddress: getClientIp(req),
          newValues: {
            musanedRequestNo: proc.musanedRequestNo || null,
            hijriDobOrIqamaExpiry: cust?.hijriDobOrIqamaExpiry || null,
          },
        });
        saveStore();
        return res.json({
          saved: true,
          inquiryUrl: "https://musaned.gov.sa/ar/visa-status-inquiry",
          customerIdentifier: cust?.nationalIdOrIqama || cust?.crNumber || "",
          customerHijriDobOrIqamaExpiry: cust?.hijriDobOrIqamaExpiry || null,
          musanedRequestNo: proc.musanedRequestNo || null,
          procedure: proc,
        });
      }

      let verificationStatus: "verified" | "not_found" | "manual_verification_required";
      let summaryAr: string;

      if (body.confirmManualStatus === "VERIFIED") {
        verificationStatus = "verified";
        summaryAr = body.note?.trim() || "تم التحقق وتأكيد حالة التأشيرة/مساند يدوياً";
      } else if (body.confirmManualStatus === "NOT_FOUND") {
        verificationStatus = "not_found";
        summaryAr = body.note?.trim() || "تم تأكيد عدم توفر بيانات في مساند واستمرار المعاملة";
      } else {
        const lookup = await performMusanedLookup(proc);
        verificationStatus = lookup.status;
        summaryAr = lookup.summaryAr;
      }

      proc.musanedVerification = {
        status: verificationStatus,
        checkedAt: now,
        summaryAr,
        musanedContractNo: proc.musanedContractNo || null,
        visaNumber: proc.visaNumber || null,
      };
      proc.updatedAt = now;

      if (cand) {
        recordEntityActivity({
          entityType: "candidate",
          entityId: cand.id,
          actionType: "MUSANED_VERIFICATION",
          importance: verificationStatus === "verified" ? "important" : "normal",
          summaryAr: `استعلام مساند للإجراء ${proc.code}: ${summaryAr}`,
          actorId: req.auth!.userId,
          actorName: req.auth!.user.fullName,
        });
      }
      if (cust) {
        recordEntityActivity({
          entityType: "client",
          entityId: cust.id,
          actionType: "MUSANED_VERIFICATION",
          importance: verificationStatus === "verified" ? "important" : "normal",
          summaryAr: `استعلام مساند للإجراء ${proc.code}: ${summaryAr}`,
          actorId: req.auth!.userId,
          actorName: req.auth!.user.fullName,
        });
      }
      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "PROCEDURE_MUSANED_VERIFIED",
        entityName: "ExternalProcedure",
        entityId: proc.id,
        ipAddress: getClientIp(req),
        newValues: proc.musanedVerification,
      });
      saveStore();

      res.json({
        verification: proc.musanedVerification,
        inquiryUrl: "https://musaned.gov.sa/ar/visa-status-inquiry",
        copyValue: proc.visaNumber || proc.musanedContractNo || "",
        procedure: proc,
      });
    } catch (err) {
      next(err);
    }
  };

  router.post("/external-procedures/:id/verify-musaned", requireAuth, handleVerifyMusaned);
  router.post("/procedures/:id/verify-musaned", requireAuth, handleVerifyMusaned);

  const handleAutoVerifyMusaned = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const auth = req.auth!;
      const isExternalDelegate =
        !auth.isOwner &&
        (Boolean(auth.user.countryScopedAccess) || (auth.roles || []).includes("Representative"));
      if (isExternalDelegate) {
        throw new AuthorizationError("التحقق الأوتوماتيكي من مساند متاح لموظفي المكتب فقط");
      }

      const store = getStore();
      const proc = store.procedures.find((p) => p.id === req.params.id);
      if (!proc) throw new NotFoundError("الإجراء الخارجي");
      if (!isProcedureInCountryScope(proc, store, auth)) {
        throw new AuthorizationError("هذا الإجراء الخارجي خارج النطاق الجغرافي المصرح لحسابك");
      }

      const schema = z.object({
        nationalId: z.string().trim().min(1, "رقم الهوية أو الإقامة مطلوب"),
        hijriDate: z.string().trim().min(1, "التاريخ الهجري مطلوب"),
        requestNo: z.string().trim().min(1, "رقم طلب مساند مطلوب"),
        mode: z.enum(["visible", "background"]).default("visible"),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError(parsed.error.issues[0]?.message || "بيانات التحقق غير مكتملة");
      }

      const { nationalId, hijriDate, requestNo, mode } = parsed.data;
      if (/^REQ-/i.test(requestNo)) {
        throw new ValidationError(
          "رقم طلب مساند يجب أن يكون رقم الطلب في منصة مساند وليس رمز الطلب الداخلي REQ-..."
        );
      }

      const cust = store.customers.find((c) => c.id === proc.customerId);
      const cand = store.candidates.find((c) => c.id === proc.candidateId);

      if (cust) {
        if (cust.customerType === "INDIVIDUAL") {
          cust.nationalIdOrIqama = nationalId;
        }
        cust.hijriDobOrIqamaExpiry = hijriDate;
      }
      proc.musanedRequestNo = requestNo;

      const result = await runMusanedAutoVerify({ nationalId, hijriDate, requestNo, mode });

      if (result.ok) {
        const isNotFound =
          result.rawResultText.includes("لا توجد بيانات") ||
          result.rawResultText.includes("غير موجود");
        proc.musanedVerification = {
          status: isNotFound ? "not_found" : "verified",
          checkedAt: result.checkedAt,
          summaryAr: result.statusSummary,
          musanedContractNo: proc.musanedContractNo || null,
          visaNumber: proc.visaNumber || null,
        };
        proc.updatedAt = result.checkedAt;

        const logSummary = `تحقق أوتوماتيكي من مساند (${proc.code}) بواسطة ${auth.user.fullName}: ${result.statusSummary}`;
        if (cand) {
          recordEntityActivity({
            entityType: "candidate",
            entityId: cand.id,
            module: "procedures",
            actionType: "MUSANED_AUTO_VERIFICATION",
            importance: "important",
            summaryAr: logSummary,
            actorId: auth.userId,
            actorName: auth.user.fullName,
          });
        }
        if (cust) {
          recordEntityActivity({
            entityType: "client",
            entityId: cust.id,
            module: "procedures",
            actionType: "MUSANED_AUTO_VERIFICATION",
            importance: "important",
            summaryAr: logSummary,
            actorId: auth.userId,
            actorName: auth.user.fullName,
          });
        }
        appendAuditLog({
          actorUserId: auth.userId,
          action: "PROCEDURE_MUSANED_AUTO_VERIFIED",
          entityName: "ExternalProcedure",
          entityId: proc.id,
          ipAddress: getClientIp(req),
          newValues: proc.musanedVerification,
        });
      }

      saveStore();
      res.json({
        ...result,
        verification: proc.musanedVerification || null,
        procedure: proc,
      });
    } catch (err) {
      next(err);
    }
  };

  router.post("/procedures/:id/verify-musaned/auto", requireAuth, handleAutoVerifyMusaned);
  router.post("/external-procedures/:id/verify-musaned/auto", requireAuth, handleAutoVerifyMusaned);
}

