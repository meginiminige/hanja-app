// Service Worker for 谐声系 Offline Quiz & PWA Support (v32)
const CACHE_NAME = "hanzi-app-v32";
const CORE_ASSETS = [
  "./",
  "./index.html",
  "https://cdn.jsdelivr.net/npm/hanzi-writer@3.5/dist/hanzi-writer.min.js"
];

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => Promise.allSettled(CORE_ASSETS.map(url => cache.add(url))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(
        keys
          .filter(k => k.startsWith("hanzi-app-") && k !== CACHE_NAME)
          .map(k => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  );
});

function fetchWithTimeout(req, ms) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  return fetch(req, { signal: ctrl.signal }).finally(() => clearTimeout(timer));
}

self.addEventListener("fetch", event => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);

  // Never intercept Google Apps Script API calls
  if (url.hostname.includes("script.google.com") || url.hostname.includes("script.googleusercontent.com")) {
    return;
  }

  // Never duplicate HanziWriter stroke JSONs in CacheStorage (already stored in IndexedDB)
  if (url.hostname === "cdn.jsdelivr.net" && url.pathname.includes("hanzi-writer-data")) {
    return;
  }

  // Navigation / index.html: Network-first (3s timeout) with captive-portal guard, fallback to ./index.html
  const isNav = req.mode === "navigate" || (url.origin === self.location.origin && (url.pathname.endsWith("/") || url.pathname.endsWith("/index.html")));
  if (isNav) {
    event.respondWith(
      fetchWithTimeout(req, 3000)
        .then(res => {
          const ct = (res && res.headers && res.headers.get("content-type")) || "";
          if (!res || !res.ok || res.redirected || !ct.toLowerCase().includes("text/html")) {
            throw new Error("INVALID_NAV_RESPONSE");
          }
          const copy1 = res.clone();
          const copy2 = res.clone();
          caches.open(CACHE_NAME).then(c => {
            c.put("./index.html", copy1).catch(() => {});
            c.put("./", copy2).catch(() => {});
          }).catch(() => {});
          return res;
        })
        .catch(() =>
          caches.match("./index.html")
            .then(hit => hit || caches.match("./") || caches.match(req) || Response.error())
        )
    );
    return;
  }

  // Static assets, HanziWriter core library, and Google Fonts: Cache-first, network fallback + dynamic cache
  const isCacheableStatic =
    url.origin === self.location.origin ||
    (url.hostname === "cdn.jsdelivr.net" && url.pathname.includes("hanzi-writer@")) ||
    url.hostname === "fonts.googleapis.com" ||
    url.hostname === "fonts.gstatic.com";

  if (isCacheableStatic) {
    event.respondWith(
      caches.match(req).then(cached => {
        if (cached) return cached;
        return fetch(req).then(res => {
          if (res && !res.redirected && (res.ok || res.type === "opaque")) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then(c => c.put(req, copy)).catch(() => {});
          }
          return res;
        }).catch(() => cached || Response.error());
      })
    );
  }
});
