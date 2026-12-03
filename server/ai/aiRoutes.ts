import express, { type NextFunction, type Request, type Response } from "express";
import crypto from "crypto";
import { z } from "zod";
import type { PermissionCode } from "../../src/shared/types.ts";
import type {
  AiActionProposal,
  AiAssistantPersona,
  AiContextPointer,
  AiCustomKbEntry,
  AiKbCategory,
  AiMessage,
  AiModelTier,
  AiOperationMode,
  AiResponseMode,
  AiRichCard,
  AiSettingsPublic,
  AiThread,
  AiToolTrace,
  AiUsageSummary,
} from "../../src/shared/aiTypes.ts";
import {
  evaluateIntentFirewall,
  STRICT_REFUSAL_AR,
  STRICT_REFUSAL_EN,
  WASIT_ASSISTANT_KB,
} from "../../src/data/wasitAssistantKnowledgeBase.ts";
import {
  AppError,
  AuthorizationError,
  decryptSensitiveField,
  encryptSensitiveField,
  NotFoundError,
  ValidationError,
} from "../security.ts";
import { appendAuditLog, getStore, saveStore, toPublicUser } from "../store.ts";
import { resolveArabicIntent } from "../services/wasitLocalBrain.ts";
import {
  getPublicBotEngineConfig,
  recordEngineUsageStat,
  testBotProviderEndpoint,
  updateBotEngineConfig,
} from "../services/wasitMultiModelOrchestrator.ts";
import {
  getExecutiveIntelligenceOverview,
  getPilotMode,
  setPilotMode,
} from "../services/wasitCentralIntelligence.ts";
import { getSupervisorHealthSnapshot } from "../services/wasitLivingSupervisor.ts";
import { listLearnedPatterns } from "../services/wasitSelfLearningEngine.ts";
import { queryBotForensicAudit } from "../services/wasitBotAudit.ts";
import {
  recordEpisodicEvent,
  saveBotMemoryNote,
  saveTaughtSynonym,
} from "../services/wasitBotMemory.ts";
import {
  distillExternalExecutionToOfflineSkill,
  matchAndRecordOfflineSkill,
  recordBotInternalLog,
} from "../services/wasitBotV3Engine.ts";
import { planOperationalCommand } from "../services/wasitLocalBrain.ts";
import {
  resolveContextualReference,
  updateEmployeeContextSession,
  type ContextEntityItem,
} from "../services/wasitContextMemory.ts";
import { enqueueBotWorkflow } from "../services/wasitBotWorkflow.ts";
import { buildEsnadSystemInstruction } from "./promptRegistry.ts";
import {
  ACTIVE_AI_MODEL,
  getAiProviderAdapter,
  testAiProviderConnection,
  type AiRuntimeConfig,
} from "./providerAdapter.ts";
import {
  clampPersonaForActor,
  computeActorRbacBoundaries,
  getActorScopeLabels,
  hasAiPerm,
  isSectionPermitted,
  toUserAssistantEnvelope,
  type AiAuthActor,
} from "./rbacPolicy.ts";
import { scrubSensitiveText } from "./securityScrubber.ts";
import {
  executeAiTool,
  getAllowedFunctionDeclarations,
  hydrateContextSummary,
} from "./toolsEngine.ts";
import { executeGovernedBotTool, recordBotForensicAudit } from "../services/wasitBotEngine.ts";
import {
  approveAndExecuteProposal,
  rejectProposal,
  type NotifyManagementFn,
} from "./approvalEngine.ts";
import { runLocalPermissionScopedAssistant } from "./localQueryEngine.ts";

const MONTHLY_OFFICE_TOKEN_BUDGET = 4_000_000;

const FORBIDDEN_DEV_KEYWORDS_RE =
  /(\/dev-console|dev-console|dev_portal|kill[-_\s]?switch|saas\s+licensing|vendor\s+sql)/i;

export interface AiRouterDeps {
  requireAuth: (req: Request, res: Response, next: NextFunction) => void;
  getClientIp: (req: Request) => string;
  notifyManagement: NotifyManagementFn;
}

function resolveRequestLanguage(
  req: Request,
  bodyLang?: "ar" | "en",
  contextLang?: "ar" | "en"
): "ar" | "en" {
  if (bodyLang === "ar" || bodyLang === "en") return bodyLang;
  if (contextLang === "ar" || contextLang === "en") return contextLang;
  const headerLang = (
    req.headers["x-app-language"] ||
    req.headers["accept-language"] ||
    ""
  )
    .toString()
    .trim()
    .toLowerCase();
  if (headerLang.startsWith("en")) return "en";
  return "ar";
}

/**
 * Authoritative Server-Side Identity, RBAC, Field Masking & Regional Scope Resolver:
 * Resolves the authenticated staff member's full authorization envelope freshly from
 * the server store — NEVER from client-supplied payloads.
 */
function getActorFromReq(req: Request, getClientIp: (req: Request) => string): AiAuthActor {
  const auth = req.auth;
  if (!auth) throw new AuthorizationError();
  const store = getStore();
  const freshUser = store.users.find(
    (u) => u.id === auth.userId && !u.deletedAt && u.status === "ACTIVE"
  );
  if (!freshUser) {
    throw new AuthorizationError();
  }
  const pub = toPublicUser(freshUser, store);
  const roleObjs = store.roles.filter((r) => freshUser.roleIds.includes(r.id));
  const perms = pub.permissions as PermissionCode[];
  const permSet = new Set<string>(perms);

  const assignedCountry =
    !pub.isOfficeOwner && pub.countryScopedAccess && pub.delegateCountry?.trim()
      ? pub.delegateCountry.trim()
      : null;

  const maskFinancials = !pub.isOfficeOwner && Boolean(pub.fieldMasking?.hideFinancialAmounts);
  const maskPhones = !pub.isOfficeOwner && Boolean(pub.fieldMasking?.hideClientPhones);
  const maskSponsorDetails = !pub.isOfficeOwner && Boolean(pub.fieldMasking?.hideSponsorDetails);

  const canManageSettings =
    pub.isOfficeOwner ||
    permSet.has("assistant:settings:manage") ||
    permSet.has("office:manage");

  const canSendToReports =
    pub.isOfficeOwner || permSet.has("reports:letterhead:manage");

  return {
    userId: freshUser.id,
    userEmail: freshUser.email,
    userName: freshUser.fullName,
    isOwner: pub.isOfficeOwner,
    roles: pub.roles,
    roleLabelsAr: roleObjs.map((r) => r.displayNameAr || r.name),
    roleLabelsEn: roleObjs.map((r) => r.name),
    permissions: perms,
    assignedCountry,
    maskFinancials,
    maskPhones,
    maskSponsorDetails,
    canManageSettings,
    canSendToReports,
    ipAddress: getClientIp(req),
  };
}

function getOfficeAiRuntimeConfig(): AiRuntimeConfig {
  const store = getStore();
  const s = store.aiSettings;
  let decryptedKey: string | null = null;
  if (s?.encryptedApiKey) {
    try {
      decryptedKey = decryptSensitiveField(s.encryptedApiKey);
    } catch {
      decryptedKey = null;
    }
  }
  return {
    operationMode: s?.operationMode || "hybrid",
    activeModel: s?.activeModel || ACTIVE_AI_MODEL,
    apiKey: decryptedKey,
  };
}

