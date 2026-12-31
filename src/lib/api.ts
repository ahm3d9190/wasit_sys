import { getReadCache, invalidateReadCachePrefix, putReadCache, type OfflineQueueItem } from "./offlineDb.ts";
import { syncManager } from "./syncManager.ts";
import { reportClientTelemetryError } from "../core/telemetry/errorTracker.ts";
import {
  WASIT_DATA_MUTATED_EVENT,
  markLocalMutation,
  type DataMutationDetail,
} from "./syncEvents.ts";
import { inferSyncScopeFromPath, syncBus } from "./syncBus.ts";

export { WASIT_DATA_MUTATED_EVENT, type DataMutationDetail };
const MUTATION_CHANNEL_NAME = "wasit_erp_realtime_sync";
let mutationChannel: BroadcastChannel | null = null;

function getMutationChannel(): BroadcastChannel | null {
  if (typeof window === "undefined" || typeof BroadcastChannel === "undefined") return null;
  if (!mutationChannel) {
    try {
      mutationChannel = new BroadcastChannel(MUTATION_CHANNEL_NAME);
      mutationChannel.onmessage = (ev: MessageEvent<DataMutationDetail>) => {
        const data = ev.data;
        if (!data || typeof data.path !== "string") return;
        const userId = syncManager.getSnapshot().activeUserId;
        if (userId) {
          const topPrefix = `/${data.path.split("/").filter(Boolean)[0] || ""}`;
          if (topPrefix && topPrefix !== "/") {
            void invalidateReadCachePrefix(userId, topPrefix);
          }
        }
        window.dispatchEvent(
          new CustomEvent<DataMutationDetail>(WASIT_DATA_MUTATED_EVENT, {
            detail: { ...data, crossTab: true },
          })
        );
      };
    } catch {
      mutationChannel = null;
    }
  }
  return mutationChannel;
}

if (typeof window !== "undefined") {
  getMutationChannel();
}

export function emitDataMutation(method: string, path: string): void {
  if (typeof window === "undefined") return;
  const cleanPath = path.split("?")[0];
  if (cleanPath.startsWith("/auth/") || cleanPath.startsWith("/telemetry/")) return;
  const userId = syncManager.getSnapshot().activeUserId;
  if (userId) {
    const topPrefix = `/${cleanPath.split("/").filter(Boolean)[0] || ""}`;
    if (topPrefix && topPrefix !== "/") {
      void invalidateReadCachePrefix(userId, topPrefix);
    }
    if (topPrefix === "/recycle-bin") {
      for (const prefix of ["/requests", "/candidates", "/customers", "/finance", "/documents", "/reports", "/support", "/office"]) {
        void invalidateReadCachePrefix(userId, prefix);
      }
    }
  }
  // Mark this path so the SSE listener skips the echo
  markLocalMutation(method.toUpperCase(), cleanPath);
  syncBus.emit({
    scope: inferSyncScopeFromPath(cleanPath),
    endpoint: cleanPath,
    method: method.toUpperCase(),
  });
  const detail: DataMutationDetail = {
    method: method.toUpperCase(),
    path: cleanPath,
    timestamp: Date.now(),
    crossTab: false,
  };
  window.dispatchEvent(new CustomEvent<DataMutationDetail>(WASIT_DATA_MUTATED_EVENT, { detail }));
  try {
    getMutationChannel()?.postMessage(detail);
  } catch {
    // ignore BroadcastChannel post errors
  }
}

export function subscribeDataMutations(listener: (detail: DataMutationDetail) => void): () => void {
  if (typeof window === "undefined") return () => {};
  const handler = (ev: Event) => {
    const custom = ev as CustomEvent<DataMutationDetail>;
    if (custom.detail) listener(custom.detail);
  };
  window.addEventListener(WASIT_DATA_MUTATED_EVENT, handler);
  return () => window.removeEventListener(WASIT_DATA_MUTATED_EVENT, handler);
}

