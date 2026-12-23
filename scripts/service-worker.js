/* Cucina Mia service worker: keeps the app usable offline (kitchen wifi, airplane mode).
 *
 * Built by scripts/vite-plugin-service-worker.ts, which prepends `self.__BUILD__`:
 * { version, base, precache, media } (paths relative to base, media: path → content hash).
 *
 * - App shell (index.html, JS, CSS, icons, recipe indexes) is precached at install, and the app page always
 *   comes from the shell of this version.
 * - Recipe data: cached copy at once, then the network. When the file changed, open pages get a message
 *   and load it again (src/lib/recipeData.ts).
 * - Share pages (r/{slug}/): network first, cached copy when offline or the network is too slow.
 * - Images and sounds: cached per content hash, so a photo replaced under the same name is downloaded again.
 * - GitHub Pages lets browsers keep any file for 10 minutes. Requests to the site skip that HTTP cache,
 *   else a fresh deploy stays invisible, and an old index.html asks for scripts the deploy deleted.
 * - Timer notifications are shown from here (Android only shows notifications from a worker).
 */
/* global self, caches, clients */

const { version, base, precache, media } = self.__BUILD__

const PREFIX = "cucina-mia-"
const SHELL_CACHE = `${PREFIX}shell-${version}`
const DATA_CACHE = `${PREFIX}data-v1`
const MEDIA_CACHE = `${PREFIX}media-v1`
const FONT_CACHE = `${PREFIX}fonts-v1`
const MAX_MEDIA_ENTRIES = 400
const NETWORK_TIMEOUT_MS = 4000
const FONT_ORIGINS = ["https://fonts.googleapis.com", "https://fonts.gstatic.com"]

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      // Bypass the HTTP cache so the shell matches this build
      .then((cache) => cache.addAll(precache.map((path) => new Request(base + path, { cache: "reload" }))))
      .then(checkAppPage)
      .then(() => self.skipWaiting())
  )
})

/** The app page is served until the next deploy: refuse one from another deploy. The browser tries the install again later. */
async function checkAppPage() {
  const page = await caches.match(base, { cacheName: SHELL_CACHE })
  const scripts = (await page?.text())?.match(/assets\/[\w.-]+/g) ?? []
  if (scripts.every((path) => precache.includes(path))) return
  await caches.delete(SHELL_CACHE)
  throw new Error("The app page is from another deploy")
}

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      // A page opened before this deploy still runs the previous build and loads its pages lazily:
      // keep the previous shell (the last one created) until the page reloads
      .then((keys) => Promise.all(
        keys.filter((key) => key.startsWith(`${PREFIX}shell-`) && key !== SHELL_CACHE).slice(0, -1).map((key) => caches.delete(key))
      ))
      .then(shareShellData)
      .then(() => self.clients.claim())
  )
})

/** The data downloaded with this version is the newest: it replaces the copies that the previous version kept. */
async function shareShellData() {
  const shell = await caches.open(SHELL_CACHE)
  for (const path of precache.filter((file) => file.startsWith("data/"))) {
    const response = await shell.match(base + path)
    if (response) await storeData(base + path, response)
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event
  if (request.method !== "GET") return
  const url = new URL(request.url)

  if (url.origin !== self.location.origin) {
    if (FONT_ORIGINS.includes(url.origin)) event.respondWith(staleWhileRevalidate(request, FONT_CACHE))
    // Anything else (search model on the Hugging Face CDN…) goes straight to the network
    return
  }

  const path = url.pathname
  // PR previews live below the site and have their own worker. The search engine's
  // WebAssembly (~25 MB) is left to the HTTP cache rather than duplicated here
  if (!path.startsWith(base) || path.startsWith(`${base}pr-preview/`) || path.endsWith(".wasm")) return

  if (request.mode === "navigate") {
    event.respondWith(navigation(request, path))
  } else if (path.startsWith(`${base}assets/`)) {
    // Hashed file names: a cached copy is always right
    event.respondWith(cacheFirst(request, SHELL_CACHE))
  } else if (path.startsWith(`${base}data/`)) {
    event.respondWith(dataFile(event, path))
  } else if (path.startsWith(`${base}images/`) || path.startsWith(`${base}sounds/`)) {
    event.respondWith(mediaFile(request, path.slice(base.length)))
  } else {
    event.respondWith(staleWhileRevalidate(request, SHELL_CACHE))
  }
})

/** The app page comes from the shell. Other pages: the network, else the cached page, else the app page. */
async function navigation(request, path) {
  const shell = await caches.match(base, { cacheName: SHELL_CACHE })
  if (shell && path === base) return shell
  try {
    return await networkFirst(request, DATA_CACHE)
  } catch {
    return shell ?? Response.error()
  }
}

