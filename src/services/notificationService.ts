import type { InAppNotification } from "../shared/types.ts";

/**
 * Decoupled Smart Notifications helper service.
 * Filters unread counts, prioritizes urgent items, and respects per-module mute preferences.
 */

export function countUnreadNotifications(notifications: InAppNotification[]): number {
  return notifications.filter((n) => !n.isRead).length;
}

export function isModuleNotificationAllowed(
  moduleKey: string,
  prefs?: { inApp?: boolean; modulePreferences?: Record<string, boolean> }
): boolean {
  if (prefs && prefs.inApp === false) return false;
  if (prefs?.modulePreferences && prefs.modulePreferences[moduleKey] === false) {
    return false;
  }
  return true;
}

export function sortNotificationsByPriority(notifications: InAppNotification[]): InAppNotification[] {
  const priorityWeight: Record<string, number> = {
    URGENT: 3,
    HIGH: 2,
    NORMAL: 1,
    LOW: 0,
  };
  return [...notifications].sort((a, b) => {
    if (a.isRead !== b.isRead) return a.isRead ? 1 : -1;
    const wDiff = (priorityWeight[b.priority] ?? 0) - (priorityWeight[a.priority] ?? 0);
    if (wDiff !== 0) return wDiff;
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  });
}
