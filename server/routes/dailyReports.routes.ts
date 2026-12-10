import express, { type Request, type Response, type NextFunction } from "express";
import { z } from "zod";
import {
  ALL_DAILY_REPORT_CHANNELS,
  ALL_DAILY_REPORT_FORMATS,
  ALL_DAILY_REPORT_ITEM_IDS,
  DAILY_REPORT_CATALOG,
  DAILY_REPORT_PRESETS,
  type DailyReportChannel,
  type DailyReportFormat,
  type DailyReportRunRecord,
} from "../../src/shared/dailyReportsTypes.ts";
import { AuthorizationError, NotFoundError, timingSafeStringEqual } from "../security.ts";
import { getClientIp, requireAuth, type AuthContext } from "../middleware/auth.ts";
import { moveToRecycleBin, readOptionalDeleteReason } from "../helpers/domainHelpers.ts";
import { appendAuditLog, getStore, saveStore, saveStoreAndFlush } from "../store.ts";
import {
  ensureDailyReportConfig,
  getDailyBackupDownloadPayload,
  listDailyBackupsMetadata,
  runDailyBackupSnapshot,
} from "../services/dailyBackupService.ts";
import {
  checkAndRunScheduledDailyAutomation,
  generateAndDispatchDailyReport,
  listDailyReportRunsMetadata,
} from "../services/dailyReportGeneratorService.ts";

function isOwnerOrOfficeManager(auth: AuthContext): boolean {
  return (
    auth.isOwner ||
    auth.roles.includes("General Manager") ||
    auth.permissions.includes("office:manage")
  );
}

function assertCanViewDailyAutomation(auth: AuthContext): void {
  if (isOwnerOrOfficeManager(auth) || auth.permissions.includes("reports:view")) {
    return;
  }
  throw new AuthorizationError("الوصول إلى إعدادات وسجل التقارير اليومية مخصص لمالك المكتب أو مدير المكتب");
}

function assertCanManageDailyAutomation(auth: AuthContext): void {
  if (isOwnerOrOfficeManager(auth)) {
    return;
  }
  throw new AuthorizationError("تعديل إعدادات النسخ الاحتياطي والتقارير اليومية حصري لمالك المكتب أو المدير العام");
}

function safeDownloadFilename(raw: string): string {
  return String(raw || "report")
    .replace(/[^A-Za-z0-9._-]/g, "_")
    .slice(0, 80);
}

const configUpdateSchema = z.object({
  backupEnabled: z.boolean().optional(),
  backupTime: z
    .string()
    .regex(/^\d{2}:\d{2}$/, "صيغة الوقت يجب أن تكون HH:mm")
    .optional(),
  backupRetentionCount: z.number().int().min(3).max(30).optional(),
  reportEnabled: z.boolean().optional(),
  reportTime: z
    .string()
    .regex(/^\d{2}:\d{2}$/, "صيغة الوقت يجب أن تكون HH:mm")
    .optional(),
  selectedItems: z.array(z.string()).optional(),
  formats: z.array(z.enum(["PDF", "SUMMARY", "CSV", "HTML", "JSON"])).optional(),
  channels: z.array(z.enum(["SYSTEM", "EMAIL", "WHATSAPP"])).optional(),
  recipientName: z.string().max(120).optional(),
  recipientEmail: z.string().max(160).optional(),
  recipientWhatsapp: z.string().max(32).optional(),
  recipientUserIds: z.array(z.string()).optional(),
  language: z.enum(["AR", "EN", "BILINGUAL"]).optional(),
});

const runReportSchema = z.object({
  selectedItems: z.array(z.string()).optional(),
  formats: z.array(z.enum(["PDF", "SUMMARY", "CSV", "HTML", "JSON"])).optional(),
  channels: z.array(z.enum(["SYSTEM", "EMAIL", "WHATSAPP"])).optional(),
  language: z.enum(["AR", "EN", "BILINGUAL"]).optional(),
  recipientName: z.string().max(120).optional(),
  recipientEmail: z.string().max(160).optional(),
  recipientWhatsapp: z.string().max(32).optional(),
});