/** Data: the cached copy at once, checked against the network in the background. */
async function dataFile(event, path) {
  const { request } = event
  const cached = await caches.match(request, { cacheName: DATA_CACHE })
  if (!cached) {
    const response = await fromServer(request)
    if (response.ok) void put(DATA_CACHE, request, response.clone())
    return response
  }
  // A page asks with "force-cache" after a message: the copy was just checked
  if (request.cache !== "force-cache") event.waitUntil(checkData(request, path).catch(() => { /* Offline */ }))
  return cached
}

async function checkData(request, path) {
  const response = await fromServer(request)
  if (response.ok) await storeData(path, response)
  // The recipe was deleted. Keep the copy: the server can also miss a file for a short time
  else if (response.status === 404) await announce(path, { missing: true })
}

/** Stores a data file. Tells the open pages when it replaces a different copy. */
async function storeData(path, response) {
  const cache = await caches.open(DATA_CACHE)
  const previous = await cache.match(path)
  if (previous && (await previous.text()) === (await response.clone().text())) return
  await cache.put(path, response)
  if (previous) await announce(path)
}

async function announce(path, details) {
  const pages = await self.clients.matchAll({ type: "window", includeUncontrolled: true })
  for (const page of pages) page.postMessage({ type: "data-changed", path: path.slice(base.length), ...details })
}

function cacheable(response) {
  return response.ok || response.type === "opaque"
}

async function put(cacheName, request, response, maxEntries) {
  const cache = await caches.open(cacheName)
  await cache.put(request, response)
  if (maxEntries) {
    const keys = await cache.keys()
    // Keys come back in insertion order: drop the oldest
    await Promise.all(keys.slice(0, Math.max(0, keys.length - maxEntries)).map((key) => cache.delete(key)))
  }
}

function fromServer(request) {
  return fetch(request, { cache: "no-cache" })
}

async function networkFirst(request, cacheName) {
  const network = fromServer(request).then((response) => {
    if (response.ok) void put(cacheName, request, response.clone())
    return response
  })
  // Slow network: answer from the cache, the fetch still refreshes it in the background
  const timeout = new Promise((resolve) => setTimeout(resolve, NETWORK_TIMEOUT_MS))
  try {
    const response = await Promise.race([network, timeout])
    if (response) return response
  } catch { /* Offline */ }
  const cached = await caches.match(request, { cacheName })
  if (cached) return cached
  return network
}

async function cacheFirst(request, cacheName) {
  const cached = await caches.match(request)
  if (cached) return cached
  const response = await fromServer(request)
  if (response.ok) void put(cacheName, request, response.clone())
  return response
}

/** The cache key holds the file's content hash: a replaced photo gets a new key, so the old copy is never served online. */
async function mediaFile(request, path) {
  // An AVIF is made from the WebP of the same name (scripts/vite-plugin-avif.ts): the hash of the WebP is valid for both
  const webp = path.replace(/\.avif$/, ".webp")
  const hash = media[webp]
  if (!hash) return staleWhileRevalidate(request, MEDIA_CACHE, MAX_MEDIA_ENTRIES)
  const { origin } = new URL(request.url)
  const keyOf = (file) => `${origin}${base}${file}?v=${hash}`
  const key = keyOf(path)
  const cache = await caches.open(MEDIA_CACHE)
  // A WebP cached before the site had AVIF is the same photo: do not download it again
  const cached = (await cache.match(key)) ?? (await cache.match(keyOf(webp)))
  if (cached) return cached
  try {
    const response = await fromServer(request)
    if (response.ok) {
      const copy = response.clone()
      void cache.delete(key, { ignoreSearch: true }).then(() => put(MEDIA_CACHE, key, copy, MAX_MEDIA_ENTRIES))
    }
    return response
  } catch (error) {
    // Offline: the previous version of the photo is better than none
    const previous = (await cache.match(key, { ignoreSearch: true })) ?? (await cache.match(keyOf(webp), { ignoreSearch: true }))
    if (previous) return previous
    throw error
  }
}

async function staleWhileRevalidate(request, cacheName, maxEntries) {
  const cached = await caches.match(request)
  const network = fromServer(request).then((response) => {
    if (cacheable(response)) void put(cacheName, request, response.clone(), maxEntries)
    return response
  })
  if (cached) {
    network.catch(() => {})
    return cached
  }
  return network
}

// Tapping a timer notification brings the cook back to the app (or opens the recipe)
self.addEventListener("notificationclick", (event) => {
  event.notification.close()
  const target = new URL(event.notification.data?.url ?? base, self.location.origin).href
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      const open = windows.find((client) => new URL(client.url).pathname.startsWith(base))
      if (open) return open.focus()
      return self.clients.openWindow(target)
    })
  )
})
