// Goals ticket 27: accountability nudges while todalo is closed (Web Push, see src/push.ts).
// Also the app shell (perf/RESULTS.md): the page and its hashed assets come from a cache, so a
// relaunch doesn't wait on the server for index.html (~77 ms p50 from Zurich). The page is
// refreshed in the background for the next launch. API requests and other origins are never touched.

// Control already-open windows at once, so a click can navigate them.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let nudge = {};
  try { nudge = event.data ? event.data.json() : {}; } catch { /* not JSON: show the default title */ }
  // A picture by name only (public/notifications): Chrome on Windows and Android shows it large.
  const image = /^[a-z-]{1,30}$/.test(nudge.image || "") ? `/notifications/${nudge.image}.jpg` : undefined;
  event.waitUntil(self.registration.showNotification(nudge.title || "todalo", { body: nudge.body, tag: nudge.tag, icon: "/notifications/icon.png", image, data: { url: nudge.url || "/today" } }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || "/today", self.location.origin);
  // Same-origin paths only; a payload can never send the window elsewhere.
  if (url.origin !== self.location.origin) return;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const open = windows.find((client) => new URL(client.url).origin === self.location.origin);
    if (!open) return self.clients.openWindow(url.href);
    await open.focus();
    return open.navigate(url.href);
  })());
});

const SHELL = "todalo-shell-v1", ASSETS = "todalo-assets-v1";
const html = (response) => (response.headers.get("content-type") || "").includes("text/html");

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;
  if (request.mode === "navigate") event.respondWith(shell(event));
  else if (url.pathname.startsWith("/assets/")) event.respondWith(asset(request));
});

// Every route is the same single page: serve the cached one now, refresh it behind.
async function shell(event) {
  const cache = await caches.open(SHELL);
  const cached = await cache.match("/");
  const fresh = fetch(event.request).then((response) => {
    if (response.ok && html(response)) void cache.put("/", response.clone());
    return response;
  });
  if (!cached) return fresh;
  event.waitUntil(fresh.catch(() => undefined));
  return cached;
}

// Hashed file names never change content: cache first. (A missing asset can come back as the
// page itself; that is never stored under an asset's name.)
async function asset(request) {
  const cache = await caches.open(ASSETS);
  const hit = await cache.match(request);
  if (hit) return hit;
  const response = await fetch(request);
  if (response.ok && !html(response)) { await cache.put(request, response.clone()); void prune(cache); }
  return response;
}

// ponytail: the newest 300 assets (a few deploys' worth); an LRU if that ever matters.
async function prune(cache) {
  const keys = await cache.keys();
  for (const key of keys.slice(0, Math.max(0, keys.length - 300))) await cache.delete(key);
}