export function registerDailyReportsRoutes(router: express.Router): void {
  router.get("/office/daily-automation", requireAuth, (req: Request, res: Response, next: NextFunction) => {
    try {
      assertCanViewDailyAutomation(req.auth!);
      const store = getStore();
      const config = ensureDailyReportConfig(store);
      const whatsappConnected = Boolean(
        (store.whatsappAccounts || []).some((a) => a.status === "CONNECTED")
      );
      const emailConfigured = Boolean(
        ((process.env.RESEND_API_KEY || "").trim() && (process.env.EMAIL_FROM || "").trim()) ||
          (process.env.DAILY_REPORT_EMAIL_WEBHOOK_URL || "").trim()
      );

      const managementRecipients = store.users
        .filter((u) => !u.deletedAt && u.status === "ACTIVE")
        .filter((u) => {
          const isOwner = u.id === store.office?.ownerId;
          const isMgr = u.roleIds.some((rid) => rid === "role-gm" || rid === "role-om");
          return isOwner || isMgr;
        })
        .map((u) => ({
          id: u.id,
          fullName: u.fullName,
          email: u.email,
          phone: u.phone,
          isOwner: u.id === store.office?.ownerId,
        }));

      res.json({
        config,
        catalog: DAILY_REPORT_CATALOG,
        presets: DAILY_REPORT_PRESETS,
        allFormats: ALL_DAILY_REPORT_FORMATS,
        allChannels: ALL_DAILY_REPORT_CHANNELS,
        backups: listDailyBackupsMetadata(),
        runs: listDailyReportRunsMetadata(),
        canManage: isOwnerOrOfficeManager(req.auth!),
        channelsStatus: {
          systemReady: true,
          whatsappConnected,
          emailConfigured,
        },
        managementRecipients,
      });
    } catch (err) {
      next(err);
    }
  });

  router.put("/office/daily-automation/config", requireAuth, (req: Request, res: Response, next: NextFunction) => {
    try {
      assertCanManageDailyAutomation(req.auth!);
      const body = configUpdateSchema.parse(req.body);
      const store = getStore();
      const cfg = ensureDailyReportConfig(store);
      const validItemIds = new Set(ALL_DAILY_REPORT_ITEM_IDS);

      if (body.backupEnabled !== undefined) cfg.backupEnabled = body.backupEnabled;
      if (body.backupTime !== undefined) cfg.backupTime = body.backupTime;
      if (body.backupRetentionCount !== undefined) cfg.backupRetentionCount = body.backupRetentionCount;
      if (body.reportEnabled !== undefined) cfg.reportEnabled = body.reportEnabled;
      if (body.reportTime !== undefined) cfg.reportTime = body.reportTime;
      if (body.selectedItems !== undefined) {
        cfg.selectedItems = Array.from(new Set(body.selectedItems.filter((id) => validItemIds.has(id))));
      }
      if (body.formats !== undefined) {
        const cleaned = Array.from(new Set(body.formats)) as DailyReportFormat[];
        cfg.formats = cleaned.length > 0 ? cleaned : ["PDF"];
      }
      if (body.channels !== undefined) {
        const cleaned = Array.from(new Set(body.channels)) as DailyReportChannel[];
        cfg.channels = cleaned.length > 0 ? cleaned : ["SYSTEM"];
      }
      if (body.recipientName !== undefined) cfg.recipientName = body.recipientName.trim();
      if (body.recipientEmail !== undefined) cfg.recipientEmail = body.recipientEmail.trim();
      if (body.recipientWhatsapp !== undefined) cfg.recipientWhatsapp = body.recipientWhatsapp.trim();
      if (body.recipientUserIds !== undefined) {
        const validUserIds = new Set(store.users.filter((u) => !u.deletedAt).map((u) => u.id));
        cfg.recipientUserIds = Array.from(new Set(body.recipientUserIds.filter((uid) => validUserIds.has(uid))));
      }
      if (body.language !== undefined) cfg.language = body.language;

      cfg.updatedAt = new Date().toISOString();
      cfg.updatedByUserId = req.auth!.userId;
      cfg.updatedByName = req.auth!.user.fullName;

      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "DAILY_AUTOMATION_CONFIG_UPDATED",
        entityName: "DailyReportConfig",
        entityId: store.office.id,
        ipAddress: getClientIp(req),
        newValues: {
          backupEnabled: cfg.backupEnabled,
          backupTime: cfg.backupTime,
          reportEnabled: cfg.reportEnabled,
          reportTime: cfg.reportTime,
          selectedItemsCount: cfg.selectedItems.length,
          formats: cfg.formats,
          channels: cfg.channels,
        },
      });

      saveStore();
      res.json({ config: cfg });
    } catch (err) {
      next(err);
    }
  });

  router.post("/office/daily-backups/run", requireAuth, (req: Request, res: Response, next: NextFunction) => {
    try {
      assertCanManageDailyAutomation(req.auth!);
      const record = runDailyBackupSnapshot({
        trigger: "MANUAL",
        actorUserId: req.auth!.userId,
        actorName: req.auth!.user.fullName,
        ipAddress: getClientIp(req),
      });
      const { snapshot: _omit, ...meta } = record;
      res.json({
        backup: meta,
        config: getStore().dailyReportConfig,
      });
    } catch (err) {
      next(err);
    }
  });

  router.get(
    "/office/daily-backups/:id/download",
    requireAuth,
    (req: Request, res: Response, next: NextFunction) => {
      try {
        assertCanManageDailyAutomation(req.auth!);
        const payload = getDailyBackupDownloadPayload(String(req.params.id || ""));
        if (!payload) {
          throw new NotFoundError("النسخة الاحتياطية غير موجودة");
        }
        const fileName = safeDownloadFilename(`${payload.record.code}.json`);
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.setHeader("X-Content-Type-Options", "nosniff");
        res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
        res.send(payload.jsonString);
      } catch (err) {
        next(err);
      }
    }
  );

  router.delete(
    "/office/daily-backups/:id",
    requireAuth,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        assertCanManageDailyAutomation(req.auth!);
        const store = getStore();
        const backupId = String(req.params.id || "").trim();
        const backups = Array.isArray(store.dailyBackups) ? store.dailyBackups : [];
        const idx = backups.findIndex((b) => b.id === backupId);
        if (idx === -1) {
          throw new NotFoundError("النسخة الاحتياطية غير موجودة");
        }

        const [removed] = backups.splice(idx, 1);
        store.dailyBackups = backups;

        const deletionReason = readOptionalDeleteReason(req);
        const kb = Math.max(1, Math.round((removed.sizeBytes || 0) / 1024));
        const statusAr = removed.status === "SUCCESS" ? "ناجحة" : "فشلت";
        const displaySubtitle = `${statusAr} · ${kb} KB · ${removed.entityCounts?.customers ?? 0} عميل · ${removed.entityCounts?.candidates ?? 0} مرشح · ${removed.entityCounts?.requests ?? 0} طلب`;

        const binItem = moveToRecycleBin(store, {
          entityType: "DAILY_BACKUP",
          entityId: removed.id,
          displayTitle: removed.code,
          displaySubtitle,
          deletionReason: deletionReason || "حذف نسخة احتياطية من سجل إدارة المكتب",
          countryHint: null,
          deletedByUserId: req.auth!.userId,
          deletedByName: req.auth!.user.fullName,
          payload: removed as unknown as Record<string, unknown>,
        });

        appendAuditLog({
          actorUserId: req.auth!.userId,
          action: "DAILY_BACKUP_SOFT_DELETED",
          entityName: "DailyBackup",
          entityId: removed.id,
          ipAddress: getClientIp(req),
          oldValues: {
            code: removed.code,
            dateYmd: removed.dateYmd,
            sizeBytes: removed.sizeBytes,
          },
          newValues: {
            recycleBinItemId: binItem.id,
            deletionReason: binItem.deletionReason,
          },
        });

        await saveStoreAndFlush();
        res.json({ success: true, recycleBinItem: binItem });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    "/office/daily-reports/run",
    requireAuth,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        assertCanManageDailyAutomation(req.auth!);
        const body = runReportSchema.parse(req.body || {});
        const run: DailyReportRunRecord = await generateAndDispatchDailyReport({
          trigger: "MANUAL",
          selectedItemsOverride: body.selectedItems,
          formatsOverride: body.formats,
          channelsOverride: body.channels,
          languageOverride: body.language,
          recipientNameOverride: body.recipientName,
          recipientEmailOverride: body.recipientEmail,
          recipientWhatsappOverride: body.recipientWhatsapp,
          actorUserId: req.auth!.userId,
          actorName: req.auth!.user.fullName,
          ipAddress: getClientIp(req),
        });

        const { pdfBase64, csvText, htmlText, jsonText, ...meta } = run;
        res.json({
          run: {
            ...meta,
            hasPdf: Boolean(pdfBase64),
            hasCsv: Boolean(csvText),
            hasHtml: Boolean(htmlText),
            hasJson: Boolean(jsonText),
          },
          config: getStore().dailyReportConfig,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    "/office/daily-reports/:id/download",
    requireAuth,
    (req: Request, res: Response, next: NextFunction) => {
      try {
        assertCanViewDailyAutomation(req.auth!);
        const store = getStore();
        const run = (store.dailyReportRuns || []).find((r) => r.id === String(req.params.id || ""));
        if (!run) {
          throw new NotFoundError("سجل التقرير غير موجود");
        }
        const fmt = String(req.query.format || "PDF").toUpperCase();
        res.setHeader("X-Content-Type-Options", "nosniff");

        if (fmt === "PDF") {
          if (!run.pdfBase64) throw new NotFoundError("ملف PDF غير متاح لهذا التقرير");
          const fileName = safeDownloadFilename(`${run.code}.pdf`);
          res.setHeader("Content-Type", "application/pdf");
          res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
          res.send(Buffer.from(run.pdfBase64, "base64"));
          return;
        }
        if (fmt === "CSV") {
          if (!run.csvText) throw new NotFoundError("ملف CSV غير متاح لهذا التقرير");
          const fileName = safeDownloadFilename(`${run.code}.csv`);
          res.setHeader("Content-Type", "text/csv; charset=utf-8");
          res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
          res.send(run.csvText);
          return;
        }
        if (fmt === "HTML") {
          if (!run.htmlText) throw new NotFoundError("ملف HTML غير متاح لهذا التقرير");
          const fileName = safeDownloadFilename(`${run.code}.html`);
          res.setHeader("Content-Type", "text/html; charset=utf-8");
          res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
          res.send(run.htmlText);
          return;
        }
        if (fmt === "JSON") {
          const content = run.jsonText || JSON.stringify(run.reportData, null, 2);
          const fileName = safeDownloadFilename(`${run.code}.json`);
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
          res.send(content);
          return;
        }
        const fileName = safeDownloadFilename(`${run.code}-summary.txt`);
        res.setHeader("Content-Type", "text/plain; charset=utf-8");
        res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
        res.send(run.summaryText || "");
      } catch (err) {
        next(err);
      }
    }
  );

  // Scheduled / Vercel Cron automation hook (protected by CRON_SECRET Bearer token OR authenticated Owner session)
  const handleCronAutomation = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const configuredSecret = (process.env.CRON_SECRET || "").trim();
      const authHeader = req.headers.authorization || "";
      const bearerToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";

      if (configuredSecret) {
        if (!bearerToken || !timingSafeStringEqual(bearerToken, configuredSecret)) {
          res.status(401).json({ error: "Unauthorized cron trigger", code: "CRON_UNAUTHORIZED" });
          return;
        }
        const result = await checkAndRunScheduledDailyAutomation({ forceCron: true });
        res.json({ ok: true, ...result });
        return;
      }

      // Fallback when CRON_SECRET is not set: require authenticated Office Owner
      requireAuth(req, res, async (authErr?: unknown) => {
        if (authErr) {
          next(authErr);
          return;
        }
        try {
          if (!req.auth || !isOwnerOrOfficeManager(req.auth)) {
            throw new AuthorizationError("تشغيل الجدولة اليومية يتطلب صلاحية مالك المكتب أو رمز CRON_SECRET");
          }
          const result = await checkAndRunScheduledDailyAutomation({ forceCron: true });
          res.json({ ok: true, ...result });
        } catch (innerErr) {
          next(innerErr);
        }
      });
    } catch (err) {
      next(err);
    }
  };

  router.get("/cron/daily-automation", handleCronAutomation);
  router.post("/cron/daily-automation", handleCronAutomation);
}
