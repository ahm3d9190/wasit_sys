import {
  GoogleGenAI,
  ThinkingLevel,
  type Content,
  type FunctionDeclaration,
  type Part,
} from "@google/genai";
import type {
  AiModelCapabilityInfo,
  AiModelTier,
  AiOperationMode,
} from "../../src/shared/aiTypes.ts";
import { AppError, ValidationError } from "../security.ts";
import { validateSafeOutboundHttpUrl } from "../core/security/serverHardening.ts";
import { resolveWorkingGeminiModel } from "./geminiModelResolver.ts";

export const MODEL_BY_TIER: Record<AiModelTier, string> = {
  fast: "gemini-3.1-flash-lite",
  general: "gemini-4-hydrogen",
  complex: "gemini-4-hydrogen",
  deep: "gemini-4-hydrogen",
};

export const ACTIVE_AI_MODEL = MODEL_BY_TIER.general;
export const TRANSCRIBE_AI_MODEL = "gemini-3.5-transcribe";

export const MODEL_CAPABILITY_REGISTRY: AiModelCapabilityInfo[] = [
  {
    model: "gemini-4-hydrogen",
    provider: "gemini",
    labelAr: "Gemini 4 Hydrogen (متوازن وعالي الدقة)",
    labelEn: "Gemini 4 Hydrogen (Balanced)",
    text: true,
    arabicQuality: "high",
    structuredJson: true,
    toolCalling: true,
    longContext: true,
    vision: true,
    reasoning: true,
    streaming: true,
  },
  {
    model: "gemini-2.5-flash",
    provider: "gemini",
    labelAr: "Gemini 2.5 Flash (سريع للأدوات)",
    labelEn: "Gemini 2.5 Flash",
    text: true,
    arabicQuality: "high",
    structuredJson: true,
    toolCalling: true,
    longContext: true,
    vision: true,
    reasoning: true,
    streaming: true,
  },
  {
    model: "gemini-2.5-pro",
    provider: "gemini",
    labelAr: "Gemini 2.5 Pro (تحليل وتدقيق عميق)",
    labelEn: "Gemini 2.5 Pro",
    text: true,
    arabicQuality: "high",
    structuredJson: true,
    toolCalling: true,
    longContext: true,
    vision: true,
    reasoning: true,
    streaming: true,
  },
  {
    model: "gemini-3.1-flash-lite",
    provider: "gemini",
    labelAr: "Gemini 3.1 Flash-Lite (استجابة فورية)",
    labelEn: "Gemini 3.1 Flash-Lite",
    text: true,
    arabicQuality: "medium",
    structuredJson: true,
    toolCalling: true,
    longContext: false,
    vision: false,
    reasoning: false,
    streaming: true,
  },
  {
    model: "gpt-4o-mini",
    provider: "openai",
    labelAr: "GPT-4o mini (اقتصادي وسريع)",
    labelEn: "GPT-4o mini",
    text: true,
    arabicQuality: "high",
    structuredJson: true,
    toolCalling: true,
    longContext: true,
    vision: true,
    reasoning: false,
    streaming: true,
  },
  {
    model: "gpt-4o",
    provider: "openai",
    labelAr: "GPT-4o (متكامل وعالي القدرة)",
    labelEn: "GPT-4o",
    text: true,
    arabicQuality: "high",
    structuredJson: true,
    toolCalling: true,
    longContext: true,
    vision: true,
    reasoning: true,
    streaming: true,
  },
  {
    model: "gpt-4.1-mini",
    provider: "openai",
    labelAr: "GPT-4.1 mini (دقيق في الأوامر)",
    labelEn: "GPT-4.1 mini",
    text: true,
    arabicQuality: "high",
    structuredJson: true,
    toolCalling: true,
    longContext: true,
    vision: true,
    reasoning: true,
    streaming: true,
  },
  {
    model: "claude-3-5-haiku-latest",
    provider: "anthropic",
    labelAr: "Claude 3.5 Haiku (سريع ودقيق)",
    labelEn: "Claude 3.5 Haiku",
    text: true,
    arabicQuality: "high",
    structuredJson: true,
    toolCalling: true,
    longContext: true,
    vision: true,
    reasoning: false,
    streaming: true,
  },
  {
    model: "claude-3-5-sonnet-latest",
    provider: "anthropic",
    labelAr: "Claude 3.5 Sonnet (تحليل وصياغة فائقة)",
    labelEn: "Claude 3.5 Sonnet",
    text: true,
    arabicQuality: "high",
    structuredJson: true,
    toolCalling: true,
    longContext: true,
    vision: true,
    reasoning: true,
    streaming: true,
  },
  {
    model: "deepseek-chat",
    provider: "deepseek",
    labelAr: "DeepSeek Chat (تحليل اقتصادي)",
    labelEn: "DeepSeek Chat",
    text: true,
    arabicQuality: "medium",
    structuredJson: true,
    toolCalling: true,
    longContext: true,
    vision: false,
    reasoning: true,
    streaming: true,
  },
  {
    model: "google/gemini-2.5-flash",
    provider: "openrouter",
    labelAr: "OpenRouter: Gemini 2.5 Flash",
    labelEn: "OpenRouter: Gemini 2.5 Flash",
    text: true,
    arabicQuality: "high",
    structuredJson: true,
    toolCalling: true,
    longContext: true,
    vision: true,
    reasoning: true,
    streaming: true,
  },
  {
    model: "openai/gpt-4o-mini",
    provider: "openrouter",
    labelAr: "OpenRouter: GPT-4o mini",
    labelEn: "OpenRouter: GPT-4o mini",
    text: true,
    arabicQuality: "high",
    structuredJson: true,
    toolCalling: true,
    longContext: true,
    vision: true,
    reasoning: false,
    streaming: true,
  },
  {
    model: "anthropic/claude-3.5-sonnet",
    provider: "openrouter",
    labelAr: "OpenRouter: Claude 3.5 Sonnet",
    labelEn: "OpenRouter: Claude 3.5 Sonnet",
    text: true,
    arabicQuality: "high",
    structuredJson: true,
    toolCalling: true,
    longContext: true,
    vision: true,
    reasoning: true,
    streaming: true,
  },
  {
    model: "qwen2.5:7b",
    provider: "ollama",
    labelAr: "Ollama Qwen 2.5 7B (محلي)",
    labelEn: "Ollama Qwen 2.5 7B (Local)",
    text: true,
    arabicQuality: "medium",
    structuredJson: true,
    toolCalling: false,
    longContext: false,
    vision: false,
    reasoning: false,
    streaming: true,
  },
  {
    model: "wasit-local-engine",
    provider: "local_only",
    labelAr: "محرك وسيط المحلي (بدون إنترنت / zero-API)",
    labelEn: "WASIT Local Engine (Offline)",
    text: true,
    arabicQuality: "high",
    structuredJson: true,
    toolCalling: true,
    longContext: false,
    vision: false,
    reasoning: false,
    streaming: false,
  },
];