function toPublicAiSettings(): AiSettingsPublic {
  const store = getStore();
  const s = store.aiSettings;
  const hasApiKey = Boolean(s?.encryptedApiKey);
  const envGemini = Boolean(
    process.env.GEMINI_API_KEY?.trim() && process.env.GEMINI_API_KEY.trim() !== "MY_GEMINI_API_KEY"
  );
  return {
    operationMode: s?.operationMode || "hybrid",
    activeModel: s?.activeModel || ACTIVE_AI_MODEL,
    hasApiKey,
    maskedApiKey: hasApiKey ? "••••••••••••" : null,
    hasServerEnvGeminiKey: envGemini,
    dailyMessageLimit: s?.dailyMessageLimit ?? 50,
    customKbEnabled: s?.customKbEnabled !== false,
    updatedAt: s?.updatedAt || null,
    updatedByName: s?.updatedByName || null,
  };
}

function assertCanManageAssistantSettings(actor: AiAuthActor, lang: "ar" | "en"): void {
  if (!actor.canManageSettings) {
    throw new AuthorizationError(
      lang === "ar"
        ? "إعدادات المساعد الذكي وقاعدة المعرفة حصرية لمالك المكتب والمديرين والمشرفين المعتمدين فقط."
        : "Smart Assistant settings and Knowledge Base management are restricted to Office Owners, Managers, and authorized Supervisors only."
    );
  }
}

function computeUsageSummary(actor: AiAuthActor): AiUsageSummary {
  const store = getStore();
  const settings = store.aiSettings;
  const now = new Date();
  const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).getTime();

  let dailyMessagesUsed = 0;
  let userDailyTokens = 0;
  let monthlyTokensUsed = 0;

  for (const rec of store.aiUsageRecords) {
    const ts = new Date(rec.createdAt).getTime();
    if (ts >= startOfMonth) {
      monthlyTokensUsed += rec.totalTokens;
    }
    if (rec.userId === actor.userId && ts >= startOfDay) {
      dailyMessagesUsed += 1;
      userDailyTokens += rec.totalTokens;
    }
  }

  const scopeLabels = getActorScopeLabels(actor);

  const isUnlimitedQuota = actor.isOwner || actor.roles.includes("General Manager");

  return {
    dailyMessagesUsed,
    dailyMessageLimit: settings?.dailyMessageLimit ?? 50,
    isUnlimitedQuota,
    monthlyTokensUsed,
    monthlyTokenBudget: MONTHLY_OFFICE_TOKEN_BUDGET,
    userDailyTokens,
    activeModel: settings?.activeModel || ACTIVE_AI_MODEL,
    operationMode: settings?.operationMode || "hybrid",
    canManageSettings: actor.canManageSettings,
    canSendToReports: actor.canSendToReports,
    assignedCountry: actor.assignedCountry,
    scopeLabelAr: scopeLabels.ar,
    scopeLabelEn: scopeLabels.en,
  };
}

