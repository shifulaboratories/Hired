/*
 * Hired's service worker. Three jobs, nothing else:
 *
 *   1. Offline: the screens you opened recently still open with no signal,
 *      as the copy you last saw. Navigations go to the network first and
 *      fall back to that copy, then to /offline.html. Built files under
 *      /_next/static are content-hashed, so they are served from the cache
 *      once fetched. Nothing under /api, no server action and no POST is
 *      ever cached or answered from the cache: offline means read-only.
 *   2. Push: show a notification the instance sent, and open the screen it
 *      points at when tapped.
 *   3. Forgetting: a navigation that lands on /login means the session is
 *      gone, and so are the cached pages. Signing out leaves no copy of
 *      anybody's pipeline in this browser.
 *
 * Plain JavaScript in public/ on purpose: it is served as-is at /sw.js so its
 * scope is the whole app, and it has no build step to go stale behind.
 * Bump VERSION when this file's behaviour changes; old caches are dropped.
 */
const VERSION = "v1";
const PAGES = `hired-pages-${VERSION}`;
const STATIC = `hired-static-${VERSION}`;
const OFFLINE_URL = "/offline.html";
const MAX_PAGES = 40;
const NETWORK_TIMEOUT_MS = 6000;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(STATIC)
      .then((cache) => cache.addAll([OFFLINE_URL, "/icon-192.png"]))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((key) => key.startsWith("hired-") && key !== PAGES && key !== STATIC).map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

/** Never cached, never served from cache. */
function bypass(url) {
  return (
    url.pathname.startsWith("/api/") ||
    url.pathname.startsWith("/print/") ||
    url.pathname === "/sw.js" ||
    url.searchParams.has("_rsc")
  );
}

async function trimPages() {
  const cache = await caches.open(PAGES);
  const keys = await cache.keys();
  for (const request of keys.slice(0, Math.max(0, keys.length - MAX_PAGES))) await cache.delete(request);
}

async function forgetPages() {
  await caches.delete(PAGES);
}

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout")), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

async function navigate(request) {
  try {
    const response = await withTimeout(fetch(request), NETWORK_TIMEOUT_MS);
    const landed = new URL(response.url || request.url);
    if (landed.pathname === "/login" || landed.pathname === "/setup") {
      await forgetPages();
    } else if (response.ok && response.type === "basic") {
      const cache = await caches.open(PAGES);
      await cache.put(request.url.split("#")[0], response.clone());
      trimPages();
    }
    return response;
  } catch {
    const cached = await caches.match(request.url.split("#")[0], { cacheName: PAGES });
    if (cached) return cached;
    return (await caches.match(OFFLINE_URL)) || new Response("Offline", { status: 503 });
  }
}

async function staticAsset(request) {
  const cached = await caches.match(request, { cacheName: STATIC });
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) (await caches.open(STATIC)).put(request, response.clone());
  return response;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || bypass(url)) return;
  if (request.mode === "navigate") {
    event.respondWith(navigate(request));
    return;
  }
  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(staticAsset(request));
  }
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "forget") event.waitUntil(forgetPages());
});

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: "Hired", body: event.data ? event.data.text() : "" };
  }
  event.waitUntil(
    self.registration.showNotification(data.title || "Hired", {
      body: data.body || "",
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      tag: data.tag || undefined,
      data: { url: data.url || "/" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL((event.notification.data && event.notification.data.url) || "/", self.location.origin);
  // Only ever a path on this instance, whatever the payload said.
  const href = target.origin === self.location.origin ? target.href : self.location.origin + "/";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      for (const client of windows) {
        if ("focus" in client && new URL(client.url).origin === self.location.origin) {
          client.navigate(href);
          return client.focus();
        }
      }
      return self.clients.openWindow(href);
    }),
  );
});
