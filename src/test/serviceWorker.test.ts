// @vitest-environment node
import { BASE, FakeCacheStorage, loadServiceWorker } from "./helpers/serviceWorkerHarness"

const COVER = "images/recipes/cake/cover.webp"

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
})