export class ApiError extends Error {
  status: number;
  code?: string;
  fieldErrors?: Record<string, string>;

  constructor(message: string, status: number, code?: string, fieldErrors?: Record<string, string>) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.fieldErrors = fieldErrors;
  }
}

export class OfflineQueuedError extends ApiError {
  queueItem: OfflineQueueItem;

  constructor(queueItem: OfflineQueueItem, lang: "ar" | "en") {
    super(
      lang === "ar"
        ? `تم حفظ العملية محلياً («${queueItem.labelAr}») وستتم مزامنتها تلقائياً عند عودة الاتصال`
        : `Saved offline ("${queueItem.labelEn}") — will sync automatically when connection returns`,
      202,
      "OFFLINE_QUEUED"
    );
    this.name = "OfflineQueuedError";
    this.queueItem = queueItem;
  }
}

export function isOfflineQueuedError(err: unknown): err is OfflineQueuedError {
  return err instanceof OfflineQueuedError || (err instanceof ApiError && err.code === "OFFLINE_QUEUED");
}

const SESSION_STORAGE_KEY = "wasit_session_token";
const CSRF_STORAGE_KEY = "wasit_csrf_token";

let inMemoryCsrfToken: string | null = null;
let inMemorySessionToken: string | null = null;

function readStorageItem(key: string): string | null {
  try {
    if (typeof window !== "undefined" && window.sessionStorage) {
      const val = window.sessionStorage.getItem(key);
      if (val && val.trim()) return val.trim();
    }
  } catch {
    // ignore storage restriction in sandboxed iframes
  }
  return null;
}

function writeStorageItem(key: string, value: string | null): void {
  try {
    if (typeof window !== "undefined" && window.sessionStorage) {
      if (value && value.trim()) {
        window.sessionStorage.setItem(key, value.trim());
      } else {
        window.sessionStorage.removeItem(key);
      }
    }
  } catch {
    // ignore storage restriction in sandboxed iframes
  }
}

function purgeLegacyBrowserTokens(): void {
  try {
    if (typeof window !== "undefined" && window.sessionStorage) {
      window.sessionStorage.removeItem("esnad2_iframe_session");
      window.sessionStorage.removeItem("esnad2_iframe_csrf");
    }
    if (typeof window !== "undefined" && window.localStorage) {
      window.localStorage.removeItem("esnad2_iframe_session");
      window.localStorage.removeItem("esnad2_iframe_csrf");
      window.localStorage.removeItem(SESSION_STORAGE_KEY);
      window.localStorage.removeItem(CSRF_STORAGE_KEY);
    }
  } catch {
    // ignore storage restriction in sandboxed iframes
  }
}
purgeLegacyBrowserTokens();

export function setAuthTokens(sessionToken: string | null, csrfToken: string | null): void {
  inMemorySessionToken = sessionToken ? sessionToken.trim() : null;
  inMemoryCsrfToken = csrfToken ? csrfToken.trim() : null;
  writeStorageItem(SESSION_STORAGE_KEY, inMemorySessionToken);
  writeStorageItem(CSRF_STORAGE_KEY, inMemoryCsrfToken);
  purgeLegacyBrowserTokens();
}

export function setCsrfToken(token: string | null): void {
  inMemoryCsrfToken = token ? token.trim() : null;
  writeStorageItem(CSRF_STORAGE_KEY, inMemoryCsrfToken);
}

export function clearClientAuthTokens(): void {
  inMemorySessionToken = null;
  inMemoryCsrfToken = null;
  writeStorageItem(SESSION_STORAGE_KEY, null);
  writeStorageItem(CSRF_STORAGE_KEY, null);
  purgeLegacyBrowserTokens();
}

export function getSessionToken(): string | null {
  if (inMemorySessionToken) return inMemorySessionToken;
  const stored = readStorageItem(SESSION_STORAGE_KEY);
  if (stored) {
    inMemorySessionToken = stored;
    return stored;
  }
  return null;
}

