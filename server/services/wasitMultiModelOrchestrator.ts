import { GoogleGenAI } from "@google/genai";
import type {
  BotEngineConfig,
  BotEngineMode,
  BotEngineUsageStats,
  BotProviderEndpointConfig,
  BotProviderId,
  BotRoutingStrategy,
} from "../../src/shared/types.ts";
import { decryptSensitiveField, encryptSensitiveField, ValidationError } from "../security.ts";
import { validateSafeOutboundHttpUrl } from "../core/security/serverHardening.ts";
import { getStore, saveStore } from "../store.ts";

const PROVIDER_DEFAULT_MODELS: Record<BotProviderId, string> = {
  gemini: "gemini-2.5-flash",
  openai: process.env.CUSTOM_AI_MODEL || "gpt-4o-mini",
  anthropic: "claude-3-5-haiku-latest",
  deepseek: "deepseek-chat",
  openrouter: "openai/gpt-4o-mini",
  ollama: "qwen2.5:7b",
};

const PROVIDER_URLS: Partial<Record<BotProviderId, string>> = {
  openai: "https://api.openai.com/v1/chat/completions",
  deepseek: "https://api.deepseek.com/v1/chat/completions",
  openrouter: "https://openrouter.ai/api/v1/chat/completions",
  anthropic: "https://api.anthropic.com/v1/messages",
};

export function createDefaultBotEngineConfig(): BotEngineConfig {
  const defaultCustomBaseUrl = process.env.CUSTOM_AI_BASE_URL?.trim() || null;
  const hasCustomOpenAi = Boolean(
    process.env.CUSTOM_AI_API_KEY?.trim() || process.env.OPENAI_API_KEY?.trim()
  );
  const mk = (provider: BotProviderId, enabled: boolean): BotProviderEndpointConfig => ({
    provider,
    enabled,
    model: PROVIDER_DEFAULT_MODELS[provider],
    baseUrl:
      provider === "ollama"
        ? "http://127.0.0.1:11434"
        : provider === "openai"
        ? defaultCustomBaseUrl
        : null,
    encryptedApiKey: null,
    timeoutMs: 25_000,
  });

  return {
    engineMode: "OFFLINE_LOCAL",
    routingStrategy: "FAILOVER",
    primaryProvider: hasCustomOpenAi ? "openai" : "gemini",
    backupProviders: hasCustomOpenAi ? ["gemini", "ollama"] : ["openai", "ollama"],
    ollamaBaseUrl: "http://127.0.0.1:11434",
    ollamaModel: "qwen2.5:7b",
    maxRetries: 1,
    defaultTimeoutMs: 25_000,
    providers: {
      gemini: mk("gemini", true),
      openai: mk("openai", true),
      anthropic: mk("anthropic", false),
      deepseek: mk("deepseek", false),
      openrouter: mk("openrouter", false),
      ollama: mk("ollama", false),
    },
    updatedAt: null,
    updatedByUserId: null,
  };
}

export function createDefaultBotEngineStats(): BotEngineUsageStats {
  return {
    totalRequests: 0,
    successCount: 0,
    failureCount: 0,
    failoverCount: 0,
    localFallbackCount: 0,
    avgLatencyMs: 0,
    lastProviderUsed: null,
    lastError: null,
    updatedAt: null,
  };
}

export function getBotEngineConfigInternal(): BotEngineConfig {
  const store = getStore();
  if (!store.botEngineConfig) {
    store.botEngineConfig = createDefaultBotEngineConfig();
  }
  return store.botEngineConfig;
}

