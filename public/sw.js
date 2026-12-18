const CACHE_NAME = "wasit-erp-static-v2";
const STATIC_SHELL_URLS = [
  "/manifest.webmanifest",
  "/brand/wasit/wasit-ai-icon.png",
  "/brand/wasit/wasit-logo-light.png",
  "/brand/wasit/wasit-logo-dark.png",
];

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
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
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
