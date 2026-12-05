importScripts("./panel-cache-version.js");

const prefix = "chitu-panel-";
const cacheName = prefix + PANEL_CACHE_VERSION;
const scope = new URL(self.registration.scope);

function staticURL(input) {
  const url = new URL(input);
  if (url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return;
  const path = url.pathname.slice(scope.pathname.length) || "index.html";
  if (!Object.hasOwn(PANEL_STATIC, path)) return;
  return new URL(path + "?panel-cache=" + PANEL_STATIC[path], scope);
}

let cachePromise;
function releaseCache() {
  if (!cachePromise) cachePromise = caches.open(cacheName);
  return cachePromise;
}

async function cached(url) {
  const cache = await releaseCache();
  const hit = await cache.match(url.href);
  if (hit) return hit;
  const response = await fetch(url.href, {cache: "no-cache"});
  if (response.ok && response.status === 200) await cache.put(url.href, response.clone());
  return response;
}

async function reuseUnchangedAssets() {
  const current = await releaseCache();
  const prior = (await caches.keys()).filter(key => key.startsWith(prefix) && key !== cacheName);
  for (const key of prior) {
    const previous = await caches.open(key);
    for (const request of await previous.keys()) {
      // A URL includes the file's content revision. Only byte-identical revisions migrate.
      if (staticURL(request.url)?.href !== request.url) continue;
      if (await current.match(request)) continue;
      const response = await previous.match(request);
      if (response) await current.put(request, response);
    }
  }
}

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    await reuseUnchangedAssets();
    const pages = Object.keys(PANEL_STATIC).filter(path => path.endsWith(".html"));
    const responses = await Promise.all(pages.map(path => cached(staticURL(new URL(path, scope)))));
    if (responses.some(response => !response.ok)) throw new Error("Panel shell unavailable");
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    await self.clients.claim();
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(prefix) && key !== cacheName)
      .map(key => caches.delete(key)));
  })());
});

self.addEventListener("message", event => {
  if (!Array.isArray(event.data?.urls)) return;
  const urls = [...new Set(event.data.urls.map(staticURL).filter(Boolean).map(url => url.href))];
  event.waitUntil((async () => {
    // Warm only the files this page actually requested, in small batches.
    for (let offset = 0; offset < urls.length; offset += 6) {
      await Promise.allSettled(urls.slice(offset, offset + 6).map(url => cached(new URL(url))));
    }
  })());
});

async function serve(request, url) {
  const range = request.headers.get("Range");
  if (!range) return cached(url);
  const match = /^bytes=(\d+)-(\d*)$/.exec(range);
  if (!match) return fetch(request);
  const full = await cached(url);
  if (!full.ok) return full;
  const bytes = await full.arrayBuffer();
  const start = Number(match[1]);
  const end = match[2] === "" ? bytes.byteLength - 1 : Math.min(Number(match[2]), bytes.byteLength - 1);
  const headers = new Headers({"Accept-Ranges": "bytes"});
  if (start > end) {
    headers.set("Content-Range", "bytes */" + bytes.byteLength);
    return new Response(null, {status: 416, headers});
  }
  headers.set("Content-Type", full.headers.get("Content-Type") || "application/octet-stream");
  headers.set("Content-Range", "bytes " + start + "-" + end + "/" + bytes.byteLength);
  headers.set("Content-Length", String(end - start + 1));
  return new Response(bytes.slice(start, end + 1), {status: 206, headers});
}

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin === scope.origin && url.pathname.startsWith(scope.pathname)
      && /\/(?:panel-feed(?:-meta)?|live)\.json$/.test(url.pathname)) {
    event.respondWith(fetch(request, {cache: "no-store"}));
    return;
  }
  const asset = staticURL(request.url);
  if (asset) event.respondWith(serve(request, asset));
});
