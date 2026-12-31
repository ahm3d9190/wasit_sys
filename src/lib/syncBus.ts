/**
 * Central Sync Bus (`syncBus`) for WASIT ERP.
 *
 * Layer 1 of the 3-layer automatic silent synchronization engine:
 * - In-memory event emitter for instant intra-tab propagation
 * - BroadcastChannel("wasit-live-sync") for instant cross-tab propagation
 * - 150ms per-scope debounce so burst mutations collapse into a single silent refetch
 */

export type SyncScope =
  | "all"
  | "dashboard"
  | "office"
  | "employees"
  | "roles"
  | "candidates"
  | "customers"
  | "requests"
  | "matching"
  | "offers"
  | "reservations"
  | "interviews"
  | "procedures"
  | "finance"
  | "reports"
  | "notifications"
  | "reminders"
  | "settings"
  | "recycle-bin"
  | "support"
  | "documents";

export interface SyncBusEvent {
  scope: SyncScope | string;
  endpoint: string;
  method?: string;
  timestamp: number;
  crossTab?: boolean;
  fromServer?: boolean;
}

type SyncListener = (event: SyncBusEvent) => void;

const CHANNEL_NAME = "wasit-live-sync";
const DEBOUNCE_MS = 150;

class WasitSyncBus {
  private listeners = new Set<SyncListener>();
  private channel: BroadcastChannel | null = null;
  private debounceTimers = new Map<string, ReturnType<typeof setTimeout>>();

  constructor() {
    if (typeof window !== "undefined" && typeof BroadcastChannel !== "undefined") {
      try {
        this.channel = new BroadcastChannel(CHANNEL_NAME);
        this.channel.onmessage = (ev: MessageEvent<SyncBusEvent>) => {
          const data = ev.data;
          if (!data || typeof data.endpoint !== "string") return;
          this.dispatchToListeners({ ...data, crossTab: true });
        };
      } catch {
        this.channel = null;
      }
    }
  }

  private dispatchToListeners(event: SyncBusEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch {
        // isolate subscriber errors
      }
    }
  }

  /**
   * Emit a sync event immediately with zero artificial delay
   * and broadcast to all other open browser tabs.
   */
  emit(partial: Omit<SyncBusEvent, "timestamp"> & { timestamp?: number }): void {
    if (typeof window === "undefined") return;
    const event: SyncBusEvent = {
      ...partial,
      timestamp: partial.timestamp ?? Date.now(),
    };
    this.dispatchToListeners(event);
    if (!event.crossTab && this.channel) {
      try {
        this.channel.postMessage(event);
      } catch {
        // ignore BroadcastChannel errors
      }
    }
  }

  subscribe(listener: SyncListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}

export const syncBus = new WasitSyncBus();

/**
 * Derive a normalized SyncScope from an API endpoint path.
 */
export function inferSyncScopeFromPath(path: string): SyncScope {
  const clean = path.split("?")[0].toLowerCase();
  const seg = clean.split("/").filter(Boolean)[0] || "";
  if (seg === "dashboard") return "dashboard";
  if (seg === "office" || seg === "employees" || seg === "roles") return "office";
  if (seg === "candidates" || seg === "public") return "candidates";
  if (seg === "customers") return "customers";
  if (seg === "requests") return "requests";
  if (seg === "offers" || seg === "reservations" || seg === "matching") return "matching";
  if (seg === "interviews") return "interviews";
  if (seg === "procedures") return "procedures";
  if (seg === "finance") return "finance";
  if (seg === "reports") return "reports";
  if (seg === "notifications" || seg === "reminders") return "notifications";
  if (seg === "account" || seg === "settings") return "settings";
  if (seg === "recycle-bin") return "recycle-bin";
  if (seg === "support") return "support";
  if (seg === "documents") return "documents";
  return "all";
}

