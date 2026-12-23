import type { Router, Request, Response, NextFunction } from "express";
import { z } from "zod";
import { getClientIp, requireAuth } from "../middleware/auth.ts";
import { AppError, AuthorizationError, ValidationError } from "../security.ts";
import { appendAuditLog, getStore, saveStore } from "../store.ts";
import {
  AVAILABLE_OFFICE_ROLES,
  createNotificationRule,
  deleteCustomNotificationRule,
  getSystemFeatureFlags,
  listNotificationRules,
  updateSystemFeatureFlags,
  upsertNotificationRule,
} from "../services/notificationConfigService.ts";
import {
  countOfficePushSubscriptions,
  dispatchEventNotification,
  getVapidPublicKey,
  isVapidConfigured,
  listUserPushSubscriptions,
  removePushSubscription,
  upsertPushSubscription,
  validatePushEndpointUrl,
} from "../services/webPushService.ts";

// Simple per-user sliding-window rate limiter for push endpoints
const userRateBuckets = new Map<string, number[]>();
function checkUserRateLimit(key: string, maxRequests: number, windowMs: number): void {
  const now = Date.now();
  if (userRateBuckets.size > 1000) {
    for (const [k, tsList] of userRateBuckets.entries()) {
      const pruned = tsList.filter((t) => now - t < windowMs);
      if (pruned.length === 0) userRateBuckets.delete(k);
      else userRateBuckets.set(k, pruned);
    }
  }
  const bucket = (userRateBuckets.get(key) || []).filter((t) => now - t < windowMs);
  if (bucket.length >= maxRequests) {
    throw new AppError(
      "تم تجاوز الحد المسموح للطلبات مؤقتاً. يرجى المحاولة بعد قليل.",
      429,
      undefined,
      "RATE_LIMITED"
    );
  }
  bucket.push(now);
  userRateBuckets.set(key, bucket);
}

function canViewNotificationConfig(req: Request): boolean {
  const auth = req.auth;
  if (!auth) return false;
  if (auth.isOwner) return true;
  if (auth.roles.some((r) => ["General Manager", "Operations Manager"].includes(r))) return true;
  return (
    auth.permissions.includes("office:manage") ||
    auth.permissions.includes("notifications:settings:manage") ||
    auth.permissions.includes("settings:notifications:manage")
  );
}

function canManageNotificationConfig(req: Request): boolean {
  const auth = req.auth;
  if (!auth) return false;
  if (auth.isOwner) return true;
  if (auth.roles.includes("General Manager")) return true;
  return (
    auth.permissions.includes("office:manage") ||
    auth.permissions.includes("notifications:settings:manage") ||
    auth.permissions.includes("settings:notifications:manage")
  );
}

function assertCanViewConfig(req: Request): void {
  if (!canViewNotificationConfig(req)) {
    throw new AuthorizationError("ليس لديك صلاحية عرض إعدادات وقواعد الإشعارات.");
  }
}

function assertCanManageConfig(req: Request): void {
  if (!canManageNotificationConfig(req)) {
    throw new AuthorizationError("يتطلب تعديل قواعد الإشعارات وميزات النظام صلاحية المالك أو المدير.");
  }
}

const subscribeSchema = z.object({
  endpoint: z.string().min(10).max(2048),
  keys: z.object({
    p256dh: z.string().min(20).max(200),
    auth: z.string().min(10).max(100),
  }),
});

const unsubscribeSchema = z.object({
  endpoint: z.string().min(1).max(2048).optional(),
  id: z.string().min(8).max(128).optional(),
});

const ruleActionSchema = z.object({
  id: z.enum(["open", "dismiss"]),
  titleAr: z.string().min(1).max(24),
  titleEn: z.string().min(1).max(24),
});

const rulePatchSchema = z.object({
  labelAr: z.string().min(2).max(80).optional(),
  labelEn: z.string().min(2).max(80).optional(),
  descriptionAr: z.string().max(240).optional(),
  descriptionEn: z.string().max(240).optional(),
  category: z
    .enum([
      "candidates",
      "requests",
      "interviews",
      "procedures",
      "finance",
      "tasks",
      "security",
      "system",
    ])
    .optional(),
  priority: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]).optional(),
  enabled: z.boolean().optional(),
  targetRoles: z.array(z.string().min(1).max(60)).max(20).optional(),
  channels: z
    .object({
      desktopPush: z.boolean().optional(),
      inApp: z.boolean().optional(),
      email: z.boolean().optional(),
      whatsapp: z.boolean().optional(),
    })
    .optional(),
  sound: z.boolean().optional(),
  silent: z.boolean().optional(),
  tag: z.string().min(1).max(64).optional(),
  renotify: z.boolean().optional(),
  deepLinkSection: z.string().min(1).max(40).optional(),
  requireInteraction: z.boolean().optional(),
  actions: z.array(ruleActionSchema).max(2).optional(),
});

