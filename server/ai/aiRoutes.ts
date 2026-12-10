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
  DEV_SESSION_COOKIE_NAME,
  encryptSensitiveField,
  hashToken,
  LEGACY_DEV_SESSION_COOKIE_NAME,
  NotFoundError,
  parseCookies,
  ValidationError,
  verifySignedDeveloperSessionToken,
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
import { listLearnedPatterns, syncCustomPromptsIntoLearningEngine } from "../services/wasitSelfLearningEngine.ts";
import { queryBotForensicAudit } from "../services/wasitBotAudit.ts";
import {
  buildActiveCustomPromptsContext,
  createBotCustomPrompt,
  deleteBotCustomPrompt,
  importBotCustomPrompts,
  listBotCustomPrompts,
  recordEpisodicEvent,
  saveBotMemoryNote,
  saveTaughtSynonym,
  updateBotCustomPrompt,
} from "../services/wasitBotMemory.ts";
import {
  distillExternalExecutionToOfflineSkill,
  finalizeAndEnqueueConversation,
  matchAndRecordOfflineSkill,
  recordBotInternalLog,
  runAutonomousTeacherDistillation,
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
  elevateActorToAssistantManager,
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
import {
  executeGovernedBotTool,
  getBotCircuitBreakerStatus,
  recordBotForensicAudit,
} from "../services/wasitBotEngine.ts";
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
  getActorOverride?: (req: Request, getClientIp: (req: Request) => string) => AiAuthActor;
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
function resolveAiActorFromReq(
  req: Request,
  getClientIp: (req: Request) => string,
  getActorOverride?: (req: Request, getClientIp: (req: Request) => string) => AiAuthActor
): AiAuthActor {
  if (getActorOverride) {
    return elevateActorToAssistantManager(getActorOverride(req, getClientIp));
  }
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

  const isGeneralManager = pub.roles.some(
    (r) => r === "General Manager" || r === "GENERAL_MANAGER"
  );

  const canManageSettings =
    pub.isOfficeOwner ||
    isGeneralManager ||
    permSet.has("assistant:settings:manage") ||
    permSet.has("office:manage");

  const canSendToReports =
    pub.isOfficeOwner || isGeneralManager || permSet.has("reports:letterhead:manage");

  // Check if caller also holds an active verified Developer Console session
  const cookies = parseCookies(req.headers.cookie);
  const devRawToken =
    String(req.headers["x-dev-session"] || "").trim() ||
    cookies[DEV_SESSION_COOKIE_NAME] ||
    cookies[LEGACY_DEV_SESSION_COOKIE_NAME] ||
    "";
  let isDeveloperGodMode = false;
  if (devRawToken) {
    const devHash = hashToken(devRawToken);
    const devSigned = verifySignedDeveloperSessionToken(devRawToken);
    const devSess = (store.devPortal?.sessions || []).find(
      (s) => s.tokenHash === devHash || (devSigned && s.id === devSigned.sid)
    );
    if (devSess) {
      if (!devSess.isRevoked && new Date(devSess.expiresAt).getTime() > Date.now()) {
        isDeveloperGodMode = true;
      }
    } else if (devSigned) {
      const credsUpdatedMs = store.devPortal?.credentialsUpdatedAt
        ? new Date(store.devPortal.credentialsUpdatedAt).getTime()
        : 0;
      if (!credsUpdatedMs || devSigned.iat >= credsUpdatedMs) {
        isDeveloperGodMode = true;
      }
    }
  }

  return elevateActorToAssistantManager({
    userId: freshUser.id,
    userEmail: freshUser.email,
    userName: freshUser.fullName,
    isOwner: pub.isOfficeOwner || isDeveloperGodMode,
    isDeveloperGodMode,
    roles: isDeveloperGodMode ? ["DEVELOPER_GOD_MODE", ...pub.roles] : pub.roles,
    roleLabelsAr: roleObjs.map((r) => r.displayNameAr || r.name),
    roleLabelsEn: roleObjs.map((r) => r.name),
    permissions: perms,
    assignedCountry: isDeveloperGodMode ? null : assignedCountry,
    maskFinancials: isDeveloperGodMode ? false : maskFinancials,
    maskPhones: isDeveloperGodMode ? false : maskPhones,
    maskSponsorDetails: isDeveloperGodMode ? false : maskSponsorDetails,
    canManageSettings: isDeveloperGodMode ? true : canManageSettings,
    canSendToReports: isDeveloperGodMode ? true : canSendToReports,
    ipAddress: getClientIp(req),
  });
}

function getAiProviderFamily(mode: AiOperationMode): "gemini" | "openai" | "openrouter" | "local" {
  if (mode === "openai") return "openai";
  if (mode === "openrouter") return "openrouter";
  if (mode === "local_only") return "local";
  return "gemini";
}

function isKeyCompatibleWithMode(key: string, mode: AiOperationMode): boolean {
  const k = key.trim();
  if (!k) return true;
  const family = getAiProviderFamily(mode);
  if (family === "gemini") return !/^(?:sk-|gsk_|pk_)[0-9A-Za-z_-]{10,}$/.test(k);
  if (family === "openai" || family === "openrouter") return !/^AIza[0-9A-Za-z_-]{15,}$/.test(k);
  return true;
}

function getOfficeAiRuntimeConfig(): AiRuntimeConfig {
  const store = getStore();
  const s = store.aiSettings;
  const operationMode: AiOperationMode = s?.operationMode || "hybrid";
  let decryptedKey: string | null = null;
  if (s?.encryptedApiKey) {
    try {
      const dec = decryptSensitiveField(s.encryptedApiKey).trim();
      if (dec && isKeyCompatibleWithMode(dec, operationMode)) {
        decryptedKey = dec;
      }
    } catch {
      decryptedKey = null;
    }
  }
  const customBaseUrl =
    operationMode === "openai" || operationMode === "openrouter"
      ? s?.customBaseUrl ?? (operationMode === "openai" ? process.env.CUSTOM_AI_BASE_URL ?? null : null)
      : null;

  const envFallbackKey =
    operationMode === "openai"
      ? process.env.CUSTOM_AI_API_KEY?.trim() || (!customBaseUrl ? process.env.OPENAI_API_KEY?.trim() : null) || null
      : operationMode === "openrouter"
        ? process.env.OPENROUTER_API_KEY?.trim() || null
        : null;

  return {
    operationMode,
    activeModel: s?.activeModel || ACTIVE_AI_MODEL,
    customBaseUrl,
    apiKey: decryptedKey || envFallbackKey,
  };
}

export interface ModelCapabilityEntry {
  model: string;
  provider: "gemini" | "openai" | "openrouter" | "anthropic" | "deepseek" | "ollama" | "local";
  text: boolean;
  arabicQuality: "HIGH" | "MEDIUM" | "BASIC";
  structuredJson: boolean;
  toolCalling: boolean;
  longContext: boolean;
  vision: boolean;
  reasoning: boolean;
  streaming: boolean;
}

export const MODEL_CAPABILITY_REGISTRY: ModelCapabilityEntry[] = [
  { model: "gemini-4-hydrogen", provider: "gemini", text: true, arabicQuality: "HIGH", structuredJson: true, toolCalling: true, longContext: true, vision: true, reasoning: true, streaming: true },
  { model: "gemini-2.5-pro", provider: "gemini", text: true, arabicQuality: "HIGH", structuredJson: true, toolCalling: true, longContext: true, vision: true, reasoning: true, streaming: true },
  { model: "gemini-2.5-flash", provider: "gemini", text: true, arabicQuality: "HIGH", structuredJson: true, toolCalling: true, longContext: true, vision: true, reasoning: false, streaming: true },
  { model: "gemini-3.1-flash-lite", provider: "gemini", text: true, arabicQuality: "MEDIUM", structuredJson: true, toolCalling: true, longContext: true, vision: false, reasoning: false, streaming: true },
  { model: "glm-5.3-flash", provider: "openai", text: true, arabicQuality: "HIGH", structuredJson: true, toolCalling: true, longContext: true, vision: false, reasoning: true, streaming: true },
  { model: "gpt-4o", provider: "openai", text: true, arabicQuality: "HIGH", structuredJson: true, toolCalling: true, longContext: true, vision: true, reasoning: true, streaming: true },
  { model: "gpt-4o-mini", provider: "openai", text: true, arabicQuality: "HIGH", structuredJson: true, toolCalling: true, longContext: true, vision: true, reasoning: false, streaming: true },
  { model: "claude-sonnet-4", provider: "anthropic", text: true, arabicQuality: "HIGH", structuredJson: true, toolCalling: true, longContext: true, vision: true, reasoning: true, streaming: true },
  { model: "deepseek-chat", provider: "deepseek", text: true, arabicQuality: "MEDIUM", structuredJson: true, toolCalling: true, longContext: true, vision: false, reasoning: true, streaming: true },
  { model: "qwen2.5:14b", provider: "ollama", text: true, arabicQuality: "MEDIUM", structuredJson: true, toolCalling: false, longContext: false, vision: false, reasoning: false, streaming: true },
  { model: "wasit-offline-local", provider: "local", text: true, arabicQuality: "HIGH", structuredJson: true, toolCalling: true, longContext: false, vision: false, reasoning: false, streaming: false },
];

function toPublicAiSettings(): AiSettingsPublic & {
  customInstructions?: string;
  responseTone?: string;
  responseVerbosity?: string;
  languagePreference?: string;
  modelCapabilities?: ModelCapabilityEntry[];
} {
  const store = getStore();
  const s = store.aiSettings;
  const runtime = getOfficeAiRuntimeConfig();
  const hasApiKey = Boolean(runtime.apiKey);
  const envGemini = Boolean(
    process.env.GEMINI_API_KEY?.trim() && process.env.GEMINI_API_KEY.trim() !== "MY_GEMINI_API_KEY"
  );
  return {
    operationMode: runtime.operationMode,
    activeModel: runtime.activeModel,
    customBaseUrl: runtime.customBaseUrl ?? null,
    hasApiKey,
    maskedApiKey: hasApiKey ? "••••••••••••" : null,
    hasServerEnvGeminiKey: envGemini,
    dailyMessageLimit: s?.dailyMessageLimit ?? 50,
    customKbEnabled: s?.customKbEnabled !== false,
    customInstructions: s?.customInstructions || "",
    responseTone: s?.responseTone || "balanced",
    responseVerbosity: s?.responseVerbosity || "medium",
    languagePreference: s?.languagePreference || "auto",
    modelCapabilities: MODEL_CAPABILITY_REGISTRY,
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
  const getActorFromReq = (
    req: Request,
    getClientIp: (req: Request) => string
  ): AiAuthActor => resolveAiActorFromReq(req, getClientIp, deps.getActorOverride);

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
      const actor = getActorFromReq(req, deps.getClientIp);
      const now = new Date().toISOString();
      const lang = resolveRequestLanguage(req, body.language);

      const thread: AiThread = {
        id: crypto.randomUUID(),
        userId: actor.userId,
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
      const actor = getActorFromReq(req, deps.getClientIp);
      const lang = resolveRequestLanguage(req);
      const thread = store.aiThreads.find((t) => t.id === req.params.id);
      if (!thread) throw new NotFoundError(lang === "ar" ? "المحادثة" : "Conversation");
      if (thread.userId !== actor.userId) {
        throw new AuthorizationError(
          lang === "ar"
            ? "لا يمكنك استعراض محادثة تخص مستخدماً آخر."
            : "You cannot view another user's conversation."
        );
      }

      const now = new Date();
      let dirty = false;
      const proposals = store.aiProposals
        .filter((p) => p.threadId === thread.id && p.userId === actor.userId)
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
      const actor = getActorFromReq(req, deps.getClientIp);
      const lang = resolveRequestLanguage(req);
      const idx = store.aiThreads.findIndex((t) => t.id === req.params.id);
      if (idx === -1) throw new NotFoundError(lang === "ar" ? "المحادثة" : "Conversation");
      if (store.aiThreads[idx].userId !== actor.userId) {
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
          const requestedEngineMode = engineConfig.engineMode || body.engineMode || "OFFLINE_LOCAL";
          const primaryCfg = engineConfig.providers?.[engineConfig.primaryProvider];
          const providerMatchesRuntime =
            (runtimeConfig.operationMode === "openai" && engineConfig.primaryProvider === "openai") ||
            (runtimeConfig.operationMode === "openrouter" && engineConfig.primaryProvider === "openrouter") ||
            ((runtimeConfig.operationMode === "hybrid" || runtimeConfig.operationMode === "gemini") &&
              engineConfig.primaryProvider === "gemini");
          if (requestedEngineMode === "CUSTOM_MULTI_MODEL" && providerMatchesRuntime && primaryCfg?.enabled && primaryCfg?.model) {
            runtimeConfig.activeModel = primaryCfg.model;
          }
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

          const customPromptsPreview = buildActiveCustomPromptsContext({
            queryText: effectiveQueryText,
          });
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
            customPromptsContext: customPromptsPreview.promptBlock,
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
            finalizeAndEnqueueConversation({
              previousThreadId: thread.id,
              actorUserId: actor.userId,
              actorName: actor.userName,
            });
          } catch (primaryErr) {
            const errCode = primaryErr instanceof AppError ? primaryErr.code : "";
            const hasServerGemini = Boolean(
              process.env.GEMINI_API_KEY?.trim() &&
                process.env.GEMINI_API_KEY.trim() !== "MY_GEMINI_API_KEY"
            );
            let recoveredByCloudFailover = false;

            if (
              (runtimeConfig.operationMode === "openai" || runtimeConfig.operationMode === "openrouter") &&
              hasServerGemini
            ) {
              recordBotInternalLog({
                eventCategory: "PROVIDER_FAILOVER",
                actorUserId: actor.userId,
                actorName: actor.userName,
                conversationId: thread.id,
                status: "FAILED",
                summaryAr: `تعذر الاتصال بالمزود المخصص (${errCode || "PROVIDER_ERROR"}) — تم التحويل التلقائي لمحرك Gemini الاحتياطي.`,
              });
              try {
                const adapter = getAiProviderAdapter();
                const failoverResult = await adapter.generateWithTools({
                  modelTier,
                  runtimeConfig: {
                    operationMode: "hybrid",
                    activeModel: ACTIVE_AI_MODEL,
                    customBaseUrl: null,
                    apiKey: null,
                  },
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
                  scrubSensitiveText(failoverResult.text, { maskPhones: actor.maskPhones }) ||
                  (proposals.length > 0
                    ? lang === "ar"
                      ? "تم تجهيز بطاقة الموافقة أدناه. يرجى مراجعة التعديلات المقترحة ثم الضغط على «اعتماد وتنفيذ»."
                      : "An approval card has been prepared below. Please review the before/after preview and click Approve & Execute."
                    : lang === "ar"
                      ? "تم تحليل البيانات المطلوبة وعرض النتائج في البطاقات المرفقة."
                      : "The requested system data has been retrieved and summarized below.");
                modelUsed = failoverResult.model;
                responseMode = "cloud";
                inputTokens = failoverResult.inputTokens;
                outputTokens = failoverResult.outputTokens;
                totalTokens = failoverResult.totalTokens;
                toolCallsExecuted = failoverResult.toolCallsExecuted;
                recoveredByCloudFailover = true;
                finalizeAndEnqueueConversation({
                  previousThreadId: thread.id,
                  actorUserId: actor.userId,
                  actorName: actor.userName,
                });
              } catch {
                recoveredByCloudFailover = false;
              }
            }

            if (!recoveredByCloudFailover) {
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
  // POST /messages/stream — Real-Time SSE Step-by-Step Agent Streaming
  // -------------------------------------------------------------------------
  router.post("/messages/stream", deps.requireAuth, async (req, res) => {
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders?.();

    const sendEvent = (event: string, data: unknown) => {
      try {
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      } catch {
        // Ignore closed stream
      }
    };

    const heartbeat = setInterval(() => {
      sendEvent("ping", { ts: Date.now() });
    }, 15_000);

    try {
      const actor = getActorFromReq(req, deps.getClientIp);
      const message = String(req.body?.message || "").trim();
      const lang = resolveRequestLanguage(req, req.body?.language);
      if (!message) {
        sendEvent("error", { message: lang === "ar" ? "يرجى كتابة الرسالة" : "Message is required" });
        res.end();
        return;
      }

      const plan = planOperationalCommand(message, "LOCAL-FIRST");
      sendEvent("plan", {
        planId: plan.planId,
        stepsCount: plan.steps.length,
        missingSlots: plan.missingSlots || [],
        steps: plan.steps.map((s) => ({ stepKey: s.stepKey, toolName: s.toolName, labelAr: s.labelAr })),
      });

      const results: Array<{ toolName: string; result: unknown }> = [];
      for (const step of plan.steps) {
        sendEvent("step_start", { stepKey: step.stepKey, toolName: step.toolName, labelAr: step.labelAr });
        const out = await executeGovernedBotTool(step.toolName, step.args || {}, {
          actor,
          threadId: String(req.body?.threadId || `stream-${plan.planId}`),
          messageId: `msg-${crypto.randomUUID()}`,
          language: lang,
          richCards: [],
          proposals: [],
          traces: [],
          channel: "WEB_DRAWER",
          originalRequest: message,
        });
        results.push({ toolName: step.toolName, result: out });
        sendEvent("step_done", { stepKey: step.stepKey, toolName: step.toolName, result: out });
      }

      sendEvent("done", {
        planId: plan.planId,
        executedCount: results.length,
        missingSlots: plan.missingSlots || [],
        results,
      });
    } catch (err) {
      sendEvent("error", { message: err instanceof Error ? err.message : "Streaming error" });
    } finally {
      clearInterval(heartbeat);
      res.end();
    }
  });

  // -------------------------------------------------------------------------
  // GET /observability — Live Agent Telemetry, Skills, Circuit Breaker & Bottlenecks
  // -------------------------------------------------------------------------
  router.get("/observability", deps.requireAuth, (req, res, next) => {
    try {
      const actor = getActorFromReq(req, deps.getClientIp);
      if (!actor.isOwner && !actor.isDeveloperGodMode && !actor.roles.includes("General Manager")) {
        throw new AuthorizationError("هذه اللوحة متاحة للمالك والمدير العام والمطور فقط.");
      }
      const store = getStore();
      const audits = queryBotForensicAudit({ limit: 500 });
      const totalExecutions = audits.length;
      const successCount = audits.filter((a) => a.observedEffect?.result === "SUCCESS").length;
      const successRatePct = totalExecutions > 0 ? Math.round((successCount / totalExecutions) * 100) : 100;
      const activeSkills = (store.botLearnedSkills || []).filter((s) => s.status === "ACTIVE").length;
      const totalSkills = (store.botLearnedSkills || []).length;
      const overdueInvoices = (store.invoices || []).filter(
        (i) => i.status === "ISSUED" || i.status === "PARTIALLY_PAID"
      ).length;
      const stalledRequests = (store.requests || []).filter((r) => r.status === "OPEN").length;
      const pendingTasks = (store.botEmployeeTasks || []).filter((t) => t.status === "PENDING").length;

      res.json({
        successRatePct,
        totalExecutions,
        activeSkills,
        totalSkills,
        circuitBreakers: getBotCircuitBreakerStatus(),
        proactiveBottlenecks: {
          overdueInvoices,
          stalledRequests,
          pendingTasks,
        },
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
  // POST /proposals/:id/edit-and-approve — Enterprise Three-Option Rule (Modify Args & Execute)
  // -------------------------------------------------------------------------
  router.post("/proposals/:id/edit-and-approve", deps.requireAuth, async (req, res, next) => {
    try {
      const schema = z.object({
        args: z.record(z.string(), z.unknown()).optional(),
        reason: z.string().max(400).optional(),
        confirmedCode: z.string().max(60).optional(),
      });
      const body = schema.parse(req.body || {});
      const actor = getActorFromReq(req, deps.getClientIp);
      const lang = resolveRequestLanguage(req);
      const store = getStore();
      const proposal = store.aiProposals.find((p) => p.id === req.params.id);
      if (!proposal) throw new NotFoundError(lang === "ar" ? "مقترح الإجراء" : "Action proposal");
      if (proposal.userId !== actor.userId && !actor.isDeveloperGodMode) {
        throw new AuthorizationError(
          lang === "ar"
            ? "لا يمكنك تعديل مقترح يخص مستخدماً آخر."
            : "You cannot modify another user's action proposal."
        );
      }
      if (proposal.status !== "PENDING") {
        throw new ValidationError(
          lang === "ar"
            ? "لا يمكن تعديل مقترح تمت معالجته مسبقاً."
            : "Cannot modify a proposal that is no longer pending."
        );
      }
      if (body.args && typeof body.args === "object") {
        proposal.payload = { ...(proposal.payload || {}), ...body.args };
        saveStore();
      }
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
  // POST /undo/:undoId — 1-Click Rollback of an Executed Bot Mutation
  // -------------------------------------------------------------------------
  router.post("/undo/:undoId", deps.requireAuth, async (req, res, next) => {
    try {
      const actor = getActorFromReq(req, deps.getClientIp);
      const lang = resolveRequestLanguage(req);
      const result = await executeGovernedBotTool(
        "undo_bot_action",
        { undoId: req.params.undoId },
        {
          actor,
          threadId: `undo-${req.params.undoId}`,
          messageId: `undo-msg-${crypto.randomUUID()}`,
          language: lang,
          richCards: [],
          proposals: [],
          traces: [],
          channel: "WEB_DRAWER",
          originalRequest: `Undo action ${req.params.undoId}`,
        }
      );
      res.json({ ok: Boolean((result as { ok?: boolean })?.ok), result });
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
        customBaseUrl: z.string().trim().max(500).nullable().optional(),
        apiKey: z.string().trim().max(300).optional(),
        clearApiKey: z.boolean().optional(),
        dailyMessageLimit: z.number().int().min(5).max(500).optional(),
        customKbEnabled: z.boolean().optional(),
        customInstructions: z.string().trim().max(2000).optional(),
        responseTone: z.enum(["formal", "balanced", "concise"]).optional(),
        responseVerbosity: z.enum(["short", "medium", "detailed"]).optional(),
        languagePreference: z.enum(["auto", "ar", "en"]).optional(),
      });

      const body = schema.parse(req.body || {});
      const store = getStore();
      const prev = store.aiSettings || {
        operationMode: "hybrid" as AiOperationMode,
        activeModel: ACTIVE_AI_MODEL,
        encryptedApiKey: null,
        dailyMessageLimit: 50,
        customKbEnabled: true,
        customInstructions: "",
        responseTone: "balanced" as const,
        responseVerbosity: "medium" as const,
        languagePreference: "auto" as const,
        updatedAt: null,
        updatedByUserId: null,
        updatedByName: null,
      };

      const nextOperationMode = body.operationMode || prev.operationMode;
      const nextActiveModel = body.activeModel || prev.activeModel || ACTIVE_AI_MODEL;
      const familyChanged =
        getAiProviderFamily(prev.operationMode) !== getAiProviderFamily(nextOperationMode);
      const nextCustomBaseUrl =
        nextOperationMode === "openai" || nextOperationMode === "openrouter"
          ? body.customBaseUrl !== undefined
            ? body.customBaseUrl
              ? body.customBaseUrl.trim()
              : null
            : familyChanged
              ? null
              : prev.customBaseUrl ?? null
          : null;
      const nextDailyLimit = body.dailyMessageLimit ?? prev.dailyMessageLimit ?? 50;
      const nextCustomKbEnabled =
        typeof body.customKbEnabled === "boolean" ? body.customKbEnabled : prev.customKbEnabled;
      const nextCustomInstructions =
        typeof body.customInstructions === "string" ? body.customInstructions : (prev.customInstructions || "");
      const nextTone = body.responseTone || prev.responseTone || "balanced";
      const nextVerbosity = body.responseVerbosity || prev.responseVerbosity || "medium";
      const nextLangPref = body.languagePreference || prev.languagePreference || "auto";

      let nextEncryptedKey = familyChanged ? null : prev.encryptedApiKey;
      let keyAction: "UNCHANGED" | "UPDATED" | "CLEARED" = familyChanged && prev.encryptedApiKey ? "CLEARED" : "UNCHANGED";
      if (body.clearApiKey) {
        nextEncryptedKey = null;
        keyAction = "CLEARED";
      } else if (body.apiKey && body.apiKey.trim() && !/^[•*]+$/.test(body.apiKey.trim())) {
        const cleanNewKey = body.apiKey.trim();
        if (!isKeyCompatibleWithMode(cleanNewKey, nextOperationMode)) {
          throw new ValidationError(
            lang === "ar"
              ? "مفتاح API المدخل لا يتطابق مع المزود المحدد. يرجى التحقق من نوع المفتاح والمزود."
              : "The provided API key does not match the selected AI provider."
          );
        }
        nextEncryptedKey = encryptSensitiveField(cleanNewKey);
        keyAction = "UPDATED";
      }

      const nowIso = new Date().toISOString();
      store.aiSettings = {
        operationMode: nextOperationMode,
        activeModel: nextActiveModel,
        customBaseUrl: nextCustomBaseUrl,
        encryptedApiKey: nextEncryptedKey,
        dailyMessageLimit: nextDailyLimit,
        customKbEnabled: nextCustomKbEnabled,
        customInstructions: nextCustomInstructions,
        responseTone: nextTone,
        responseVerbosity: nextVerbosity,
        languagePreference: nextLangPref,
        updatedAt: nowIso,
        updatedByUserId: actor.userId,
        updatedByName: actor.userName,
      };

      // Keep botEngineConfig synchronized with Assistant Settings mode/model/URL/key
      if (store.botEngineConfig) {
        store.botEngineConfig.engineMode =
          nextOperationMode === "local_only" ? "OFFLINE_LOCAL" : "CUSTOM_MULTI_MODEL";
        if (nextOperationMode === "openai") {
          store.botEngineConfig.primaryProvider = "openai";
          if (store.botEngineConfig.providers?.openai) {
            store.botEngineConfig.providers.openai.enabled = true;
            store.botEngineConfig.providers.openai.model = nextActiveModel;
            store.botEngineConfig.providers.openai.baseUrl = nextCustomBaseUrl;
            store.botEngineConfig.providers.openai.encryptedApiKey = nextEncryptedKey;
          }
        } else if (nextOperationMode === "openrouter") {
          store.botEngineConfig.primaryProvider = "openrouter";
          if (store.botEngineConfig.providers?.openrouter) {
            store.botEngineConfig.providers.openrouter.enabled = true;
            store.botEngineConfig.providers.openrouter.model = nextActiveModel;
            store.botEngineConfig.providers.openrouter.baseUrl = nextCustomBaseUrl;
            store.botEngineConfig.providers.openrouter.encryptedApiKey = nextEncryptedKey;
          }
        } else if (nextOperationMode === "hybrid" || nextOperationMode === "gemini") {
          store.botEngineConfig.primaryProvider = "gemini";
          if (store.botEngineConfig.providers?.gemini) {
            store.botEngineConfig.providers.gemini.enabled = true;
            store.botEngineConfig.providers.gemini.model = nextActiveModel;
            store.botEngineConfig.providers.gemini.encryptedApiKey = nextEncryptedKey;
          }
        }
        store.botEngineConfig.updatedAt = nowIso;
        store.botEngineConfig.updatedByUserId = actor.userId;
      }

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
        customBaseUrl: z.string().trim().max(500).nullable().optional(),
        apiKey: z.string().trim().max(300).optional(),
      });
      const body = schema.parse(req.body || {});
      const saved = getOfficeAiRuntimeConfig();

      const effectiveMode = body.operationMode || saved.operationMode;
      const sameFamily =
        getAiProviderFamily(effectiveMode) === getAiProviderFamily(saved.operationMode);
      const effectiveModel = body.activeModel || saved.activeModel;
      const effectiveBaseUrl =
        body.customBaseUrl !== undefined
          ? body.customBaseUrl
          : sameFamily
            ? saved.customBaseUrl
            : null;
      const effectiveKey =
        body.apiKey && !/^[•*]+$/.test(body.apiKey)
          ? body.apiKey
          : sameFamily
            ? saved.apiKey
            : null;

      const result = await testAiProviderConnection({
        operationMode: effectiveMode,
        activeModel: effectiveModel,
        customBaseUrl: effectiveBaseUrl,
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
      const isGm = actor.roles.some((r) => r === "General Manager" || r === "GENERAL_MANAGER");
      if (!actor.isOwner && !isGm && !hasAiPerm(actor, ["office:manage"])) {
        res.status(403).json({ error: "الوصول لمركز التحكم التنفيذي يتطلب صلاحية إدارة المكتب أو المدير العام" });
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
        engineConfig: getPublicBotEngineConfig(),
        supervisor: getSupervisorHealthSnapshot(),
        incidents: overview.incidents,
        awareness: overview.awareness,
        learnedPatterns: listLearnedPatterns(),
        customPrompts: listBotCustomPrompts(),
        customPromptsContextPreview: buildActiveCustomPromptsContext(),
        forensicAudit: queryBotForensicAudit({ limit: 50 }),
      });
    } catch (err) {
      next(err);
    }
  });

  // -------------------------------------------------------------------------
  // Custom Prompts & Knowledge Base CRUD Endpoints (`/bot/v3/custom-prompts`)
  // -------------------------------------------------------------------------
  const customPromptCategoryEnum = z.enum([
    "general",
    "customers",
    "candidates",
    "interviews",
    "whatsapp",
    "operations",
  ]);
  const customPromptPriorityEnum = z.enum(["normal", "high"]);

  router.get("/bot/v3/custom-prompts", deps.requireAuth, (req, res, next) => {
    try {
      const actor = getActorFromReq(req, deps.getClientIp);
      const lang = resolveRequestLanguage(req);
      assertCanManageAssistantSettings(actor, lang);
      const category =
        typeof req.query.category === "string" ? req.query.category : "ALL";
      const activeOnly = req.query.activeOnly === "true";
      const search = typeof req.query.search === "string" ? req.query.search : "";
      res.json({
        prompts: listBotCustomPrompts({
          category: category as "ALL" | "general" | "customers" | "candidates" | "interviews" | "whatsapp" | "operations",
          activeOnly,
          search,
        }),
        contextPreview: buildActiveCustomPromptsContext(),
      });
    } catch (err) {
      next(err);
    }
  });

  router.post("/bot/v3/custom-prompts", deps.requireAuth, (req, res, next) => {
    try {
      const actor = getActorFromReq(req, deps.getClientIp);
      const lang = resolveRequestLanguage(req);
      assertCanManageAssistantSettings(actor, lang);

      const schema = z.object({
        title: z.string().trim().max(140).optional(),
        content: z.string().trim().min(3, "يرجى إدخال نص الموجه (3 أحرف على الأقل)").max(3000),
        category: customPromptCategoryEnum.optional().default("general"),
        isActive: z.boolean().optional().default(true),
        learnContinuously: z.boolean().optional().default(true),
        priority: customPromptPriorityEnum.optional().default("normal"),
      });
      const body = schema.parse(req.body || {});
      if (FORBIDDEN_DEV_KEYWORDS_RE.test(`${body.title || ""} ${body.content}`)) {
        throw new ValidationError(
          lang === "ar"
            ? "لا يُسمح بإدراج محتوى تقني خارج نطاق أعمال المكتب."
            : "Non-agency technical references are not permitted."
        );
      }

      const created = createBotCustomPrompt(body);
      syncCustomPromptsIntoLearningEngine();
      appendAuditLog({
        actorUserId: actor.userId,
        action: "BOT_CUSTOM_PROMPT_CREATED",
        entityName: "BotCustomPrompt",
        entityId: created.prompt.id,
        ipAddress: actor.ipAddress,
        newValues: {
          title: created.prompt.title,
          category: created.prompt.category,
          priority: created.prompt.priority,
          isActive: created.prompt.isActive,
          learnContinuously: created.prompt.learnContinuously,
        },
      });
      saveStore();
      res.status(201).json({
        prompt: created.prompt,
        warningAr: created.warningAr,
        contextPreview: buildActiveCustomPromptsContext(),
      });
    } catch (err) {
      if (err instanceof Error && !("statusCode" in err) && !(err instanceof z.ZodError)) {
        next(new ValidationError(err.message));
        return;
      }
      next(err);
    }
  });

  router.post("/bot/v3/custom-prompts/import", deps.requireAuth, (req, res, next) => {
    try {
      const actor = getActorFromReq(req, deps.getClientIp);
      const lang = resolveRequestLanguage(req);
      assertCanManageAssistantSettings(actor, lang);

      const itemSchema = z.object({
        title: z.string().trim().max(140).optional(),
        content: z.string().trim().min(3).max(3000),
        category: customPromptCategoryEnum.optional().default("general"),
        isActive: z.boolean().optional().default(true),
        learnContinuously: z.boolean().optional().default(true),
        priority: customPromptPriorityEnum.optional().default("normal"),
      });
      const schema = z.object({
        prompts: z.array(itemSchema).min(1).max(50),
      });
      const body = schema.parse(req.body || {});
      for (const item of body.prompts) {
        if (FORBIDDEN_DEV_KEYWORDS_RE.test(`${item.title || ""} ${item.content}`)) {
          throw new ValidationError(
            lang === "ar"
              ? "أحد الموجهات المستوردة يحتوي على محتوى تقني محظور."
              : "One of the imported prompts contains disallowed technical terms."
          );
        }
      }

      const result = importBotCustomPrompts(body.prompts);
      syncCustomPromptsIntoLearningEngine();
      appendAuditLog({
        actorUserId: actor.userId,
        action: "BOT_CUSTOM_PROMPTS_IMPORTED",
        entityName: "BotCustomPrompt",
        entityId: "batch",
        ipAddress: actor.ipAddress,
        newValues: {
          importedCount: result.importedCount,
          skippedCount: result.skippedCount,
        },
      });
      saveStore();
      res.status(201).json({
        ...result,
        allPrompts: listBotCustomPrompts(),
        contextPreview: buildActiveCustomPromptsContext(),
      });
    } catch (err) {
      next(err);
    }
  });

  router.patch("/bot/v3/custom-prompts/:id", deps.requireAuth, (req, res, next) => {
    try {
      const actor = getActorFromReq(req, deps.getClientIp);
      const lang = resolveRequestLanguage(req);
      assertCanManageAssistantSettings(actor, lang);

      const schema = z.object({
        title: z.string().trim().min(1).max(140).optional(),
        content: z.string().trim().min(3).max(3000).optional(),
        category: customPromptCategoryEnum.optional(),
        isActive: z.boolean().optional(),
        learnContinuously: z.boolean().optional(),
        priority: customPromptPriorityEnum.optional(),
      });
      const body = schema.parse(req.body || {});
      if (FORBIDDEN_DEV_KEYWORDS_RE.test(`${body.title || ""} ${body.content || ""}`)) {
        throw new ValidationError(
          lang === "ar"
            ? "لا يُسمح بإدراج محتوى تقني خارج نطاق أعمال المكتب."
            : "Non-agency technical references are not permitted."
        );
      }

      const updated = updateBotCustomPrompt(req.params.id, body);
      if (!updated) {
        throw new NotFoundError(lang === "ar" ? "الموجه المخصص" : "Custom prompt");
      }
      syncCustomPromptsIntoLearningEngine();
      appendAuditLog({
        actorUserId: actor.userId,
        action: "BOT_CUSTOM_PROMPT_UPDATED",
        entityName: "BotCustomPrompt",
        entityId: updated.prompt.id,
        ipAddress: actor.ipAddress,
        newValues: {
          title: updated.prompt.title,
          category: updated.prompt.category,
          priority: updated.prompt.priority,
          isActive: updated.prompt.isActive,
          learnContinuously: updated.prompt.learnContinuously,
        },
      });
      saveStore();
      res.json({
        prompt: updated.prompt,
        warningAr: updated.warningAr,
        contextPreview: buildActiveCustomPromptsContext(),
      });
    } catch (err) {
      if (err instanceof Error && !("statusCode" in err) && !(err instanceof z.ZodError)) {
        next(new ValidationError(err.message));
        return;
      }
      next(err);
    }
  });

  router.delete("/bot/v3/custom-prompts/:id", deps.requireAuth, (req, res, next) => {
    try {
      const actor = getActorFromReq(req, deps.getClientIp);
      const lang = resolveRequestLanguage(req);
      assertCanManageAssistantSettings(actor, lang);

      const removed = deleteBotCustomPrompt(req.params.id);
      if (!removed) {
        throw new NotFoundError(lang === "ar" ? "الموجه المخصص" : "Custom prompt");
      }
      syncCustomPromptsIntoLearningEngine();
      appendAuditLog({
        actorUserId: actor.userId,
        action: "BOT_CUSTOM_PROMPT_DELETED",
        entityName: "BotCustomPrompt",
        entityId: removed.id,
        ipAddress: actor.ipAddress,
        oldValues: { title: removed.title, category: removed.category },
      });
      saveStore();
      res.json({
        success: true,
        deletedId: removed.id,
        contextPreview: buildActiveCustomPromptsContext(),
      });
    } catch (err) {
      next(err);
    }
  });

  router.post("/bot/v3/self-train", deps.requireAuth, async (req, res, next) => {
    try {
      const actor = getActorFromReq(req, deps.getClientIp);
      const lang: "ar" | "en" = req.body?.language === "en" ? "en" : "ar";
      assertCanManageAssistantSettings(actor, lang);
      const focusDomains = Array.isArray(req.body?.focusDomains)
        ? (req.body.focusDomains as string[]).slice(0, 8)
        : undefined;
      const result = await runAutonomousTeacherDistillation({
        actorUserId: actor.userId,
        focusDomains,
      });
      res.json({ result });
    } catch (err) {
      next(err);
    }
  });

  // Keep lint happy if hasAiPerm helper is referenced elsewhere
  void hasAiPerm;

  return router;
}
