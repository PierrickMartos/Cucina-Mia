import { readFileSync } from "fs"
import path from "path"

const ORIGIN = "https://example.test"
export const BASE = "/Cucina-Mia/"

const keyOf = (request: Request | string) => new URL(typeof request === "string" ? request : request.url, ORIGIN).href
const withoutSearch = (url: string) => url.split("?")[0]

// Minimal in-memory Cache Storage: the browser API the worker talks to
class FakeCache {
  entries = new Map<string, Response>()
  async match(request: Request | string, options?: { ignoreSearch?: boolean }) {
    const key = keyOf(request)
    if (!options?.ignoreSearch) return this.entries.get(key)?.clone()
    for (const [url, response] of this.entries) if (withoutSearch(url) === withoutSearch(key)) return response.clone()
  }
  async put(request: Request | string, response: Response) {
    this.entries.set(keyOf(request), response)
  }
  async delete(request: Request | string, options?: { ignoreSearch?: boolean }) {
    const key = keyOf(request)
    let deleted = false
    for (const url of [...this.entries.keys()]) {
      if (options?.ignoreSearch ? withoutSearch(url) === withoutSearch(key) : url === key) deleted = this.entries.delete(url) || deleted
    }
    return deleted
  }
  async keys() {
    return [...this.entries.keys()].map((url) => new Request(url))
  }
  async addAll(requests: Request[]) {
    for (const request of requests) this.entries.set(keyOf(request), new Response(`precached ${request.url}`))
  }
}

export class FakeCacheStorage {
  stores = new Map<string, FakeCache>()
  async open(name: string) {
    if (!this.stores.has(name)) this.stores.set(name, new FakeCache())
    return this.stores.get(name)!
  }
  async keys() {
    return [...this.stores.keys()]
  }
  async delete(name: string) {
    return this.stores.delete(name)
  }
  async match(request: Request | string, options?: { cacheName?: string; ignoreSearch?: boolean }) {
    const names = options?.cacheName ? [options.cacheName] : [...this.stores.keys()]
    for (const name of names) {
      const hit = await this.stores.get(name)?.match(request, options)
      if (hit) return hit
    }
  }
}

interface Build {
  version: string
  precache?: string[]
  media?: Record<string, string>
}

/** Loads the real worker script with a fake `self`, Cache Storage and network. */
export function loadServiceWorker(build: Build, caches: FakeCacheStorage, fetch: (request: Request, init?: RequestInit) => Promise<Response>) {
  const listeners = new Map<string, (event: unknown) => void>()
  const self = {
    __BUILD__: { base: BASE, precache: [], media: {}, ...build },
    location: new URL(`${BASE}sw.js`, ORIGIN),
    addEventListener: (type: string, listener: (event: unknown) => void) => listeners.set(type, listener),
    skipWaiting: () => Promise.resolve(),
    clients: { claim: () => Promise.resolve() },
  }
  const source = readFileSync(path.resolve(__dirname, "../../../scripts/service-worker.js"), "utf8")
  // A worker resolves relative URLs against its own address, Node does not
  const WorkerRequest = class extends Request {
    constructor(input: RequestInfo | URL, init?: RequestInit) {
      super(typeof input === "string" ? new URL(input, ORIGIN) : input, init)
    }
  }
  new Function("self", "caches", "fetch", "Request", source)(self, caches, fetch, WorkerRequest)

  async function lifecycle(type: "install" | "activate") {
    let done: Promise<unknown> = Promise.resolve()
    listeners.get(type)!({ waitUntil: (promise: Promise<unknown>) => { done = promise } })
    await done
  }

  return {
    install: () => lifecycle("install"),
    activate: () => lifecycle("activate"),
    /** Resolves to the response the worker gives, or undefined when it lets the browser handle the request. */
    async request(pathname: string) {
      let response: Promise<Response> | undefined
      const request = new Request(new URL(pathname, ORIGIN))
      listeners.get("fetch")!({ request, respondWith: (promise: Promise<Response>) => { response = promise } })
      return response
    },
  }
}
