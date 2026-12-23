import { runInBackground } from "@/lib/background"
import { loadRecipeIndex } from "@/lib/recipeData"
import { pendingPhoto } from "./helpers/pendingPhoto"

let started: string[]
const start = (name = "sound") => runInBackground(() => started.push(name))

beforeEach(() => {
  vi.useFakeTimers()
  started = []
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  document.body.innerHTML = ""
})

describe("background downloads", () => {
  it.each(["load", "error"] as const)("wait for the last photo on screen (%s)", async (event) => {
    const [first, last] = [pendingPhoto(), pendingPhoto()]
    start()
    first.finish("load")
    await vi.advanceTimersByTimeAsync(5000)
    expect(started).toEqual([])
    last.finish(event)
    await vi.advanceTimersByTimeAsync(1500)
    expect(started).toEqual(["sound"])
  })

  it("do not wait for a photo further down the page", async () => {
    pendingPhoto({ top: window.innerHeight + 10 })
    start()
    await vi.advanceTimersByTimeAsync(1500)
    expect(started).toEqual(["sound"])
  })

  it("wait for the recipes, which bring the photos", async () => {
    let answer: (response: Response) => void = () => {}
    vi.stubGlobal("fetch", () => new Promise((resolve) => { answer = resolve }))
    const recipes = loadRecipeIndex()
    start()
    await vi.advanceTimersByTimeAsync(5000)
    expect(started).toEqual([])
    answer(new Response("[]"))
    await recipes
    await vi.advanceTimersByTimeAsync(1500)
    expect(started).toEqual(["sound"])
  })

  it("wait for a page whose script is still loading", async () => {
    document.body.innerHTML = `<main id="main-content"><div></div></main>`
    start()
    await vi.advanceTimersByTimeAsync(5000)
    expect(started).toEqual([])
    document.querySelector("main div")!.innerHTML = "<p>recipes</p>"
    await vi.advanceTimersByTimeAsync(1500)
    expect(started).toEqual(["sound"])
  })

  it("start after 10 seconds when a photo never ends", async () => {
    pendingPhoto()
    start()
    await vi.advanceTimersByTimeAsync(9900)
    expect(started).toEqual([])
    await vi.advanceTimersByTimeAsync(1200)
    expect(started).toEqual(["sound"])
  })

  it("never start once cancelled", async () => {
    const { finish } = pendingPhoto()
    const cancel = start("cancelled while waiting")
    await vi.advanceTimersByTimeAsync(500)
    cancel()
    finish("load")
    start("other")
    await vi.advanceTimersByTimeAsync(1600)
    expect(started).toEqual(["other"])
  })
})
