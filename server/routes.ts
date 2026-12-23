import express, { type Request, type Response, type NextFunction } from "express";
import os from "os";
import { z } from "zod";
import { computeExpiryForPlan, evaluateLicenseStatus } from "../src/core/licensing/licenseEngine.ts";
import { BruteForceLimiter, sanitizeJsonBodyMiddleware } from "./core/security/serverHardening.ts";
import {
  buildPublicRuntimePolicy,
  createDevConsoleRouter,
  parseBackendErrorStack,
  recordTelemetryError,
} from "./devConsole.ts";
import { AppError, ValidationError } from "./security.ts";
import { isPostgresConfigured } from "./db/postgresPool.ts";
import {
  appendAuditLog,
  beginHttpMutationTracking,
  commitPostgresStoreNow,
  getStore,
  hasPendingPostgresWrite,
  runWithPostgresRequestContext,
  saveStore,
  syncStoreFromPostgresIfStale,
} from "./store.ts";
import { createAiRouter } from "./ai/aiRoutes.ts";
import type { TelemetryErrorSource } from "../src/shared/types.ts";
import { getClientIp, requireAuth } from "./middleware/auth.ts";
import { createNotification } from "./helpers/domainHelpers.ts";
import { registerAuthRoutes } from "./routes/auth.routes.ts";
import { registerDashboardRoutes } from "./routes/dashboard.routes.ts";
import { registerOfficeRoutes } from "./routes/office.routes.ts";
import { registerDailyReportsRoutes } from "./routes/dailyReports.routes.ts";
import { registerCandidateRoutes } from "./routes/candidates.routes.ts";
import { registerCustomerRoutes } from "./routes/customers.routes.ts";
import { registerRequestRoutes } from "./routes/requests.routes.ts";
import { registerInterviewRoutes } from "./routes/interviews.routes.ts";
import { registerProcedureRoutes } from "./routes/procedures.routes.ts";
import { registerFinanceRoutes } from "./routes/finance.routes.ts";
import { registerDocumentRoutes } from "./routes/documents.routes.ts";
import { registerReportRoutes } from "./routes/reports.routes.ts";
import { registerNotificationRoutes } from "./routes/notifications.routes.ts";
import { registerPushAndRulesRoutes } from "./routes/pushAndRules.routes.ts";
import { registerPrintThemeRoutes } from "./routes/printThemes.routes.ts";
import { registerSupportRoutes } from "./routes/support.routes.ts";
import { registerWhatsAppRoutes } from "./routes/whatsapp.routes.ts";
import { registerWhatsAppOpsRoutes } from "./routes/whatsappOps.routes.ts";
import { registerEntityLogRoutes } from "./routes/entityLogs.routes.ts";
import { registerExcelRoutes } from "./routes/excel.routes.ts";
import { registerSystemRoutes } from "./routes/system.routes.ts";
import { initWhatsAppAccounts } from "./whatsapp/whatsappManager.ts";
import { registerPublicRoutes } from "./routes/public.routes.ts";
import { registerBotControlCenterRoutes } from "./routes/botControlCenterRoutes.ts";
import { registerIntegrationRoutes } from "./routes/integrations.routes.ts";
import { addSseClient, broadcastDataChange, heartbeatAllClients, type DataChangeEvent } from "./sse.ts";
import { autoLogSuccessfulMutation } from "./middleware/autoActivityLogger.ts";

