// @vitest-environment node
import { BASE, FakeCacheStorage, loadServiceWorker } from "./helpers/serviceWorkerHarness"

const COVER = "images/recipes/cake/cover.webp"
const COVER_AVIF = "images/recipes/cake/cover.avif"

function network(body = "from network") {
  return vi.fn(async (request: Request, init?: RequestInit) => {
    void request
    void init
    return new Response(body)
  })
}

const offline = vi.fn(async () => {
  throw new TypeError("Failed to fetch")
})

async function text(response: Promise<Response | undefined> | undefined) {
  return (await response)!.text()
}

describe("service worker", () => {
  it("shows a replaced photo from the next deploy instead of the cached one", async () => {
    const caches = new FakeCacheStorage()
    const before = loadServiceWorker({ version: "1", media: { [COVER]: "old" } }, caches, network("old photo"))
    await text(before.request(BASE + COVER))

    const after = loadServiceWorker({ version: "2", media: { [COVER]: "new" } }, caches, network("new photo"))
    expect(await text(after.request(BASE + COVER))).toBe("new photo")
  })

  it("serves an unchanged photo from the cache without the network", async () => {
    const caches = new FakeCacheStorage()
    await text(loadServiceWorker({ version: "1", media: { [COVER]: "same" } }, caches, network("photo")).request(BASE + COVER))

    const fetch = network("should not be fetched")
    const worker = loadServiceWorker({ version: "2", media: { [COVER]: "same" } }, caches, fetch)
    expect(await text(worker.request(BASE + COVER))).toBe("photo")
    expect(fetch).not.toHaveBeenCalled()
  })

  it("keeps showing the previous photo offline until the replaced one is downloaded", async () => {
    const caches = new FakeCacheStorage()
    await text(loadServiceWorker({ version: "1", media: { [COVER]: "old" } }, caches, network("old photo")).request(BASE + COVER))

    const worker = loadServiceWorker({ version: "2", media: { [COVER]: "new" } }, caches, offline)
    expect(await text(worker.request(BASE + COVER))).toBe("old photo")
  })

  it("shows the new AVIF of a replaced photo", async () => {
    const caches = new FakeCacheStorage()
    const before = loadServiceWorker({ version: "1", media: { [COVER]: "old" } }, caches, network("old avif"))
    expect(await text(before.request(BASE + COVER_AVIF))).toBe("old avif")

    const same = loadServiceWorker({ version: "2", media: { [COVER]: "old" } }, caches, offline)
    expect(await text(same.request(BASE + COVER_AVIF))).toBe("old avif")

    const after = loadServiceWorker({ version: "3", media: { [COVER]: "new" } }, caches, network("new avif"))
    expect(await text(after.request(BASE + COVER_AVIF))).toBe("new avif")
  })

  it("answers an AVIF with the WebP that was cached before the site had AVIF, without a new download", async () => {
    const caches = new FakeCacheStorage()
    await text(loadServiceWorker({ version: "1", media: { [COVER]: "same" } }, caches, network("webp")).request(BASE + COVER))

    const worker = loadServiceWorker({ version: "2", media: { [COVER]: "same" } }, caches, network("avif"))
    expect(await text(worker.request(BASE + COVER_AVIF))).toBe("webp")
  })

  it("answers an AVIF offline with the cached WebP of a photo that was replaced since", async () => {
    const caches = new FakeCacheStorage()
    await text(loadServiceWorker({ version: "1", media: { [COVER]: "old" } }, caches, network("old webp")).request(BASE + COVER))

    const worker = loadServiceWorker({ version: "2", media: { [COVER]: "new" } }, caches, offline)
    expect(await text(worker.request(BASE + COVER_AVIF))).toBe("old webp")
  })

  it("asks the server for fresh recipe data instead of the browser's HTTP cache", async () => {
    // GitHub Pages lets browsers reuse any file for 10 minutes: a fresh deploy would stay invisible
    const fetch = network()
    const worker = loadServiceWorker({ version: "1" }, new FakeCacheStorage(), fetch)
    await text(worker.request(`${BASE}data/recipes/index.json`))
    expect(fetch.mock.calls[0][1]).toMatchObject({ cache: "no-cache" })
  })

  it("keeps the previous build's files so a page opened before a deploy can still load its pages", async () => {
    const caches = new FakeCacheStorage()
    const chunk = "assets/FavoritesPage-old.js"
    const before = loadServiceWorker({ version: "1", precache: [chunk] }, caches, network())
    await before.install()
    await before.activate()

    // The new deploy removed the old chunk from the server
    const after = loadServiceWorker({ version: "2", precache: ["assets/FavoritesPage-new.js"] }, caches, offline)
    await after.install()
    await after.activate()
    expect(await text(after.request(BASE + chunk))).toContain(chunk)
  })

  describe("answers from the cache at once", () => {
    const INDEX = "data/recipes/index.json"
    const CAKE = "data/recipes/cake.json"
    const hangs = vi.fn(() => new Promise<Response>(() => {}))

    /** Installs and activates a version whose files have the given bodies. */
    async function deploy(caches: FakeCacheStorage, version: string, files: Record<string, string>, fetch: Parameters<typeof loadServiceWorker>[2]) {
      Object.assign(caches.deployed, files)
      const worker = loadServiceWorker({ version, precache: Object.keys(files) }, caches, fetch)
      await worker.install()
      await worker.activate()
      return worker
    }

    it("answers the app page and the recipe index while the network hangs", async () => {
      const worker = await deploy(new FakeCacheStorage(), "1", { "": "app", [INDEX]: "recipes" }, hangs)
      expect(await text(worker.request(BASE, { mode: "navigate" }))).toBe("app")
      expect(await text(worker.request(BASE + INDEX))).toBe("recipes")
    })

    it("stores a changed index and tells the open pages", async () => {
      const worker = await deploy(new FakeCacheStorage(), "1", { [INDEX]: "old" }, network("new"))
      expect(await text(worker.request(BASE + INDEX))).toBe("old")
      await worker.settled()
      expect(worker.messages).toEqual([{ type: "data-changed", path: INDEX }])
      expect(await text(worker.request(BASE + INDEX))).toBe("new")
    })

    it("stays silent when the index did not change", async () => {
      const worker = await deploy(new FakeCacheStorage(), "1", { [INDEX]: "same" }, network("same"))
      await text(worker.request(BASE + INDEX))
      await worker.settled()
      expect(worker.messages).toEqual([])
    })

    it("serves the page and index of the new version once it is active, and tells the pages that show the old index", async () => {
      const caches = new FakeCacheStorage()
      const before = await deploy(caches, "1", { "": "old app", [INDEX]: "old" }, network("old"))
      await text(before.request(BASE + INDEX))
      await before.settled()

      const after = await deploy(caches, "2", { "": "new app", [INDEX]: "new" }, hangs)
      expect(await text(after.request(BASE + INDEX))).toBe("new")
      expect(await text(after.request(BASE, { mode: "navigate" }))).toBe("new app")
      expect(after.messages).toEqual([{ type: "data-changed", path: INDEX }])
    })

    it("does not replace a share page with the app page", async () => {
      const worker = await deploy(new FakeCacheStorage(), "1", { "": "app" }, network("share page"))
      expect(await text(worker.request(`${BASE}r/cake/en/`, { mode: "navigate" }))).toBe("share page")
    })

    it("works offline for the app page, the index, a visited recipe and a share page", async () => {
      const caches = new FakeCacheStorage()
      await text(loadServiceWorker({ version: "1" }, caches, network("cake")).request(BASE + CAKE))

      const worker = await deploy(caches, "2", { "": "app", [INDEX]: "recipes" }, offline)
      expect(await text(worker.request(BASE, { mode: "navigate" }))).toBe("app")
      expect(await text(worker.request(`${BASE}r/cake/`, { mode: "navigate" }))).toBe("app")
      expect(await text(worker.request(BASE + INDEX))).toBe("recipes")
      expect(await text(worker.request(BASE + CAKE))).toBe("cake")
      await worker.settled()
      expect(worker.messages).toEqual([])
    })

    it("tells the pages that a recipe is gone, and keeps its copy for offline use", async () => {
      const caches = new FakeCacheStorage()
      await text(loadServiceWorker({ version: "1" }, caches, network("cake")).request(BASE + CAKE))

      const worker = loadServiceWorker({ version: "1" }, caches, async () => new Response("", { status: 404 }))
      expect(await text(worker.request(BASE + CAKE))).toBe("cake")
      await worker.settled()
      expect(worker.messages).toEqual([{ type: "data-changed", path: CAKE, missing: true }])
      expect(await text(loadServiceWorker({ version: "1" }, caches, offline).request(BASE + CAKE))).toBe("cake")
    })

    it("does not install an app page from another deploy, whose scripts are not in this version", async () => {
      const caches = new FakeCacheStorage()
      caches.deployed[""] = '<script src="/Cucina-Mia/assets/index-old.js"></script>'
      const worker = loadServiceWorker({ version: "2", precache: ["", "assets/index-new.js"] }, caches, hangs)
      await expect(worker.install()).rejects.toThrow()
      expect(await caches.keys()).toEqual([])
    })
  })
})