export function getPublicBotEngineConfig() {
  const cfg = getBotEngineConfigInternal();
  const safeProviders: Record<string, Omit<BotProviderEndpointConfig, "encryptedApiKey"> & { hasKey: boolean }> = {};
  for (const [k, v] of Object.entries(cfg.providers || {})) {
    const envHasGemini = k === "gemini" && Boolean(process.env.GEMINI_API_KEY?.trim());
    safeProviders[k] = {
      provider: v.provider,
      enabled: v.enabled,
      model: v.model,
      baseUrl: v.baseUrl || null,
      timeoutMs: v.timeoutMs,
      hasKey: Boolean(v.encryptedApiKey) || envHasGemini || k === "ollama",
    };
  }
  return {
    engineMode: cfg.engineMode,
    routingStrategy: cfg.routingStrategy,
    primaryProvider: cfg.primaryProvider,
    backupProviders: cfg.backupProviders,
    ollamaBaseUrl: cfg.ollamaBaseUrl,
    ollamaModel: cfg.ollamaModel,
    maxRetries: cfg.maxRetries,
    defaultTimeoutMs: cfg.defaultTimeoutMs,
    providers: safeProviders,
    updatedAt: cfg.updatedAt,
    updatedByUserId: cfg.updatedByUserId,
    stats: getStore().botEngineStats || createDefaultBotEngineStats(),
  };
}

export function updateBotEngineConfig(params: {
  actorUserId: string;
  engineMode?: BotEngineMode;
  routingStrategy?: BotRoutingStrategy;
  primaryProvider?: BotProviderId;
  backupProviders?: BotProviderId[];
  ollamaBaseUrl?: string;
  ollamaModel?: string;
  maxRetries?: number;
  defaultTimeoutMs?: number;
  providers?: Partial<
    Record<
      BotProviderId,
      {
        enabled?: boolean;
        model?: string;
        baseUrl?: string | null;
        apiKey?: string | null;
        clearApiKey?: boolean;
        timeoutMs?: number;
      }
    >
  >;
}) {
  const store = getStore();
  const cfg = getBotEngineConfigInternal();

  if (params.engineMode) cfg.engineMode = params.engineMode;
  if (params.routingStrategy) cfg.routingStrategy = params.routingStrategy;
  if (params.primaryProvider) cfg.primaryProvider = params.primaryProvider;
  if (Array.isArray(params.backupProviders)) cfg.backupProviders = params.backupProviders;
  if (typeof params.ollamaBaseUrl === "string" && params.ollamaBaseUrl.trim()) {
    try {
      const parsedOllama = validateSafeOutboundHttpUrl(params.ollamaBaseUrl, {
        allowHttpLocalhost: true,
        label: "Ollama Base URL",
      });
      cfg.ollamaBaseUrl = parsedOllama.toString().replace(/\/+$/, "");
    } catch {
      throw new ValidationError("عنوان خادم Ollama غير صالح أو محظور أمنياً");
    }
  }
  if (typeof params.ollamaModel === "string" && params.ollamaModel.trim()) {
    cfg.ollamaModel = params.ollamaModel.trim();
  }
  if (typeof params.maxRetries === "number") {
    cfg.maxRetries = Math.max(0, Math.min(3, Math.round(params.maxRetries)));
  }
  if (typeof params.defaultTimeoutMs === "number") {
    cfg.defaultTimeoutMs = Math.max(5_000, Math.min(60_000, Math.round(params.defaultTimeoutMs)));
  }

  if (params.providers) {
    for (const [k, patch] of Object.entries(params.providers)) {
      const pid = k as BotProviderId;
      if (!cfg.providers[pid] || !patch) continue;
      const target = cfg.providers[pid];
      if (typeof patch.enabled === "boolean") target.enabled = patch.enabled;
      if (typeof patch.model === "string" && patch.model.trim()) target.model = patch.model.trim();
      if (patch.baseUrl !== undefined) {
        if (patch.baseUrl && patch.baseUrl.trim()) {
          try {
            const parsedProviderUrl = validateSafeOutboundHttpUrl(patch.baseUrl, {
              allowHttpLocalhost: pid === "ollama" || process.env.NODE_ENV !== "production",
              label: `${pid} Base URL`,
            });
            target.baseUrl = parsedProviderUrl.toString().replace(/\/+$/, "");
          } catch {
            throw new ValidationError(`رابط الخادم للمزود (${pid}) غير صالح أو محظور أمنياً`);
          }
        } else {
          target.baseUrl = null;
        }
      }
      if (typeof patch.timeoutMs === "number") {
        target.timeoutMs = Math.max(5_000, Math.min(60_000, Math.round(patch.timeoutMs)));
      }
      if (patch.clearApiKey) {
        target.encryptedApiKey = null;
      } else if (typeof patch.apiKey === "string" && patch.apiKey.trim()) {
        target.encryptedApiKey = encryptSensitiveField(patch.apiKey.trim());
      }
    }
  }

  cfg.updatedAt = new Date().toISOString();
  cfg.updatedByUserId = params.actorUserId;
  store.botEngineConfig = cfg;
  saveStore();
  return getPublicBotEngineConfig();
}

