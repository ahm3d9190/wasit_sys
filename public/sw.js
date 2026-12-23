const CACHE_NAME = "wasit-erp-static-v3";
const STATIC_SHELL_URLS = [
  "/manifest.webmanifest",
  "/brand/wasit/wasit-ai-icon.png",
  "/brand/wasit/wasit-logo-light.png",
  "/brand/wasit/wasit-logo-dark.png",
];

const DEFAULT_ICON = "/brand/wasit/wasit-ai-icon.png";
const DEFAULT_BADGE = "/brand/wasit/wasit-ai-icon.png";

function toSafeSameOriginPath(rawUrl) {
  if (typeof rawUrl !== "string" || !rawUrl.trim()) return "/?section=notifications";
  const trimmed = rawUrl.trim();
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed, self.location.origin);
    if (parsed.origin === self.location.origin) {
      return `${parsed.pathname}${parsed.search}${parsed.hash}`;
    }
  } catch {
    // ignore invalid URLs
  }
  return "/?section=notifications";
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(STATIC_SHELL_URLS))
      .catch(() => undefined)
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("push", (event) => {
  let payload = {};
  if (event.data) {
    try {
      payload = event.data.json() || {};
    } catch {
      try {
        payload = { body: event.data.text() };
      } catch {
        payload = {};
      }
    }
  }

  const title =
    typeof payload.title === "string" && payload.title.trim()
      ? payload.title.trim().slice(0, 120)
      : "وسيط التعاون للاستقدام";
  const body =
    typeof payload.body === "string" && payload.body.trim()
      ? payload.body.trim().slice(0, 260)
      : "لديك تنبيه جديد داخل النظام.";

  const tag =
    typeof payload.tag === "string" && payload.tag.trim()
      ? payload.tag.trim().slice(0, 80)
      : "wasit-general";
  const silent = Boolean(payload.silent);
  const renotify = silent ? false : Boolean(payload.renotify);
  const safeUrl = toSafeSameOriginPath(payload.url || (payload.data && payload.data.url));

  const actions = Array.isArray(payload.actions)
    ? payload.actions
        .filter((a) => a && typeof a.action === "string" && typeof a.title === "string")
        .slice(0, 2)
        .map((a) => ({ action: a.action, title: a.title.slice(0, 32) }))
    : [
        { action: "open", title: "فتح" },
        { action: "dismiss", title: "تجاهل" },
      ];

  const options = {
    body,
    icon: typeof payload.icon === "string" && payload.icon.startsWith("/") ? payload.icon : DEFAULT_ICON,
    badge: typeof payload.badge === "string" && payload.badge.startsWith("/") ? payload.badge : DEFAULT_BADGE,
    tag,
    renotify,
    silent,
    dir: payload.dir === "ltr" ? "ltr" : "rtl",
    lang: payload.lang === "en" ? "en" : "ar",
    requireInteraction: Boolean(payload.requireInteraction),
    timestamp: typeof payload.timestamp === "number" ? payload.timestamp : Date.now(),
    actions,
    data: {
      url: safeUrl,
      eventKey: typeof payload.eventKey === "string" ? payload.eventKey : null,
      notificationId: typeof payload.notificationId === "string" ? payload.notificationId : null,
    },
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();

  if (event.action === "dismiss") {
    return;
  }

  const rawTargetUrl = (event.notification && event.notification.data && event.notification.data.url) || "/?section=notifications";
  const targetPath = toSafeSameOriginPath(rawTargetUrl);
  const fullTargetUrl = new URL(targetPath, self.location.origin).toString();

  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then(async (windowClients) => {
        for (const client of windowClients) {
          if (!client.url || !client.url.startsWith(self.location.origin)) continue;
          try {
            if ("focus" in client) await client.focus();
            client.postMessage({
              type: "WASIT_PUSH_NAVIGATE",
              url: targetPath,
            });
            return;
          } catch {
            // fallback to navigate/openWindow
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(fullTargetUrl);
        }
      })
  );
});

self.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((windowClients) => {
        for (const client of windowClients) {
          try {
            client.postMessage({ type: "WASIT_PUSH_RESUBSCRIBE" });
          } catch {
            // ignore
          }
        }
      })
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  // Never cache authenticated API, SSE, auth endpoints, or hashed Vite assets
  if (
    url.origin !== self.location.origin ||
    url.pathname.startsWith("/api/") ||
    url.pathname.startsWith("/assets/")
  ) {
    return;
  }

  // Network-first for HTML navigations / root shell so new Vercel deploys are picked up immediately
  if (req.mode === "navigate" || url.pathname === "/" || url.pathname === "/index.html") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.status === 200 && res.type === "basic") {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => undefined);
          }
          return res;
        })
        .catch(() => caches.match(req))
    );
    return;
  }

  // Only cache non-hashed static brand images, icons, fonts, and manifest
  const isStaticBrandAsset = /\.(png|jpg|jpeg|webp|svg|ico|woff2?|webmanifest)$/i.test(
    url.pathname
  );
  if (!isStaticBrandAsset) return;

  event.respondWith(
    caches.match(req).then((cached) => {
      const fetchPromise = fetch(req)
        .then((res) => {
          if (res && res.status === 200 && res.type === "basic") {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => undefined);
          }
          return res;
        })
        .catch(() => cached);
      return cached || fetchPromise;
    })
  );
});
