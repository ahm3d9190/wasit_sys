import { apiRequest } from "./api.ts";
import type { PushSubscriptionSummary } from "../shared/types.ts";

export type PushSupportState =
  | "supported"
  | "unsupported"
  | "incognito"
  | "granted"
  | "denied"
  | "default";

export interface PushClientStatus {
  browserSupported: boolean;
  permission: NotificationPermission | "unsupported";
  isIncognitoLikely: boolean;
  vapidConfigured: boolean;
  enabledGlobally: boolean;
  currentDeviceSubscribed: boolean;
  currentEndpoint: string | null;
  subscriptions: PushSubscriptionSummary[];
}

export interface PushTestResult {
  success: boolean;
  message: string;
  result?: {
    ruleEnabled: boolean;
    recipientCount: number;
    inAppCreated: number;
    push: {
      configured: boolean;
      enabledGlobally: boolean;
      attempted: number;
      sent: number;
      failed: number;
      cleanedUp: number;
      skippedDuplicate: number;
    };
  };
}

export function isWebPushSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

/**
 * Best-effort Incognito / Private browsing check.
 * Never throws; returns false when storage estimation is unavailable.
 */
export async function detectIncognitoLikely(): Promise<boolean> {
  try {
    if (typeof navigator === "undefined" || !navigator.storage?.estimate) {
      return false;
    }
    const est = await navigator.storage.estimate();
    const quota = est.quota ?? 0;
    // Chrome/Chromium Incognito typically caps temporary quota very low (< 250 MB)
    if (quota > 0 && quota < 250 * 1024 * 1024) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export async function ensureServiceWorkerRegistration(): Promise<ServiceWorkerRegistration> {
  const existing = await navigator.serviceWorker.getRegistration("/");
  if (existing) {
    return existing;
  }
  return navigator.serviceWorker.register("/sw.js", { scope: "/" });
}

export async function fetchPushClientStatus(): Promise<PushClientStatus> {
  const browserSupported = isWebPushSupported();
  const permission: NotificationPermission | "unsupported" = browserSupported
    ? Notification.permission
    : "unsupported";
  const isIncognitoLikely = browserSupported ? await detectIncognitoLikely() : false;

  const serverData = await apiRequest<{
    configured: boolean;
    enabledGlobally: boolean;
    subscriptions: PushSubscriptionSummary[];
  }>("/push/subscriptions/me");

  let currentEndpoint: string | null = null;
  let currentDeviceSubscribed = false;
  if (browserSupported) {
    try {
      const reg = await navigator.serviceWorker.getRegistration("/");
      const sub = await reg?.pushManager.getSubscription();
      if (sub?.endpoint) {
        currentEndpoint = sub.endpoint;
        currentDeviceSubscribed = true;
      }
    } catch {
      currentEndpoint = null;
      currentDeviceSubscribed = false;
    }
  }

  return {
    browserSupported,
    permission,
    isIncognitoLikely,
    vapidConfigured: Boolean(serverData.configured),
    enabledGlobally: Boolean(serverData.enabledGlobally),
    currentDeviceSubscribed,
    currentEndpoint,
    subscriptions: serverData.subscriptions || [],
  };
}

/**
 * Requests permission ONLY when invoked from an explicit user gesture (button/toggle click).
 */
export async function enableDesktopPushOnUserGesture(): Promise<{
  ok: boolean;
  reason?: string;
  subscription?: PushSubscriptionSummary;
}> {
  if (!isWebPushSupported()) {
    return { ok: false, reason: "UNSUPPORTED" };
  }

  const keyResp = await apiRequest<{
    configured: boolean;
    enabledGlobally: boolean;
    publicKey: string | null;
  }>("/push/public-key");

  if (!keyResp.configured || !keyResp.publicKey) {
    return { ok: false, reason: "VAPID_UNCONFIGURED" };
  }
  if (!keyResp.enabledGlobally) {
    return { ok: false, reason: "DISABLED_GLOBALLY" };
  }

  // Request browser permission explicitly inside user gesture flow
  let permission: NotificationPermission = Notification.permission;
  if (permission === "default") {
    permission = await Notification.requestPermission();
  }
  if (permission !== "granted") {
    return { ok: false, reason: permission === "denied" ? "DENIED" : "DISMISSED" };
  }

  try {
    const reg = await ensureServiceWorkerRegistration();
    const readyReg = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<ServiceWorkerRegistration>((resolve) =>
        window.setTimeout(() => resolve(reg), 2500)
      ),
    ]);

    let sub = await readyReg.pushManager.getSubscription();
    if (!sub) {
      sub = await readyReg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(keyResp.publicKey) as BufferSource,
      });
    }

    const json = sub.toJSON();
    if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
      return { ok: false, reason: "INVALID_SUBSCRIPTION" };
    }

    const saved = await apiRequest<{
      success: boolean;
      subscription: PushSubscriptionSummary;
    }>("/push/subscribe", {
      method: "POST",
      body: {
        endpoint: json.endpoint,
        keys: {
          p256dh: json.keys.p256dh,
          auth: json.keys.auth,
        },
      },
    });

    return { ok: true, subscription: saved.subscription };
  } catch {
    const incognito = await detectIncognitoLikely();
    return { ok: false, reason: incognito ? "INCOGNITO_BLOCKED" : "SUBSCRIBE_FAILED" };
  }
}

export async function disableCurrentDesktopPushDevice(): Promise<boolean> {
  if (!isWebPushSupported()) return false;
  let endpoint: string | undefined;
  try {
    const reg = await navigator.serviceWorker.getRegistration("/");
    const sub = await reg?.pushManager.getSubscription();
    if (sub) {
      endpoint = sub.endpoint;
      await sub.unsubscribe();
    }
  } catch {
    // Continue to delete server record if known
  }
  if (!endpoint) return false;

  await apiRequest("/push/unsubscribe", {
    method: "DELETE",
    body: { endpoint },
  });
  return true;
}

export async function removeDesktopPushDeviceById(id: string): Promise<void> {
  await apiRequest("/push/unsubscribe", {
    method: "DELETE",
    body: { id },
  });
}

export async function sendDesktopPushTestNotification(): Promise<PushTestResult> {
  return apiRequest<PushTestResult>("/push/test", { method: "POST" });
}

/**
 * Re-syncs an existing granted push subscription (e.g., after Service Worker pushsubscriptionchange).
 * Never prompts for permission.
 */
export async function resyncGrantedPushSubscriptionSilently(): Promise<void> {
  if (!isWebPushSupported() || Notification.permission !== "granted") return;
  try {
    const keyResp = await apiRequest<{
      configured: boolean;
      enabledGlobally: boolean;
      publicKey: string | null;
    }>("/push/public-key");
    if (!keyResp.configured || !keyResp.enabledGlobally || !keyResp.publicKey) return;

    const reg = await navigator.serviceWorker.getRegistration("/");
    if (!reg) return;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(keyResp.publicKey) as BufferSource,
      });
    }
    const json = sub.toJSON();
    if (json.endpoint && json.keys?.p256dh && json.keys?.auth) {
      await apiRequest("/push/subscribe", {
        method: "POST",
        body: {
          endpoint: json.endpoint,
          keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
        },
      });
    }
  } catch {
    // Silent background resync only
  }
}
