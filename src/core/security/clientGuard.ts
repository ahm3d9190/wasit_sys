/**
 * Client-Side Anti-Inspection & Source Code Protection Guard
 * Intercepts contextmenu (right-click) and DevTools shortcuts (F12, Ctrl+Shift+I/J/C,
 * Ctrl+U, Cmd+Option+I/J/C/U) across agency UI when enabled from the isolated Developer Portal.
 */

export const SECURITY_GUARD_TOAST_AR =
  "تنبيه أمني: تم تعطيل قائمة الزر الأيمن وأدوات المطور (F12) لحماية أمان النظام وخصوصية بيانات المكتب.";

export interface ClientGuardOptions {
  isEnabled: () => boolean;
  onBlocked: (message: string) => void;
  throttleMs?: number;
}

export function isInspectionShortcut(event: KeyboardEvent): boolean {
  const key = (event.key || "").toUpperCase();
  const code = event.code || "";

  // F12
  if (key === "F12" || code === "F12") return true;

  // Windows / Linux: Ctrl+Shift+I / J / C / K
  if (
    event.ctrlKey &&
    event.shiftKey &&
    (["I", "J", "C", "K"].includes(key) || ["KeyI", "KeyJ", "KeyC", "KeyK"].includes(code))
  ) {
    return true;
  }

  // macOS: Cmd+Option+I / J / C / U (also check physical key code because Option+key yields special chars)
  if (
    event.metaKey &&
    event.altKey &&
    (["I", "J", "C", "U"].includes(key) || ["KeyI", "KeyJ", "KeyC", "KeyU"].includes(code))
  ) {
    return true;
  }

  // View Source: Ctrl+U / Cmd+U
  if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && (key === "U" || code === "KeyU")) {
    return true;
  }

  return false;
}

function isEditableContextTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
    return !(target as HTMLInputElement | HTMLTextAreaElement).readOnly;
  }
  return target.isContentEditable;
}

export function installClientSecurityGuard(options: ClientGuardOptions): () => void {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return () => {};
  }

  const throttleMs = options.throttleMs ?? 2500;
  let lastNotifiedAt = 0;

  const notifyOnce = () => {
    const now = Date.now();
    if (now - lastNotifiedAt >= throttleMs) {
      lastNotifiedAt = now;
      options.onBlocked(SECURITY_GUARD_TOAST_AR);
    }
  };

  const handleContextMenu = (event: MouseEvent) => {
    if (!options.isEnabled()) return;
    if (isEditableContextTarget(event.target)) return;
    event.preventDefault();
    event.stopPropagation();
    notifyOnce();
  };

  const handleKeyDown = (event: KeyboardEvent) => {
    if (!options.isEnabled()) return;
    if (isInspectionShortcut(event)) {
      event.preventDefault();
      event.stopPropagation();
      notifyOnce();
    }
  };

  document.addEventListener("contextmenu", handleContextMenu, { capture: true });
  window.addEventListener("keydown", handleKeyDown, { capture: true });

  return () => {
    document.removeEventListener("contextmenu", handleContextMenu, { capture: true });
    window.removeEventListener("keydown", handleKeyDown, { capture: true });
  };
}
