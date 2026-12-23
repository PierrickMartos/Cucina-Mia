import { act, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { MemoryRouter, Route, Routes, useNavigate } from "react-router-dom"
import { useState } from "react"
import { afterEach, describe, it, expect, beforeEach } from "vitest"
import { flushSync } from "react-dom"
import { createRoot, type Root } from "react-dom/client"
import { RecipeGrid } from "@/components/RecipeGrid"
import { resetScrollPositions, useScrollRestoration } from "@/lib/scrollRestoration"
import type { RecipeSummary } from "@/types/recipe"

// jsdom has no layout: give <main> a scroll position and a content height
function fakeScroller(main: HTMLElement, contentHeight: { value: number }) {
  let top = 0
  Object.defineProperty(main, "clientHeight", { configurable: true, get: () => 500 })
  Object.defineProperty(main, "scrollHeight", { configurable: true, get: () => contentHeight.value })
  Object.defineProperty(main, "scrollTop", {
    configurable: true,
    get: () => top,
    set: (value: number) => { top = Math.max(0, Math.min(value, contentHeight.value - 500)) },
  })
}

function scrollTo(main: HTMLElement, top: number) {
  main.scrollTop = top
  main.dispatchEvent(new Event("scroll"))
}

function Nav() {
  const navigate = useNavigate()
  return (
    <>
      <button onClick={() => navigate("/recipe/a")}>open</button>
      <button onClick={() => navigate(-1)}>back</button>
      <button onClick={() => navigate("/?q=pasta", { replace: true })}>search</button>
    </>
  )
}

function Harness() {
  useScrollRestoration()
  return (
    <>
      <Nav />
      <main data-testid="main">
        <Routes>
          <Route path="/" element={<p>list</p>} />
          <Route path="/recipe/:slug" element={<p>recipe</p>} />
        </Routes>
      </main>
    </>
  )
}

describe("scroll restoration", () => {
  const height = { value: 5000 }

  beforeEach(() => {
    resetScrollPositions()
    height.value = 5000
  })

  function setup() {
    const user = userEvent.setup()
    const { unmount } = render(<MemoryRouter><Harness /></MemoryRouter>)
    const main = screen.getByTestId("main")
    fakeScroller(main, height)
    return { user, main, unmount }
  }

  it("opens new pages at the top and goes back to where the list was left", async () => {
    const { user, main } = setup()
    scrollTo(main, 1800)

    await user.click(screen.getByText("open"))
    expect(main.scrollTop).toBe(0)
    scrollTo(main, 300)

    await user.click(screen.getByText("back"))
    expect(screen.getByText("list")).toBeInTheDocument()
    expect(main.scrollTop).toBe(1800)
  })

  it("waits for the page to be tall enough before restoring", async () => {
    const { user, main } = setup()
    scrollTo(main, 1800)
    await user.click(screen.getByText("open"))

    // The list is still loading when coming back
    height.value = 800
    await user.click(screen.getByText("back"))
    expect(main.scrollTop).toBe(300)

    height.value = 5000
    await act(() => new Promise((resolve) => requestAnimationFrame(() => resolve(undefined))))
    expect(main.scrollTop).toBe(1800)
  })

  it("keeps the position when only the URL query changes", async () => {
    const { user, main } = setup()
    scrollTo(main, 700)
    await user.click(screen.getByText("search"))
    expect(main.scrollTop).toBe(700)

    await user.click(screen.getByText("open"))
    await user.click(screen.getByText("back"))
    expect(main.scrollTop).toBe(700)
  })
})

describe("scroll restoration of a long recipe list", () => {
  const environment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  const recipes: RecipeSummary[] = Array.from({ length: 200 }, (_, i) => ({
    slug: `recipe-${i}`, title: `Recipe ${i}`, description: "", images: { cover: "c.webp", web: "w.webp" },
    prepTime: 10, cookTime: 0, servings: 4, difficulty: "Facile", category: "Dolci", tags: [],
  }))

  function ListApp() {
    useScrollRestoration()
    const [list, setList] = useState(recipes)
    const navigate = useNavigate()
    // Like a new sort on the recipes page: the list changes, then the URL
    const reverse = () => {
      setList([...recipes].reverse())
      setTimeout(() => navigate("/?sort=reverse", { replace: true }))
    }
    return (
      <>
        <Nav />
        <button onClick={reverse}>reverse</button>
        <main data-testid="main">
          <Routes>
            <Route path="/" element={<RecipeGrid recipes={list} />} />
            <Route path="/recipe/:slug" element={<p>recipe</p>} />
          </Routes>
        </main>
      </>
    )
  }

  let host: HTMLElement
  let root: Root
  let main: HTMLElement
  const cards = () => main.querySelectorAll("h3").length

  beforeEach(async () => {
    // Without act(), which would hide the first commit by running all the background work
    environment.IS_REACT_ACT_ENVIRONMENT = false
    resetScrollPositions()
    host = document.body.appendChild(document.createElement("div"))
    root = createRoot(host)
    flushSync(() => root.render(<MemoryRouter><ListApp /></MemoryRouter>))
    main = screen.getByTestId("main")
    // One column of 400px cards, 500px of them visible
    fakeScroller(main, { get value() { return Math.max(500, cards() * 400) } })
    await waitFor(() => expect(cards()).toBe(200))
    scrollTo(main, 30000)
  })
  afterEach(() => {
    flushSync(() => root.unmount())
    host.remove()
    environment.IS_REACT_ACT_ENVIRONMENT = true
  })

  it("is back at the exact position on the first frame, without waiting for all the cards", async () => {
    flushSync(() => screen.getByText("open").click())
    await waitFor(() => expect(cards()).toBe(0))
    expect(main.scrollTop).toBe(0)

    const firstFrame = new Promise<{ top: number; cards: number }>((resolve) => {
      const observer = new MutationObserver(() => {
        if (!cards()) return
        observer.disconnect()
        requestAnimationFrame(() => resolve({ top: main.scrollTop, cards: cards() }))
      })
      observer.observe(main, { childList: true, subtree: true })
    })
    screen.getByText("back").click()
    const frame = await firstFrame
    expect(frame.top).toBe(30000)
    expect(frame.cards).toBeLessThan(200)
    await waitFor(() => expect(cards()).toBe(200))
    expect(main.scrollTop).toBe(30000)
  })

  it("keeps every card in place when the order changes further down the page", async () => {
    let fewest = Infinity
    const observer = new MutationObserver(() => { fewest = Math.min(fewest, cards()) })
    observer.observe(main, { childList: true, subtree: true })
    screen.getByText("reverse").click()
    await waitFor(() => expect(main.querySelector("h3")).toHaveTextContent("Recipe 199"))
    await new Promise((resolve) => setTimeout(resolve, 100))
    observer.disconnect()
    expect(fewest).toBe(200)
    expect(main.scrollTop).toBe(30000)
  })
})