export function getCsrfToken(): string | null {
  if (inMemoryCsrfToken) return inMemoryCsrfToken;
  const stored = readStorageItem(CSRF_STORAGE_KEY);
  if (stored) {
    inMemoryCsrfToken = stored;
    return stored;
  }
  if (typeof document === "undefined") return null;
  const match = document.cookie
    .split(";")
    .map((c) => c.trim())
    .find((c) => c.startsWith("esnad2_csrf_token="));
  if (!match) return null;
  const fromCookie = decodeURIComponent(match.slice("esnad2_csrf_token=".length));
  if (fromCookie) {
    inMemoryCsrfToken = fromCookie;
  }
  return fromCookie || null;
}

export function generateIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `idem-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

export function getActiveUiLanguage(): "ar" | "en" {
  if (typeof document !== "undefined") {
    const docLang = document.documentElement.lang?.trim().toLowerCase();
    if (docLang === "en" || docLang === "ar") return docLang;
  }
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      const saved = window.localStorage.getItem("esnad2_lang");
      if (saved === "en" || saved === "ar") return saved;
    }
  } catch {
    // ignore storage restriction
  }
  return "ar";
}

// Wire SyncManager callbacks to in-memory token getters cleanly (tokens stay in JS memory only)
syncManager.configure({
  getSessionToken,
  getCsrfToken,
  setCsrfToken,
  getUiLanguage: getActiveUiLanguage,
});

// Safe operational GET endpoints eligible for user-scoped IndexedDB offline read caching
// (never caches auth tokens, active sessions, or sensitive secret paths).
function isCacheableGetPath(path: string): boolean {
  const clean = path.split("?")[0];
  if (
    clean.startsWith("/auth/") ||
    clean.startsWith("/account/") ||
    clean.startsWith("/sync/") ||
    clean.startsWith("/ai/") ||
    clean === "/health"
  ) {
    return false;
  }
  return true;
}

// Mutations that require live connectivity (credentials, destructive account security,
// unmasked passport reveals, large AI/CV parsing) and must NOT be queued offline.
function isQueueableMutationPath(path: string): boolean {
  const clean = path.split("?")[0];
  if (
    clean.startsWith("/auth/") ||
    clean.startsWith("/account/change-password") ||
    clean.startsWith("/account/sessions") ||
    clean.startsWith("/account/close-request") ||
    clean.startsWith("/office/transfer-ownership") ||
    clean.startsWith("/ai/") ||
    /^\/candidates\/[^/]+\/reveal-passport$/.test(clean) ||
    clean === "/candidates/parse-cv" ||
    clean === "/candidates/upload-cv" ||
    clean === "/requests/parse-document" ||
    clean === "/requests/check-conflicts" ||
    clean === "/documents/upload"
  ) {
    return false;
  }
  return true;
}

export async function apiRequest<T>(
  path: string,
  options: {
    method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
    body?: unknown;
    idempotencyKey?: string;
    expectedUpdatedAt?: string;
    offlineLabel?: { ar: string; en: string };
    skipOfflineQueue?: boolean;
    skipOfflineCache?: boolean;
    timeoutMs?: number;
  } = {}
): Promise<T> {
  const method = options.method || "GET";
  const uiLang = getActiveUiLanguage();
  const activeUserId = syncManager.getSnapshot().activeUserId;
  const isBrowserOffline = typeof navigator !== "undefined" && !navigator.onLine;
  const isKnownOffline = isBrowserOffline || syncManager.getSnapshot().isOffline;

  // 1. Offline Fast-Path for cacheable GET views (serves user-scoped IndexedDB cache immediately)
  if (method === "GET" && isKnownOffline && activeUserId && !options.skipOfflineCache && isCacheableGetPath(path)) {
    const cached = await getReadCache(activeUserId, path);
    if (cached) {
      syncManager.markServingCachedData();
      return cached.data as T;
    }
  }

  // Always attach a deterministic Idempotency-Key & client timestamp to queueable mutations
  const isMutating = method !== "GET";
  const canQueueOffline =
    isMutating &&
    !options.skipOfflineQueue &&
    Boolean(activeUserId) &&
    isQueueableMutationPath(path);
  const idempotencyKey =
    options.idempotencyKey || (canQueueOffline ? generateIdempotencyKey() : undefined);

  // 2. Offline Fast-Path for queueable mutations (persist to ordered IndexedDB FIFO queue)
  if (canQueueOffline && isKnownOffline) {
    const queued = await syncManager.enqueueMutation({
      method,
      path,
      body: options.body,
      idempotencyKey: idempotencyKey || generateIdempotencyKey(),
      expectedUpdatedAt: options.expectedUpdatedAt,
      offlineLabel: options.offlineLabel,
    });
    throw new OfflineQueuedError(queued, uiLang);
  }

  const headers: Record<string, string> = {
    Accept: "application/json",
    "Accept-Language": uiLang,
    "X-App-Language": uiLang,
    "X-Requested-With": "XMLHttpRequest",
  };
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  const bearer = getSessionToken();
  if (bearer) {
    headers["Authorization"] = `Bearer ${bearer}`;
  }
  if (isMutating) {
    const csrf = getCsrfToken();
    if (csrf) headers["x-csrf-token"] = csrf;
    headers["X-Client-Timestamp"] = new Date().toISOString();
  }
  if (idempotencyKey) {
    headers["Idempotency-Key"] = idempotencyKey;
  }
  if (options.expectedUpdatedAt) {
    headers["X-Expected-Updated-At"] = options.expectedUpdatedAt;
  }

  const isLongOp =
    path.startsWith("/ai/") ||
    path.includes("upload") ||
    path.includes("parse") ||
    path.includes("import");
  const timeoutMs = options.timeoutMs ?? (isLongOp ? 90_000 : 30_000);
  const cleanPath = path.split("?")[0];
  const isAuthBootstrapGet = method === "GET" && (cleanPath === "/auth/me" || cleanPath === "/sync/ping");
  const maxTransientRetries = method === "GET" && cleanPath !== "/notifications/poll" ? 2 : 0;

  let res!: Response;
  for (let attempt = 0; attempt <= maxTransientRetries; attempt += 1) {
    const controller = new AbortController();
    const timeoutId =
      typeof window !== "undefined"
        ? window.setTimeout(() => controller.abort(), timeoutMs)
        : null;

    try {
      res = await fetch(`/api${path}`, {
        method,
        headers,
        credentials: "include",
        cache: "no-store",
        signal: controller.signal,
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      });

      const isTransientStatus =
        res.status === 408 ||
        res.status === 502 ||
        res.status === 503 ||
        res.status === 504 ||
        (isAuthBootstrapGet && res.status === 500);
      if (isTransientStatus && attempt < maxTransientRetries) {
        await new Promise((resolve) => setTimeout(resolve, 350 * (attempt + 1)));
        continue;
      }
      break;
    } catch (err) {
      const isAbort = err instanceof DOMException && err.name === "AbortError";
      const canRetryTransient =
        attempt < maxTransientRetries &&
        typeof navigator !== "undefined" &&
        navigator.onLine !== false;
      if (canRetryTransient) {
        await new Promise((resolve) => setTimeout(resolve, 350 * (attempt + 1)));
        continue;
      }

      // Network interruption mid-flight: serve IndexedDB cache for GET or queue mutation for POST/PATCH/PUT/DELETE
      if (!isAbort || (typeof navigator !== "undefined" && !navigator.onLine)) {
        syncManager.setNetworkStatus("offline");

        if (method === "GET" && activeUserId && !options.skipOfflineCache && isCacheableGetPath(path)) {
          const cached = await getReadCache(activeUserId, path);
          if (cached) {
            syncManager.markServingCachedData();
            return cached.data as T;
          }
        }

        if (canQueueOffline) {
          const queued = await syncManager.enqueueMutation({
            method,
            path,
            body: options.body,
            idempotencyKey: idempotencyKey || generateIdempotencyKey(),
            expectedUpdatedAt: options.expectedUpdatedAt,
            offlineLabel: options.offlineLabel,
          });
          throw new OfflineQueuedError(queued, uiLang);
        }
      }

      if (isAbort) {
        throw new ApiError(
          uiLang === "ar"
            ? "انتهت مهلة الاتصال بالخادم — يرجى المحاولة مرة أخرى"
            : "Request timed out — please try again",
          408,
          "REQUEST_TIMEOUT"
        );
      }
      throw new ApiError(
        uiLang === "ar"
          ? "تعذر الاتصال بالخادم — تحقق من اتصال الشبكة وحاول مجدداً"
          : "Unable to reach the server — check your connection and try again",
        0,
        "NETWORK_ERROR"
      );
    } finally {
      if (timeoutId !== null) window.clearTimeout(timeoutId);
    }
  }

  // Server responded -> mark online if we previously thought we were offline
  if (syncManager.getSnapshot().isOffline && res.status < 500) {
    syncManager.setNetworkStatus("online");
  }

  const contentType = res.headers.get("content-type") || "";
  if (!res.ok) {
    let errData: { error?: string; code?: string; fieldErrors?: Record<string, string> } = {};
    if (contentType.includes("application/json")) {
      try {
        errData = await res.json();
      } catch {
        // ignore parse failure
      }
    }
    if (res.status === 423 && errData.code === "LICENSE_LOCKED" && typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("wasit:license-locked"));
    }
    if (res.status >= 500) {
      reportClientTelemetryError({
        source: "FRONTEND_API",
        errorType: `Http${res.status}Error`,
        message: errData.error || `API request failed (${method} ${path} -> ${res.status})`,
        filePath: "src/lib/api.ts",
        functionName: "apiRequest",
        route: `${method} /api${path}`,
        meta: { status: res.status, code: errData.code },
      });
    }
    throw new ApiError(
      errData.error ||
        (uiLang === "ar"
          ? `خطأ في الاتصال بالخادم (${res.status})`
          : `Server connection error (${res.status})`),
      res.status,
      errData.code,
      errData.fieldErrors
    );
  }

  if (contentType.includes("application/json")) {
    const parsed = (await res.json()) as T;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const tokenBag = parsed as {
        authenticated?: boolean;
        sessionToken?: string | null;
        csrfToken?: string | null;
      };
      if (tokenBag.authenticated !== false) {
        if (typeof tokenBag.sessionToken === "string" && tokenBag.sessionToken.trim()) {
          setAuthTokens(
            tokenBag.sessionToken,
            typeof tokenBag.csrfToken === "string" && tokenBag.csrfToken.trim()
              ? tokenBag.csrfToken
              : getCsrfToken()
          );
        } else if (typeof tokenBag.csrfToken === "string" && tokenBag.csrfToken.trim()) {
          setCsrfToken(tokenBag.csrfToken);
        }
      }
    }
    if (method === "GET" && activeUserId && !options.skipOfflineCache && isCacheableGetPath(path)) {
      void putReadCache(activeUserId, path, parsed);
    } else if (method !== "GET") {
      emitDataMutation(method, path);
    }
    return parsed;
  }
  const textRes = await res.text();
  if (contentType.includes("text/html") || textRes.trimStart().startsWith("<")) {
    if (method === "GET" && activeUserId && !options.skipOfflineCache && isCacheableGetPath(path)) {
      const cached = await getReadCache(activeUserId, path);
      if (cached) {
        syncManager.markServingCachedData();
        return cached.data as T;
      }
    }
    throw new ApiError(
      uiLang === "ar"
        ? "تعذر الاتصال بالخادم — استجابة غير متوقعة من الواجهة"
        : "Unexpected server response — please check backend status",
      502,
      "UNEXPECTED_HTML_RESPONSE"
    );
  }
  if (method !== "GET") {
    emitDataMutation(method, path);
  }
  return textRes as unknown as T;
}

export async function downloadProtectedFile(apiPath: string, fallbackFileName: string): Promise<void> {
  const headers: Record<string, string> = {};
  const bearer = getSessionToken();
  if (bearer) headers["Authorization"] = `Bearer ${bearer}`;

  const normalizedPath = apiPath.startsWith("/") ? apiPath : `/${apiPath}`;
  const targetUrl = `/api${normalizedPath}`;
  const res = await fetch(targetUrl, {
    method: "GET",
    headers,
    credentials: "include",
  });
  if (!res.ok) {
    const errCt = res.headers.get("content-type") || "";
    console.error("[downloadProtectedFile] HTTP error:", {
      status: res.status,
      url: res.url || targetUrl,
      contentType: errCt,
    });
    let msg = "تعذر تحميل الملف";
    try {
      const json = await res.json();
      if (json.error) msg = json.error;
    } catch {
      // ignore
    }
    throw new ApiError(msg, res.status);
  }
  const rawBlob = await res.blob();
  const exactMime = (res.headers.get("content-type") || rawBlob.type || "application/octet-stream").split(";")[0].trim();
  if (exactMime === "text/html" || exactMime === "application/json") {
    console.error("[downloadProtectedFile] Unexpected content-type:", {
      status: res.status,
      url: res.url || targetUrl,
      contentType: exactMime,
    });
    throw new ApiError("تعذر تحميل الملف: استجابة غير صالحة من الخادم", 500);
  }
  let finalBlob: Blob;

  // Guard against accidental text/base64-prefixed responses
  const rawBuffer = await rawBlob.arrayBuffer();
  const firstBytes = new Uint8Array(rawBuffer.slice(0, 32));
  const headText = new TextDecoder("ascii", { fatal: false }).decode(firstBytes);
  if (headText.startsWith("data:") && headText.includes(";base64,")) {
    const fullText = new TextDecoder("utf-8").decode(rawBuffer);
    const commaIdx = fullText.indexOf(",");
    const b64 = (commaIdx >= 0 ? fullText.slice(commaIdx + 1) : fullText).trim();
    const binStr = atob(b64);
    const bytes = new Uint8Array(binStr.length);
    for (let i = 0; i < binStr.length; i++) {
      bytes[i] = binStr.charCodeAt(i);
    }
    finalBlob = new Blob([bytes], { type: exactMime });
  } else {
    finalBlob = new Blob([rawBuffer], { type: exactMime });
  }

  if (finalBlob.size === 0) {
    throw new ApiError("تعذر تحميل الملف: الملف فارغ أو تالف", 500);
  }

  const url = URL.createObjectURL(finalBlob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fallbackFileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export async function fetchProtectedFileBlob(apiPath: string): Promise<{ blob: Blob; contentType: string }> {
  const headers: Record<string, string> = {};
  const bearer = getSessionToken();
  if (bearer) headers["Authorization"] = `Bearer ${bearer}`;

  const res = await fetch(`/api${apiPath}`, {
    method: "GET",
    headers,
    credentials: "include",
  });
  if (!res.ok) {
    let msg = "تعذر معاينة الملف";
    try {
      const json = await res.json();
      if (json.error) msg = json.error;
    } catch {
      // ignore
    }
    throw new ApiError(msg, res.status);
  }
  const blob = await res.blob();
  const contentType = res.headers.get("content-type") || blob.type || "application/octet-stream";
  return { blob, contentType };
}

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const commaIdx = result.indexOf(",");
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error("تعذر قراءة الملف المحدد"));
    reader.readAsDataURL(file);
  });
}