export function createApiRouter(): express.Router {
  const router = express.Router();

  // Security headers on all API responses (iframe-compatible)
  router.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(self), geolocation=()");
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");
    next();
  });

  // Sanitize incoming JSON payload strings against XSS vectors
  router.use(sanitizeJsonBodyMiddleware);

  // Request-scoped PostgreSQL staleness sync + atomic pre-response commit & activity logging
  router.use((req, res, next) => {
    const cleanPath = req.path.split("?")[0].toLowerCase();
    const skipPgSync =
      cleanPath === "/health" ||
      cleanPath === "/telemetry/client-error" ||
      cleanPath === "/system/network-origin" ||
      cleanPath === "/notifications/poll";

    runWithPostgresRequestContext(() => {
      const proceedWithHooks = () => {
        const isMutationMethod = !["GET", "HEAD", "OPTIONS"].includes(req.method.toUpperCase());
        const releaseMutationTracking = isMutationMethod ? beginHttpMutationTracking() : null;
        if (releaseMutationTracking) {
          res.once("finish", releaseMutationTracking);
          res.once("close", releaseMutationTracking);
        }

        const originalJson = res.json.bind(res);
        const originalSend = res.send.bind(res);
        const originalEnd = res.end.bind(res);

        let flushState: "idle" | "flushing" | "done" = "idle";

        const prepareMutationSideEffects = (body: unknown) => {
          if (res.locals.__pgPrepared) return;
          res.locals.__pgPrepared = true;
          const method = req.method.toUpperCase();
          if (["GET", "HEAD", "OPTIONS"].includes(method)) return;
          if (res.statusCode >= 200 && res.statusCode < 300) {
            const reqCleanPath = req.path.split("?")[0];
            if (
              !reqCleanPath.startsWith("/auth/") &&
              !reqCleanPath.startsWith("/telemetry/") &&
              !reqCleanPath.startsWith("/dev/") &&
              reqCleanPath !== "/dev"
            ) {
              try {
                autoLogSuccessfulMutation(req, res, body);
              } catch {
                // never break response
              }
            }
          }
        };

        const emitSseBroadcast = () => {
          if (res.locals.__sseBroadcasted) return;
          res.locals.__sseBroadcasted = true;
          const method = req.method.toUpperCase();
          if (["GET", "HEAD", "OPTIONS"].includes(method)) return;
          if (res.statusCode >= 200 && res.statusCode < 300) {
            try {
              const reqCleanPath = req.path.split("?")[0];
              if (
                !reqCleanPath.startsWith("/auth/") &&
                !reqCleanPath.startsWith("/telemetry/") &&
                !reqCleanPath.startsWith("/dev/") &&
                reqCleanPath !== "/dev"
              ) {
                const auth = (req as unknown as { auth?: { userId: string } }).auth;
                const scope = reqCleanPath.split("/").filter(Boolean)[0] || "unknown";
                const event: DataChangeEvent = {
                  scope,
                  method,
                  path: reqCleanPath,
                  timestamp: new Date().toISOString(),
                };
                broadcastDataChange(event, auth?.userId);
                if (scope !== "audit-logs") {
                  broadcastDataChange({ ...event, scope: "audit-logs" }, auth?.userId);
                }
              }
            } catch {
              // never let broadcast errors break the response
            }
          }
        };

        const needsAsyncCommit = () =>
          isPostgresConfigured() && hasPendingPostgresWrite();

        const flushBeforeRespond = async (bodyForLog?: unknown): Promise<void> => {
          if (flushState === "done" || flushState === "flushing") return;
          flushState = "flushing";
          try {
            prepareMutationSideEffects(bodyForLog);
            if (needsAsyncCommit()) {
              await commitPostgresStoreNow();
            }
            flushState = "done";
          } catch (err) {
            flushState = "done";
            throw err;
          }
        };

        res.json = function (body: unknown) {
          if (flushState === "done" || flushState === "flushing") {
            return originalJson(body);
          }
          prepareMutationSideEffects(body);
          if (!needsAsyncCommit()) {
            flushState = "done";
            const out = originalJson(body);
            emitSseBroadcast();
            return out;
          }
          flushState = "flushing";
          void commitPostgresStoreNow()
            .then(() => {
              flushState = "done";
              originalJson(body);
              emitSseBroadcast();
            })
            .catch((err) => {
              flushState = "done";
              if (res.statusCode >= 500) {
                originalJson(body);
                return;
              }
              next(err);
            });
          return res;
        } as typeof res.json;

        res.send = function (body?: unknown) {
          if (flushState === "done" || flushState === "flushing") {
            return originalSend(body);
          }
          prepareMutationSideEffects(typeof body === "object" ? body : undefined);
          if (!needsAsyncCommit()) {
            flushState = "done";
            const out = originalSend(body);
            emitSseBroadcast();
            return out;
          }
          flushState = "flushing";
          void commitPostgresStoreNow()
            .then(() => {
              flushState = "done";
              originalSend(body);
              emitSseBroadcast();
            })
            .catch((err) => {
              flushState = "done";
              if (res.statusCode >= 500) {
                originalSend(body);
                return;
              }
              next(err);
            });
          return res;
        } as typeof res.send;

        res.end = function (...args: unknown[]) {
          if (
            flushState === "done" ||
            flushState === "flushing" ||
            cleanPath === "/events"
          ) {
            return (originalEnd as (...a: unknown[]) => Response)(...args);
          }
          prepareMutationSideEffects(undefined);
          if (!needsAsyncCommit() || res.headersSent) {
            flushState = "done";
            const out = (originalEnd as (...a: unknown[]) => Response)(...args);
            emitSseBroadcast();
            return out;
          }
          void flushBeforeRespond(undefined)
            .then(() => {
              (originalEnd as (...a: unknown[]) => Response)(...args);
              emitSseBroadcast();
            })
            .catch((err) => {
              if (res.statusCode >= 500) {
                (originalEnd as (...a: unknown[]) => Response)(...args);
                return;
              }
              next(err);
            });
          return res;
        } as typeof res.end;

        next();
      };

      if (isPostgresConfigured() && !skipPgSync) {
        void syncStoreFromPostgresIfStale()
          .then(() => proceedWithHooks())
          .catch((err) => next(err));
        return;
      }
      proceedWithHooks();
    });
  });

  // Isolated Developer & SaaS Control Portal API (/api/dev/*) — always accessible even if agency is locked
  router.use("/dev", createDevConsoleRouter());

  // Public runtime policy (license lock status, devToolsLockEnabled, active vendor broadcasts, feature flags)
  router.get("/system/runtime-policy", (_req, res) => {
    res.json(buildPublicRuntimePolicy());
  });

  // Detect LAN IPv4 / configured public URL so mobile QR codes work on local Wi-Fi
  router.get("/system/network-origin", (req, res) => {
    const configuredUrl = (
      process.env.NEXT_PUBLIC_APP_URL ||
      process.env.APP_URL ||
      ""
    )
      .trim()
      .replace(/\/+$/, "");
    if (configuredUrl) {
      res.json({ origin: configuredUrl, lanIp: null, source: "env" });
      return;
    }

    const hostHeader = req.headers.host || "";
    const portMatch = hostHeader.match(/:(\d+)$/);
    const port = portMatch ? portMatch[1] : String(process.env.PORT || 3000);
    const ifaces = os.networkInterfaces();
    let lanIp: string | null = null;
    for (const entries of Object.values(ifaces)) {
      if (!entries) continue;
      for (const info of entries) {
        if (info.family === "IPv4" && !info.internal) {
          if (/^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[0-1])\.)/.test(info.address)) {
            lanIp = info.address;
            break;
          }
          if (!lanIp) lanIp = info.address;
        }
      }
      if (lanIp && lanIp.startsWith("192.168.")) break;
    }

    const origin = lanIp ? `http://${lanIp}:${port}` : `${req.protocol}://${hostHeader || `localhost:${port}`}`;
    res.json({ origin, lanIp, port, source: lanIp ? "lan" : "host" });
  });

  // Redeem a developer-issued renewal key to unlock an expired or suspended system
  const renewalKeyLimiter = new BruteForceLimiter({
    maxAttempts: 5,
    windowMs: 15 * 60 * 1000,
    lockMs: 15 * 60 * 1000,
  });
  router.post("/system/redeem-renewal-key", (req, res, next) => {
    try {
      const clientIp = getClientIp(req);
      const limit = renewalKeyLimiter.check(clientIp, "renewal-key");
      if (limit.blocked) {
        throw new AppError(
          `تم تجاوز الحد المسموح لمحاولات تفعيل مفتاح التجديد. يرجى الانتظار ${Math.ceil(limit.retryAfterSeconds / 60)} دقيقة.`,
          429,
          undefined,
          "RATE_LIMITED"
        );
      }

      const keyCode = String(req.body?.keyCode || "").trim().toUpperCase();
      if (!keyCode) {
        throw new ValidationError("يرجى إدخال مفتاح التجديد.");
      }
      const store = getStore();
      const keyRecord = store.devPortal.license.renewalKeys.find(
        (k) => k.keyCode.toUpperCase() === keyCode && !k.redeemedAt
      );
      if (!keyRecord) {
        renewalKeyLimiter.recordFailure(clientIp, "renewal-key");
        throw new ValidationError("مفتاح التجديد غير صالح أو تم استخدامه مسبقاً.");
      }
      renewalKeyLimiter.recordSuccess(clientIp, "renewal-key");

      const now = new Date();
      keyRecord.redeemedAt = now.toISOString();
      keyRecord.redeemedByEmail = String(req.body?.email || "office-lockscreen").slice(0, 120);

      const license = store.devPortal.license;
      license.plan = keyRecord.plan;
      license.startedAt = now.toISOString();
      license.expiresAt = computeExpiryForPlan(keyRecord.plan, now);
      license.killSwitchActive = false;
      license.killSwitchReason = "";
      license.updatedAt = now.toISOString();

      appendAuditLog({
        actorUserId: null,
        action: "LICENSE_RENEWAL_KEY_REDEEMED",
        entityName: "SystemLicense",
        entityId: keyRecord.keyCode,
        ipAddress: getClientIp(req),
        newValues: { plan: license.plan, expiresAt: license.expiresAt },
      });
      saveStore();

      res.json({
        success: true,
        policy: buildPublicRuntimePolicy(),
        message: "تم تفعيل مفتاح التجديد وفتح النظام بنجاح.",
      });
    } catch (err) {
      next(err);
    }
  });

  // Silent frontend telemetry error ingestion (rate-limited per IP, never leaks stack traces)
  const telemetryRateMap = new Map<string, number[]>();
  router.post("/telemetry/client-error", (req, res) => {
    const ip = getClientIp(req);
    const now = Date.now();
    const recent = (telemetryRateMap.get(ip) || []).filter((ts) => now - ts < 60_000);
    if (recent.length >= 30) {
      res.status(204).end();
      return;
    }
    recent.push(now);
    telemetryRateMap.set(ip, recent);

    const allowedSources: TelemetryErrorSource[] = [
      "FRONTEND_RUNTIME",
      "FRONTEND_PROMISE",
      "FRONTEND_REACT",
      "FRONTEND_API",
    ];
    const source: TelemetryErrorSource = allowedSources.includes(req.body?.source)
      ? req.body.source
      : "FRONTEND_RUNTIME";

    try {
      recordTelemetryError({
        source,
        errorType: String(req.body?.errorType || "ClientError"),
        message: String(req.body?.message || "Unknown client error"),
        filePath: typeof req.body?.filePath === "string" ? req.body.filePath : "unknown",
        functionName: typeof req.body?.functionName === "string" ? req.body.functionName : "<anonymous>",
        lineNumber: typeof req.body?.lineNumber === "number" ? req.body.lineNumber : null,
        columnNumber: typeof req.body?.columnNumber === "number" ? req.body.columnNumber : null,
        route: typeof req.body?.route === "string" ? req.body.route : "/",
        stackTrace: typeof req.body?.stackTrace === "string" ? req.body.stackTrace : "",
        meta: req.body?.meta && typeof req.body.meta === "object" ? req.body.meta : undefined,
      });
    } catch {
      // Never fail client telemetry calls
    }
    res.status(204).end();
  });

  // Automatic License & Kill-Switch Guard (blocks mutating agency operations with 423 Locked while preserving 100% of data)
  router.use((req, res, next) => {
    if (["GET", "HEAD", "OPTIONS"].includes(req.method.toUpperCase())) {
      next();
      return;
    }

    const pathLower = req.path.toLowerCase();
    if (
      pathLower.startsWith("/dev") ||
      pathLower.startsWith("/auth") ||
      pathLower.startsWith("/system") ||
      pathLower.startsWith("/telemetry") ||
      pathLower.startsWith("/health") ||
      pathLower.startsWith("/account/support-access")
    ) {
      next();
      return;
    }

    const store = getStore();
    const evaluated = evaluateLicenseStatus(store.devPortal.license);
    if (evaluated.isLocked) {
      res.status(423).json({
        code: "LICENSE_LOCKED",
        lockReason: evaluated.lockReason,
        error: store.devPortal.license.lockScreenTitleAr,
        message: store.devPortal.license.lockScreenMessageAr,
      });
      return;
    }
    next();
  });


  registerAuthRoutes(router);
  registerPublicRoutes(router);
  registerIntegrationRoutes(router);

  // -------------------------------------------------------------------------
  // SSE Real-Time Sync Endpoint — keeps all clients in sync automatically
  // -------------------------------------------------------------------------
  router.get("/events", requireAuth as express.RequestHandler, (req, res) => {
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no", // disable nginx buffering
    });
    res.write(":ok\n\n");

    const auth = (req as unknown as { auth: { userId: string } }).auth;
    const clientId = addSseClient(auth.userId, res);

    req.on("close", () => {
      // cleanup handled inside addSseClient's res.on("close")
      void clientId;
    });
  });

  // SSE heartbeat timer — keep connections alive through proxies (every 25s)
  setInterval(() => {
    heartbeatAllClients();
  }, 25_000);

  // Mutation activity logging, PostgreSQL commit & SSE broadcast are handled by the top-level request-context middleware.

  registerDashboardRoutes(router);
  registerOfficeRoutes(router);
  registerDailyReportsRoutes(router);
  registerCandidateRoutes(router);
  registerCustomerRoutes(router);
  registerRequestRoutes(router);
  registerInterviewRoutes(router);
  registerProcedureRoutes(router);
  registerFinanceRoutes(router);
  registerDocumentRoutes(router);
  registerReportRoutes(router);
  registerNotificationRoutes(router);
  registerPushAndRulesRoutes(router);
  registerPrintThemeRoutes(router);
  registerSupportRoutes(router);
  registerWhatsAppRoutes(router);
  registerWhatsAppOpsRoutes(router);
  registerEntityLogRoutes(router);
  registerExcelRoutes(router);
  registerSystemRoutes(router);
  void initWhatsAppAccounts();

  // -------------------------------------------------------------------------
  const assistantRouter = createAiRouter({
    requireAuth,
    getClientIp,
    notifyManagement: (params) => {
      const store = getStore();
      const targetRoleIds = new Set(
        store.roles
          .filter((r) =>
            ["General Manager", "Supervisor", "Operations Manager"].includes(r.name)
          )
          .map((r) => r.id)
      );
      const recipients = store.users
        .filter(
          (u) =>
            u.status === "ACTIVE" &&
            !u.deletedAt &&
            (u.id === store.office.ownerId || u.roleIds.some((rid) => targetRoleIds.has(rid)))
        )
        .map((u) => u.id);
      createNotification({
        userIds: recipients,
        titleAr: params.titleAr,
        titleEn: params.titleEn,
        bodyAr: params.bodyAr,
        bodyEn: params.bodyEn,
        priority: params.priority,
        category: params.category,
        linkedSection: params.linkedSection,
        isSystemSmartAlert: true,
      });
    },
  });
  registerBotControlCenterRoutes(router);

  router.use("/ai", assistantRouter);
  router.use("/assistant", assistantRouter);

  // Centralized Error Handler (No stack trace leaks; silently records backend telemetry for Developer Portal)
  router.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof AppError) {
      res.status(err.statusCode).json({
        error: err.userMessage,
        code: err.code,
        fieldErrors: err instanceof ValidationError ? err.fieldErrors : undefined,
      });
      return;
    }
    if (err instanceof z.ZodError) {
      res.status(400).json({
        error: err.issues[0]?.message || "بيانات الإدخال غير صالحة",
        code: "VALIDATION_ERROR",
      });
      return;
    }
    try {
      const parsed = parseBackendErrorStack(err);
      recordTelemetryError({
        source: "BACKEND_API",
        errorType: parsed.errorType,
        message: parsed.message,
        filePath: parsed.filePath,
        functionName: parsed.functionName,
        lineNumber: parsed.lineNumber,
        columnNumber: parsed.columnNumber,
        route: `${req.method} ${req.originalUrl || req.path}`,
        stackTrace: parsed.stackTrace,
      });
    } catch {
      // Never cascade telemetry logging errors
    }
    console.error("[ESNAD2 API ERROR]", err instanceof Error ? err.message : "Unknown");
    res.status(500).json({ error: "حدث خطأ داخلي في النظام", code: "INTERNAL_ERROR" });
  });

  return router;
}