export function recordEngineUsageStat(params: {
  ok: boolean;
  latencyMs: number;
  providerUsed: string;
  usedFailover?: boolean;
  usedLocalFallback?: boolean;
  error?: string | null;
}) {
  const store = getStore();
  if (!store.botEngineStats) store.botEngineStats = createDefaultBotEngineStats();
  const s = store.botEngineStats;
  s.totalRequests += 1;
  if (params.ok) s.successCount += 1;
  else s.failureCount += 1;
  if (params.usedFailover) s.failoverCount += 1;
  if (params.usedLocalFallback) s.localFallbackCount += 1;
  s.avgLatencyMs =
    s.totalRequests === 1
      ? Math.round(params.latencyMs)
      : Math.round((s.avgLatencyMs * (s.totalRequests - 1) + params.latencyMs) / s.totalRequests);
  s.lastProviderUsed = params.providerUsed;
  s.lastError = params.error || null;
  s.updatedAt = new Date().toISOString();
  saveStore();
}

function isKeyCompatibleWithProvider(key: string, provider: BotProviderId): boolean {
  const k = key.trim();
  if (!k || k === "MY_GEMINI_API_KEY") return false;
  if (provider === "gemini") return !/^(?:sk-|gsk_|pk_)[0-9A-Za-z_-]{10,}$/.test(k);
  if (provider === "openai" || provider === "openrouter" || provider === "anthropic" || provider === "deepseek") {
    return !/^AIza[0-9A-Za-z_-]{15,}$/.test(k);
  }
  return true;
}

function resolveProviderApiKey(provider: BotProviderId): string | null {
  const cfg = getBotEngineConfigInternal();
  const ep = cfg.providers[provider];
  if (ep?.encryptedApiKey) {
    try {
      const dec = decryptSensitiveField(ep.encryptedApiKey).trim();
      if (dec && isKeyCompatibleWithProvider(dec, provider)) return dec;
    } catch {
      // Ignore decrypt errors
    }
  }
  if (provider === "gemini") {
    const k = process.env.GEMINI_API_KEY?.trim() || "";
    return k && k !== "MY_GEMINI_API_KEY" ? k : null;
  }
  if (provider === "openai") {
    const k =
      process.env.CUSTOM_AI_API_KEY?.trim() ||
      (!ep?.baseUrl ? process.env.OPENAI_API_KEY?.trim() : "") ||
      "";
    return k && isKeyCompatibleWithProvider(k, "openai") ? k : null;
  }
  if (provider === "anthropic") return process.env.ANTHROPIC_API_KEY?.trim() || null;
  if (provider === "deepseek") return process.env.DEEPSEEK_API_KEY?.trim() || null;
  if (provider === "openrouter") return process.env.OPENROUTER_API_KEY?.trim() || null;
  return null;
}