const createRuleSchema = rulePatchSchema.extend({
  eventKey: z
    .string()
    .min(3)
    .max(64)
    .regex(/^[A-Za-z0-9_]+$/, "استخدم أحرفاً إنجليزية وأرقاماً وشرطة سفلية فقط"),
  labelAr: z.string().min(2).max(80),
});

const featureFlagsPatchSchema = z.object({
  desktopPushGlobalEnabled: z.boolean().optional(),
  authOtpEnabled: z.boolean().optional(),
  otpChannels: z
    .object({
      email: z.boolean().optional(),
      whatsapp: z.boolean().optional(),
    })
    .optional(),
  magicLinkEnabled: z.boolean().optional(),
});

export function registerPushAndRulesRoutes(router: Router): void {
  // 1) Public VAPID key & push availability for authenticated clients
  router.get("/push/public-key", requireAuth, async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const flags = await getSystemFeatureFlags();
      const configured = isVapidConfigured();
      res.json({
        configured,
        enabledGlobally: flags.desktopPushGlobalEnabled,
        publicKey: configured ? getVapidPublicKey() : null,
      });
    } catch (err) {
      next(err);
    }
  });

  // 2) List current user's registered push devices (masked endpoints, no encryption keys)
  router.get("/push/subscriptions/me", requireAuth, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = req.auth!.userId;
      const flags = await getSystemFeatureFlags();
      const subscriptions = await listUserPushSubscriptions(userId);
      res.json({
        configured: isVapidConfigured(),
        enabledGlobally: flags.desktopPushGlobalEnabled,
        subscriptions,
      });
    } catch (err) {
      next(err);
    }
  });

  // 3) Subscribe or refresh current browser device
  router.post("/push/subscribe", requireAuth, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const auth = req.auth!;
      checkUserRateLimit(`push-sub:${auth.userId}`, 20, 60_000);

      const parsed = subscribeSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError("بيانات اشتراك إشعارات سطح المكتب غير مكتملة.");
      }

      const endpointCheck = validatePushEndpointUrl(parsed.data.endpoint);
      if (!endpointCheck.valid) {
        throw new ValidationError("رابط خدمة الإشعارات غير مسموح به أو غير آمن.");
      }

      const subscription = await upsertPushSubscription({
        userId: auth.userId,
        roleNames: auth.roles,
        endpoint: parsed.data.endpoint,
        keys: parsed.data.keys,
        userAgent: String(req.headers["user-agent"] || ""),
      });

      appendAuditLog({
        actorUserId: auth.userId,
        action: "PUSH_SUBSCRIPTION_UPSERTED",
        entityName: "PushSubscription",
        entityId: subscription.id.slice(0, 16),
        ipAddress: getClientIp(req),
        newValues: { endpointHost: subscription.endpointHost, deviceLabel: subscription.deviceLabel },
      });
      saveStore();

      res.json({
        success: true,
        subscription,
        message: "تم تفعيل إشعارات سطح المكتب على هذا الجهاز بنجاح.",
      });
    } catch (err) {
      next(err);
    }
  });

  // 4) Unsubscribe a device (strictly scoped to caller's ownership)
  router.delete("/push/unsubscribe", requireAuth, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const auth = req.auth!;
      checkUserRateLimit(`push-unsub:${auth.userId}`, 20, 60_000);

      const parsed = unsubscribeSchema.safeParse(req.body || {});
      if (!parsed.success || (!parsed.data.endpoint && !parsed.data.id)) {
        throw new ValidationError("يرجى تحديد الجهاز المراد إلغاء اشتراكه.");
      }

      const removed = await removePushSubscription({
        userId: auth.userId,
        endpoint: parsed.data.endpoint,
        id: parsed.data.id,
      });

      res.json({
        success: true,
        removed,
        message: removed
          ? "تم إلغاء اشتراك هذا الجهاز من إشعارات سطح المكتب."
          : "لم يُعثر على اشتراك مطابق لهذا الحساب.",
      });
    } catch (err) {
      next(err);
    }
  });

  // 5) Send a real Web Push test notification to the caller's devices + in-app fallback
  router.post("/push/test", requireAuth, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const auth = req.auth!;
      checkUserRateLimit(`push-test:${auth.userId}`, 8, 60_000);

      const result = await dispatchEventNotification({
        eventKey: "SYSTEM_TEST",
        explicitUserIds: [auth.userId],
        titleAr: "إشعار اختباري — نظام وسيط",
        titleEn: "Test Notification — Wasit",
        bodyAr: "تصل إشعارات سطح المكتب بنجاح حتى عند تصغير المتصفح.",
        bodyEn: "Desktop push notifications are working properly.",
        deepLinkUrl: "/?section=settings&tab=notifications",
        sourceKey: `push-test-${auth.userId}-${Date.now()}`,
        isSystemSmartAlert: true,
      });

      res.json({
        success: true,
        result,
        message:
          result.push.sent > 0
            ? `تم إرسال الإشعار الاختباري إلى ${result.push.sent} جهاز بنجاح.`
            : !result.push.configured
              ? "مفاتيح VAPID غير مضبوطة على الخادم بعد — تم حفظ تنبيه اختباري داخل النظام."
              : !result.push.enabledGlobally
                ? "الإشعارات الخارجية معطّلة حالياً من إعدادات الإدارة — تم حفظ تنبيه داخل النظام."
                : "تم إرسال تنبيه اختباري داخل النظام. تأكد من تفعيل إشعارات المتصفح على هذا الجهاز.",
      });
    } catch (err) {
      next(err);
    }
  });

  // 6) Admin: List notification rules matrix
  router.get("/admin/notification-rules", requireAuth, async (req: Request, res: Response, next: NextFunction) => {
    try {
      assertCanViewConfig(req);
      const [rules, flags, activeDevices] = await Promise.all([
        listNotificationRules(),
        getSystemFeatureFlags(),
        countOfficePushSubscriptions(),
      ]);
      res.json({
        rules,
        roles: AVAILABLE_OFFICE_ROLES,
        vapidConfigured: isVapidConfigured(),
        desktopPushGlobalEnabled: flags.desktopPushGlobalEnabled,
        activeDevicesCount: activeDevices,
        canManage: canManageNotificationConfig(req),
      });
    } catch (err) {
      next(err);
    }
  });

  // 7) Admin: Create custom notification rule
  router.post("/admin/notification-rules", requireAuth, async (req: Request, res: Response, next: NextFunction) => {
    try {
      assertCanManageConfig(req);
      const parsed = createRuleSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError(parsed.error.issues[0]?.message || "بيانات القاعدة غير صالحة.");
      }

      const d = parsed.data;
      const created = await createNotificationRule(
        {
          eventKey: d.eventKey,
          labelAr: d.labelAr,
          labelEn: d.labelEn,
          descriptionAr: d.descriptionAr,
          descriptionEn: d.descriptionEn,
          category: d.category,
          priority: d.priority,
          enabled: d.enabled,
          targetRoles: d.targetRoles,
          channels: d.channels
            ? {
                desktopPush: d.channels.desktopPush ?? true,
                inApp: d.channels.inApp ?? true,
                email: d.channels.email ?? false,
                whatsapp: d.channels.whatsapp ?? false,
              }
            : undefined,
          sound: d.sound,
          silent: d.silent,
          tag: d.tag,
          renotify: d.renotify,
          deepLinkSection: d.deepLinkSection,
          requireInteraction: d.requireInteraction,
          actions: d.actions,
        },
        req.auth!.user.fullName
      );

      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "NOTIFICATION_RULE_CREATED",
        entityName: "OfficeNotificationRule",
        entityId: created.eventKey,
        ipAddress: getClientIp(req),
        newValues: { enabled: created.enabled, channels: created.channels, targetRoles: created.targetRoles },
      });
      saveStore();

      res.status(201).json({ success: true, rule: created });
    } catch (err) {
      if (err instanceof Error && err.message.includes("مسجلة بنفس المعرف")) {
        next(new ValidationError(err.message));
        return;
      }
      next(err);
    }
  });

  // 8) Admin: Update an existing notification rule (live without redeploy)
  router.put(
    "/admin/notification-rules/:eventKey",
    requireAuth,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        assertCanManageConfig(req);
        const parsed = rulePatchSchema.safeParse(req.body);
        if (!parsed.success) {
          throw new ValidationError(parsed.error.issues[0]?.message || "بيانات التحديث غير صالحة.");
        }

        const eventKey = String(req.params.eventKey || "").trim();
        const d = parsed.data;
        const updated = await upsertNotificationRule(
          eventKey,
          {
            labelAr: d.labelAr,
            labelEn: d.labelEn,
            descriptionAr: d.descriptionAr,
            descriptionEn: d.descriptionEn,
            category: d.category,
            priority: d.priority,
            enabled: d.enabled,
            targetRoles: d.targetRoles,
            channels: d.channels
              ? {
                  desktopPush: d.channels.desktopPush ?? false,
                  inApp: d.channels.inApp ?? false,
                  email: d.channels.email ?? false,
                  whatsapp: d.channels.whatsapp ?? false,
                }
              : undefined,
            sound: d.sound,
            silent: d.silent,
            tag: d.tag,
            renotify: d.renotify,
            deepLinkSection: d.deepLinkSection,
            requireInteraction: d.requireInteraction,
            actions: d.actions,
          },
          req.auth!.user.fullName
        );

        appendAuditLog({
          actorUserId: req.auth!.userId,
          action: "NOTIFICATION_RULE_UPDATED",
          entityName: "OfficeNotificationRule",
          entityId: updated.eventKey,
          ipAddress: getClientIp(req),
          newValues: {
            enabled: updated.enabled,
            channels: updated.channels,
            targetRoles: updated.targetRoles,
            silent: updated.silent,
            tag: updated.tag,
          },
        });
        saveStore();

        res.json({ success: true, rule: updated });
      } catch (err) {
        next(err);
      }
    }
  );

  // 9) Admin: Delete custom notification rule (system defaults are protected)
  router.delete(
    "/admin/notification-rules/:eventKey",
    requireAuth,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        assertCanManageConfig(req);
        const eventKey = String(req.params.eventKey || "").trim();
        const result = await deleteCustomNotificationRule(eventKey);
        if (!result.deleted) {
          throw new ValidationError(
            result.reason === "SYSTEM_DEFAULT"
              ? "لا يمكن حذف القواعد الأساسية للنظام؛ يمكنك تعطيلها بدلاً من ذلك."
              : "لم يُعثر على القاعدة المطلوبة."
          );
        }

        appendAuditLog({
          actorUserId: req.auth!.userId,
          action: "NOTIFICATION_RULE_DELETED",
          entityName: "OfficeNotificationRule",
          entityId: eventKey.toUpperCase(),
          ipAddress: getClientIp(req),
        });
        saveStore();

        res.json({ success: true });
      } catch (err) {
        next(err);
      }
    }
  );

  // 10) Admin: Get system feature flags (auth OTP / channels / Magic-Link / strict CV extraction)
  router.get("/admin/feature-flags", requireAuth, async (req: Request, res: Response, next: NextFunction) => {
    try {
      assertCanViewConfig(req);
      const flags = await getSystemFeatureFlags();
      res.json({
        flags,
        vapidConfigured: isVapidConfigured(),
        canManage: canManageNotificationConfig(req),
      });
    } catch (err) {
      next(err);
    }
  });

  // 11) Admin: Update system feature flags (cvStrictExtraction stays strictly enforced)
  router.put("/admin/feature-flags", requireAuth, async (req: Request, res: Response, next: NextFunction) => {
    try {
      assertCanManageConfig(req);
      const parsed = featureFlagsPatchSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError("قيم الخصائص غير صالحة.");
      }

      const d = parsed.data;
      const updated = await updateSystemFeatureFlags(
        {
          desktopPushGlobalEnabled: d.desktopPushGlobalEnabled,
          authOtpEnabled: d.authOtpEnabled,
          otpChannels: d.otpChannels
            ? {
                email: d.otpChannels.email ?? true,
                whatsapp: d.otpChannels.whatsapp ?? true,
              }
            : undefined,
          magicLinkEnabled: d.magicLinkEnabled,
        },
        req.auth!.user.fullName
      );

      // Sync office.settings.securityOtp so legacy reads stay consistent
      const store = getStore();
      if (store.office?.settings) {
        const currentOtp = store.office.settings.securityOtp || {
          managerOtpEnabled: false,
          defaultChannel: "EMAIL" as const,
          approvedWhatsappNumber: null,
          otpTtlMinutes: 10,
        };
        store.office.settings.securityOtp = {
          ...currentOtp,
          managerOtpEnabled: updated.authOtpEnabled,
          defaultChannel:
            currentOtp.defaultChannel === "WHATSAPP" && updated.otpChannels.whatsapp
              ? "WHATSAPP"
              : updated.otpChannels.email
                ? "EMAIL"
                : updated.otpChannels.whatsapp
                  ? "WHATSAPP"
                  : currentOtp.defaultChannel,
        };
      }

      appendAuditLog({
        actorUserId: req.auth!.userId,
        action: "SYSTEM_FEATURE_FLAGS_UPDATED",
        entityName: "SystemFeatureFlags",
        entityId: "feature_flags",
        ipAddress: getClientIp(req),
        newValues: {
          desktopPushGlobalEnabled: updated.desktopPushGlobalEnabled,
          authOtpEnabled: updated.authOtpEnabled,
          otpChannels: updated.otpChannels,
          magicLinkEnabled: updated.magicLinkEnabled,
          cvStrictExtractionLocked: true,
        },
      });
      saveStore();

      res.json({ success: true, flags: updated });
    } catch (err) {
      next(err);
    }
  });
}
