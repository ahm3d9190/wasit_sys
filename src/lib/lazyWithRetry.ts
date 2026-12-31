import { lazy, type ComponentType, type LazyExoticComponent } from "react";

const RELOAD_GUARD_KEY = "wasit_chunk_reload_guard_v1";
const RELOAD_COOLDOWN_MS = 60_000;

export function isDynamicImportError(err: unknown): boolean {
  if (!err) return false;
  const message =
    err instanceof Error
      ? `${err.name}: ${err.message}`
      : typeof err === "string"
        ? err
        : String(err);

  return (
    /Failed to fetch dynamically imported module/i.test(message) ||
    /Importing a module script failed/i.test(message) ||
    /error loading dynamically imported module/i.test(message) ||
    /Loading chunk [\w-]+ failed/i.test(message) ||
    /ChunkLoadError/i.test(message) ||
    /Unable to preload CSS/i.test(message) ||
    /dynamically imported module/i.test(message)
  );
}

function clearStaticCachesBestEffort(): void {
  if (typeof window === "undefined" || !("caches" in window)) return;
  try {
    void window.caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith("wasit-erp-static"))
            .map((k) => window.caches.delete(k))
        )
      )
      .catch(() => undefined);
  } catch {
    // Ignore storage access restrictions
  }
}

/**
 * Triggers a single safe page reload when a new deployment invalidates old chunk hashes.
 * Uses sessionStorage cooldown guard to guarantee infinite reload loops never occur.
 */
export function triggerSingleVersionReload(): boolean {
  if (typeof window === "undefined") return false;
  const currentLocationKey = `${window.location.pathname}${window.location.search}`;
  const now = Date.now();

  try {
    const raw = window.sessionStorage.getItem(RELOAD_GUARD_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { ts?: number; loc?: string };
      if (
        typeof parsed.ts === "number" &&
        now - parsed.ts < RELOAD_COOLDOWN_MS &&
        parsed.loc === currentLocationKey
      ) {
        return false;
      }
    }
    window.sessionStorage.setItem(
      RELOAD_GUARD_KEY,
      JSON.stringify({ ts: now, loc: currentLocationKey })
    );
  } catch {
    // If sessionStorage is blocked (e.g. strict privacy iframe), fall back to window.name guard
    if (typeof window.name === "string" && window.name.includes("wasit_reloaded_once=1")) {
      return false;
    }
    try {
      window.name = `${window.name || ""};wasit_reloaded_once=1`;
    } catch {
      return false;
    }
  }

  clearStaticCachesBestEffort();
  window.location.reload();
  return true;
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function safeDynamicImport<T>(
  importer: () => Promise<T>,
  chunkName?: string
): Promise<T> {
  const retryDelaysMs = [250, 600];
  let lastError: unknown;

  for (let attempt = 0; attempt <= retryDelaysMs.length; attempt += 1) {
    try {
      return await importer();
    } catch (err) {
      lastError = err;
      if (!isDynamicImportError(err)) {
        throw err;
      }
      if (attempt < retryDelaysMs.length) {
        await wait(retryDelaysMs[attempt]);
        continue;
      }
    }
  }

  if (triggerSingleVersionReload()) {
    // Keep Suspense fallback mounted cleanly while browser navigates to fresh index.html
    return new Promise<T>(() => undefined);
  }

  if (lastError instanceof Error) {
    if (chunkName && !lastError.message.includes(chunkName)) {
      lastError.message = `${lastError.message} (${chunkName})`;
    }
    throw lastError;
  }
  throw new Error(`Failed to fetch dynamically imported module${chunkName ? ` (${chunkName})` : ""}`);
}

export function lazyWithRetry<T extends ComponentType<any>>(
  importer: () => Promise<{ default: T }>,
  chunkName?: string
): LazyExoticComponent<T> {
  return lazy(() => safeDynamicImport(importer, chunkName));
}

export function installVitePreloadErrorHandler(): () => void {
  if (typeof window === "undefined") return () => undefined;
  const onPreloadError = (event: Event) => {
    event.preventDefault();
    triggerSingleVersionReload();
  };
  window.addEventListener("vite:preloadError", onPreloadError);
  return () => {
    window.removeEventListener("vite:preloadError", onPreloadError);
  };
}
