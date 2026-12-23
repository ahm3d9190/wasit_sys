import { useEffect, useRef } from "react";
import { syncBus, type SyncScope } from "../lib/syncBus.ts";

export interface UseAutoSyncOptions {
  /** Background polling interval while tab is visible (default: 10000ms) */
  intervalMs?: number;
  /** Disable auto-sync conditionally (e.g. when unauthenticated) */
  enabled?: boolean;
}

/**
 * Layer 3 Reusable Auto-Sync Hook (`useAutoSync`).
 *
 * Keeps a view silently synchronized across:
 * 1. Central `syncBus` mutations (same tab, other tabs, and server SSE push)
 * 2. Window focus & tab visibility return
 * 3. Browser network reconnect (`online`)
 * 4. Visibility-aware silent background interval (10s while visible)
 *
 * Duplicate/overlapping requests are prevented automatically.
 */
export function useAutoSync(
  refetchFn: () => Promise<void> | void,
  scopes: SyncScope[] = ["all"],
  options: UseAutoSyncOptions = {}
): void {
  const { intervalMs = 10_000, enabled = true } = options;

  const refetchRef = useRef(refetchFn);
  refetchRef.current = refetchFn;

  const inFlightRef = useRef(false);
  const lastRunAtRef = useRef(0);
  const scopesKey = scopes.join(",");

  useEffect(() => {
    if (!enabled || typeof window === "undefined") return;

    const scopeSet = new Set<string>(scopesKey.split(",").filter(Boolean));
    const listenAll = scopeSet.size === 0 || scopeSet.has("all");

    const triggerSilentSync = (force = false) => {
      if (inFlightRef.current) return;
      const now = Date.now();
      if (!force && now - lastRunAtRef.current < 800) return;

      inFlightRef.current = true;
      lastRunAtRef.current = now;
      Promise.resolve()
        .then(() => refetchRef.current())
        .catch(() => {
          // silent background sync must never surface unhandled rejections
        })
        .finally(() => {
          inFlightRef.current = false;
        });
    };

    const unsubBus = syncBus.subscribe((event) => {
      if (listenAll || event.scope === "all" || scopeSet.has(event.scope)) {
        triggerSilentSync(true);
      }
    });

    const onFocus = () => {
      if (document.visibilityState === "visible") {
        triggerSilentSync();
      }
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        triggerSilentSync();
      }
    };

    const onOnline = () => {
      triggerSilentSync(true);
    };

    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("online", onOnline);

    const intervalId =
      intervalMs > 0
        ? window.setInterval(() => {
            if (document.visibilityState === "visible") {
              triggerSilentSync();
            }
          }, intervalMs)
        : null;

    return () => {
      unsubBus();
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("online", onOnline);
      if (intervalId !== null) window.clearInterval(intervalId);
    };
  }, [enabled, intervalMs, scopesKey]);
}

