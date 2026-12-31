/**
 * Real-Time Sync via Server-Sent Events (SSE).
 *
 * Opens a single persistent `EventSource` connection to `GET /api/events`.
 * When the server broadcasts a data-change event (triggered by another user's
 * mutation), this module dispatches the existing `WASIT_DATA_MUTATED_EVENT`
 * custom event so every view that subscribes via `subscribeDataMutations()`
 * reloads automatically — zero manual F5.
 *
 * Features:
 * - Auto-reconnect with exponential backoff (1s → 2s → 4s → 8s, capped at 30s)
 * - Deduplication: ignores events for paths that the current tab already emitted
 * - Cross-tab aware: won't double-fire if BroadcastChannel already delivered it
 */

import { getSessionToken } from "./api.ts";
import { inferSyncScopeFromPath, syncBus } from "./syncBus.ts";
import {
  WASIT_SSE_DATA_EVENT,
  clearLocalMutations,
  isRecentLocalMutation,
  markLocalMutation,
} from "./syncEvents.ts";

export { WASIT_SSE_DATA_EVENT, markLocalMutation };

interface SseDataChangeEvent {
  scope: string;
  method: string;
  path: string;
  timestamp: string;
}

let eventSource: EventSource | null = null;
let reconnectTimeout: ReturnType<typeof setTimeout> | null = null;
let reconnectDelay = 1000;
let isConnected = false;
let isDestroyed = false;

function handleSseMessage(event: MessageEvent) {
  try {
    const data = JSON.parse(event.data) as SseDataChangeEvent;
    if (!data || typeof data.path !== "string") return;

    // Skip if this was our own mutation (already handled locally)
    if (isRecentLocalMutation(data.method, data.path)) return;

    syncBus.emit({
      scope: inferSyncScopeFromPath(data.path),
      endpoint: data.path,
      method: data.method,
      fromServer: true,
    });

    // Dispatch the same event that emitDataMutation uses
    window.dispatchEvent(
      new CustomEvent(WASIT_SSE_DATA_EVENT, {
        detail: {
          method: data.method,
          path: data.path,
          timestamp: Date.now(),
          crossTab: false,
          fromSse: true,
        },
      })
    );
  } catch {
    // ignore malformed SSE data
  }
}

function connect() {
  if (isDestroyed || typeof window === "undefined") return;
  if (eventSource) {
    try {
      eventSource.close();
    } catch {
      // ignore
    }
  }

  // Build EventSource URL; attach bearer token if in memory, otherwise rely on HttpOnly session cookie
  const token = getSessionToken();
  const url = token ? `/api/events?token=${encodeURIComponent(token)}` : "/api/events";
  eventSource = new EventSource(url, { withCredentials: true });

  eventSource.onopen = () => {
    isConnected = true;
    reconnectDelay = 1000; // reset backoff on successful connection
  };

  eventSource.onmessage = handleSseMessage;

  eventSource.onerror = () => {
    isConnected = false;
    eventSource?.close();
    eventSource = null;
    scheduleReconnect();
  };
}

function scheduleReconnect() {
  if (isDestroyed) return;
  if (reconnectTimeout) clearTimeout(reconnectTimeout);
  reconnectTimeout = setTimeout(() => {
    reconnectTimeout = null;
    connect();
  }, reconnectDelay);
  reconnectDelay = Math.min(reconnectDelay * 2, 30_000);
}

/** Start the SSE connection. Call once after login. */
export function startRealtimeSync(): void {
  isDestroyed = false;
  connect();
}

/** Stop the SSE connection. Call on logout. */
export function stopRealtimeSync(): void {
  isDestroyed = true;
  isConnected = false;
  if (reconnectTimeout) {
    clearTimeout(reconnectTimeout);
    reconnectTimeout = null;
  }
  if (eventSource) {
    try {
      eventSource.close();
    } catch {
      // ignore
    }
    eventSource = null;
  }
  clearLocalMutations();
}

export function isRealtimeSyncConnected(): boolean {
  return isConnected;
}