export async function callConfiguredProviderText(params: {
  provider: BotProviderId;
  model?: string;
  systemInstruction: string;
  prompt: string;
  timeoutMs?: number;
}): Promise<{ text: string; provider: BotProviderId; model: string; latencyMs: number }> {
  const started = Date.now();
  const cfg = getBotEngineConfigInternal();
  const ep = cfg.providers[params.provider];
  const model = params.model || ep?.model || PROVIDER_DEFAULT_MODELS[params.provider];
  const timeoutMs = params.timeoutMs || ep?.timeoutMs || cfg.defaultTimeoutMs || 25_000;

  if (params.provider === "ollama") {
    const rawBase = (ep?.baseUrl || cfg.ollamaBaseUrl || "http://127.0.0.1:11434").replace(/\/+$/, "");
    const safeOllamaUrl = validateSafeOutboundHttpUrl(rawBase, {
      allowHttpLocalhost: true,
      label: "Ollama Base URL",
    })
      .toString()
      .replace(/\/+$/, "");
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(`${safeOllamaUrl}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: ctrl.signal,
        body: JSON.stringify({
          model,
          stream: false,
          messages: [
            { role: "system", content: params.systemInstruction },
            { role: "user", content: params.prompt },
          ],
        }),
      });
      if (!res.ok) throw new Error(`Ollama HTTP ${res.status}`);
      const json = (await res.json()) as { message?: { content?: string } };
      return {
        text: json.message?.content?.trim() || "",
        provider: "ollama",
        model,
        latencyMs: Date.now() - started,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  const key = resolveProviderApiKey(params.provider);
  if (!key) {
    const err = new Error(`Missing API key for provider ${params.provider}`);
    (err as Error & { permanentAuth?: boolean }).permanentAuth = true;
    throw err;
  }

  if (params.provider === "gemini") {
    const client = new GoogleGenAI({ apiKey: key });
    const result = await Promise.race([
      client.models.generateContent({
        model,
        contents: `${params.systemInstruction}\n\n${params.prompt}`,
      }),
      new Promise<never>((_, rej) => setTimeout(() => rej(new Error("Gemini timeout")), timeoutMs)),
    ]);
    return {
      text: (result.text || "").trim(),
      provider: "gemini",
      model,
      latencyMs: Date.now() - started,
    };
  }

  if (params.provider === "anthropic") {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(PROVIDER_URLS.anthropic!, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": key,
          "anthropic-version": "2023-06-01",
        },
        signal: ctrl.signal,
        body: JSON.stringify({
          model,
          max_tokens: 1024,
          system: params.systemInstruction,
          messages: [{ role: "user", content: params.prompt }],
        }),
      });
      if (res.status === 401 || res.status === 403) {
        const err = new Error(`Anthropic auth failed (${res.status})`);
        (err as Error & { permanentAuth?: boolean }).permanentAuth = true;
        throw err;
      }
      if (!res.ok) throw new Error(`Anthropic HTTP ${res.status}`);
      const data = (await res.json()) as { content?: Array<{ text?: string }> };
      return {
        text: data.content?.[0]?.text?.trim() || "",
        provider: "anthropic",
        model,
        latencyMs: Date.now() - started,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  // OpenAI, DeepSeek, OpenRouter (OpenAI-compatible)
  const rawBaseUrl = ep?.baseUrl?.trim();
  const candidateUrl = rawBaseUrl
    ? rawBaseUrl.replace(/\/+$/, "").endsWith("/chat/completions")
      ? rawBaseUrl.replace(/\/+$/, "")
      : `${rawBaseUrl.replace(/\/+$/, "")}/chat/completions`
    : PROVIDER_URLS[params.provider];
  if (!candidateUrl) throw new Error(`Unsupported provider: ${params.provider}`);
  const url = validateSafeOutboundHttpUrl(candidateUrl, {
    allowHttpLocalhost: process.env.NODE_ENV !== "production",
    label: `${params.provider} Endpoint`,
  }).toString();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${key}`,
      },
      signal: ctrl.signal,
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: params.systemInstruction },
          { role: "user", content: params.prompt },
        ],
      }),
    });
    if (res.status === 401 || res.status === 403) {
      const err = new Error(`${params.provider} auth failed (${res.status})`);
      (err as Error & { permanentAuth?: boolean }).permanentAuth = true;
      throw err;
    }
    if (!res.ok) throw new Error(`${params.provider} HTTP ${res.status}`);
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    return {
      text: data.choices?.[0]?.message?.content?.trim() || "",
      provider: params.provider,
      model,
      latencyMs: Date.now() - started,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function orchestrateMultiModelPrompt(params: {
  strategy?: BotRoutingStrategy;
  complexity?: "simple" | "analytical" | "report";
  systemInstruction: string;
  prompt: string;
  evidenceSummary?: string;
}): Promise<{
  ok: boolean;
  text: string;
  providerUsed: string;
  modelUsed: string;
  strategyUsed: BotRoutingStrategy;
  usedFailover: boolean;
  criticConflict: string | null;
  error?: string;
}> {
  const cfg = getBotEngineConfigInternal();
  const strategy = params.strategy || cfg.routingStrategy || "FAILOVER";

  const candidateProviders: BotProviderId[] = [
    cfg.primaryProvider,
    ...cfg.backupProviders.filter((p) => p !== cfg.primaryProvider),
  ].filter((p) => cfg.providers[p]?.enabled);

  if (strategy === "SMART_ROLE" && params.complexity === "simple") {
    // Prefer fast/local endpoints first for simple tasks
    const fastOrder: BotProviderId[] = ["ollama", "gemini", "openai", "deepseek", "openrouter", "anthropic"];
    candidateProviders.sort((a, b) => fastOrder.indexOf(a) - fastOrder.indexOf(b));
  }

  let lastErr = "";
  let usedFailover = false;

  if (strategy === "CRITIC_VERIFY" && candidateProviders.length >= 2 && params.evidenceSummary) {
    try {
      const first = await callConfiguredProviderText({
        provider: candidateProviders[0],
        systemInstruction: params.systemInstruction,
        prompt: params.prompt,
      });
      const critic = await callConfiguredProviderText({
        provider: candidateProviders[1],
        systemInstruction:
          "أنت مدقق حقائق صارم لنظام وسيط ERP. قارن الإجابة المقترحة بالحقائق الفعلية المرفقة فقط، واذكر أي تعارض إن وجد باختصار.",
        prompt: `الحقائق الفعلية من النظام:\n${params.evidenceSummary}\n\nالإجابة المقترحة:\n${first.text}\n\nهل يوجد تعارض؟ أجب بـ «متطابق» أو اذكر التعارض بدقة.`,
      });
      const hasConflict = critic.text && !critic.text.includes("متطابق");
      recordEngineUsageStat({
        ok: true,
        latencyMs: first.latencyMs + critic.latencyMs,
        providerUsed: `${first.provider}+${critic.provider}`,
      });
      return {
        ok: true,
        text: first.text,
        providerUsed: `${first.provider}+${critic.provider}`,
        modelUsed: `${first.model} (verified by ${critic.model})`,
        strategyUsed: "CRITIC_VERIFY",
        usedFailover: false,
        criticConflict: hasConflict ? critic.text : null,
      };
    } catch (err) {
      lastErr = (err as Error)?.message || "Critic strategy failed";
    }
  }

  for (let i = 0; i < candidateProviders.length; i++) {
    const pid = candidateProviders[i];
    if (i > 0) usedFailover = true;
    try {
      const res = await callConfiguredProviderText({
        provider: pid,
        systemInstruction: params.systemInstruction,
        prompt: params.prompt,
      });
      recordEngineUsageStat({
        ok: true,
        latencyMs: res.latencyMs,
        providerUsed: res.provider,
        usedFailover,
      });
      return {
        ok: true,
        text: res.text,
        providerUsed: res.provider,
        modelUsed: res.model,
        strategyUsed: strategy,
        usedFailover,
        criticConflict: null,
      };
    } catch (err) {
      const e = err as Error & { permanentAuth?: boolean };
      lastErr = e?.message || `Provider ${pid} failed`;
      // Do not retry same provider if permanent auth error
      if (e.permanentAuth) continue;
    }
  }

  recordEngineUsageStat({
    ok: false,
    latencyMs: 0,
    providerUsed: "local_fallback",
    usedFailover,
    usedLocalFallback: true,
    error: lastErr || "No configured provider succeeded",
  });

  return {
    ok: false,
    text: "",
    providerUsed: "local_fallback",
    modelUsed: "wasit-local-brain",
    strategyUsed: strategy,
    usedFailover,
    criticConflict: null,
    error: lastErr || "No configured provider available",
  };
}

export async function testBotProviderEndpoint(provider: BotProviderId): Promise<{
  ok: boolean;
  provider: BotProviderId;
  model: string;
  latencyMs: number;
  messageAr: string;
}> {
  const started = Date.now();
  const cfg = getBotEngineConfigInternal();
  const model = cfg.providers[provider]?.model || PROVIDER_DEFAULT_MODELS[provider];
  try {
    const res = await callConfiguredProviderText({
      provider,
      model,
      systemInstruction: "Reply with OK only.",
      prompt: "OK",
      timeoutMs: 12_000,
    });
    return {
      ok: true,
      provider,
      model: res.model,
      latencyMs: res.latencyMs,
      messageAr: `تم الاتصال بنجاح بمزود (${provider}) والنموذج (${res.model}) خلال ${res.latencyMs} مللي ثانية.`,
    };
  } catch (err) {
    return {
      ok: false,
      provider,
      model,
      latencyMs: Date.now() - started,
      messageAr: `تعذر الاتصال بمزود (${provider}): ${(err as Error)?.message || "خطأ غير معروف"}`,
    };
  }
}

// ---------------------------------------------------------------------------
// Phase 9: Capability-Aware Model Routing
// ---------------------------------------------------------------------------

export type RequiredModelCapability =
  | "toolCalling"
  | "structuredJson"
  | "vision"
  | "reasoning"
  | "longContext";

const CAPABILITY_MATRIX: Array<{
  model: string;
  provider: BotProviderId | "local";
  toolCalling: boolean;
  structuredJson: boolean;
  vision: boolean;
  reasoning: boolean;
  longContext: boolean;
}> = [
  { model: "gemini-4-hydrogen", provider: "gemini", toolCalling: true, structuredJson: true, vision: true, reasoning: true, longContext: true },
  { model: "gemini-2.5-pro", provider: "gemini", toolCalling: true, structuredJson: true, vision: true, reasoning: true, longContext: true },
  { model: "gemini-2.5-flash", provider: "gemini", toolCalling: true, structuredJson: true, vision: true, reasoning: false, longContext: true },
  { model: "gemini-3.1-flash-lite", provider: "gemini", toolCalling: true, structuredJson: true, vision: false, reasoning: false, longContext: true },
  { model: "gpt-4o", provider: "openai", toolCalling: true, structuredJson: true, vision: true, reasoning: true, longContext: true },
  { model: "gpt-4o-mini", provider: "openai", toolCalling: true, structuredJson: true, vision: true, reasoning: false, longContext: true },
  { model: "claude-sonnet-4", provider: "anthropic", toolCalling: true, structuredJson: true, vision: true, reasoning: true, longContext: true },
  { model: "deepseek-chat", provider: "deepseek", toolCalling: true, structuredJson: true, vision: false, reasoning: true, longContext: true },
  { model: "qwen2.5:14b", provider: "ollama", toolCalling: false, structuredJson: true, vision: false, reasoning: false, longContext: false },
  { model: "wasit-offline-local", provider: "local", toolCalling: true, structuredJson: true, vision: false, reasoning: false, longContext: false },
];

export function selectCapabilityCompatibleModel(params: {
  requestedModel: string;
  requiredCapabilities: RequiredModelCapability[];
}): {
  compatible: boolean;
  selectedModel: string;
  fallbackUsed: boolean;
  reason: string;
} {
  const entry = CAPABILITY_MATRIX.find((m) => m.model === params.requestedModel);
  if (entry) {
    const missing = params.requiredCapabilities.filter((cap) => !entry[cap]);
    if (missing.length === 0) {
      return {
        compatible: true,
        selectedModel: entry.model,
        fallbackUsed: false,
        reason: "REQUESTED_MODEL_COMPATIBLE",
      };
    }
    const candidate = CAPABILITY_MATRIX.find((m) =>
      params.requiredCapabilities.every((cap) => m[cap])
    );
    if (candidate) {
      return {
        compatible: true,
        selectedModel: candidate.model,
        fallbackUsed: true,
        reason: `FALLBACK_FOR_MISSING_CAPABILITIES:${missing.join(",")}`,
      };
    }
    return {
      compatible: false,
      selectedModel: params.requestedModel,
      fallbackUsed: false,
      reason: `NO_MODEL_SUPPORTS:${missing.join(",")}`,
    };
  }
  return {
    compatible: false,
    selectedModel: params.requestedModel,
    fallbackUsed: false,
    reason: `UNKNOWN_MODEL:${params.requestedModel}`,
  };
}

