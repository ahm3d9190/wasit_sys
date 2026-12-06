import { useCallback, useEffect, useState } from "react";
import { apiRequest } from "../lib/api.ts";

export interface BotPresenceTaskItem {
  id: string;
  title: string;
  description: string;
  priority: string;
  status: string;
  dueDate: string;
  entityCode?: string | null;
}

export interface BotPresenceReminderItem {
  id: string;
  titleAr: string;
  bodyAr: string;
  priority: string;
  targetSection?: string | null;
  targetEntityId?: string | null;
}

export interface BotPresenceSnapshot {
  pendingCount: number;
  overdueCount: number;
  completedCount: number;
  unreadNotificationsCount: number;
  tickerItems: Array<{ id: string; textAr: string; tone: "info" | "warn" | "danger" | "success" }>;
  tasks: BotPresenceTaskItem[];
  reminders: BotPresenceReminderItem[];
}

export function useBotLivingPresence(enabled: boolean, isOffline: boolean) {
  const [presence, setPresence] = useState<BotPresenceSnapshot | null>(null);
  const [mutedNonCritical, setMutedNonCritical] = useState<boolean>(() => {
    try {
      return typeof window !== "undefined" && window.localStorage.getItem("wasit_bot_mute_noncritical") === "true";
    } catch {
      return false;
    }
  });
  const [dismissedIds, setDismissedIds] = useState<string[]>([]);

  const toggleMuteNonCritical = useCallback(() => {
    setMutedNonCritical((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem("wasit_bot_mute_noncritical", next ? "true" : "false");
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const dismissTicker = useCallback((id: string) => {
    setDismissedIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
  }, []);

  const refresh = useCallback(async () => {
    if (!enabled || isOffline) return;
    try {
      const res = await apiRequest<BotPresenceSnapshot>("/bot/presence");
      setPresence(res);
    } catch {
      // non-fatal background refresh
    }
  }, [enabled, isOffline]);

  useEffect(() => {
    if (!enabled || isOffline) return;
    void refresh();
    const timer = window.setInterval(() => void refresh(), 45_000);
    return () => window.clearInterval(timer);
  }, [enabled, isOffline, refresh]);

  const activeTickerItems = (presence?.tickerItems || []).filter((item) => {
    if (dismissedIds.includes(item.id)) return false;
    if (mutedNonCritical && item.tone !== "danger") return false;
    return true;
  });

  return {
    presence,
    activeTickerItems,
    mutedNonCritical,
    toggleMuteNonCritical,
    dismissTicker,
    refresh,
  };
}

