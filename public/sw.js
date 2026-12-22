// Project code: documents the responsibility of public/sw.js.
const CACHE_NAME = "qa-tool-shell-v5";
const APP_SHELL = ["/offline.html", "/logo.png", "/favicon.ico", "/android-chrome-192x192.png", "/android-chrome-512x512.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))))
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);

  if (request.method !== "GET" || url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(async () => {
        const offlinePage = await caches.match("/offline.html");
        return offlinePage ?? Response.error();
      })
    );
    return;
  }

  // Never cache authenticated React Server Component payloads or other dynamic
  // application reads. Cache API keys are URL-centric and are not a safe
  // boundary for user-specific router state.
  const isRscRequest =
    url.searchParams.has("_rsc") || request.headers.get("RSC") === "1";
  const isImmutableAsset =
    url.pathname.startsWith("/_next/static/") ||
    url.pathname === "/logo.png" ||
    url.pathname === "/favicon.ico" ||
    url.pathname === "/android-chrome-192x192.png" ||
    url.pathname === "/android-chrome-512x512.png";
  if (isRscRequest || !isImmutableAsset) return;

  event.respondWith(caches.match(request).then((cached) => cached ?? fetch(request)));
});