export function getModelCapabilities(modelId: string): AiModelCapabilityInfo | null {
  const clean = modelId.trim().toLowerCase();
  return MODEL_CAPABILITY_REGISTRY.find((m) => m.model.toLowerCase() === clean) || null;
}

/**
 * Validates that the selected model ID is compatible with the selected operationMode / provider.
 * Rejects mismatched provider/model combinations cleanly without ever granting extra permissions.
 */
export function validateProviderModelSelection(
  modeOrProvider: AiOperationMode | "anthropic" | "deepseek" | "ollama",
  modelId: string,
  lang: "ar" | "en" = "ar"
): { ok: true; normalizedModel: string } | { ok: false; error: string } {
  const clean = (modelId || "").trim();
  if (clean.length < 2 || clean.length > 120) {
    return {
      ok: false,
      error:
        lang === "ar"
          ? "معرّف النموذج غير صالح (يجب أن يكون بين 2 و 120 حرفاً)."
          : "Invalid model ID length (must be 2-120 characters).",
    };
  }
  if (/[\s\r\n<>"'`]/.test(clean)) {
    return {
      ok: false,
      error:
        lang === "ar"
          ? "معرّف النموذج يحتوي على أحرف غير مسموح بها."
          : "Model ID contains disallowed characters.",
    };
  }
  const lower = clean.toLowerCase();

  if (modeOrProvider === "local_only") {
    if (lower !== "wasit-local-engine") {
      return {
        ok: false,
        error:
          lang === "ar"
            ? "في الوضع المحلي فقط يجب استخدام النموذج wasit-local-engine."
            : "Local-only mode requires model wasit-local-engine.",
      };
    }
    return { ok: true, normalizedModel: "wasit-local-engine" };
  }

  if (modeOrProvider === "gemini" || modeOrProvider === "hybrid") {
    if (
      lower.startsWith("gpt-") ||
      lower.startsWith("o1") ||
      lower.startsWith("o3") ||
      lower.startsWith("claude-") ||
      lower.startsWith("deepseek-") ||
      lower.includes("/")
    ) {
      return {
        ok: false,
        error:
          lang === "ar"
            ? `النموذج (${clean}) غير متوافق مع مزود Google Gemini / الوضع الهجين.`
            : `Model (${clean}) is incompatible with Google Gemini / Hybrid mode.`,
      };
    }
    return { ok: true, normalizedModel: clean };
  }

  if (modeOrProvider === "openai") {
    if (lower === "wasit-local-engine") {
      return {
        ok: false,
        error:
          lang === "ar"
            ? `النموذج (${clean}) غير متوافق مع مزود OpenAI / المتوافق معه.`
            : `Model (${clean}) is incompatible with OpenAI-compatible provider.`,
      };
    }
    return { ok: true, normalizedModel: clean };
  }

  if (modeOrProvider === "anthropic") {
    if (!lower.startsWith("claude-")) {
      return {
        ok: false,
        error:
          lang === "ar"
            ? `النموذج (${clean}) غير متوافق مع مزود Anthropic (يتطلب claude-*).`
            : `Model (${clean}) is incompatible with Anthropic provider (requires claude-*).`,
      };
    }
    return { ok: true, normalizedModel: clean };
  }

  if (modeOrProvider === "deepseek") {
    if (!lower.startsWith("deepseek-")) {
      return {
        ok: false,
        error:
          lang === "ar"
            ? `النموذج (${clean}) غير متوافق مع مزود DeepSeek (يتطلب deepseek-*).`
            : `Model (${clean}) is incompatible with DeepSeek provider (requires deepseek-*).`,
      };
    }
    return { ok: true, normalizedModel: clean };
  }

  if (modeOrProvider === "openrouter") {
    if (!lower.includes("/")) {
      return {
        ok: false,
        error:
          lang === "ar"
            ? `نموذج OpenRouter يجب أن يكون بصيغة المزود/النموذج مثل openai/gpt-4o-mini.`
            : `OpenRouter model ID must use vendor/model format (e.g. openai/gpt-4o-mini).`,
      };
    }
    return { ok: true, normalizedModel: clean };
  }

  // ollama allows local tags like qwen2.5:7b, llama3.2, etc.
  return { ok: true, normalizedModel: clean };
}

// Strictly allowlisted outbound provider HTTPS endpoints (SSRF-safe)
const OPENAI_CHAT_URL = "https://api.openai.com/v1/chat/completions";
const OPENROUTER_CHAT_URL = "https://openrouter.ai/api/v1/chat/completions";

export function resolveOpenAiCompatibleEndpoint(
  customBaseUrl?: string | null,
  fallbackUrl: string = OPENAI_CHAT_URL
): string {
  const raw = (customBaseUrl || "").trim();
  if (!raw) return fallbackUrl;
  let parsed: URL;
  try {
    parsed = validateSafeOutboundHttpUrl(raw, {
      allowHttpLocalhost: process.env.NODE_ENV !== "production",
      label: "Custom AI Base URL",
    });
  } catch (err) {
    throw new AppError(
      err instanceof Error ? err.message : "Invalid custom AI Base URL",
      400,
      "عنوان الخادم في رابط API غير صالح أو محظور أمنياً.",
      "INVALID_AI_BASE_URL"
    );
  }
  const clean = parsed.toString().replace(/\/+$/, "");
  return clean.endsWith("/chat/completions") ? clean : `${clean}/chat/completions`;
}

export function resolveModelForTier(tier?: AiModelTier, configuredModel?: string): string {
  const custom = (configuredModel || "").trim();
  if (custom) {
    return custom;
  }
  if (tier && MODEL_BY_TIER[tier]) {
    return MODEL_BY_TIER[tier];
  }
  return MODEL_BY_TIER.general;
}

export interface AiRuntimeConfig {
  operationMode: AiOperationMode;
  activeModel: string;
  customBaseUrl?: string | null;
  apiKey?: string | null;
}

export interface AiTurnHistoryItem {
  role: "user" | "model";
  text: string;
}

export interface AiToolExecutionOutput {
  response: Record<string, unknown>;
}

export interface AiGenerateWithToolsParams {
  modelTier?: AiModelTier;
  runtimeConfig?: AiRuntimeConfig;
  language: "ar" | "en";
  systemInstruction: string;
  history: AiTurnHistoryItem[];
  userMessage: string;
  functionDeclarations: FunctionDeclaration[];
  executeTool: (
    name: string,
    args: Record<string, unknown>
  ) => Promise<AiToolExecutionOutput>;
  maxToolRounds?: number;
  timeoutMs?: number;
}

export interface AiGenerateWithToolsResult {
  text: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  toolCallsExecuted: number;
}

export interface AiTranscribeAudioParams {
  audioBase64: string;
  mimeType: string;
  language: "ar" | "en";
  apiKey?: string | null;
}

export interface AiTranscribeAudioResult {
  text: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
}

export interface AiProviderAdapter {
  readonly providerName: string;
  readonly modelName: string;
  generateWithTools(
    params: AiGenerateWithToolsParams
  ): Promise<AiGenerateWithToolsResult>;
  transcribeAudio(
    params: AiTranscribeAudioParams
  ): Promise<AiTranscribeAudioResult>;
}

const AUDIO_MIME_CANONICAL_MAP: Record<string, string> = {
  "audio/webm": "audio/webm",
  "audio/ogg": "audio/ogg",
  "audio/mp4": "audio/mp4",
  "audio/m4a": "audio/mp4",
  "audio/x-m4a": "audio/mp4",
  "audio/mpeg": "audio/mpeg",
  "audio/mp3": "audio/mp3",
  "audio/wav": "audio/wav",
  "audio/x-wav": "audio/wav",
  "audio/wave": "audio/wav",
  "audio/aac": "audio/aac",
  "audio/flac": "audio/flac",
};

// Detects unintended foreign scripts (Devanagari/Hindi, Cyrillic, CJK, Hangul, Persian/Urdu-only chars)
const FOREIGN_SCRIPT_RE =
  /[\u0900-\u0DFF\u0400-\u04FF\u3040-\u9FFF\uAC00-\uD7AF\u067E\u0686\u0698\u06AF\u06A9\u06CC]/;

const ENGLISH_GREETING_RE =
  /^\s*(?:[*_#>\-•]+\s*)?(?:hi|hello|hey|greetings|welcome|good\s+(?:morning|afternoon|evening))\b/i;

const ARABIC_GREETING_RE =
  /^\s*(?:[*_#>\-•]+\s*)?(?:مرحباً|مرحبا|أهلاً|أهلا|اهلا|السلام\s+عليكم|وعليكم\s+السلام|هلا|حياك)/;

export function needsResponseLanguageEnforcement(
  raw: string,
  targetLang: "ar" | "en"
): boolean {
  const text = raw.trim();
  if (!text) return false;
  if (FOREIGN_SCRIPT_RE.test(text)) return true;

  const stripped = text
    .replace(/`[^`]+`/g, " ")
    .replace(/https?:\/\/\S+/gi, " ")
    .replace(/\b[A-Z]{2,5}-\d{4}-\d+\b/gi, " ")
    .replace(
      /\b(?:SAR|ORQ|CQ|ERQ|AAQ|DHQ|IPQ|RUQ|KPI|RBAC|CV|PDF|L1|L2|L3|L4|ERP|AI|ZATCA|QR|TLV|VAT)\b/g,
      " "
    )
    .replace(/[\d\s.,!?؟،:;'"()[\]{}<>\-–—_/*•#+%$€£]+/g, "");

  if (!stripped) return false;

  const arabicChars = (stripped.match(/[\u0621-\u064A]/g) || []).length;
  const latinChars = (stripped.match(/[A-Za-z]/g) || []).length;

  if (targetLang === "ar") {
    if (ENGLISH_GREETING_RE.test(text)) return true;
    if (arabicChars === 0 && latinChars > 0) return true;
    if (latinChars > 24 && latinChars > arabicChars * 0.65) return true;
    return false;
  }

  if (ARABIC_GREETING_RE.test(text)) return true;
  if (latinChars === 0 && arabicChars > 0) return true;
  if (arabicChars > 18 && arabicChars > latinChars * 0.25) return true;
  return false;
}

let cachedClient: GoogleGenAI | null = null;
let cachedApiKey: string | null = null;

function isClearlyGeminiKey(key: string): boolean {
  return /^AIza[0-9A-Za-z_-]{15,}$/.test(key.trim());
}

function isClearlyOpenAiFamilyKey(key: string): boolean {
  return /^(?:sk-|gsk_|pk_)[0-9A-Za-z_-]{10,}$/.test(key.trim());
}

function resolveGeminiApiKey(overrideKey?: string | null): string | null {
  const custom = (overrideKey || "").trim();
  if (custom && custom !== "MY_GEMINI_API_KEY" && !isClearlyOpenAiFamilyKey(custom)) {
    return custom;
  }
  const envKey = process.env.GEMINI_API_KEY?.trim();
  if (envKey && envKey !== "MY_GEMINI_API_KEY") return envKey;
  return null;
}

function getGeminiClient(lang: "ar" | "en" = "ar", overrideKey?: string | null): GoogleGenAI {
  const apiKey = resolveGeminiApiKey(overrideKey);
  if (!apiKey) {
    throw new AppError(
      "GEMINI_API_KEY is not configured",
      503,
      lang === "ar"
        ? "مفتاح خدمة الذكاء الاصطناعي غير مهيأ حالياً."
        : "The AI service API key is not currently configured.",
      "AI_PROVIDER_NOT_CONFIGURED"
    );
  }
  if (!cachedClient || cachedApiKey !== apiKey) {
    cachedClient = new GoogleGenAI({
      apiKey,
      apiVersion: "v1beta",
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    });
    cachedApiKey = apiKey;
  }
  return cachedClient;
}

function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  lang: "ar" | "en" = "ar"
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(
        new AppError(
          `AI provider timed out after ${timeoutMs}ms`,
          504,
          lang === "ar"
            ? "استغرق مزود الذكاء الاصطناعي وقتاً أطول من المعتاد. يرجى المحاولة مرة أخرى."
            : "The AI provider took longer than usual to respond. Please try again.",
          "AI_TIMEOUT"
        )
      );
    }, timeoutMs);

    promise
      .then((val) => {
        clearTimeout(timer);
        resolve(val);
      })
      .catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

function sanitizeErrorForLog(raw: string): string {
  return raw
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, "[REDACTED_KEY]")
    .replace(/sk-[0-9A-Za-z_-]{16,}/g, "[REDACTED_KEY]")
    .replace(/([?&](?:key|api_key)=)[^&\s]+/gi, "$1[REDACTED]")
    .slice(0, 600);
}

function isTransientUpstreamError(err: unknown): boolean {
  if (err instanceof AppError) return false;
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    msg.includes("503") ||
    msg.includes("500") ||
    msg.includes("unavailable") ||
    msg.includes("overloaded") ||
    msg.includes("econnreset") ||
    msg.includes("etimedout") ||
    msg.includes("fetch failed") ||
    msg.includes("socket hang up")
  );
}

async function sleepMs(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

function normalizeProviderError(
  err: unknown,
  attemptedModel: string,
  lang: "ar" | "en" = "ar",
  _options?: { logLevel?: "warn" | "none" }
): AppError {
  if (err instanceof AppError) return err;
  const rawMsg = err instanceof Error ? err.message : String(err);
  const safeMsg = sanitizeErrorForLog(rawMsg);
  const lower = safeMsg.toLowerCase();

  if (
    lower.includes("api_key_invalid") ||
    lower.includes("invalid_api_key") ||
    lower.includes("permission_denied") ||
    lower.includes("incorrect api key") ||
    lower.includes("401") ||
    lower.includes("403")
  ) {
    return new AppError(
      safeMsg,
      502,
      lang === "ar"
        ? "تعذر التحقق من مفتاح الذكاء الاصطناعي للمزود المحدد. يرجى التأكد من صحة المفتاح ومطابقته للمزود في إعدادات المساعد."
        : "Unable to verify the AI API key for the selected provider. Please check that the key is valid and matches the provider in Assistant Settings.",
      "AI_AUTH_ERROR"
    );
  }
  if (lower.includes("resource_exhausted") || lower.includes("429") || lower.includes("quota")) {
    return new AppError(
      safeMsg,
      429,
      lang === "ar"
        ? "تم بلوغ الحد المؤقت لطلبات مزود الذكاء الاصطناعي."
        : "AI provider rate limit reached temporarily.",
      "AI_RATE_LIMITED"
    );
  }
  if (lower.includes("not_found") || lower.includes("404") || lower.includes("model_not_found")) {
    return new AppError(
      safeMsg,
      502,
      lang === "ar"
        ? `النموذج (${attemptedModel}) غير متاح حالياً لدى المزود.`
        : `The AI model (${attemptedModel}) is currently unavailable from the provider.`,
      "AI_MODEL_NOT_FOUND"
    );
  }
  if (lower.includes("unavailable") || lower.includes("overloaded") || lower.includes("503")) {
    return new AppError(
      safeMsg,
      503,
      lang === "ar"
        ? "مزود الذكاء الاصطناعي مشغول مؤقتاً الآن."
        : "The AI provider is temporarily busy.",
      "AI_PROVIDER_BUSY"
    );
  }
  return new AppError(
    safeMsg,
    502,
    lang === "ar"
      ? "تعذر إتمام الاتصال بمزود الذكاء الاصطناعي حالياً."
      : "Unable to reach the AI provider right now.",
    "AI_UPSTREAM_ERROR"
  );
}

/**
 * Converts @google/genai FunctionDeclaration JSON schema into OpenAI-compatible tool definitions.
 */
function convertSchemaToOpenAi(node: unknown): unknown {
  if (!node || typeof node !== "object") return node;
  if (Array.isArray(node)) return node.map(convertSchemaToOpenAi);
  const src = node as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(src)) {
    if (k === "type" && typeof v === "string") {
      out[k] = v.toLowerCase();
    } else if (k === "properties" && v && typeof v === "object") {
      const propsOut: Record<string, unknown> = {};
      for (const [pk, pv] of Object.entries(v as Record<string, unknown>)) {
        propsOut[pk] = convertSchemaToOpenAi(pv);
      }
      out[k] = propsOut;
    } else if (k === "items") {
      out[k] = convertSchemaToOpenAi(v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

async function generateWithOpenAiCompatible(
  params: AiGenerateWithToolsParams,
  endpointUrl: string,
  providerLabel: "openai" | "openrouter"
): Promise<AiGenerateWithToolsResult> {
  const lang = params.language;
  const apiKey = (params.runtimeConfig?.apiKey || "").trim();
  if (!apiKey) {
    throw new AppError(
      `${providerLabel} API key is not configured`,
      503,
      lang === "ar"
        ? "مفتاح مزود الذكاء الاصطناعي غير مضبوط في إعدادات المساعد."
        : "AI provider API key is not configured in Assistant Settings.",
      "AI_PROVIDER_NOT_CONFIGURED"
    );
  }
  if (isClearlyGeminiKey(apiKey)) {
    throw new AppError(
      `Gemini API key cannot be used with ${providerLabel}`,
      400,
      lang === "ar"
        ? "المفتاح المحفوظ خاص بـ Google Gemini ولا يعمل مع مزود OpenAI/OpenRouter. يرجى إدخال مفتاح المزود الصحيح في الإعدادات."
        : `The configured key is a Google Gemini key and cannot be used with ${providerLabel}. Please enter a valid ${providerLabel} key in Assistant Settings.`,
      "AI_AUTH_ERROR"
    );
  }

  const activeModel =
    (params.runtimeConfig?.activeModel || "").trim() ||
    (providerLabel === "openai" ? "gpt-4o-mini" : `google/${process.env.GEMINI_MODEL || "gemini-3.0-flash"}`);

  const messages: Array<Record<string, unknown>> = [
    { role: "system", content: params.systemInstruction },
  ];
  for (const h of params.history.slice(-14)) {
    messages.push({
      role: h.role === "user" ? "user" : "assistant",
      content: h.text,
    });
  }
  messages.push({ role: "user", content: params.userMessage });

  const tools =
    params.functionDeclarations.length > 0
      ? params.functionDeclarations.map((fd) => ({
          type: "function",
          function: {
            name: fd.name,
            description: fd.description || "",
            parameters: fd.parameters
              ? convertSchemaToOpenAi(fd.parameters)
              : { type: "object", properties: {} },
          },
        }))
      : undefined;

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${apiKey}`,
  };
  if (providerLabel === "openrouter") {
    headers["X-Title"] = "WASIT Recruitment Assistant";
  }

  let inputTokens = 0;
  let outputTokens = 0;
  let totalTokens = 0;
  let toolCallsExecuted = 0;
  const maxRounds = params.maxToolRounds ?? 4;

  for (let round = 0; round < maxRounds; round++) {
    const res = await withTimeout(
      fetch(endpointUrl, {
        method: "POST",
        headers,
        body: JSON.stringify({
          model: activeModel,
          messages,
          ...(tools ? { tools, tool_choice: "auto" } : {}),
          temperature: 0.25,
        }),
      }),
      params.timeoutMs ?? 35_000,
      lang
    );

    if (!res.ok) {
      const errText = await res.text().catch(() => `HTTP ${res.status}`);
      throw normalizeProviderError(new Error(`HTTP ${res.status}: ${errText}`), activeModel, lang);
    }

    const data = (await res.json()) as {
      choices?: Array<{
        message?: {
          role?: string;
          content?: string | null;
          tool_calls?: Array<{
            id: string;
            type: string;
            function: { name: string; arguments: string };
          }>;
        };
      }>;
      usage?: {
        prompt_tokens?: number;
        completion_tokens?: number;
        total_tokens?: number;
      };
    };

    if (data.usage) {
      inputTokens += data.usage.prompt_tokens ?? 0;
      outputTokens += data.usage.completion_tokens ?? 0;
      totalTokens +=
        data.usage.total_tokens ??
        (data.usage.prompt_tokens ?? 0) + (data.usage.completion_tokens ?? 0);
    }

    const assistantMsg = data.choices?.[0]?.message;
    const toolCalls = assistantMsg?.tool_calls;

    if (!toolCalls || toolCalls.length === 0) {
      return {
        text: (assistantMsg?.content || "").trim(),
        model: activeModel,
        inputTokens,
        outputTokens,
        totalTokens,
        toolCallsExecuted,
      };
    }

    messages.push({
      role: "assistant",
      content: assistantMsg?.content || null,
      tool_calls: toolCalls,
    });

    for (const tc of toolCalls) {
      toolCallsExecuted += 1;
      const toolName = tc.function?.name || "unknown_tool";
      let toolArgs: Record<string, unknown> = {};
      try {
        toolArgs = tc.function?.arguments ? JSON.parse(tc.function.arguments) : {};
      } catch {
        toolArgs = {};
      }
      let toolOut: AiToolExecutionOutput;
      try {
        toolOut = await params.executeTool(toolName, toolArgs);
      } catch (toolErr) {
        toolOut = {
          response: {
            ok: false,
            error:
              toolErr instanceof AppError
                ? toolErr.userMessage
                : toolErr instanceof Error
                  ? toolErr.message
                  : "Tool execution error",
          },
        };
      }
      messages.push({
        role: "tool",
        tool_call_id: tc.id,
        content: JSON.stringify(toolOut.response),
      });
    }
  }

  return {
    text: "",
    model: activeModel,
    inputTokens,
    outputTokens,
    totalTokens,
    toolCallsExecuted,
  };
}

export class GeminiProviderAdapter implements AiProviderAdapter {
  public readonly providerName = "google-gemini";
  public readonly modelName = ACTIVE_AI_MODEL;

  async generateWithTools(
    params: AiGenerateWithToolsParams
  ): Promise<AiGenerateWithToolsResult> {
    const mode = params.runtimeConfig?.operationMode || "hybrid";
    if (mode === "openai") {
      const configuredBaseUrl = params.runtimeConfig?.customBaseUrl || process.env.CUSTOM_AI_BASE_URL;
      const targetUrl = resolveOpenAiCompatibleEndpoint(configuredBaseUrl, OPENAI_CHAT_URL);
      const resolvedKey =
        (params.runtimeConfig?.apiKey || "").trim() ||
        process.env.CUSTOM_AI_API_KEY?.trim() ||
        (!configuredBaseUrl ? process.env.OPENAI_API_KEY?.trim() : "") ||
        undefined;
      const effectiveParams: AiGenerateWithToolsParams = {
        ...params,
        runtimeConfig: {
          ...params.runtimeConfig!,
          apiKey: resolvedKey,
        },
      };
      return generateWithOpenAiCompatible(effectiveParams, targetUrl, "openai");
    }
    if (mode === "openrouter") {
      const targetUrl = resolveOpenAiCompatibleEndpoint(
        params.runtimeConfig?.customBaseUrl,
        OPENROUTER_CHAT_URL
      );
      const resolvedKey =
        (params.runtimeConfig?.apiKey || "").trim() ||
        process.env.OPENROUTER_API_KEY?.trim() ||
        undefined;
      const effectiveParams: AiGenerateWithToolsParams = {
        ...params,
        runtimeConfig: {
          ...params.runtimeConfig!,
          apiKey: resolvedKey,
        },
      };
      return generateWithOpenAiCompatible(effectiveParams, targetUrl, "openrouter");
    }

    const lang = params.language;
    const ai = getGeminiClient(lang, params.runtimeConfig?.apiKey);
    const effectiveTier: AiModelTier = params.modelTier || "general";
    let activeModel = resolveModelForTier(effectiveTier, params.runtimeConfig?.activeModel);
    if (!params.runtimeConfig?.activeModel) {
      const apiKey = resolveGeminiApiKey(params.runtimeConfig?.apiKey);
      if (apiKey) {
        activeModel = await resolveWorkingGeminiModel(apiKey).catch(() => activeModel);
      }
    }
    const maxRounds = params.maxToolRounds ?? 5;

    const resolveTimeoutMs = (modelName: string): number => {
      if (modelName === MODEL_BY_TIER.fast) return params.timeoutMs ?? 40_000;
      if (effectiveTier === "deep") return 65_000;
      if (effectiveTier === "complex") return 55_000;
      return params.timeoutMs ?? 40_000;
    };

    const resolveThinkingConfig = (modelName: string) => {
      if (modelName === "gemini-3.1-flash-lite") {
        return { thinkingLevel: ThinkingLevel.MINIMAL };
      }
      if (modelName === "gemini-4-hydrogen") {
        if (effectiveTier === "deep") return { thinkingLevel: ThinkingLevel.HIGH };
        if (effectiveTier === "complex") return { thinkingLevel: ThinkingLevel.MEDIUM };
        return { thinkingLevel: ThinkingLevel.LOW };
      }
      return undefined;
    };

    const contents: Content[] = [];
    for (const item of params.history.slice(-14)) {
      contents.push({
        role: item.role,
        parts: [{ text: item.text }],
      });
    }
    contents.push({
      role: "user",
      parts: [{ text: params.userMessage }],
    });

    const tools =
      params.functionDeclarations.length > 0
        ? [{ functionDeclarations: params.functionDeclarations }]
        : undefined;

    let inputTokens = 0;
    let outputTokens = 0;
    let totalTokens = 0;
    let toolCallsExecuted = 0;

    const invokeModelRound = async (modelName: string) => {
      const thinkingConfig = resolveThinkingConfig(modelName);
      return withTimeout(
        ai.models.generateContent({
          model: modelName,
          contents,
          config: {
            systemInstruction: params.systemInstruction,
            tools,
            ...(thinkingConfig ? { thinkingConfig } : {}),
          },
        }),
        resolveTimeoutMs(modelName),
        lang
      );
    };

    const isFailoverEligibleError = (err: unknown): boolean => {
      if (err instanceof AppError && err.code === "AI_TIMEOUT") return true;
      const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
      if (msg.includes("429") || msg.includes("resource_exhausted") || msg.includes("quota")) {
        return true;
      }
      return isTransientUpstreamError(err);
    };

    const getAlternateLiveModel = (current: string): string =>
      current === MODEL_BY_TIER.fast ? MODEL_BY_TIER.general : MODEL_BY_TIER.fast;

    for (let round = 0; round < maxRounds; round++) {
      let response;
      try {
        try {
          response = await invokeModelRound(activeModel);
        } catch (firstErr) {
          if (isTransientUpstreamError(firstErr)) {
            await sleepMs(600);
            try {
              response = await invokeModelRound(activeModel);
            } catch (secondErr) {
              if (isFailoverEligibleError(secondErr)) {
                const fallbackModel = getAlternateLiveModel(activeModel);
                activeModel = fallbackModel;
                response = await invokeModelRound(activeModel);
              } else {
                throw secondErr;
              }
            }
          } else if (isFailoverEligibleError(firstErr)) {
            const fallbackModel = getAlternateLiveModel(activeModel);
            activeModel = fallbackModel;
            response = await invokeModelRound(activeModel);
          } else {
            throw firstErr;
          }
        }
      } catch (err) {
        throw normalizeProviderError(err, activeModel, lang);
      }

      const usage = response.usageMetadata;
      if (usage) {
        inputTokens += usage.promptTokenCount ?? 0;
        outputTokens += usage.candidatesTokenCount ?? 0;
        totalTokens +=
          usage.totalTokenCount ??
          (usage.promptTokenCount ?? 0) + (usage.candidatesTokenCount ?? 0);
      }

      const calls = response.functionCalls;
      const modelContent = response.candidates?.[0]?.content;

      if (!calls || calls.length === 0) {
        let finalText = (response.text ?? "").trim();

        if (needsResponseLanguageEnforcement(finalText, lang)) {
          try {
            const rewriteInstruction =
              lang === "ar"
                ? "أعد صياغة الرد التالي بالكامل باللغة العربية الفصحى المهنية الواضحة فقط. احذف أي تحيات متعددة اللغات أو جمل إنجليزية أو حروف أجنبية، مع الحفاظ التام على جميع الأرقام وأكواد السجلات (مثل CND-..., REQ-..., PRC-...) والحقائق والتنسيق. أرجع النص النهائي بالعربية فقط دون مقدمات."
                : "Rewrite the following assistant response strictly in clear, professional English only. Remove any multilingual/bilingual greetings, Arabic sentences, or non-Latin scripts while preserving all numbers, ERP record codes (such as CND-..., REQ-..., PRC-...), facts, and bullet formatting. Return only the final English response with no commentary.";

            const fixRes = await withTimeout(
              ai.models.generateContent({
                model: MODEL_BY_TIER.fast,
                contents: `${rewriteInstruction}\n\n---\n${finalText}`,
              }),
              15_000,
              lang
            );
            const rewritten = (fixRes.text ?? "").trim();
            if (rewritten) {
              finalText = rewritten;
            }
            const fixUsage = fixRes.usageMetadata;
            if (fixUsage) {
              inputTokens += fixUsage.promptTokenCount ?? 0;
              outputTokens += fixUsage.candidatesTokenCount ?? 0;
              totalTokens +=
                fixUsage.totalTokenCount ??
                (fixUsage.promptTokenCount ?? 0) + (fixUsage.candidatesTokenCount ?? 0);
            }
          } catch {
            // Keep original response if fast rewrite fails transiently
          }
        }

        return {
          text: finalText,
          model: activeModel,
          inputTokens,
          outputTokens,
          totalTokens,
          toolCallsExecuted,
        };
      }

      if (modelContent) {
        contents.push(modelContent);
      }

      const responseParts: Part[] = [];
      for (const call of calls) {
        toolCallsExecuted += 1;
        const toolName = call.name || "unknown_tool";
        const toolArgs =
          call.args && typeof call.args === "object"
            ? (call.args as Record<string, unknown>)
            : {};

        let toolOut: AiToolExecutionOutput;
        try {
          toolOut = await params.executeTool(toolName, toolArgs);
        } catch (toolErr) {
          const errMsg =
            toolErr instanceof AppError
              ? toolErr.userMessage
              : toolErr instanceof Error
                ? toolErr.message
                : "Tool execution error";
          toolOut = {
            response: {
              ok: false,
              error: errMsg,
            },
          };
        }

        responseParts.push({
          functionResponse: {
            id: call.id,
            name: toolName,
            response: toolOut.response,
          },
        });
      }

      contents.push({
        role: "user",
        parts: responseParts,
      });
    }

    return {
      text: "",
      model: activeModel,
      inputTokens,
      outputTokens,
      totalTokens,
      toolCallsExecuted,
    };
  }

  async transcribeAudio(
    params: AiTranscribeAudioParams
  ): Promise<AiTranscribeAudioResult> {
    const lang = params.language;
    const ai = getGeminiClient(lang, params.apiKey);
    const rawMime = params.mimeType.split(";")[0].trim().toLowerCase();
    const canonicalMime = AUDIO_MIME_CANONICAL_MAP[rawMime];
    if (!canonicalMime) {
      throw new ValidationError(
        lang === "ar"
          ? "صيغة التسجيل الصوتي غير مدعومة للتفريغ النصي."
          : "Unsupported audio format for transcription."
      );
    }

    const cleanBase64 = params.audioBase64.replace(/^data:[^;]+;base64,/i, "").trim();
    if (!cleanBase64 || cleanBase64.length < 32) {
      throw new ValidationError(
        lang === "ar"
          ? "التسجيل الصوتي فارغ أو قصير جداً."
          : "Audio recording is empty or too short."
      );
    }
    if (cleanBase64.length > 8 * 1024 * 1024) {
      throw new ValidationError(
        lang === "ar"
          ? "حجم التسجيل الصوتي يتجاوز الحد المسموح (6 ميجابايت)."
          : "Audio recording exceeds the 6 MB maximum size."
      );
    }

    const normalizationSystemInstruction =
      lang === "ar"
        ? "You are a strict Arabic speech-to-text normalizer for a Saudi recruitment ERP system. Output ONLY standard Arabic script (الحروف العربية فقط). NEVER output Hindi, Devanagari, Urdu, Persian, or phonetic Latin transliteration. Preserve ERP codes (e.g. CND-2026-101, REQ-2026-042) and digits. Return ONLY the clean Arabic text with no commentary or quotes."
        : "You are a strict English speech-to-text normalizer for a recruitment ERP system. Output ONLY standard English in the Latin alphabet. NEVER output Hindi, Devanagari, Arabic, Urdu, or other non-Latin scripts. Preserve ERP codes (e.g. CND-2026-101, REQ-2026-042) and digits. Return ONLY the clean English text with no commentary or quotes.";

    const promptText =
      lang === "ar"
        ? "Transcribe this audio into Arabic script only. Return only the spoken words, or an empty string if there is no speech."
        : "Transcribe this audio into English (Latin script only). Return only the spoken words, or an empty string if there is no speech.";

    const needsScriptNormalization = (raw: string, targetLang: "ar" | "en"): boolean => {
      if (!raw) return false;
      if (FOREIGN_SCRIPT_RE.test(raw)) return true;
      if (targetLang === "ar") {
        const withoutCodes = raw
          .replace(/\b[A-Z]{2,5}-\d{4}-\d+\b/gi, "")
          .replace(/[\d\s.,!?؟،:;'"()\-_/]+/g, "");
        return withoutCodes.length > 0 && !/[\u0621-\u064A]/.test(withoutCodes);
      }
      return /[\u0600-\u06FF]/.test(raw);
    };

    try {
      const invokeTranscribe = () =>
        withTimeout(
          ai.models.generateContent({
            model: TRANSCRIBE_AI_MODEL,
            contents: {
              parts: [
                {
                  inlineData: {
                    mimeType: canonicalMime,
                    data: cleanBase64,
                  },
                },
                { text: promptText },
              ],
            },
          }),
          30_000,
          lang
        );

      let response;
      try {
        response = await invokeTranscribe();
      } catch (firstErr) {
        if (isTransientUpstreamError(firstErr)) {
          await sleepMs(600);
          response = await invokeTranscribe();
        } else {
          throw firstErr;
        }
      }

      let text = (response.text ?? "").trim();
      const usage = response.usageMetadata;
      let inputTokens = usage?.promptTokenCount ?? 0;
      let outputTokens = usage?.candidatesTokenCount ?? 0;
      let totalTokens = usage?.totalTokenCount ?? inputTokens + outputTokens;

      if (needsScriptNormalization(text, lang)) {
        const fixPrompt =
          lang === "ar"
            ? `النص التالي هو تفريغ صوتي قد يكون كُتب بحروف هندية/ديوناكري أو بلغة أخرى نتيجة التقارب الصوتي. أعد كتابته أو ترجمته بدقة إلى اللغة العربية الصحيحة وبحروف عربية فقط دون أي شرح أو إضافات:\n\n${text}`
            : `The following speech transcription may contain Devanagari/phonetic transliteration or non-English text. Rewrite/translate it accurately into clean, natural English (Latin script only) with no commentary:\n\n${text}`;

        const fixRes = await withTimeout(
          ai.models.generateContent({
            model: MODEL_BY_TIER.fast,
            contents: fixPrompt,
            config: {
              systemInstruction: normalizationSystemInstruction,
            },
          }),
          15_000,
          lang
        );

        const fixed = (fixRes.text ?? "").trim();
        if (fixed) {
          text = fixed;
        }
        const fixUsage = fixRes.usageMetadata;
        if (fixUsage) {
          inputTokens += fixUsage.promptTokenCount ?? 0;
          outputTokens += fixUsage.candidatesTokenCount ?? 0;
          totalTokens +=
            fixUsage.totalTokenCount ??
            (fixUsage.promptTokenCount ?? 0) + (fixUsage.candidatesTokenCount ?? 0);
        }
      }

      return {
        text,
        model: TRANSCRIBE_AI_MODEL,
        inputTokens,
        outputTokens,
        totalTokens,
      };
    } catch (err) {
      throw normalizeProviderError(err, TRANSCRIBE_AI_MODEL, lang);
    }
  }
}

export interface AiConnectionTestResult {
  ok: boolean;
  provider: AiOperationMode;
  model: string;
  latencyMs: number;
  messageAr: string;
  messageEn: string;
}

/**
 * Tests connectivity & API key validity for the selected provider/model
 * strictly server-side with allowlisted HTTPS URLs and zero key leakage.
 */
export async function testAiProviderConnection(params: {
  operationMode: AiOperationMode;
  activeModel: string;
  customBaseUrl?: string | null;
  apiKey?: string | null;
  language: "ar" | "en";
}): Promise<AiConnectionTestResult> {
  const started = Date.now();
  const mode = params.operationMode;
  const model = (params.activeModel || ACTIVE_AI_MODEL).trim();

  if (mode === "local_only") {
    return {
      ok: true,
      provider: "local_only",
      model: "wasit-local-engine",
      latencyMs: Math.max(1, Date.now() - started),
      messageAr:
        "وضع المعرفة المحلي المتكامل يعمل بنجاح 100% بدون الحاجة لأي مفتاح API خارجي أو اتصال سحابي.",
      messageEn:
        "Built-in Local Knowledge Mode is 100% operational with zero external API key required.",
    };
  }

  try {
    if (mode === "openai" || mode === "openrouter") {
      const configuredBaseUrl =
        mode === "openai" ? params.customBaseUrl || process.env.CUSTOM_AI_BASE_URL : params.customBaseUrl;
      const key =
        (params.apiKey || "").trim() ||
        (mode === "openai"
          ? process.env.CUSTOM_AI_API_KEY?.trim() ||
            (!configuredBaseUrl ? process.env.OPENAI_API_KEY?.trim() || "" : "")
          : process.env.OPENROUTER_API_KEY?.trim() || "");
      if (!key) {
        return {
          ok: false,
          provider: mode,
          model,
          latencyMs: Date.now() - started,
          messageAr: "يرجى إدخال مفتاح API صالح قبل إجراء الاختبار.",
          messageEn: "Please enter a valid API key before testing connection.",
        };
      }
      if (isClearlyGeminiKey(key)) {
        return {
          ok: false,
          provider: mode,
          model,
          latencyMs: Date.now() - started,
          messageAr:
            "المفتاح المدخل يبدو كمفتاح Google Gemini (AIza...) ولا يعمل مع وضع OpenAI / OpenRouter. يرجى إدخال مفتاح المزود الصحيح أو التبديل لوضع Google Gemini / الهجين.",
          messageEn:
            "The provided key looks like a Google Gemini key (AIza...) and cannot be used with OpenAI / OpenRouter mode.",
        };
      }
      const url =
        mode === "openai"
          ? resolveOpenAiCompatibleEndpoint(configuredBaseUrl, OPENAI_CHAT_URL)
          : resolveOpenAiCompatibleEndpoint(configuredBaseUrl, OPENROUTER_CHAT_URL);
      const res = await withTimeout(
        fetch(url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${key}`,
            ...(mode === "openrouter" ? { "X-Title": "WASIT Connection Test" } : {}),
          },
          body: JSON.stringify({
            model,
            messages: [{ role: "user", content: "Reply with OK only." }],
            max_tokens: 12,
          }),
        }),
        15_000,
        params.language
      );

      if (!res.ok) {
        const errBody = await res.text().catch(() => `HTTP ${res.status}`);
        const normErr = normalizeProviderError(
          new Error(`HTTP ${res.status}: ${errBody}`),
          model,
          params.language,
          { logLevel: "none" }
        );
        return {
          ok: false,
          provider: mode,
          model,
          latencyMs: Date.now() - started,
          messageAr: normErr.userMessage,
          messageEn: normErr.userMessage,
        };
      }

      return {
        ok: true,
        provider: mode,
        model,
        latencyMs: Date.now() - started,
        messageAr: `تم الاتصال بنجاح بمزود ${mode === "openai" ? "OpenAI" : "OpenRouter"} والنموذج (${model}) خلال ${Date.now() - started} مللي ثانية.`,
        messageEn: `Connected successfully to ${mode === "openai" ? "OpenAI" : "OpenRouter"} (${model}) in ${Date.now() - started}ms.`,
      };
    }

    // Hybrid or Google Gemini
    const rawOverride = (params.apiKey || "").trim();
    if (rawOverride && isClearlyOpenAiFamilyKey(rawOverride)) {
      return {
        ok: false,
        provider: mode,
        model,
        latencyMs: Date.now() - started,
        messageAr:
          "المفتاح المدخل يبدو كمفتاح OpenAI / OpenRouter (sk-...) وليس مفتاح Google Gemini. يرجى إدخال مفتاح AIza... أو اختيار مزود OpenAI / OpenRouter.",
        messageEn:
          "The provided key looks like an OpenAI / OpenRouter key (sk-...), not a Google Gemini key.",
      };
    }
    const key = resolveGeminiApiKey(params.apiKey);
    if (!key) {
      return {
        ok: false,
        provider: mode,
        model,
        latencyMs: Date.now() - started,
        messageAr:
          mode === "hybrid"
            ? "لم يتم ربط مفتاح سحابي حالياً — سيعمل الوضع الهجين تلقائياً عبر قاعدة المعرفة المحلية المتكاملة دون انقطاع."
            : "لا يوجد مفتاح Google Gemini API مهيأ حالياً.",
        messageEn:
          mode === "hybrid"
            ? "No cloud API key configured — Hybrid mode will automatically serve answers via Built-in Local Knowledge Mode."
            : "No Google Gemini API key is configured.",
      };
    }

    const testClient = new GoogleGenAI({
      apiKey: key,
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    });

    await withTimeout(
      testClient.models.generateContent({
        model,
        contents: "Reply with OK.",
      }),
      15_000,
      params.language
    );

    return {
      ok: true,
      provider: mode,
      model,
      latencyMs: Date.now() - started,
      messageAr: `تم التحقق بنجاح من مفتاح الاتصال والنموذج (${model}) خلال ${Date.now() - started} مللي ثانية.`,
      messageEn: `Connection and model (${model}) verified successfully in ${Date.now() - started}ms.`,
    };
  } catch (err) {
    const normErr = normalizeProviderError(err, model, params.language, { logLevel: "none" });
    return {
      ok: false,
      provider: mode,
      model,
      latencyMs: Date.now() - started,
      messageAr: normErr.userMessage,
      messageEn: normErr.userMessage,
    };
  }
}

export function getAiProviderAdapter(): AiProviderAdapter {
  return new GeminiProviderAdapter();
}
