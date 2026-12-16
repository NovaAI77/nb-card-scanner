/* No Breakers Free Card Scanner: service worker. Makes the app installable and opens it offline.
   Pages load fresh from the network when online (so updates show right away), from the cache when offline.
   It never touches calls to your sheet's script or anything on another site. */
const CACHE = "nbfs-v1";
const SHELL = ["./", "index.html", "help.html", "logo-wordmark.png", "logo-badge.png", "icon-192.png", "icon-512.png", "manifest.webmanifest"];
self.addEventListener("install", e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener("activate", e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", e => {
  const r = e.request;
  if (r.method !== "GET" || new URL(r.url).origin !== location.origin || new URL(r.url).pathname.startsWith("/dev/")) return;   // the test copy is never cached
  e.respondWith(fetch(r).then(res => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(r, copy)); } return res; })
    .catch(() => caches.match(r).then(m => m || (r.mode === "navigate" ? caches.match("index.html") : undefined))));
});
