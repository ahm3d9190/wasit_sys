import express from "express";
import crypto from "crypto";
import { z } from "zod";
import { BruteForceLimiter } from "../core/security/serverHardening.ts";
import {
  AppError,
  NotFoundError,
  ValidationError,
  decryptSensitiveField,
  encryptSensitiveField,
  maskPassportNumber,
  resolveSafeMimeType,
} from "../security.ts";
import { computeAgeFromDob } from "../engine.ts";
import { allocateNextCodeNumber, appendAuditLog, getStore, saveStore } from "../store.ts";
import { getClientIp } from "../middleware/auth.ts";
import { classifyCandidateDocument } from "../../src/lib/documentClassifier.ts";
import { notifyNewCandidateAdded } from "../helpers/domainHelpers.ts";
import { broadcastDataChange } from "../sse.ts";

export function registerPublicRoutes(router: express.Router): void {
  const intakeSubmitLimiter = new BruteForceLimiter({
    maxAttempts: 15,
    windowMs: 15 * 60 * 1000,
    lockMs: 15 * 60 * 1000,
  });

  // The legacy `general` QR token never expires. Operators can now disable it
  // or give it an explicit expiry without changing existing printed QR codes.
  const isGeneralIntakeAllowed = (): boolean => {
    if (process.env.DISABLE_GENERAL_INTAKE === "true") return false;
    const expiresAt = (process.env.GENERAL_INTAKE_EXPIRES_AT || "").trim();
    if (expiresAt) {
      const ms = new Date(expiresAt).getTime();
      if (Number.isFinite(ms) && Date.now() > ms) return false;
    }
    return true;
  };

  // Candidate tracking is unauthenticated and can be probed with passport
  // numbers, so it must be rate limited to prevent enumeration/brute force.
  const trackingInquiryLimiter = new BruteForceLimiter({
    maxAttempts: 20,
    windowMs: 10 * 60 * 1000,
    lockMs: 15 * 60 * 1000,
  });

  // Public QR Intake Metadata (Zero sensitive data)
  router.get("/public/intake/:token", (req, res, next) => {
    try {
      const store = getStore();
      const rawToken = String(req.params.token || "").trim();
      const tokenRecord = (store.intakeTokens || []).find(
        (t) => t.token === rawToken && t.active
      );
      const isDefaultGeneral = rawToken === "general" && isGeneralIntakeAllowed();
      if (!tokenRecord && !isDefaultGeneral) {
        throw new NotFoundError("رابط الاستقبال غير صالح أو منتهي الصلاحية");
      }

      res.json({
        valid: true,
        token: rawToken,
        labelAr: tokenRecord?.labelAr || "بوابة استقبال طلبات المرشحين",
        delegateName: tokenRecord?.delegateName || null,
        office: {
          nameAr: store.office.nameAr,
          nameEn: store.office.nameEn,
          logoDataUrl: store.office.logoDataUrl || null,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  // Public QR Intake Submission -> Strictly lands in INCOMING_QR (طلبات الوارد)
  router.post("/public/intake/:token/submit", async (req, res, next) => {
    try {
      const ip = getClientIp(req);
      const limit = intakeSubmitLimiter.check(ip, "qr-intake");
      if (limit.blocked) {
        throw new AppError("تم تجاوز الحد المسموح للإرسال، يرجى المحاولة لاحقاً", 429);
      }
      intakeSubmitLimiter.recordFailure(ip, "qr-intake");

      const store = getStore();
      const rawToken = String(req.params.token || "").trim();
      const tokenRecord = (store.intakeTokens || []).find(
        (t) => t.token === rawToken && t.active
      );
      if (!tokenRecord && (rawToken !== "general" || !isGeneralIntakeAllowed())) {
        throw new NotFoundError("رابط الاستقبال غير صالح");
      }

      const schema = z.object({
        fullName: z.string().trim().min(3, "يرجى إدخال الاسم الكامل"),
        gender: z.enum(["FEMALE", "MALE"]).optional().nullable(),
        nationality: z.string().trim().min(2, "يرجى إدخال الجنسية"),
        profession: z.string().trim().min(2, "يرجى إدخال المهنة"),
        secondaryProfession: z.string().trim().max(120).optional().nullable(),
        dateOfBirth: z.string().min(4).optional().nullable(),
        age: z.number().int().min(18).max(65).optional(),
        placeOfBirth: z.string().trim().max(120).optional().nullable(),
        maritalStatus: z.string().trim().max(60).optional().nullable(),
        childrenCount: z.number().int().min(0).max(20).optional().nullable(),
        religion: z.string().trim().min(2).default("مسلم / مسلمة"),
        heightCm: z.number().min(100).max(230).optional().nullable(),
        weightKg: z.number().min(30).max(200).optional().nullable(),
        phone: z.string().trim().max(40).optional().nullable(),
        whatsapp: z.string().trim().max(40).optional().nullable(),
        email: z.string().trim().email("صيغة البريد الإلكتروني غير صحيحة").or(z.literal("")).optional().nullable(),
        currentCountry: z.string().trim().max(80).optional().nullable(),
        currentCity: z.string().trim().max(100).optional().nullable(),
        currentAddress: z.string().trim().max(260).optional().nullable(),
        emergencyContactName: z.string().trim().max(120).optional().nullable(),
        emergencyContactRelation: z.string().trim().max(60).optional().nullable(),
        emergencyContactPhone: z.string().trim().max(40).optional().nullable(),
        passportNumber: z.string().trim().min(4, "يرجى إدخال رقم الجواز"),
        passportIssueDate: z.string().trim().max(30).optional().nullable(),
        passportExpiryDate: z.string().trim().max(30).optional().nullable(),
        passportIssuePlace: z.string().trim().max(100).optional().nullable(),
        experienceYears: z.number().min(0).max(40).default(0),
        gccExperience: z.boolean().default(false),
        previousCountries: z.string().trim().max(200).optional().nullable(),
        educationLevel: z.string().trim().max(80).optional().nullable(),
        expectedSalarySar: z.number().min(0).max(50000).optional().nullable(),
        availabilityToTravel: z.string().trim().max(60).optional().nullable(),
        hasDrivingLicense: z.boolean().default(false),
        serviceDeliveryType: z.enum(["HOME_SERVICE", "SALON_ONLY", "MULTI"]).nullable().optional(),
        arabicLevel: z.string().trim().max(60).optional().nullable(),
        englishLevel: z.string().trim().max(60).optional().nullable(),
        otherLanguages: z.string().trim().max(160).optional().nullable(),
        skills: z.array(z.string().trim().min(1).max(80)).max(30).default([]),
        applicantNotes: z.string().trim().max(1500).optional().nullable(),
        consentConfirmed: z.boolean().optional().default(true),
        files: z
          .array(
            z.object({
              fileName: z.string().trim().min(2).max(160),
              mimeType: z.string().trim().min(3),
              docType: z.string().trim().max(40).optional(),
              contentBase64: z.string().min(4).max(15_000_000),
            })
          )
          .max(14)
          .default([]),
      });

      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError(parsed.error.issues[0]?.message || "يرجى استكمال البيانات المطلوبة");
      }
      const d = parsed.data;
      const now = new Date().toISOString();
      const dateOfBirth =
        (d.dateOfBirth && d.dateOfBirth.trim()) ||
        `${new Date().getFullYear() - (d.age || 26)}-01-01`;
      const age = computeAgeFromDob(dateOfBirth);

      const candSeq = await allocateNextCodeNumber("candidate");
      const candId = crypto.randomUUID();
      const candCode = `CND-${new Date().getFullYear()}-${candSeq}`;
      const trackingToken = `TRK-${candCode}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;

      const documentIds: string[] = [];
      let hasVideo = false;
      for (const f of d.files) {
        const safeMime = resolveSafeMimeType(f.fileName);
        if (!safeMime) continue;
        const cleanBase64 = f.contentBase64.replace(/^data:[^;]+;base64,/, "");
        const buf = Buffer.from(cleanBase64, "base64");
        if (buf.length === 0 || buf.length > 5 * 1024 * 1024) continue;
        const allowedDocTypes = new Set([
          "CV",
          "PASSPORT",
          "PHOTO",
          "EXPERIENCE_CERT",
          "DRIVING_LICENSE",
          "POLICE_CLEARANCE",
          "PORTFOLIO",
          "VIDEO",
          "OTHER",
        ]);
        const docType =
          f.docType && allowedDocTypes.has(f.docType)
            ? (f.docType as ReturnType<typeof classifyCandidateDocument>)
            : classifyCandidateDocument(f.fileName, safeMime);
        if (docType === "VIDEO") hasVideo = true;
        const docId = crypto.randomUUID();
        store.documents.unshift({
          id: docId,
          entityType: "CANDIDATE",
          entityId: candId,
          docType,
          fileName: f.fileName.replace(/[^\w.\-\u0600-\u06FF ]/g, "_"),
          mimeType: safeMime,
          sizeBytes: buf.length,
          contentSha256: crypto.createHash("sha256").update(buf).digest("hex"),
          contentBase64: cleanBase64,
          uploadedByUserId: "qr-portal",
          createdAt: now,
        });
        documentIds.push(docId);
      }

      const mdLines = [
        `# ملف تقديم مرشح ذاتي (QR) — ${d.fullName}`,
        "",
        "## البيانات الشخصية",
        `- **الاسم الكامل:** ${d.fullName}`,
        d.gender ? `- **الجنس:** ${d.gender === "FEMALE" ? "أنثى" : "ذكر"}` : "",
        `- **الجنسية:** ${d.nationality}`,
        `- **تاريخ الميلاد / العمر:** ${dateOfBirth} (${age} سنة)`,
        d.placeOfBirth ? `- **مكان الميلاد:** ${d.placeOfBirth}` : "",
        d.maritalStatus ? `- **الحالة الاجتماعية:** ${d.maritalStatus}` : "",
        d.childrenCount !== undefined && d.childrenCount !== null ? `- **عدد الأطفال:** ${d.childrenCount}` : "",
        `- **الديانة:** ${d.religion}`,
        d.heightCm ? `- **الطول:** ${d.heightCm} سم` : "",
        d.weightKg ? `- **الوزن:** ${d.weightKg} كجم` : "",
        "",
        "## بيانات التواصل",
        d.phone ? `- **رقم الجوال:** ${d.phone}` : "",
        d.whatsapp ? `- **واتساب:** ${d.whatsapp}` : "",
        d.email ? `- **البريد الإلكتروني:** ${d.email}` : "",
        d.currentCountry || d.currentCity
          ? `- **السكن الحالي:** ${[d.currentCountry, d.currentCity].filter(Boolean).join(" — ")}`
          : "",
        d.currentAddress ? `- **العنوان التفصيلي:** ${d.currentAddress}` : "",
        d.emergencyContactName || d.emergencyContactPhone
          ? `- **جهة اتصال للطوارئ:** ${[d.emergencyContactName, d.emergencyContactRelation, d.emergencyContactPhone].filter(Boolean).join(" — ")}`
          : "",
        "",
        "## جواز السفر",
        `- **رقم الجواز:** ${maskPassportNumber(d.passportNumber)}`,
        d.passportIssueDate ? `- **تاريخ الإصدار:** ${d.passportIssueDate}` : "",
        d.passportExpiryDate ? `- **تاريخ الانتهاء:** ${d.passportExpiryDate}` : "",
        d.passportIssuePlace ? `- **جهة الإصدار:** ${d.passportIssuePlace}` : "",
        "",
        "## المهنة والخبرة",
        `- **المهنة المطلوبة:** ${d.profession}`,
        d.secondaryProfession ? `- **مهنة إضافية:** ${d.secondaryProfession}` : "",
        `- **سنوات الخبرة:** ${d.experienceYears}`,
        `- **خبرة في الخليج:** ${d.gccExperience ? "نعم" : "لا"}`,
        d.previousCountries ? `- **دول العمل السابقة:** ${d.previousCountries}` : "",
        d.educationLevel ? `- **المستوى التعليمي:** ${d.educationLevel}` : "",
        d.expectedSalarySar ? `- **الراتب المتوقع:** ${d.expectedSalarySar} ر.س` : "",
        d.availabilityToTravel ? `- **الجاهزية للسفر:** ${d.availabilityToTravel}` : "",
        d.hasDrivingLicense ? `- **رخصة قيادة:** متوفرة` : "",
        "",
        "## اللغات والمهارات",
        d.arabicLevel ? `- **اللغة العربية:** ${d.arabicLevel}` : "",
        d.englishLevel ? `- **اللغة الإنجليزية:** ${d.englishLevel}` : "",
        d.otherLanguages ? `- **لغات أخرى:** ${d.otherLanguages}` : "",
        d.skills.length > 0 ? `- **المهارات:** ${d.skills.join("، ")}` : "",
        d.applicantNotes ? `\n## ملاحظات المرشح\n${d.applicantNotes}` : "",
      ].filter((line) => line !== "");

      const cand = {
        id: candId,
        code: candCode,
        fullName: d.fullName,
        gender: d.gender ?? null,
        nationality: d.nationality,
        profession: d.profession,
        secondaryProfession: d.secondaryProfession || null,
        dateOfBirth,
        age,
        placeOfBirth: d.placeOfBirth || null,
        maritalStatus: d.maritalStatus || null,
        childrenCount: d.childrenCount ?? null,
        religion: d.religion,
        passportMasked: maskPassportNumber(d.passportNumber),
        encryptedPassport: encryptSensitiveField(d.passportNumber),
        passportIssueDate: d.passportIssueDate || null,
        passportExpiryDate: d.passportExpiryDate || null,
        passportIssuePlace: d.passportIssuePlace || null,
        phone: d.phone || null,
        whatsapp: d.whatsapp || d.phone || null,
        email: d.email && d.email.trim() ? d.email.trim() : null,
        currentCountry: d.currentCountry || null,
        currentCity: d.currentCity || null,
        currentAddress: d.currentAddress || null,
        emergencyContactName: d.emergencyContactName || null,
        emergencyContactRelation: d.emergencyContactRelation || null,
        emergencyContactPhone: d.emergencyContactPhone || null,
        experienceYears: d.experienceYears,
        gccExperience: Boolean(d.gccExperience),
        previousCountries: d.previousCountries || null,
        educationLevel: d.educationLevel || null,
        expectedSalarySar: d.expectedSalarySar ?? 1500,
        availabilityToTravel: d.availabilityToTravel || null,
        hasDrivingLicense: Boolean(d.hasDrivingLicense),
        serviceDeliveryType: d.serviceDeliveryType ?? null,
        arabicLevel: d.arabicLevel || null,
        englishLevel: d.englishLevel || null,
        otherLanguages: d.otherLanguages || null,
        skills: d.skills,
        applicantNotes: d.applicantNotes || null,
        consentConfirmed: Boolean(d.consentConfirmed),
        heightCm: d.heightCm ?? null,
        weightKg: d.weightKg ?? null,
        cvSource: tokenRecord?.delegateName || "QR Intake Portal",
        hasVideo,
        internalInterviewScore: null,
        internalInterviewNotes: null,
        medicalStatus: "PENDING" as const,
        status: "NEW" as const,
        pipelineStage: "INCOMING_QR" as const,
        intakeSource: "QR_PORTAL" as const,
        uploadedByDelegateName: tokenRecord?.delegateName || null,
        intakeToken: rawToken,
        trackingToken,
        verifiedByUserId: null,
        verifiedAt: null,
        hasOperationalBlock: false,
        operationalBlockReason: null,
        isHidden: false,
        hiddenAt: null,
        hiddenByUserId: null,
        cvMarkdown: mdLines.join("\n"),
        cvFileName: null,
        documentIds,
        createdAt: now,
        updatedAt: now,
      };
      store.candidates.unshift(cand);
      notifyNewCandidateAdded(
        cand,
        tokenRecord?.delegateName || "بوابة الاستقبال الذكية (QR)"
      );
      broadcastDataChange({
        scope: "candidates",
        method: "POST",
        path: "/candidates/qr-intake",
        timestamp: now,
      });

      appendAuditLog({
        actorUserId: null,
        action: "CANDIDATE_QR_SUBMITTED",
        entityName: "Candidate",
        entityId: cand.id,
        ipAddress: ip,
        newValues: { code: cand.code, fullName: cand.fullName, intakeToken: rawToken },
      });
      saveStore();
      res.status(201).json({
        success: true,
        candidateCode: cand.code,
        trackingToken,
      });
    } catch (err) {
      next(err);
    }
  });

  // Privacy-Safe Smart Tracking Inquiry (Token or Passport Number — zero phones/notes/client data)
  router.get("/public/track", (req, res, next) => {
    try {
      const ip = getClientIp(req);
      const limit = trackingInquiryLimiter.check(ip, "public-track");
      if (limit.blocked) {
        throw new AppError(
          "تم تجاوز الحد المسموح لاستعلامات التتبع. يرجى المحاولة لاحقاً.",
          429,
          undefined,
          "RATE_LIMITED"
        );
      }
      trackingInquiryLimiter.recordFailure(ip, "public-track");

      const token = String(req.query.token || "").trim();
      const passport = String(req.query.passport || "").trim();
      if (!token && !passport) {
        throw new ValidationError("يرجى إدخال رمز التتبع أو رقم الجواز");
      }

      const store = getStore();
      let matched = token
        ? store.candidates.find(
            (c) =>
              (c.trackingToken || `TRK-${c.code}`).toLowerCase() === token.toLowerCase() ||
              c.code.toLowerCase() === token.toLowerCase()
          )
        : undefined;

      if (!matched && passport) {
        const normPass = passport.replace(/\s+/g, "").toUpperCase();
        matched = store.candidates.find((c) => {
          try {
            return decryptSensitiveField(c.encryptedPassport).replace(/\s+/g, "").toUpperCase() === normPass;
          } catch {
            return false;
          }
        });
      }

      if (!matched) {
        throw new NotFoundError("لم يتم العثور على ملف مرشح مطابق");
      }

      const stage = matched.pipelineStage || "APPROVED_MATCHING";
      let stepIndex = 1; // 1: Received, 2: Under Review, 3: Approved for Matching, 4: In Procedure
      if (stage === "INCOMING_QR") stepIndex = 1;
      else if (stage === "RAW_FILES") stepIndex = 2;
      else if (stage === "APPROVED_MATCHING") {
        stepIndex = ["RESERVED", "HIRED"].includes(matched.status) ? 4 : 3;
      } else if (stage === "REJECTED_QR") {
        stepIndex = 0;
      }

      res.json({
        found: true,
        candidate: {
          code: matched.code,
          fullName: matched.fullName,
          profession: matched.profession,
          nationality: matched.nationality,
          stepIndex,
          rejected: stage === "REJECTED_QR",
          updatedAt: matched.updatedAt,
        },
        office: {
          nameAr: store.office.nameAr,
          nameEn: store.office.nameEn,
          logoDataUrl: store.office.logoDataUrl || null,
        },
      });
    } catch (err) {
      next(err);
    }
  });
}

