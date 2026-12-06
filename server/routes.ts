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
import { assertPerm, getClientIp, requireAuth } from "./middleware/auth.ts";
import { createNotification } from "./helpers/domainHelpers.ts";
import { registerAuthRoutes } from "./routes/auth.routes.ts";
import { registerDashboardRoutes } from "./routes/dashboard.routes.ts";
import { registerOfficeRoutes } from "./routes/office.routes.ts";
import { registerCandidateRoutes } from "./routes/candidates.routes.ts";
import { registerCustomerRoutes } from "./routes/customers.routes.ts";
import { registerRequestRoutes } from "./routes/requests.routes.ts";
import { registerInterviewRoutes } from "./routes/interviews.routes.ts";
import { registerProcedureRoutes } from "./routes/procedures.routes.ts";
import { registerFinanceRoutes } from "./routes/finance.routes.ts";
import { registerDocumentRoutes } from "./routes/documents.routes.ts";
import { registerReportRoutes } from "./routes/reports.routes.ts";
import { registerNotificationRoutes } from "./routes/notifications.routes.ts";
import { registerSupportRoutes } from "./routes/support.routes.ts";
import { registerWhatsAppRoutes } from "./routes/whatsapp.routes.ts";
import { registerWhatsAppOpsRoutes } from "./routes/whatsappOps.routes.ts";
import { registerEntityLogRoutes } from "./routes/entityLogs.routes.ts";
import { registerExcelRoutes } from "./routes/excel.routes.ts";
import { registerSystemRoutes } from "./routes/system.routes.ts";
import { initWhatsAppAccounts } from "./whatsapp/whatsappManager.ts";
import { getPublicBotEngineConfig } from "./services/wasitMultiModelOrchestrator.ts";
import {
  listTaughtSynonyms,
  queryEpisodicMemory,
  reviewTaughtSynonym,
} from "./services/wasitBotMemory.ts";
import {
  completeBotEmployeeTask,
  createBotEmployeeTask,
  createInstitutionalKnowledgeSource,
  deleteInstitutionalKnowledgeSource,
  finalizeAndEnqueueConversation,
  getBotFloatingPresence,
  listAuditableEmployeeThreads,
  listBotEmployeeTasks,
  listInstitutionalKnowledgeSources,
  queryBotInternalLog,
  readAuditedThreadMessages,
  searchInstitutionalKnowledge,
  syncInstitutionalKnowledgeBase,
  updateBotSkillState,
  updateInstitutionalKnowledgeSource,
} from "./services/wasitBotV3Engine.ts";
import { registerPublicRoutes } from "./routes/public.routes.ts";
import {
  computeEmployeeAccountabilityMetrics,
  runWatchdogSweep,
  scanWatchdogFindings,
} from "./services/watchdogService.ts";
import { queryBotForensicAudit } from "./services/wasitBotAudit.ts";
import {
  listBotMemoryNotes,
  listRegisteredBotActions,
  saveBotMemoryNote,
} from "./services/wasitBotEngine.ts";
import { generateDailyExecutiveDigest } from "./services/executiveReportingService.ts";
import {
  getSupervisorHealthSnapshot,
  setSupervisorMaintenanceMode,
} from "./services/wasitLivingSupervisor.ts";
import {
  getConnectivityMode,
  getEventCoverageMatrix,
  getSyncControlCenterSnapshot,
  processEventOutbox,
  reconcileEventJournal,
  setConnectivityMode,
} from "./services/wasitEventEngine.ts";
import {
  approveIncidentAction,
  dismissIncident,
  getExecutiveIntelligenceOverview,
  getPilotMode,
  runCentralIntelligenceCycle,
  setPilotMode,
} from "./services/wasitCentralIntelligence.ts";
import {
  deleteLearnedPattern,
  listLearnedPatterns,
  reviewLearnedPattern,
  runSelfLearningCycle,
} from "./services/wasitSelfLearningEngine.ts";
import { generatePredictiveAlerts } from "./services/wasitPredictiveIntelligence.ts";
import {
  cancelWorkflowExecution,
  listWorkflowExecutions,
  approveAndResumeWorkflowExecution,
  retryWorkflowExecution,
} from "./services/wasitBotWorkflow.ts";
import { planOperationalCommand } from "./services/wasitLocalBrain.ts";
import { resolveContextualReference } from "./services/wasitContextMemory.ts";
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
      cleanPath === "/system/network-origin";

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
    if (evaluated.isLocked && !["GET", "HEAD", "OPTIONS"].includes(req.method.toUpperCase())) {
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
  registerCandidateRoutes(router);
  registerCustomerRoutes(router);
  registerRequestRoutes(router);
  registerInterviewRoutes(router);
  registerProcedureRoutes(router);
  registerFinanceRoutes(router);
  registerDocumentRoutes(router);
  registerReportRoutes(router);
  registerNotificationRoutes(router);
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
  // Note: watchdog_sweep & whatsapp_automation_rules are owned exclusively by wasitLivingSupervisor.

  router.get("/watchdog/findings", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["office:manage", "reports:view"]);
      res.json({ findings: scanWatchdogFindings() });
    } catch (err) {
      next(err);
    }
  });

  router.post("/watchdog/run", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["office:manage"]);
      res.json(runWatchdogSweep(true));
    } catch (err) {
      next(err);
    }
  });

  router.get("/watchdog/accountability", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["office:manage", "reports:view"]);
      res.json(computeEmployeeAccountabilityMetrics());
    } catch (err) {
      next(err);
    }
  });

  router.get("/bot/forensic-audit", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["office:manage"]);
      const limit = Number(req.query.limit || 100);
      res.json({ records: queryBotForensicAudit({ limit: Number.isFinite(limit) ? limit : 100 }) });
    } catch (err) {
      next(err);
    }
  });

  router.get("/reports/executive-digest", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["reports:view"]);
      const from = typeof req.query.from === "string" ? req.query.from : undefined;
      const to = typeof req.query.to === "string" ? req.query.to : undefined;
      res.json(generateDailyExecutiveDigest({ from, to }));
    } catch (err) {
      next(err);
    }
  });

  router.get("/bot/control-center", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["office:manage"]);
      const store = getStore();
      const intelOverview = getExecutiveIntelligenceOverview({
        userId: req.auth!.userId,
        isOwner: req.auth!.isOwner,
        roles: req.auth!.roles,
        permissions: req.auth!.permissions as any,
        user: {
          countryScopedAccess: req.auth!.user.countryScopedAccess,
          delegateCountry: req.auth!.user.delegateCountry,
        },
      });
      res.json({
        pilotMode: getPilotMode(),
        incidents: intelOverview.incidents,
        awareness: intelOverview.awareness,
        digest: generateDailyExecutiveDigest(),
        forensicAudit: queryBotForensicAudit({ limit: 50 }),
        actionRegistry: listRegisteredBotActions(),
        watchdogFindings: scanWatchdogFindings(),
        memoryNotes: listBotMemoryNotes({ userId: req.auth!.user.id, limit: 50 }),
        supervisor: getSupervisorHealthSnapshot(),
        learnedPatterns: listLearnedPatterns(),
        predictiveAlerts: generatePredictiveAlerts(),
        workflows: listWorkflowExecutions(40),
        operatingMode: store.botOperatingMode || "DIRECT_COMMAND",
        maintenanceMode: Boolean(store.botMaintenanceMode),
        aiProviderConfigured: Boolean(process.env.GEMINI_API_KEY?.trim() || store.aiSettings?.encryptedApiKey),
        engineConfig: getPublicBotEngineConfig(),
        episodicMemory: queryEpisodicMemory({ limit: 30 }),
        taughtSynonyms: listTaughtSynonyms(),
        learnedSkills: store.botLearnedSkills || [],
        knowledgeSources: searchInstitutionalKnowledge("", 50),
        internalLogs: queryBotInternalLog({ limit: 80 }),
        employeeTasks: listBotEmployeeTasks({ isManager: true }),
        auditableThreads: listAuditableEmployeeThreads({
          userId: req.auth!.userId,
          userName: req.auth!.user.fullName,
          isOwner: req.auth!.isOwner,
          roles: req.auth!.roles,
          permissions: req.auth!.permissions as string[],
        }),
      });
    } catch (err) {
      next(err);
    }
  });

  router.post("/bot/conversations/new", requireAuth, (req, res, next) => {
    try {
      const prevId = typeof req.body?.previousThreadId === "string" ? req.body.previousThreadId : "";
      const result = prevId
        ? finalizeAndEnqueueConversation({
            previousThreadId: prevId,
            actorUserId: req.auth!.userId,
            actorName: req.auth!.user.fullName,
          })
        : { finalized: false, queuedJobId: null };
      res.json({ ok: true, ...result });
    } catch (err) {
      next(err);
    }
  });

  router.get("/bot/internal-log", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["office:manage", "audit:view"]);
      const logs = queryBotInternalLog({
        eventCategory: typeof req.query.category === "string" ? req.query.category : undefined,
        userId: typeof req.query.userId === "string" ? req.query.userId : undefined,
        status: typeof req.query.status === "string" ? req.query.status : undefined,
        q: typeof req.query.q === "string" ? req.query.q : undefined,
        limit: Number(req.query.limit || 80),
      });
      res.json({ logs });
    } catch (err) {
      next(err);
    }
  });

  router.get("/bot/skills", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["office:manage", "assistant:settings:manage"]);
      res.json({ skills: getStore().botLearnedSkills || [] });
    } catch (err) {
      next(err);
    }
  });

  router.patch("/bot/skills/:id", requireAuth, (req, res, next) => {
    try {
      if (!req.auth!.isOwner && !req.auth!.roles.includes("General Manager")) {
        res.status(403).json({ error: "إدارة المهارات مقصورة على المالك أو المدير العام" });
        return;
      }
      const action = req.body?.action as "APPROVE" | "SUSPEND" | "REACTIVATE" | "ARCHIVE" | "ROLLBACK";
      const updated = updateBotSkillState({
        skillId: req.params.id,
        action,
        actorUserId: req.auth!.userId,
        actorName: req.auth!.user.fullName,
      });
      if (!updated) {
        res.status(404).json({ error: "المهارة غير موجودة" });
        return;
      }
      res.json({ skill: updated });
    } catch (err) {
      next(err);
    }
  });

  router.get("/bot/knowledge", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["office:manage", "assistant:settings:manage"]);
      const q = typeof req.query.q === "string" ? req.query.q : "";
      const domain = typeof req.query.domain === "string" ? req.query.domain : undefined;
      const sourceType = typeof req.query.sourceType === "string" ? req.query.sourceType : undefined;
      const sourceOrigin = typeof req.query.sourceOrigin === "string" ? req.query.sourceOrigin : undefined;
      const validationStatus =
        typeof req.query.validationStatus === "string" ? req.query.validationStatus : undefined;
      const sources =
        domain || sourceType || sourceOrigin || validationStatus
          ? listInstitutionalKnowledgeSources({
              query: q,
              domain,
              sourceType,
              sourceOrigin,
              validationStatus,
              limit: 100,
            })
          : listInstitutionalKnowledgeSources({ query: q, limit: 100 });
      res.json({ sources });
    } catch (err) {
      next(err);
    }
  });

  router.post("/bot/knowledge", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["office:manage", "assistant:settings:manage"]);
      const schema = z.object({
        sourceType: z.enum(["BUSINESS_RULE", "WORKFLOW_STAGE", "TAX_POLICY", "MUSANED", "TAUGHT_RULE", "SKILL"]),
        domain: z.string().trim().min(2).max(60),
        titleAr: z.string().trim().min(3).max(200),
        contentAr: z.string().trim().min(6).max(2500),
        scope: z.enum(["INSTITUTION", "DEPARTMENT", "USER"]).optional(),
        validationStatus: z.enum(["APPROVED", "CONFLICT", "OBSOLETE"]).optional(),
        sourceOrigin: z
          .enum([
            "SYSTEM_INSTRUCTION",
            "CUSTOM_INSTRUCTION",
            "INTERNAL_KNOWLEDGE",
            "UPLOADED_DOCUMENT",
            "EXTERNAL_PROVIDER",
          ])
          .optional(),
      });
      const body = schema.parse(req.body || {});
      const source = createInstitutionalKnowledgeSource(body, {
        userId: req.auth!.userId,
        userName: req.auth!.user.fullName,
        ipAddress: getClientIp(req),
      });
      res.status(201).json({ source });
    } catch (err) {
      next(err);
    }
  });

  router.put("/bot/knowledge/:id", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["office:manage", "assistant:settings:manage"]);
      const schema = z.object({
        sourceType: z
          .enum(["BUSINESS_RULE", "WORKFLOW_STAGE", "TAX_POLICY", "MUSANED", "TAUGHT_RULE", "SKILL"])
          .optional(),
        domain: z.string().trim().min(2).max(60).optional(),
        titleAr: z.string().trim().min(3).max(200).optional(),
        contentAr: z.string().trim().min(6).max(2500).optional(),
        scope: z.enum(["INSTITUTION", "DEPARTMENT", "USER"]).optional(),
        validationStatus: z.enum(["APPROVED", "CONFLICT", "OBSOLETE"]).optional(),
        sourceOrigin: z
          .enum([
            "SYSTEM_INSTRUCTION",
            "CUSTOM_INSTRUCTION",
            "INTERNAL_KNOWLEDGE",
            "UPLOADED_DOCUMENT",
            "EXTERNAL_PROVIDER",
          ])
          .optional(),
      });
      const body = schema.parse(req.body || {});
      const updated = updateInstitutionalKnowledgeSource(req.params.id, body, {
        userId: req.auth!.userId,
        userName: req.auth!.user.fullName,
        ipAddress: getClientIp(req),
      });
      if (!updated) {
        res.status(404).json({ error: "المصدر المعرفي غير موجود" });
        return;
      }
      res.json({ source: updated });
    } catch (err) {
      next(err);
    }
  });

  router.delete("/bot/knowledge/:id", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["office:manage", "assistant:settings:manage"]);
      const result = deleteInstitutionalKnowledgeSource(req.params.id, {
        userId: req.auth!.userId,
        userName: req.auth!.user.fullName,
        ipAddress: getClientIp(req),
      });
      if (result.blockedReason === "CORE_RULE_PROTECTED") {
        res.status(400).json({ error: "لا يمكن حذف تعليمات النظام الأساسية المحمية" });
        return;
      }
      if (!result.deleted) {
        res.status(404).json({ error: "المصدر المعرفي غير موجود" });
        return;
      }
      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  });

  router.post("/bot/knowledge/sync", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["office:manage", "assistant:settings:manage"]);
      const sources = syncInstitutionalKnowledgeBase(
        req.auth!.user.fullName,
        req.auth!.userId,
        getClientIp(req)
      );
      res.json({ count: sources.length, sources });
    } catch (err) {
      next(err);
    }
  });

  router.get("/bot/tasks", requireAuth, (req, res, next) => {
    try {
      const isManager =
        req.auth!.isOwner ||
        req.auth!.roles.includes("General Manager") ||
        req.auth!.permissions.includes("employees:view");
      const statusFilter = typeof req.query.status === "string" ? req.query.status : undefined;
      res.json({
        tasks: listBotEmployeeTasks({
          userId: req.auth!.userId,
          isManager: req.query.scope === "all" && isManager,
          statusFilter,
        }),
      });
    } catch (err) {
      next(err);
    }
  });

  router.post("/bot/tasks", requireAuth, (req, res, next) => {
    try {
      const isManager =
        req.auth!.isOwner ||
        req.auth!.roles.includes("General Manager") ||
        req.auth!.permissions.includes("employees:view");
      const store = getStore();
      const targetUserId = isManager && req.body?.assigneeUserId ? String(req.body.assigneeUserId) : req.auth!.userId;
      const targetUser = store.users.find((u) => u.id === targetUserId);
      const task = createBotEmployeeTask({
        title: String(req.body?.title || ""),
        description: String(req.body?.description || ""),
        assigneeUserId: targetUserId,
        assigneeName: targetUser?.fullName || req.auth!.user.fullName,
        creatorUserId: req.auth!.userId,
        creatorName: req.auth!.user.fullName,
        priority: req.body?.priority || "NORMAL",
        dueDate: String(req.body?.dueDate || new Date(Date.now() + 86_400_000).toISOString()),
        entityType: req.body?.entityType || null,
        entityCode: req.body?.entityCode || null,
        source: isManager ? "MANUAL" : "BOT_WORKFLOW",
      });
      res.status(201).json({ task });
    } catch (err) {
      next(err);
    }
  });

  router.patch("/bot/tasks/:id/complete", requireAuth, (req, res, next) => {
    try {
      const isManager = req.auth!.isOwner || req.auth!.roles.includes("General Manager");
      const evidence = String(req.body?.evidence || "").trim();
      if (!evidence) {
        res.status(400).json({ error: "يلزم إدخال مرجع أو إثبات إتمام المهمة" });
        return;
      }
      const task = completeBotEmployeeTask({
        taskId: req.params.id,
        actorUserId: req.auth!.userId,
        actorName: req.auth!.user.fullName,
        evidence,
        isManager,
      });
      if (!task) {
        res.status(404).json({ error: "المهمة غير موجودة" });
        return;
      }
      res.json({ task });
    } catch (err) {
      next(err);
    }
  });

  router.get("/bot/audit-conversations", requireAuth, (req, res, next) => {
    try {
      const authorized =
        req.auth!.isOwner ||
        req.auth!.roles.includes("General Manager") ||
        req.auth!.permissions.includes("audit:view");
      if (!authorized) {
        res.status(403).json({ error: "غير مصرح بمراجعة محادثات الموظفين" });
        return;
      }
      const threads = listAuditableEmployeeThreads({
        userId: req.auth!.userId,
        userName: req.auth!.user.fullName,
        isOwner: req.auth!.isOwner,
        roles: req.auth!.roles,
        permissions: req.auth!.permissions as string[],
      });
      res.json({ threads });
    } catch (err) {
      next(err);
    }
  });

  router.get("/bot/audit-conversations/:threadId", requireAuth, (req, res, next) => {
    try {
      const authorized =
        req.auth!.isOwner ||
        req.auth!.roles.includes("General Manager") ||
        req.auth!.permissions.includes("audit:view");
      if (!authorized) {
        res.status(403).json({ error: "غير مصرح بمراجعة محادثة الموظف" });
        return;
      }
      const filter =
        req.query.filter === "IMPORTANT" || req.query.filter === "NOTES" ? req.query.filter : "ALL";
      const data = readAuditedThreadMessages({
        actorUserId: req.auth!.userId,
        actorName: req.auth!.user.fullName,
        isOwner: req.auth!.isOwner,
        roles: req.auth!.roles,
        permissions: req.auth!.permissions as string[],
        ipAddress: getClientIp(req),
        threadId: req.params.threadId,
        filter,
      });
      if (!data) {
        res.status(404).json({ error: "المحادثة غير موجودة" });
        return;
      }
      res.json(data);
    } catch (err) {
      next(err);
    }
  });

  router.get("/bot/presence", requireAuth, (req, res, next) => {
    try {
      res.json(getBotFloatingPresence(req.auth!.userId));
    } catch (err) {
      next(err);
    }
  });

  router.patch("/bot/synonyms/:id", requireAuth, (req, res, next) => {
    try {
      if (!req.auth!.isOwner) {
        res.status(403).json({ error: "اعتماد المرادفات المتعلّمة مقصور على مالك المكتب فقط" });
        return;
      }
      const status = req.body?.status === "APPROVED" ? "APPROVED" : "DISABLED";
      const updated = reviewTaughtSynonym(req.params.id, status);
      if (!updated) {
        res.status(404).json({ error: "المرادف غير موجود" });
        return;
      }
      res.json({ synonym: updated });
    } catch (err) {
      next(err);
    }
  });

  router.get("/bot/supervisor/health", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["office:manage"]);
      res.json(getSupervisorHealthSnapshot());
    } catch (err) {
      next(err);
    }
  });

  router.get("/bot/sync-center", requireAuth, (req, res, next) => {
    try {
      if (!req.auth!.isOwner) {
        assertPerm(req.auth!, ["office:view", "reports:view", "audit:view"]);
      }
      const snapshot = getSyncControlCenterSnapshot({
        userId: req.auth!.userId,
        isOwner: req.auth!.isOwner,
        roles: req.auth!.roles,
        permissions: req.auth!.permissions,
        user: {
          countryScopedAccess: req.auth!.user.countryScopedAccess,
          delegateCountry: req.auth!.user.delegateCountry,
        },
      });
      res.json(snapshot);
    } catch (err) {
      next(err);
    }
  });

  router.post("/bot/events/sync", requireAuth, async (req, res, next) => {
    try {
      assertPerm(req.auth!, ["office:manage"]);
      const result = await processEventOutbox();
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post("/bot/events/reconcile", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["office:manage"]);
      const result = reconcileEventJournal();
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post("/bot/events/connectivity", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["office:manage"]);
      const schema = z.object({ online: z.boolean().optional() });
      const parsed = schema.parse(req.body ?? {});
      const nextOnline = typeof parsed.online === "boolean" ? parsed.online : !getConnectivityMode();
      const syncState = setConnectivityMode(nextOnline);
      res.json({ ok: true, online: syncState.online, syncState });
    } catch (err) {
      next(err);
    }
  });

  router.get("/bot/events/coverage", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["office:view", "audit:view"]);
      res.json({ domains: getEventCoverageMatrix() });
    } catch (err) {
      next(err);
    }
  });

  router.get("/bot/intelligence/overview", requireAuth, (req, res, next) => {
    try {
      if (!req.auth!.isOwner) {
        assertPerm(req.auth!, ["office:view", "reports:view", "audit:view"]);
      }
      const overview = getExecutiveIntelligenceOverview({
        userId: req.auth!.userId,
        isOwner: req.auth!.isOwner,
        roles: req.auth!.roles,
        permissions: req.auth!.permissions,
        user: {
          countryScopedAccess: req.auth!.user.countryScopedAccess,
          delegateCountry: req.auth!.user.delegateCountry,
        },
      });
      res.json(overview);
    } catch (err) {
      next(err);
    }
  });

  router.post("/bot/intelligence/run", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["office:manage"]);
      const result = runCentralIntelligenceCycle({ autoExecuteLowRisk: true });
      res.json({ ok: true, result });
    } catch (err) {
      next(err);
    }
  });

  router.post("/bot/intelligence/incidents/:id/approve", requireAuth, async (req, res, next) => {
    try {
      assertPerm(req.auth!, ["office:manage"]);
      const auth = req.auth!;
      const inc = await approveIncidentAction(String(req.params.id), {
        userId: auth.userId,
        userEmail: auth.user.email,
        userName: auth.user.fullName,
        isOwner: auth.isOwner,
        roles: auth.roles,
        roleLabelsAr: auth.roles,
        roleLabelsEn: auth.roles,
        permissions: auth.permissions,
        assignedCountry: auth.user.countryScopedAccess ? auth.user.delegateCountry || null : null,
        maskFinancials: false,
        maskPhones: false,
        maskSponsorDetails: false,
        canManageSettings: auth.isOwner,
        canSendToReports: auth.isOwner,
        ipAddress: getClientIp(req),
      });
      if (!inc) {
        res.status(404).json({ error: "الحادثة غير موجودة" });
        return;
      }
      res.json({ ok: true, incident: inc });
    } catch (err) {
      next(err);
    }
  });

  router.post("/bot/intelligence/incidents/:id/dismiss", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["office:manage"]);
      const reason = typeof req.body?.reason === "string" ? req.body.reason : undefined;
      const inc = dismissIncident(String(req.params.id), req.auth!.userId, reason);
      if (!inc) {
        res.status(404).json({ error: "الحادثة غير موجودة" });
        return;
      }
      res.json({ ok: true, incident: inc });
    } catch (err) {
      next(err);
    }
  });

  router.post("/bot/supervisor/maintenance", requireAuth, (req, res, next) => {
    try {
      if (!req.auth!.isOwner) {
        res.status(403).json({ error: "تفعيل أو إيقاف وضع الصيانة مقصور على مالك المكتب فقط" });
        return;
      }
      const enabled = Boolean(req.body?.enabled);
      const result = setSupervisorMaintenanceMode({
        enabled,
        actorUserId: req.auth!.userId,
        actorRole: "OWNER",
      });
      res.json({ ok: true, ...result });
    } catch (err) {
      next(err);
    }
  });

  router.post("/bot/operating-mode", requireAuth, (req, res, next) => {
    try {
      if (!req.auth!.isOwner) {
        res.status(403).json({ error: "تغيير وضع التشغيل الذاتي مقصور على مالك المكتب فقط" });
        return;
      }
      const schema = z.object({
        mode: z.enum(["DIRECT_COMMAND", "AUTOPILOT_24_7", "STRICT_AUDITOR", "LOCAL_SOVEREIGN"]),
      });
      const parsed = schema.parse(req.body);
      const store = getStore();
      store.botOperatingMode = parsed.mode;
      saveStore();
      res.json({ ok: true, operatingMode: parsed.mode });
    } catch (err) {
      next(err);
    }
  });

  router.get("/bot/pilot-mode", requireAuth, (req, res, next) => {
    try {
      if (!req.auth!.isOwner) {
        res.status(403).json({ error: "عرض وضع التشغيل التجريبي (Pilot Mode) مقصور على مالك المكتب فقط" });
        return;
      }
      res.json({ pilotMode: getPilotMode() });
    } catch (err) {
      next(err);
    }
  });

  router.post("/bot/pilot-mode", requireAuth, (req, res, next) => {
    try {
      if (!req.auth!.isOwner) {
        res.status(403).json({ error: "تغيير وضع التشغيل التجريبي (Pilot Mode) مقصور على مالك المكتب فقط" });
        return;
      }
      const schema = z.object({
        mode: z.enum(["OBSERVE_ONLY", "RECOMMEND_ONLY", "APPROVAL_REQUIRED", "GOVERNED_AUTONOMOUS"]),
      });
      const parsed = schema.parse(req.body);
      const updated = setPilotMode(parsed.mode, {
        userId: req.auth!.userId,
        userEmail: req.auth!.user.email,
        userName: req.auth!.user.fullName,
        isOwner: true,
        roles: req.auth!.roles,
        roleLabelsAr: req.auth!.roles,
        roleLabelsEn: req.auth!.roles,
        permissions: req.auth!.permissions as any,
        assignedCountry: null,
        maskFinancials: false,
        maskPhones: false,
        maskSponsorDetails: false,
        canManageSettings: true,
        canSendToReports: true,
        ipAddress: getClientIp(req),
      });
      res.json({ ok: true, pilotMode: updated });
    } catch (err) {
      next(err);
    }
  });

  router.post("/bot/learning/run", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["office:manage"]);
      const out = runSelfLearningCycle();
      res.json({ ok: true, ...out, patterns: listLearnedPatterns() });
    } catch (err) {
      next(err);
    }
  });

  router.patch("/bot/learning/patterns/:id", requireAuth, (req, res, next) => {
    try {
      if (!req.auth!.isOwner) {
        res.status(403).json({ error: "اعتماد أو رفض الأنماط المتعلّمة مقصور على مالك المكتب" });
        return;
      }
      const schema = z.object({
        status: z.enum(["APPROVED", "REJECTED"]),
        summaryAr: z.string().trim().min(3).max(500).optional(),
      });
      const parsed = schema.parse(req.body);
      const updated = reviewLearnedPattern({
        id: String(req.params.id),
        status: parsed.status,
        summaryAr: parsed.summaryAr,
        reviewerUserId: req.auth!.userId,
      });
      if (!updated) {
        res.status(404).json({ error: "النمط غير موجود" });
        return;
      }
      res.json({ ok: true, pattern: updated });
    } catch (err) {
      next(err);
    }
  });

  router.delete("/bot/learning/patterns/:id", requireAuth, (req, res, next) => {
    try {
      if (!req.auth!.isOwner) {
        res.status(403).json({ error: "حذف الأنماط المتعلّمة مقصور على مالك المكتب" });
        return;
      }
      const deleted = deleteLearnedPattern(String(req.params.id));
      if (!deleted) {
        res.status(404).json({ error: "النمط غير موجود" });
        return;
      }
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.post("/bot/workflows/:id/approve", requireAuth, async (req, res, next) => {
    try {
      assertPerm(req.auth!, ["office:manage"]);
      const wf = await approveAndResumeWorkflowExecution(String(req.params.id), req.auth!.userId);
      if (!wf) {
        res.status(404).json({ error: "تدفق العمل غير موجود" });
        return;
      }
      res.json({ ok: true, workflow: wf });
    } catch (err) {
      next(err);
    }
  });

  router.post("/bot/workflows/:id/retry", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["office:manage"]);
      const wf = retryWorkflowExecution(String(req.params.id));
      if (!wf) {
        res.status(404).json({ error: "تدفق العمل غير موجود" });
        return;
      }
      res.json({ ok: true, workflow: wf });
    } catch (err) {
      next(err);
    }
  });

  router.post("/bot/workflows/:id/cancel", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["office:manage"]);
      const wf = cancelWorkflowExecution(String(req.params.id), req.auth!.userId);
      if (!wf) {
        res.status(404).json({ error: "تدفق العمل غير موجود" });
        return;
      }
      res.json({ ok: true, workflow: wf });
    } catch (err) {
      next(err);
    }
  });

  router.post("/bot/brain/plan", requireAuth, (req, res, next) => {
    try {
      const text = String(req.body?.text || "").trim();
      if (!text) {
        res.status(400).json({ error: "النص مطلوب" });
        return;
      }
      const threadId = String(req.body?.threadId || "default");
      const store = getStore();
      const mode = store.botOperatingMode === "LOCAL_SOVEREIGN" ? "OFFLINE-CORE" : "LOCAL-FIRST";
      const plan = planOperationalCommand(text, mode);
      const contextResolution = resolveContextualReference({
        userId: req.auth!.userId,
        threadId,
        rawText: text,
      });
      res.json({ plan, contextResolution });
    } catch (err) {
      next(err);
    }
  });

  router.post("/bot/memory", requireAuth, (req, res, next) => {
    try {
      assertPerm(req.auth!, ["office:manage"]);
      const schema = z.object({
        scope: z.enum(["USER", "ENTITY", "OFFICE_POLICY"]).default("OFFICE_POLICY"),
        entityType: z.string().optional(),
        entityId: z.string().optional(),
        factType: z
          .enum(["CONFIRMED_FACT", "HISTORICAL_DECISION", "OPERATIONAL_PREFERENCE"])
          .default("CONFIRMED_FACT"),
        content: z.string().min(3).max(600),
        sourceRef: z.string().optional(),
      });
      const body = schema.parse(req.body);
      const note = saveBotMemoryNote({
        userId: req.auth!.user.id,
        scope: body.scope,
        entityType: body.entityType || null,
        entityId: body.entityId || null,
        factType: body.factType,
        content: body.content,
        sourceRef: body.sourceRef || null,
      });
      res.json({ note });
    } catch (err) {
      next(err);
    }
  });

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