export function createAiRouter(deps: AiRouterDeps): express.Router {
  const router = express.Router();

  // -------------------------------------------------------------------------
  // GET /threads — List current user's private conversation threads
  // -------------------------------------------------------------------------
  router.get("/threads", deps.requireAuth, (req, res, next) => {
    try {
      const store = getStore();
      const actor = getActorFromReq(req, deps.getClientIp);
      const threads = store.aiThreads
        .filter((t) => t.userId === actor.userId)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .slice(0, 40);

      const pendingProposalsCount = store.aiProposals.filter(
        (p) =>
          p.userId === actor.userId &&
          p.status === "PENDING" &&
          new Date(p.expiresAt) > new Date()
      ).length;

      res.json({
        threads,
        pendingProposalsCount,
        usage: computeUsageSummary(actor),
      });
    } catch (err) {
      next(err);
    }
  });

  // -------------------------------------------------------------------------
  // POST /threads — Create a new conversation thread
  // -------------------------------------------------------------------------
  router.post("/threads", deps.requireAuth, (req, res, next) => {
    try {
      const schema = z.object({
        title: z.string().max(120).optional(),
        language: z.enum(["ar", "en"]).optional(),
        section: z.string().max(40).optional(),
      });
      const body = schema.parse(req.body || {});
      const store = getStore();
      const now = new Date().toISOString();
      const lang = resolveRequestLanguage(req, body.language);

      const thread: AiThread = {
        id: crypto.randomUUID(),
        userId: req.auth!.userId,
        title:
          body.title?.trim() ||
          (lang === "ar" ? "محادثة تشغيلية جديدة" : "New Operational Thread"),
        language: lang,
        lastSection: body.section || "dashboard",
        messageCount: 0,
        totalTokens: 0,
        createdAt: now,
        updatedAt: now,
      };
      store.aiThreads.unshift(thread);
      if (store.aiThreads.length > 300) store.aiThreads.length = 300;
      saveStore();
      res.status(201).json({ thread });
    } catch (err) {
      next(err);
    }
  });

  // -------------------------------------------------------------------------
  // GET /threads/:id — Get messages and proposals for owned thread
  // -------------------------------------------------------------------------
  router.get("/threads/:id", deps.requireAuth, (req, res, next) => {
    try {
      const store = getStore();
      const lang = resolveRequestLanguage(req);
      const thread = store.aiThreads.find((t) => t.id === req.params.id);
      if (!thread) throw new NotFoundError(lang === "ar" ? "المحادثة" : "Conversation");
      if (thread.userId !== req.auth!.userId) {
        throw new AuthorizationError(
          lang === "ar"
            ? "لا يمكنك استعراض محادثة تخص مستخدماً آخر."
            : "You cannot view another user's conversation."
        );
      }

      const now = new Date();
      let dirty = false;
      const proposals = store.aiProposals
        .filter((p) => p.threadId === thread.id && p.userId === req.auth!.userId)
        .map((p) => {
          if (p.status === "PENDING" && new Date(p.expiresAt) <= now) {
            p.status = "EXPIRED";
            p.resolvedAt = now.toISOString();
            dirty = true;
          }
          return p;
        });
      if (dirty) saveStore();

      const messages = store.aiMessages
        .filter((m) => m.threadId === thread.id)
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

      res.json({ thread, messages, proposals });
    } catch (err) {
      next(err);
    }
  });

  // -------------------------------------------------------------------------
  // DELETE /threads/:id — Delete owned thread
  // -------------------------------------------------------------------------
  router.delete("/threads/:id", deps.requireAuth, (req, res, next) => {
    try {
      const store = getStore();
      const lang = resolveRequestLanguage(req);
      const idx = store.aiThreads.findIndex((t) => t.id === req.params.id);
      if (idx === -1) throw new NotFoundError(lang === "ar" ? "المحادثة" : "Conversation");
      if (store.aiThreads[idx].userId !== req.auth!.userId) {
        throw new AuthorizationError(
          lang === "ar"
            ? "لا يمكنك حذف محادثة تخص مستخدماً آخر."
            : "You cannot delete another user's conversation."
        );
      }

      const threadId = store.aiThreads[idx].id;
      store.aiThreads.splice(idx, 1);
      store.aiMessages = store.aiMessages.filter((m) => m.threadId !== threadId);
      saveStore();
      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  });

  // -------------------------------------------------------------------------
  // POST /messages — Permission-Bound Hybrid Smart Assistant Pipeline
  // -------------------------------------------------------------------------
  router.post("/messages", deps.requireAuth, async (req, res, next) => {
    try {
      const schema = z.object({
        threadId: z.string().optional(),
        message: z.string().trim().min(1, "يرجى كتابة رسالتك أولاً").max(3000),
        contextPointer: z
          .object({
            section: z.string().max(40),
            subView: z.string().max(120).nullable().optional(),
            activeRecord: z
              .object({
                entityType: z.enum([
                  "CANDIDATE",
                  "CUSTOMER",
                  "REQUEST",
                  "OFFER",
                  "RESERVATION",
                  "INTERVIEW",
                  "PROCEDURE",
                  "INVOICE",
                  "REMINDER",
                ]),
                entityId: z.string().max(120),
                displayLabel: z.string().max(120).optional(),
              })
              .nullable()
              .optional(),
            language: z.enum(["ar", "en"]),
          })
          .optional(),
        language: z.enum(["ar", "en"]).optional(),
        modelTier: z.enum(["fast", "general", "complex", "deep"]).optional(),
        engineMode: z.enum(["OFFLINE_LOCAL", "CUSTOM_MULTI_MODEL"]).optional(),
        persona: z
          .enum(["operations", "matcher", "auditor", "communications"])
          .optional(),
      });

      const body = schema.parse(req.body);
      const actor = getActorFromReq(req, deps.getClientIp);
      const store = getStore();
      const lang = resolveRequestLanguage(req, body.language, body.contextPointer?.language);
      const modelTier: AiModelTier = body.modelTier || "general";
      const persona: AiAssistantPersona = clampPersonaForActor(actor, body.persona);

      // 1. Quota & Rate-Limit Protection (Owner & General Manager have configurable unlimited quota)
      const usageBefore = computeUsageSummary(actor);
      if (!usageBefore.isUnlimitedQuota && usageBefore.dailyMessagesUsed >= usageBefore.dailyMessageLimit) {
        throw new AppError(
          "Daily user AI message quota reached",
          429,
          lang === "ar"
            ? "بلغت الحد اليومي المسموح به لرسائل المساعد الذكي. يمكنك المتابعة غداً أو مراجعة إدارة المكتب."
            : "You have reached the daily AI assistant message limit. Please continue tomorrow or contact office management.",
          "AI_DAILY_QUOTA_REACHED"
        );
      }

      // 2. Resolve or create owned thread
      let thread: AiThread | undefined;
      if (body.threadId) {
        thread = store.aiThreads.find((t) => t.id === body.threadId);
        if (!thread) throw new NotFoundError(lang === "ar" ? "المحادثة" : "Conversation");
        if (thread.userId !== actor.userId) {
          throw new AuthorizationError(
            lang === "ar"
              ? "لا يمكنك الكتابة في محادثة تخص مستخدماً آخر."
              : "You cannot post messages in another user's conversation."
          );
        }
      } else {
        const now = new Date().toISOString();
        const autoTitle =
          body.message.length > 48 ? `${body.message.slice(0, 48)}…` : body.message;
        thread = {
          id: crypto.randomUUID(),
          userId: actor.userId,
          title: autoTitle,
          language: lang,
          lastSection: body.contextPointer?.section || "dashboard",
          messageCount: 0,
          totalTokens: 0,
          createdAt: now,
          updatedAt: now,
        };
        store.aiThreads.unshift(thread);
      }

      const cleanUserText = scrubSensitiveText(body.message, { maskPhones: actor.maskPhones });
      const nowIso = new Date().toISOString();
      const userMsg: AiMessage = {
        id: crypto.randomUUID(),
        threadId: thread.id,
        role: "USER",
        content: cleanUserText,
        contextSection: body.contextPointer?.section || thread.lastSection,
        createdAt: nowIso,
      };

      const assistantMsgId = crypto.randomUUID();
      const richCards: AiRichCard[] = [];
      const proposals: AiActionProposal[] = [];
      const traces: AiToolTrace[] = [];

      let finalAssistantText = "";
      let modelUsed = "wasit-local-engine";
      let responseMode: AiResponseMode = "cloud";
      let kbMatchId: string | undefined;
      let inputTokens = 0;
      let outputTokens = 0;
      let totalTokens = 0;
      let toolCallsExecuted = 0;

      // 3. STEP A — Dynamic Per-User Permission, Action & Regional Scope Firewall
      // Evaluated BEFORE any cloud AI prompt or data hydration!
      const firewall = evaluateIntentFirewall(
        cleanUserText,
        toUserAssistantEnvelope(actor),
        lang
      );

      if (!firewall.allowed) {
        finalAssistantText =
          firewall.refusalMessage || (lang === "ar" ? STRICT_REFUSAL_AR : STRICT_REFUSAL_EN);
        responseMode = "policy_refusal";
        modelUsed = "wasit-policy-guard";
        appendAuditLog({
          actorUserId: actor.userId,
          action: "AI_ACCESS_DENIED",
          entityName: "AiThread",
          entityId: thread.id,
          ipAddress: actor.ipAddress,
          newValues: {
            blockedModule: firewall.deniedModule || "restricted",
            assignedCountry: actor.assignedCountry,
          },
        });
      } else {
        const ctxRes = resolveContextualReference({
          userId: actor.userId,
          threadId: thread.id,
          rawText: cleanUserText,
        });

        if (ctxRes.ambiguous && ctxRes.clarificationPromptAr) {
          finalAssistantText = ctxRes.clarificationPromptAr;
          responseMode = "local_only";
          modelUsed = "wasit-context-memory";
        } else {
          const effectiveQueryText =
            ctxRes.resolved && ctxRes.entity
              ? `${cleanUserText} (${ctxRes.entity.code})`
              : cleanUserText;

          const runtimeConfig = getOfficeAiRuntimeConfig();
          const engineConfig = getPublicBotEngineConfig();
          const requestedEngineMode = body.engineMode || engineConfig.engineMode || "OFFLINE_LOCAL";
          const budgetExhausted = usageBefore.monthlyTokensUsed >= usageBefore.monthlyTokenBudget;
          const isLocalSovereign =
            store.botOperatingMode === "LOCAL_SOVEREIGN" || requestedEngineMode === "OFFLINE_LOCAL";

          const intentInfo = resolveArabicIntent(effectiveQueryText);
          const brainPlan = planOperationalCommand(
            effectiveQueryText,
            isLocalSovereign ? "OFFLINE-CORE" : "LOCAL-FIRST"
          );
          if (brainPlan.steps.length >= 2) {
            enqueueBotWorkflow({
              idempotencyKey: `ai:${actor.userId}:${thread.id}:${userMsg.id}`,
              userId: actor.userId,
              userRole: actor.roles.join(", ") || (actor.isOwner ? "OWNER" : "USER"),
              channel: "WEB_DRAWER",
              originalRequest: cleanUserText,
              requiresApproval: brainPlan.requiresConfirmation,
              steps: brainPlan.steps.map((s) => ({
                stepKey: s.stepKey,
                labelAr: s.labelAr,
                toolName: s.toolName,
                args: s.args,
              })),
            });
          }

          if (intentInfo.intent === "TEACH_RULE") {
            const note = saveBotMemoryNote({
              userId: actor.userId,
              scope: actor.isOwner ? "OFFICE_POLICY" : "USER",
              factType: "OPERATIONAL_PREFERENCE",
              content: cleanUserText,
            });
            const eqMatch = cleanUserText.match(/عندما أقول\s+(.+?)\s+أقصد\s+(.+)/);
            if (eqMatch) {
              saveTaughtSynonym({
                originalPhrase: eqMatch[1],
                intendedMeaning: eqMatch[2],
                domain: intentInfo.domain,
                createdByUserId: actor.userId,
                createdByName: actor.userName,
                autoApprove: actor.isOwner,
              });
            }
            finalAssistantText =
              lang === "ar"
                ? `تم حفظ القاعدة في الذاكرة الدلالية (${note.scope === "OFFICE_POLICY" ? "سياسة مكتب" : "تفضيل شخصي"}): «${note.content}».`
                : `Saved to semantic memory: "${note.content}".`;
            responseMode = "local_only";
            modelUsed = "wasit-semantic-memory";
          } else if (runtimeConfig.operationMode === "local_only" || budgetExhausted || isLocalSovereign) {
            const startedLocal = Date.now();
            const matchedSkill = matchAndRecordOfflineSkill({
              rawText: effectiveQueryText,
              userPermissions: actor.permissions as string[],
              isOwner: actor.isOwner,
            });
            const localRes = await runLocalPermissionScopedAssistant({
              actor,
              message: effectiveQueryText,
              language: lang,
              threadId: thread.id,
              messageId: assistantMsgId,
              mode: runtimeConfig.operationMode === "local_only" || isLocalSovereign ? "local_only" : "local_fallback",
              richCards,
              proposals,
              traces,
            });
            finalAssistantText = localRes.content;
            responseMode = localRes.responseMode;
            modelUsed = matchedSkill ? `${localRes.modelUsed} · skill:v${matchedSkill.version}` : localRes.modelUsed;
            kbMatchId = localRes.kbMatchId;
            recordBotInternalLog({
              eventCategory: "TOOL_EXECUTION",
              actorUserId: actor.userId,
              actorName: actor.userName,
              conversationId: thread.id,
              skillId: matchedSkill?.id || null,
              status: "SUCCESS",
              summaryAr: `تنفيذ محلي (${modelUsed}): ${cleanUserText.slice(0, 70)}`,
            });
            recordEngineUsageStat({
              ok: true,
              latencyMs: Date.now() - startedLocal,
              providerUsed: "offline_local",
              usedLocalFallback: !isLocalSovereign,
            });
        } else {
          // 4. Hydrate authoritative permission- & country-scoped context + Tools
          const priorMessages = store.aiMessages
            .filter((m) => m.threadId === thread!.id)
            .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
            .slice(-10)
            .map((m) => ({
              role: m.role === "USER" ? ("user" as const) : ("model" as const),
              text: m.content,
            }));

          const languageSwitchedFromHistory =
            priorMessages.length > 0 && Boolean(thread.language && thread.language !== lang);

          const hydratedContextJson = hydrateContextSummary(
            actor,
            body.contextPointer as AiContextPointer | undefined
          );
          const allowedDeclarations = getAllowedFunctionDeclarations(actor);
          const rbacBoundaries = computeActorRbacBoundaries(actor);
          const rawSection = body.contextPointer?.section || thread.lastSection;
          const safeSection = isSectionPermitted(actor, rawSection) ? rawSection : "restricted";
          const safeSubView =
            safeSection !== "restricted" ? body.contextPointer?.subView : null;
          const officeName =
            lang === "ar"
              ? store.office.nameAr || store.office.nameEn || "وسيط التعاون للاستقدام"
              : store.office.nameEn || store.office.nameAr || "Wasit Al-Taoun Recruitment";

          const systemInstruction = buildEsnadSystemInstruction({
            officeName,
            userId: actor.userId,
            userEmail: actor.userEmail,
            userName: actor.userName,
            userRoles: actor.roles,
            roleLabelsAr: actor.roleLabelsAr,
            roleLabelsEn: actor.roleLabelsEn,
            isOwner: actor.isOwner,
            permissions: actor.permissions,
            assignedCountry: actor.assignedCountry,
            maskFinancials: actor.maskFinancials,
            maskPhones: actor.maskPhones,
            rbacBoundaries,
            language: lang,
            currentSection: safeSection,
            subView: safeSubView,
            persona,
            hydratedContextJson,
            languageSwitchedFromHistory,
          });

          try {
            const adapter = getAiProviderAdapter();
            const aiResult = await adapter.generateWithTools({
              modelTier,
              runtimeConfig,
              language: lang,
              systemInstruction,
              history: priorMessages,
              userMessage: cleanUserText,
              functionDeclarations: allowedDeclarations,
              executeTool: async (toolName, toolArgs) => {
                const out = await executeGovernedBotTool(toolName, toolArgs, {
                  actor,
                  threadId: thread!.id,
                  messageId: assistantMsgId,
                  language: lang,
                  richCards,
                  proposals,
                  traces,
                  channel: "WEB_DRAWER",
                  originalRequest: cleanUserText,
                });
                return { response: out };
              },
            });

            finalAssistantText =
              scrubSensitiveText(aiResult.text, { maskPhones: actor.maskPhones }) ||
              (proposals.length > 0
                ? lang === "ar"
                  ? "تم تجهيز بطاقة الموافقة أدناه. يرجى مراجعة التعديلات المقترحة ثم الضغط على «اعتماد وتنفيذ»."
                  : "An approval card has been prepared below. Please review the before/after preview and click Approve & Execute."
                : lang === "ar"
                  ? "تم تحليل البيانات المطلوبة وعرض النتائج في البطاقات المرفقة."
                  : "The requested system data has been retrieved and summarized below.");
            modelUsed = aiResult.model;
            responseMode = "cloud";
            inputTokens = aiResult.inputTokens;
            outputTokens = aiResult.outputTokens;
            totalTokens = aiResult.totalTokens;
            toolCallsExecuted = aiResult.toolCallsExecuted;
          } catch {
            // ZERO-FAILURE SEAMLESS FALLBACK to Permission-Scoped Local Knowledge & Query Engine
            const localRes = await runLocalPermissionScopedAssistant({
              actor,
              message: cleanUserText,
              language: lang,
              threadId: thread.id,
              messageId: assistantMsgId,
              mode: "local_fallback",
              richCards,
              proposals,
              traces,
            });
            finalAssistantText = localRes.content;
            responseMode = localRes.responseMode;
            modelUsed = localRes.modelUsed;
            kbMatchId = localRes.kbMatchId;
          }
        }
      }
      }

      if (richCards.length > 0) {
        const displayed: ContextEntityItem[] = [];
        for (const card of richCards) {
          if (!("items" in card) || !Array.isArray(card.items)) continue;
          for (const rawItem of card.items) {
            const item = rawItem as unknown as Record<string, unknown>;
            const id = typeof item.id === "string" ? item.id : "";
            const code = typeof item.code === "string" ? item.code : id;
            const label =
              (typeof item.fullName === "string" && item.fullName) ||
              (typeof item.candidateName === "string" && item.candidateName) ||
              (typeof item.customerName === "string" && item.customerName) ||
              (typeof item.professionsSummary === "string" && item.professionsSummary) ||
              code;
            if (id && code) {
              displayed.push({
                index: displayed.length,
                entityType: "request",
                entityId: id,
                code,
                label,
              });
            }
          }
        }
        if (displayed.length > 0) {
          updateEmployeeContextSession({
            userId: actor.userId,
            threadId: thread.id,
            displayedEntities: displayed,
          });
        }
      }

      const scrubbedAssistantText = scrubSensitiveText(finalAssistantText, {
        maskPhones: actor.maskPhones,
      });

      const assistantMsg: AiMessage = {
        id: assistantMsgId,
        threadId: thread.id,
        role: "ASSISTANT",
        content: scrubbedAssistantText,
        richCards: richCards.length > 0 ? richCards : undefined,
        proposalIds: proposals.length > 0 ? proposals.map((p) => p.id) : undefined,
        toolTraces: traces.length > 0 ? traces : undefined,
        contextSection: body.contextPointer?.section || thread.lastSection,
        modelTier,
        modelUsed,
        responseMode,
        kbMatchId,
        persona,
        tokenUsage: {
          inputTokens,
          outputTokens,
          totalTokens,
        },
        createdAt: new Date().toISOString(),
      };

      store.aiMessages.push(userMsg, assistantMsg);
      if (store.aiMessages.length > 2500) {
        store.aiMessages = store.aiMessages.slice(-2500);
      }
      for (const prop of proposals) {
        store.aiProposals.unshift(prop);
      }
      if (store.aiProposals.length > 500) store.aiProposals.length = 500;

      if (
        thread.messageCount === 0 &&
        (thread.title.startsWith("محادثة تشغيلية جديدة") ||
          thread.title.startsWith("New Operational Thread"))
      ) {
        thread.title =
          cleanUserText.length > 48 ? `${cleanUserText.slice(0, 48)}…` : cleanUserText;
      }
      thread.messageCount += 2;
      thread.totalTokens += totalTokens;
      thread.language = lang;
      thread.modelTier = modelTier;
      thread.persona = persona;
      thread.lastSection = body.contextPointer?.section || thread.lastSection;
      thread.updatedAt = assistantMsg.createdAt;

      store.aiUsageRecords.unshift({
        id: crypto.randomUUID(),
        userId: actor.userId,
        userName: actor.userName,
        threadId: thread.id,
        model: modelUsed,
        inputTokens,
        outputTokens,
        totalTokens,
        toolCallsCount: toolCallsExecuted,
        createdAt: assistantMsg.createdAt,
      });
      if (store.aiUsageRecords.length > 2000) store.aiUsageRecords.length = 2000;

      if (traces.length > 0) {
        if (responseMode === "cloud") {
          const distilledIntent = resolveArabicIntent(cleanUserText);
          distillExternalExecutionToOfflineSkill({
            rawText: cleanUserText,
            intent: distilledIntent.intent,
            domain: distilledIntent.domain,
            toolSequence: traces.filter((t) => t.status === "OK").map((t) => t.toolName),
            requiredPermissions: [],
            riskLevel: distilledIntent.intent === "QUERY" ? 0 : 1,
            sourceProvider: modelUsed,
          });
        }
        recordEpisodicEvent({
          eventType: "BOT_TOOL_INTERACTION",
          entityType: "AiThread",
          entityId: thread.id,
          actorUserId: actor.userId,
          actorName: actor.userName,
          summaryAr: `${cleanUserText.slice(0, 120)} (${traces.map((t) => t.toolName).join("، ")})`,
          assignedCountry: actor.assignedCountry,
        });
        appendAuditLog({
          actorUserId: actor.userId,
          action: "AI_TOOLS_INVOKED",
          entityName: "AiThread",
          entityId: thread.id,
          ipAddress: actor.ipAddress,
          newValues: {
            tools: traces.map((t) => `${t.toolName}:${t.status}`),
            responseMode,
            tokens: totalTokens,
          },
        });
      }

      saveStore();

      res.json({
        thread,
        userMessage: userMsg,
        assistantMessage: assistantMsg,
        proposals,
        usage: computeUsageSummary(actor),
      });
    } catch (err) {
      next(err);
    }
  });

  // -------------------------------------------------------------------------
  // POST /proposals/:id/approve — Execute approved L3/L4 proposal
  // -------------------------------------------------------------------------
  router.post("/proposals/:id/approve", deps.requireAuth, async (req, res, next) => {
    try {
      const schema = z.object({
        reason: z.string().max(400).optional(),
        confirmedCode: z.string().max(60).optional(),
      });
      const body = schema.parse(req.body || {});
      const actor = getActorFromReq(req, deps.getClientIp);
      const lang = resolveRequestLanguage(req);
      const idempotencyKey = req.headers["idempotency-key"]?.toString();

      const updated = await approveAndExecuteProposal({
        proposalId: req.params.id,
        actor,
        language: lang,
        idempotencyKey,
        reason: body.reason,
        confirmedCode: body.confirmedCode,
        notifyManagement: deps.notifyManagement,
      });

      res.json({ proposal: updated });
    } catch (err) {
      next(err);
    }
  });

  // -------------------------------------------------------------------------
  // POST /proposals/:id/reject — Reject L3/L4 proposal
  // -------------------------------------------------------------------------
  router.post("/proposals/:id/reject", deps.requireAuth, (req, res, next) => {
    try {
      const schema = z.object({ reason: z.string().max(300).optional() });
      const body = schema.parse(req.body || {});
      const actor = getActorFromReq(req, deps.getClientIp);
      const lang = resolveRequestLanguage(req);
      const updated = rejectProposal(req.params.id, actor, body.reason, lang);
      res.json({ proposal: updated });
    } catch (err) {
      next(err);
    }
  });

  // -------------------------------------------------------------------------
  // POST /transcribe — Microphone Audio Transcription
  // -------------------------------------------------------------------------
  router.post("/transcribe", deps.requireAuth, async (req, res, next) => {
    try {
      const schema = z.object({
        audioBase64: z.string().min(32).max(8 * 1024 * 1024),
        mimeType: z.string().min(5).max(80),
        language: z.enum(["ar", "en"]).optional(),
      });
      const body = schema.parse(req.body);
      const actor = getActorFromReq(req, deps.getClientIp);
      const store = getStore();
      const lang = resolveRequestLanguage(req, body.language);

      const usageBefore = computeUsageSummary(actor);
      if (usageBefore.monthlyTokensUsed >= usageBefore.monthlyTokenBudget) {
        throw new AppError(
          "Monthly office AI token budget reached",
          429,
          lang === "ar"
            ? "بلغ المكتب سقف الاستهلاك الشهري المحدد للمساعد الذكي."
            : "The office has reached its monthly AI token budget.",
          "AI_MONTHLY_BUDGET_REACHED"
        );
      }

      const runtimeConfig = getOfficeAiRuntimeConfig();
      const adapter = getAiProviderAdapter();
      const result = await adapter.transcribeAudio({
        audioBase64: body.audioBase64,
        mimeType: body.mimeType,
        language: lang,
        apiKey:
          runtimeConfig.operationMode === "hybrid" || runtimeConfig.operationMode === "gemini"
            ? runtimeConfig.apiKey
            : null,
      });

      const cleanText = scrubSensitiveText(result.text, { maskPhones: actor.maskPhones });

      store.aiUsageRecords.unshift({
        id: crypto.randomUUID(),
        userId: actor.userId,
        userName: actor.userName,
        threadId: "voice-transcribe",
        model: result.model,
        inputTokens: result.inputTokens,
        outputTokens: result.outputTokens,
        totalTokens: result.totalTokens,
        toolCallsCount: 0,
        createdAt: new Date().toISOString(),
      });
      if (store.aiUsageRecords.length > 2000) store.aiUsageRecords.length = 2000;
      saveStore();

      recordBotForensicAudit({
        userId: actor.userId,
        userRole: actor.roles.join(", ") || (actor.isOwner ? "OWNER" : "USER"),
        technicalIdentity: "wasit-voice-transcribe",
        channel: "VOICE",
        toolName: "voice_transcribe",
        riskTier: "TIER_1",
        originalRequest: `[Voice Audio ${body.mimeType}]`,
        proposedActionArgs: { language: lang, mimeType: body.mimeType },
        securityDecision: {
          allowed: true,
          reason: "Authenticated voice transcription",
          approvalIdentity: actor.userId,
        },
        observedEffect: {
          result: "SUCCESS",
          afterState: { transcriptPreview: cleanText.slice(0, 120), model: result.model },
        },
      });

      res.json({
        text: cleanText,
        model: result.model,
        totalTokens: result.totalTokens,
        usage: computeUsageSummary(actor),
      });
    } catch (err) {
      next(err);
    }
  });

  // -------------------------------------------------------------------------
  // GET /usage — Usage, quota, active model & user scope summary
  // -------------------------------------------------------------------------
  router.get("/usage", deps.requireAuth, (req, res, next) => {
    try {
      const actor = getActorFromReq(req, deps.getClientIp);
      res.json({ usage: computeUsageSummary(actor) });
    } catch (err) {
      next(err);
    }
  });

  // =========================================================================
  // MANAGER & SUPERVISOR EXCLUSIVE SETTINGS & KNOWLEDGE BASE ENDPOINTS (403 for Staff)
  // =========================================================================

  // GET /settings
  router.get("/settings", deps.requireAuth, (req, res, next) => {
    try {
      const actor = getActorFromReq(req, deps.getClientIp);
      const lang = resolveRequestLanguage(req);
      assertCanManageAssistantSettings(actor, lang);
      const store = getStore();
      res.json({
        settings: toPublicAiSettings(),
        builtinKbCount: WASIT_ASSISTANT_KB.length,
        customKbCount: (store.aiCustomKbEntries || []).length,
      });
    } catch (err) {
      next(err);
    }
  });

  // PUT /settings
  router.put("/settings", deps.requireAuth, (req, res, next) => {
    try {
      const actor = getActorFromReq(req, deps.getClientIp);
      const lang = resolveRequestLanguage(req);
      assertCanManageAssistantSettings(actor, lang);

      const schema = z.object({
        operationMode: z
          .enum(["hybrid", "gemini", "openai", "openrouter", "local_only"])
          .optional(),
        activeModel: z.string().trim().min(2).max(100).optional(),
        apiKey: z.string().trim().max(300).optional(),
        clearApiKey: z.boolean().optional(),
        dailyMessageLimit: z.number().int().min(5).max(500).optional(),
        customKbEnabled: z.boolean().optional(),
      });

      const body = schema.parse(req.body || {});
      const store = getStore();
      const prev = store.aiSettings || {
        operationMode: "hybrid" as AiOperationMode,
        activeModel: ACTIVE_AI_MODEL,
        encryptedApiKey: null,
        dailyMessageLimit: 50,
        customKbEnabled: true,
        updatedAt: null,
        updatedByUserId: null,
        updatedByName: null,
      };

      const nextOperationMode = body.operationMode || prev.operationMode;
      const nextActiveModel = body.activeModel || prev.activeModel || ACTIVE_AI_MODEL;
      const nextDailyLimit = body.dailyMessageLimit ?? prev.dailyMessageLimit ?? 50;
      const nextCustomKbEnabled =
        typeof body.customKbEnabled === "boolean" ? body.customKbEnabled : prev.customKbEnabled;

      let nextEncryptedKey = prev.encryptedApiKey;
      let keyAction: "UNCHANGED" | "UPDATED" | "CLEARED" = "UNCHANGED";
      if (body.clearApiKey) {
        nextEncryptedKey = null;
        keyAction = "CLEARED";
      } else if (body.apiKey && body.apiKey.trim() && !/^[•*]+$/.test(body.apiKey.trim())) {
        nextEncryptedKey = encryptSensitiveField(body.apiKey.trim());
        keyAction = "UPDATED";
      }

      const nowIso = new Date().toISOString();
      store.aiSettings = {
        operationMode: nextOperationMode,
        activeModel: nextActiveModel,
        encryptedApiKey: nextEncryptedKey,
        dailyMessageLimit: nextDailyLimit,
        customKbEnabled: nextCustomKbEnabled,
        updatedAt: nowIso,
        updatedByUserId: actor.userId,
        updatedByName: actor.userName,
      };

      // Record in immutable Audit Log — NEVER logging raw API key!
      appendAuditLog({
        actorUserId: actor.userId,
        action: "AI_SETTINGS_UPDATED",
        entityName: "OfficeAiSettings",
        entityId: store.office.id,
        ipAddress: actor.ipAddress,
        oldValues: {
          operationMode: prev.operationMode,
          activeModel: prev.activeModel,
          dailyMessageLimit: prev.dailyMessageLimit,
          customKbEnabled: prev.customKbEnabled,
          hasApiKey: Boolean(prev.encryptedApiKey),
        },
        newValues: {
          operationMode: nextOperationMode,
          activeModel: nextActiveModel,
          dailyMessageLimit: nextDailyLimit,
          customKbEnabled: nextCustomKbEnabled,
          apiKeyAction: keyAction,
        },
      });

      saveStore();

      res.json({
        settings: toPublicAiSettings(),
        usage: computeUsageSummary(actor),
      });
    } catch (err) {
      next(err);
    }
  });

  // POST /settings/test — Test API key & provider connectivity
  router.post("/settings/test", deps.requireAuth, async (req, res, next) => {
    try {
      const actor = getActorFromReq(req, deps.getClientIp);
      const lang = resolveRequestLanguage(req);
      assertCanManageAssistantSettings(actor, lang);

      const schema = z.object({
        operationMode: z
          .enum(["hybrid", "gemini", "openai", "openrouter", "local_only"])
          .optional(),
        activeModel: z.string().trim().max(100).optional(),
        apiKey: z.string().trim().max(300).optional(),
      });
      const body = schema.parse(req.body || {});
      const saved = getOfficeAiRuntimeConfig();

      const effectiveMode = body.operationMode || saved.operationMode;
      const effectiveModel = body.activeModel || saved.activeModel;
      const effectiveKey =
        body.apiKey && !/^[•*]+$/.test(body.apiKey) ? body.apiKey : saved.apiKey;

      const result = await testAiProviderConnection({
        operationMode: effectiveMode,
        activeModel: effectiveModel,
        apiKey: effectiveKey,
        language: lang,
      });

      res.json({ result });
    } catch (err) {
      next(err);
    }
  });

  // GET /kb — List custom office Knowledge Base entries (Manager/Supervisor only)
  router.get("/kb", deps.requireAuth, (req, res, next) => {
    try {
      const actor = getActorFromReq(req, deps.getClientIp);
      const lang = resolveRequestLanguage(req);
      assertCanManageAssistantSettings(actor, lang);
      const store = getStore();
      res.json({
        entries: store.aiCustomKbEntries || [],
        builtinCount: WASIT_ASSISTANT_KB.length,
      });
    } catch (err) {
      next(err);
    }
  });

  // POST /kb — Add custom office Q&A entry
  router.post("/kb", deps.requireAuth, (req, res, next) => {
    try {
      const actor = getActorFromReq(req, deps.getClientIp);
      const lang = resolveRequestLanguage(req);
      assertCanManageAssistantSettings(actor, lang);

      const kbSchema = z.object({
        category: z.enum([
          "general",
          "candidates",
          "procedures",
          "handover",
          "requests",
          "clients",
          "matching",
          "interviews",
          "finance",
          "reports",
          "governance",
        ]),
        questionAr: z.string().trim().min(4).max(300),
        questionEn: z.string().trim().max(300).optional(),
        answerAr: z.string().trim().min(6).max(2000),
        answerEn: z.string().trim().max(2000).optional(),
        keywordsAr: z.array(z.string().trim().min(1).max(60)).max(15).optional(),
        keywordsEn: z.array(z.string().trim().min(1).max(60)).max(15).optional(),
        requiredPermissions: z.array(z.string().trim().min(1).max(60)).max(10).optional(),
        publicGeneral: z.boolean().optional(),
      });

      const body = kbSchema.parse(req.body || {});
      const combinedText = `${body.questionAr} ${body.questionEn || ""} ${body.answerAr} ${body.answerEn || ""}`;
      if (FORBIDDEN_DEV_KEYWORDS_RE.test(combinedText)) {
        throw new ValidationError(
          lang === "ar"
            ? "لا يُسمح بإدراج محتوى تقني خارج نطاق أعمال مكتب الاستقدام."
            : "Non-agency technical references are not permitted in the office Knowledge Base."
        );
      }

      const store = getStore();
      const nowIso = new Date().toISOString();
      const entry: AiCustomKbEntry = {
        id: `custom-${crypto.randomUUID().slice(0, 8)}`,
        category: body.category as AiKbCategory,
        questionAr: body.questionAr,
        questionEn: body.questionEn?.trim() || body.questionAr,
        answerAr: body.answerAr,
        answerEn: body.answerEn?.trim() || body.answerAr,
        keywordsAr: body.keywordsAr || [],
        keywordsEn: body.keywordsEn || [],
        requiredPermissions: body.publicGeneral ? [] : body.requiredPermissions || [],
        publicGeneral: Boolean(body.publicGeneral),
        createdAt: nowIso,
        updatedAt: nowIso,
        createdByName: actor.userName,
      };

      if (!store.aiCustomKbEntries) store.aiCustomKbEntries = [];
      store.aiCustomKbEntries.unshift(entry);

      appendAuditLog({
        actorUserId: actor.userId,
        action: "AI_KB_ENTRY_CREATED",
        entityName: "AiCustomKbEntry",
        entityId: entry.id,
        ipAddress: actor.ipAddress,
        newValues: {
          category: entry.category,
          questionAr: entry.questionAr,
          requiredPermissions: entry.requiredPermissions,
          publicGeneral: entry.publicGeneral,
        },
      });

      saveStore();
      res.status(201).json({ entry });
    } catch (err) {
      next(err);
    }
  });

  // PUT /kb/:id — Update custom office Q&A entry
  router.put("/kb/:id", deps.requireAuth, (req, res, next) => {
    try {
      const actor = getActorFromReq(req, deps.getClientIp);
      const lang = resolveRequestLanguage(req);
      assertCanManageAssistantSettings(actor, lang);

      const store = getStore();
      const entries = store.aiCustomKbEntries || [];
      const existing = entries.find((e) => e.id === req.params.id);
      if (!existing) {
        throw new NotFoundError(lang === "ar" ? "سؤال قاعدة المعرفة" : "Knowledge Base entry");
      }

      const kbSchema = z.object({
        category: z
          .enum([
            "general",
            "candidates",
            "procedures",
            "handover",
            "requests",
            "clients",
            "matching",
            "interviews",
            "finance",
            "reports",
            "governance",
          ])
          .optional(),
        questionAr: z.string().trim().min(4).max(300).optional(),
        questionEn: z.string().trim().max(300).optional(),
        answerAr: z.string().trim().min(6).max(2000).optional(),
        answerEn: z.string().trim().max(2000).optional(),
        keywordsAr: z.array(z.string().trim().min(1).max(60)).max(15).optional(),
        keywordsEn: z.array(z.string().trim().min(1).max(60)).max(15).optional(),
        requiredPermissions: z.array(z.string().trim().min(1).max(60)).max(10).optional(),
        publicGeneral: z.boolean().optional(),
      });
      const body = kbSchema.parse(req.body || {});
      const combinedText = `${body.questionAr || ""} ${body.questionEn || ""} ${body.answerAr || ""} ${body.answerEn || ""}`;
      if (FORBIDDEN_DEV_KEYWORDS_RE.test(combinedText)) {
        throw new ValidationError(
          lang === "ar"
            ? "لا يُسمح بإدراج محتوى تقني خارج نطاق أعمال مكتب الاستقدام."
            : "Non-agency technical references are not permitted in the office Knowledge Base."
        );
      }

      if (body.category) existing.category = body.category;
      if (body.questionAr) existing.questionAr = body.questionAr;
      if (body.questionEn !== undefined) existing.questionEn = body.questionEn || existing.questionAr;
      if (body.answerAr) existing.answerAr = body.answerAr;
      if (body.answerEn !== undefined) existing.answerEn = body.answerEn || existing.answerAr;
      if (body.keywordsAr) existing.keywordsAr = body.keywordsAr;
      if (body.keywordsEn) existing.keywordsEn = body.keywordsEn;
      if (typeof body.publicGeneral === "boolean") existing.publicGeneral = body.publicGeneral;
      if (body.requiredPermissions) {
        existing.requiredPermissions = existing.publicGeneral ? [] : body.requiredPermissions;
      }
      existing.updatedAt = new Date().toISOString();

      appendAuditLog({
        actorUserId: actor.userId,
        action: "AI_KB_ENTRY_UPDATED",
        entityName: "AiCustomKbEntry",
        entityId: existing.id,
        ipAddress: actor.ipAddress,
        newValues: {
          category: existing.category,
          questionAr: existing.questionAr,
          requiredPermissions: existing.requiredPermissions,
        },
      });

      saveStore();
      res.json({ entry: existing });
    } catch (err) {
      next(err);
    }
  });

  // DELETE /kb/:id — Delete custom office Q&A entry
  router.delete("/kb/:id", deps.requireAuth, (req, res, next) => {
    try {
      const actor = getActorFromReq(req, deps.getClientIp);
      const lang = resolveRequestLanguage(req);
      assertCanManageAssistantSettings(actor, lang);

      const store = getStore();
      const entries = store.aiCustomKbEntries || [];
      const idx = entries.findIndex((e) => e.id === req.params.id);
      if (idx === -1) {
        throw new NotFoundError(lang === "ar" ? "سؤال قاعدة المعرفة" : "Knowledge Base entry");
      }

      const [removed] = entries.splice(idx, 1);
      appendAuditLog({
        actorUserId: actor.userId,
        action: "AI_KB_ENTRY_DELETED",
        entityName: "AiCustomKbEntry",
        entityId: removed.id,
        ipAddress: actor.ipAddress,
        oldValues: { questionAr: removed.questionAr, category: removed.category },
      });

      saveStore();
      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  });

  // -------------------------------------------------------------------------
  // Hybrid Multi-Model Engine Configuration (Owner / Assistant Manager)
  // -------------------------------------------------------------------------
  router.get("/engine-config", deps.requireAuth, (req, res, next) => {
    try {
      const actor = getActorFromReq(req, deps.getClientIp);
      const pub = getPublicBotEngineConfig();
      res.json({
        ...pub,
        canConfigure: actor.isOwner || hasAiPerm(actor, ["assistant:settings:manage", "office:manage"]),
      });
    } catch (err) {
      next(err);
    }
  });

  router.put("/engine-config", deps.requireAuth, (req, res, next) => {
    try {
      const actor = getActorFromReq(req, deps.getClientIp);
      assertCanManageAssistantSettings(actor, "ar");
      const schema = z.object({
        engineMode: z.enum(["OFFLINE_LOCAL", "CUSTOM_MULTI_MODEL"]).optional(),
        routingStrategy: z.enum(["FAILOVER", "SMART_ROLE", "CRITIC_VERIFY"]).optional(),
        primaryProvider: z.enum(["openai", "gemini", "anthropic", "deepseek", "openrouter", "ollama"]).optional(),
        backupProviders: z
          .array(z.enum(["openai", "gemini", "anthropic", "deepseek", "openrouter", "ollama"]))
          .optional(),
        ollamaBaseUrl: z.string().max(300).optional(),
        ollamaModel: z.string().max(120).optional(),
        maxRetries: z.number().int().min(0).max(3).optional(),
        defaultTimeoutMs: z.number().int().min(5000).max(60000).optional(),
        providers: z.record(z.string(), z.any()).optional(),
      });
      const parsed = schema.parse(req.body);
      const updated = updateBotEngineConfig({
        actorUserId: actor.userId,
        ...parsed,
      });
      appendAuditLog({
        actorUserId: actor.userId,
        action: "BOT_ENGINE_CONFIG_UPDATED",
        entityName: "BotEngineConfig",
        entityId: "default",
        ipAddress: actor.ipAddress,
        newValues: {
          engineMode: updated.engineMode,
          routingStrategy: updated.routingStrategy,
          primaryProvider: updated.primaryProvider,
        },
      });
      res.json(updated);
    } catch (err) {
      next(err);
    }
  });

  router.post("/engine-config/test", deps.requireAuth, async (req, res, next) => {
    try {
      const actor = getActorFromReq(req, deps.getClientIp);
      assertCanManageAssistantSettings(actor, "ar");
      const schema = z.object({
        provider: z.enum(["openai", "gemini", "anthropic", "deepseek", "openrouter", "ollama"]),
      });
      const { provider } = schema.parse(req.body);
      const result = await testBotProviderEndpoint(provider);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.get("/bot/pilot-mode", deps.requireAuth, (req, res, next) => {
    try {
      const actor = getActorFromReq(req, deps.getClientIp);
      if (!actor.isOwner) {
        res.status(403).json({ error: "عرض وضع التشغيل التجريبي (Pilot Mode) مقصور على مالك المكتب فقط" });
        return;
      }
      res.json({ pilotMode: getPilotMode() });
    } catch (err) {
      next(err);
    }
  });

  router.post("/bot/pilot-mode", deps.requireAuth, (req, res, next) => {
    try {
      const actor = getActorFromReq(req, deps.getClientIp);
      if (!actor.isOwner) {
        res.status(403).json({ error: "تغيير وضع التشغيل التجريبي (Pilot Mode) مقصور على مالك المكتب فقط" });
        return;
      }
      const schema = z.object({
        mode: z.enum(["OBSERVE_ONLY", "RECOMMEND_ONLY", "APPROVAL_REQUIRED", "GOVERNED_AUTONOMOUS"]),
      });
      const parsed = schema.parse(req.body);
      const updated = setPilotMode(parsed.mode, actor);
      res.json({ ok: true, pilotMode: updated });
    } catch (err) {
      next(err);
    }
  });

  router.get("/bot/control-center", deps.requireAuth, (req, res, next) => {
    try {
      const actor = getActorFromReq(req, deps.getClientIp);
      if (!actor.isOwner && !hasAiPerm(actor, ["office:manage"])) {
        res.status(403).json({ error: "الوصول لمركز التحكم التنفيذي يتطلب صلاحية إدارة المكتب" });
        return;
      }
      const overview = getExecutiveIntelligenceOverview({
        userId: actor.userId,
        isOwner: actor.isOwner,
        roles: actor.roles,
        permissions: actor.permissions,
        user: {
          countryScopedAccess: Boolean(actor.assignedCountry),
          delegateCountry: actor.assignedCountry,
        },
      });
      res.json({
        pilotMode: getPilotMode(),
        supervisor: getSupervisorHealthSnapshot(),
        incidents: overview.incidents,
        awareness: overview.awareness,
        learnedPatterns: listLearnedPatterns(),
        forensicAudit: queryBotForensicAudit({ limit: 50 }),
      });
    } catch (err) {
      next(err);
    }
  });

  // Keep lint happy if hasAiPerm helper is referenced elsewhere
  void hasAiPerm;

  return router;
}
