import express from "express";
import crypto from "crypto";
import { z } from "zod";
import { getStore, saveStore, type InternalCandidate } from "../store.ts";
import { encryptSensitiveField, decryptSensitiveField, ValidationError } from "../security.ts";
import { assertPerm, requireAuth } from "../middleware/auth.ts";
import { recordEntityActivity } from "../helpers/domainHelpers.ts";
import { broadcastDataChange } from "../sse.ts";
import { toLatinDigits } from "../../src/shared/latinDigits.ts";
import type {
  CustomerRecord,
  ExpenseRecord,
  RecruitmentRequest,
} from "../../src/shared/types.ts";

function nextCode(prefix: string, existingCodes: string[]): string {
  let max = 0;
  for (const c of existingCodes) {
    const m = String(c || "").match(/\d+/g);
    if (m) {
      const n = Number(m[m.length - 1]);
      if (Number.isFinite(n) && n > max) max = n;
    }
  }
  return `${prefix}-${String(max + 1).padStart(4, "0")}`;
}

export function registerExcelRoutes(router: express.Router): void {
  // 1. Bulk Import Candidates
  router.post("/excel/import/candidates", requireAuth, (req, res, next) => {
    try {
      const auth = req.auth!;
      assertPerm(auth, ["candidates:manage"]);

      const schema = z.object({
        rows: z.array(
          z.object({
            fullName: z.string().min(2),
            nationality: z.string().min(2),
            profession: z.string().min(2),
            passportNumber: z.string().optional().default(""),
            phone: z.string().optional().default(""),
            age: z.union([z.number(), z.string()]).optional(),
            religion: z.string().optional().default("غير محدد"),
            maritalStatus: z.string().optional().default("غير محدد"),
            experienceYears: z.union([z.number(), z.string()]).optional(),
            salarySar: z.union([z.number(), z.string()]).optional(),
            notes: z.string().optional().default(""),
          })
        ).min(1),
      });

      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError("بيانات استيراد المرشحين غير مكتملة أو غير صالحة");
      }

      const store = getStore();
      const nowIso = new Date().toISOString();
      const created: InternalCandidate[] = [];
      let skippedDuplicates = 0;

      for (const row of parsed.data.rows) {
        const passport = toLatinDigits(row.passportNumber || "").trim().toUpperCase();
        if (
          passport &&
          store.candidates.some((c) => {
            try {
              const existingPassport = decryptSensitiveField(c.encryptedPassport || "");
              return toLatinDigits(existingPassport).trim().toUpperCase() === passport;
            } catch {
              return false;
            }
          })
        ) {
          skippedDuplicates++;
          continue;
        }

        const code = nextCode(
          "CND",
          [...store.candidates, ...created].map((c) => c.code)
        );
        const ageNum = Number(toLatinDigits(String(row.age ?? "26")));
        const expNum = Number(toLatinDigits(String(row.experienceYears ?? "2")));
        const salNum = Number(toLatinDigits(String(row.salarySar ?? "1200")));

        const candidate = {
          id: crypto.randomUUID(),
          code,
          fullName: toLatinDigits(row.fullName).trim(),
          nationality: row.nationality.trim(),
          profession: row.profession.trim(),
          encryptedPassport: encryptSensitiveField(passport || `TMP-${code}`),
          phone: toLatinDigits(row.phone || "").trim(),
          age: Number.isFinite(ageNum) && ageNum >= 18 && ageNum <= 65 ? ageNum : 26,
          religion: row.religion || "غير محدد",
          maritalStatus: row.maritalStatus || "غير محدد",
          languages: ["العربية"],
          experienceYears: Number.isFinite(expNum) && expNum >= 0 ? expNum : 0,
          expectedSalarySar: Number.isFinite(salNum) && salNum > 0 ? salNum : 1200,
          pipelineStage: "RAW_FILES",
          availabilityStatus: "AVAILABLE_FOR_MATCHING",
          notes: row.notes || "تم الاستيراد عبر ملف Excel",
          createdByUserId: auth.user.id,
          createdAt: nowIso,
          updatedAt: nowIso,
        } as unknown as InternalCandidate;

        store.candidates.unshift(candidate);
        created.push(candidate);

        recordEntityActivity({
          entityType: "candidate",
          entityId: candidate.id,
          entityName: candidate.fullName,
          entityCode: candidate.code,
          module: "candidates",
          actionType: "EXCEL_IMPORT_CANDIDATE",
          importance: "important",
          summaryAr: `استيراد ملف المرشح ${candidate.fullName} (${candidate.code}) عبر Excel`,
          actorId: auth.user.id,
          actorName: auth.user.fullName,
        });
      }

      saveStore();
      broadcastDataChange(
        { scope: "candidates", method: "POST", path: "/excel/import/candidates", timestamp: nowIso },
        auth.user.id
      );
      res.status(201).json({
        importedCount: created.length,
        skippedDuplicates,
        message: `تم استيراد ${toLatinDigits(created.length)} مرشح بنجاح${
          skippedDuplicates > 0 ? ` (تم تخطي ${toLatinDigits(skippedDuplicates)} مكرر)` : ""
        }`,
      });
    } catch (err) {
      next(err);
    }
  });

  // 2. Bulk Import Customers
  router.post("/excel/import/customers", requireAuth, (req, res, next) => {
    try {
      const auth = req.auth!;
      assertPerm(auth, ["customers:manage"]);

      const schema = z.object({
        rows: z.array(
          z.object({
            fullName: z.string().min(2),
            phone: z.string().min(6),
            customerType: z.enum(["INDIVIDUAL", "COMPANY"]).optional().default("INDIVIDUAL"),
            nationalIdOrIqama: z.string().optional().nullable(),
            crNumber: z.string().optional().nullable(),
            city: z.string().optional().default("الرياض"),
            email: z.string().optional().nullable(),
            address: z.string().optional().nullable(),
          })
        ).min(1),
      });

      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError("بيانات استيراد العملاء غير مكتملة أو غير صالحة");
      }

      const store = getStore();
      const nowIso = new Date().toISOString();
      const created: CustomerRecord[] = [];
      let skippedDuplicates = 0;

      for (const row of parsed.data.rows) {
        const cleanPhone = toLatinDigits(row.phone).replace(/\s+/g, "").trim();
        const cleanId = row.nationalIdOrIqama ? toLatinDigits(row.nationalIdOrIqama).trim() : null;

        if (
          cleanId &&
          store.customers.some((c) => toLatinDigits(c.nationalIdOrIqama || "").trim() === cleanId)
        ) {
          skippedDuplicates++;
          continue;
        }

        const code = nextCode(
          "CUS",
          [...store.customers, ...created].map((c) => c.code)
        );

        const customer: CustomerRecord = {
          id: crypto.randomUUID(),
          code,
          customerType: row.customerType || "INDIVIDUAL",
          fullName: toLatinDigits(row.fullName).trim(),
          companyName: row.customerType === "COMPANY" ? toLatinDigits(row.fullName).trim() : null,
          nationalIdOrIqama: cleanId,
          hijriDobOrIqamaExpiry: null,
          crNumber: row.crNumber ? toLatinDigits(row.crNumber).trim() : null,
          phone: cleanPhone,
          secondaryPhone: null,
          email: row.email || null,
          city: row.city || "الرياض",
          address: row.address || null,
          consentNotifications: true,
          interactions: [],
          createdAt: nowIso,
        };

        store.customers.unshift(customer);
        created.push(customer);

        recordEntityActivity({
          entityType: "client",
          entityId: customer.id,
          entityName: customer.fullName,
          entityCode: customer.code,
          module: "clients",
          actionType: "EXCEL_IMPORT_CUSTOMER",
          importance: "important",
          summaryAr: `استيراد ملف العميل ${customer.fullName} (${customer.code}) عبر Excel`,
          actorId: auth.user.id,
          actorName: auth.user.fullName,
        });
      }

      saveStore();
      broadcastDataChange(
        { scope: "customers", method: "POST", path: "/excel/import/customers", timestamp: nowIso },
        auth.user.id
      );
      res.status(201).json({
        importedCount: created.length,
        skippedDuplicates,
        message: `تم استيراد ${toLatinDigits(created.length)} عميل بنجاح${
          skippedDuplicates > 0 ? ` (تم تخطي ${toLatinDigits(skippedDuplicates)} مكرر)` : ""
        }`,
      });
    } catch (err) {
      next(err);
    }
  });

  // 3. Bulk Import Requests
  router.post("/excel/import/requests", requireAuth, (req, res, next) => {
    try {
      const auth = req.auth!;
      assertPerm(auth, ["requests:manage"]);

      const schema = z.object({
        rows: z.array(
          z.object({
            customerName: z.string().min(2),
            customerPhone: z.string().optional().default(""),
            profession: z.string().min(2),
            nationality: z.string().min(2),
            quantity: z.union([z.number(), z.string()]).optional().default(1),
            salarySar: z.union([z.number(), z.string()]).optional().default(1200),
            city: z.string().optional().default("الرياض"),
            notes: z.string().optional().default(""),
          })
        ).min(1),
      });

      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError("بيانات استيراد طلبات الاستقدام غير صالحة");
      }

      const store = getStore();
      const nowIso = new Date().toISOString();
      const created: RecruitmentRequest[] = [];

      for (const row of parsed.data.rows) {
        const cleanPhone = toLatinDigits(row.customerPhone || "").replace(/\s+/g, "").trim();
        const cleanName = toLatinDigits(row.customerName).trim();
        let customer = store.customers.find(
          (c) =>
            (cleanPhone && toLatinDigits(c.phone).replace(/\s+/g, "") === cleanPhone) ||
            c.fullName.trim() === cleanName
        );
        if (!customer) {
          const cusCode = nextCode("CUS", store.customers.map((c) => c.code));
          customer = {
            id: crypto.randomUUID(),
            code: cusCode,
            customerType: "INDIVIDUAL",
            fullName: cleanName,
            companyName: null,
            nationalIdOrIqama: null,
            crNumber: null,
            phone: cleanPhone || "0500000000",
            secondaryPhone: null,
            email: null,
            city: row.city || "الرياض",
            address: null,
            consentNotifications: true,
            interactions: [],
            createdAt: nowIso,
          };
          store.customers.unshift(customer);
        }

        const reqCode = nextCode(
          "REQ",
          [...store.requests, ...created].map((r) => r.code)
        );
        const qty = Math.max(1, Number(toLatinDigits(String(row.quantity || 1))) || 1);
        const salary = Math.max(500, Number(toLatinDigits(String(row.salarySar || 1200))) || 1200);
        const reqId = crypto.randomUUID();

        const request: RecruitmentRequest = {
          id: reqId,
          code: reqCode,
          customerId: customer.id,
          assignedUserId: auth.user.id,
          status: "OPEN",
          priority: "MEDIUM",
          notes: row.notes || "تم الاستيراد عبر Excel",
          location: row.city || customer.city || "الرياض",
          officerName: auth.user.fullName,
          lineItems: [
            {
              id: crypto.randomUUID(),
              requestId: reqId,
              profession: row.profession.trim(),
              nationality: row.nationality.trim(),
              religion: "غير محدد",
              minAge: 21,
              maxAge: 45,
              minExperienceYears: 0,
              maxSalarySar: salary,
              requireGccExperience: false,
              notes: row.notes || null,
              quantities: {
                orq: qty,
                cq: 0,
                erq: qty,
                aaq: 0,
                dhq: 0,
                ipq: 0,
                ruq: qty,
              },
              quantityHistory: [
                {
                  id: crypto.randomUUID(),
                  delta: qty,
                  type: "INITIAL",
                  reason: "استيراد عبر Excel",
                  actorUserId: auth.user.id,
                  createdAt: nowIso,
                },
              ],
            },
          ],
          createdAt: nowIso,
          updatedAt: nowIso,
        };

        store.requests.unshift(request);
        created.push(request);

        recordEntityActivity({
          entityType: "client",
          entityId: customer.id,
          entityName: `${customer.fullName} — ${row.profession}`,
          entityCode: request.code,
          module: "requests",
          actionType: "EXCEL_IMPORT_REQUEST",
          importance: "important",
          taskRefId: request.id,
          summaryAr: `استيراد طلب استقدام ${request.code} للعميل ${customer.fullName} عبر Excel`,
          actorId: auth.user.id,
          actorName: auth.user.fullName,
        });
      }

      saveStore();
      broadcastDataChange(
        { scope: "requests", method: "POST", path: "/excel/import/requests", timestamp: nowIso },
        auth.user.id
      );
      broadcastDataChange(
        { scope: "customers", method: "POST", path: "/excel/import/requests", timestamp: nowIso },
        auth.user.id
      );
      res.status(201).json({
        importedCount: created.length,
        message: `تم استيراد ${toLatinDigits(created.length)} طلب استقدام بنجاح`,
      });
    } catch (err) {
      next(err);
    }
  });

  // 4. Bulk Import Expenses (Finance)
  router.post("/excel/import/expenses", requireAuth, (req, res, next) => {
    try {
      const auth = req.auth!;
      assertPerm(auth, ["finance:expense:record"]);

      const schema = z.object({
        rows: z.array(
          z.object({
            category: z.string().min(2),
            description: z.string().min(2),
            amountSar: z.union([z.number(), z.string()]),
            method: z.enum(["BANK_TRANSFER", "CASH", "OTHER"]).optional().default("CASH"),
            referenceNo: z.string().optional().default(""),
          })
        ).min(1),
      });

      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError("بيانات استيراد المصروفات غير صالحة");
      }

      const store = getStore();
      const nowIso = new Date().toISOString();
      const created: ExpenseRecord[] = [];

      for (const row of parsed.data.rows) {
        const amt = Number(toLatinDigits(String(row.amountSar)));
        if (!Number.isFinite(amt) || amt <= 0) continue;

        const code = nextCode(
          "EXP",
          [...store.expenses, ...created].map((e) => e.code)
        );

        const expense: ExpenseRecord = {
          id: crypto.randomUUID(),
          code,
          requestId: null,
          category: row.category.trim(),
          description: toLatinDigits(row.description).trim(),
          amountSar: amt,
          method: row.method || "CASH",
          referenceNo: toLatinDigits(row.referenceNo || "").trim() || code,
          operationNo: `OP-EXP-${code}`,
          responsibleEmployeeName: auth.user.fullName,
          approvalStatus: "APPROVED",
          recordedByUserId: auth.user.id,
          createdAt: nowIso,
          updatedAt: nowIso,
        } as unknown as ExpenseRecord;

        store.expenses.unshift(expense);
        created.push(expense);

        recordEntityActivity({
          entityType: "system",
          entityId: expense.id,
          entityName: expense.description,
          entityCode: expense.code,
          module: "finance",
          actionType: "EXCEL_IMPORT_EXPENSE",
          importance: "important",
          summaryAr: `استيراد مصروف ${expense.code} (${toLatinDigits(amt)} ر.س) عبر Excel`,
          actorId: auth.user.id,
          actorName: auth.user.fullName,
        });
      }

      saveStore();
      broadcastDataChange(
        { scope: "finance", method: "POST", path: "/excel/import/expenses", timestamp: nowIso },
        auth.user.id
      );
      res.status(201).json({
        importedCount: created.length,
        message: `تم استيراد ${toLatinDigits(created.length)} مصروف بنجاح`,
      });
    } catch (err) {
      next(err);
    }
  });

  // 5. Bulk Update External Procedures via Excel
  router.post("/excel/import/procedures", requireAuth, (req, res, next) => {
    try {
      const auth = req.auth!;
      assertPerm(auth, ["external:procedures:manage"]);

      const schema = z.object({
        rows: z.array(
          z.object({
            code: z.string().min(2),
            musanedContractNo: z.string().optional(),
            musanedRequestNo: z.string().optional(),
            visaNumber: z.string().optional(),
            flightNumber: z.string().optional(),
            arrivalDate: z.string().optional(),
            note: z.string().optional(),
          })
        ).min(1),
      });

      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError("بيانات تحديث الإجراءات الخارجية غير صالحة");
      }

      const store = getStore();
      const nowIso = new Date().toISOString();
      let updatedCount = 0;

      for (const row of parsed.data.rows) {
        const cleanCode = toLatinDigits(row.code).trim().toUpperCase();
        const proc = store.procedures.find(
          (p) => p.code.toUpperCase() === cleanCode
        );
        if (!proc) continue;

        if (row.musanedContractNo) proc.musanedContractNo = toLatinDigits(row.musanedContractNo).trim();
        if (row.musanedRequestNo) proc.musanedRequestNo = toLatinDigits(row.musanedRequestNo).trim();
        if (row.visaNumber) proc.visaNumber = toLatinDigits(row.visaNumber).trim();
        if (row.flightNumber) proc.flightNumber = toLatinDigits(row.flightNumber).trim();
        if (row.arrivalDate) proc.arrivalDate = toLatinDigits(row.arrivalDate).trim();
        proc.updatedAt = nowIso;
        updatedCount++;

        recordEntityActivity({
          entityType: "candidate",
          entityId: proc.candidateId,
          entityName: proc.code,
          entityCode: proc.code,
          module: "procedures",
          actionType: "EXCEL_BULK_UPDATE_PROCEDURE",
          importance: "important",
          taskRefId: proc.id,
          summaryAr: `تحديث بيانات الإجراء ${proc.code} عبر استيراد Excel`,
          notes: row.note || null,
          actorId: auth.user.id,
          actorName: auth.user.fullName,
        });
      }

      saveStore();
      broadcastDataChange(
        { scope: "procedures", method: "POST", path: "/excel/import/procedures", timestamp: nowIso },
        auth.user.id
      );
      res.json({
        importedCount: updatedCount,
        message: `تم تحديث ${toLatinDigits(updatedCount)} إجراء خارجي بنجاح`,
      });
    } catch (err) {
      next(err);
    }
  });
}
