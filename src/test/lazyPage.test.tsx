import { act, render, screen } from "@testing-library/react"
import { Component, Suspense, type ReactNode } from "react"
import { flushSync } from "react-dom"
import { createRoot } from "react-dom/client"
import { describe, it, expect, vi } from "vitest"
import { lazyPage } from "@/lib/lazyPage"

const environment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }

class Catch extends Component<{ children: ReactNode }> {
  state = { message: "" }
  static getDerivedStateFromError(error: Error) { return { message: error.message } }
  render() { return this.state.message || this.props.children }
}

describe("lazyPage", () => {
  it("shows nothing while the page loads, then the page, without a Suspense fallback", async () => {
    let finish: (page: () => ReactNode) => void = () => {}
    const { Page } = lazyPage(() => new Promise<() => ReactNode>((resolve) => { finish = resolve }))
    const { container } = render(<Suspense fallback="suspended"><Page /></Suspense>)
    expect(container).toBeEmptyDOMElement()
    await act(async () => finish(() => <p>recipes</p>))
    expect(screen.getByText("recipes")).toBeInTheDocument()
  })

  it("surfaces a page that cannot be loaded", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    const { Page } = lazyPage(() => Promise.reject(new Error("offline")))
    await act(async () => { render(<Catch><Page /></Catch>) })
    expect(screen.getByText("offline")).toBeInTheDocument()
    vi.restoreAllMocks()
  })

  it("tells the caller about a failed load instead of throwing", async () => {
    const onLoadError = vi.fn()
    const { Page } = lazyPage(() => Promise.reject(new Error("offline")))
    await act(async () => { render(<Catch><Page onLoadError={onLoadError} /></Catch>) })
    expect(onLoadError).toHaveBeenCalled()
    expect(screen.queryByText("offline")).not.toBeInTheDocument()
  })

  it("shows a page that is already loaded in the first render", async () => {
    const { Page, preload } = lazyPage(async () => () => <p>recipes</p>)
    await preload()
    environment.IS_REACT_ACT_ENVIRONMENT = false
    const host = document.createElement("div")
    const root = createRoot(host)
    flushSync(() => root.render(<Page />))
    expect(host).toHaveTextContent("recipes")
    flushSync(() => root.unmount())
    environment.IS_REACT_ACT_ENVIRONMENT = true
  })

  it("loads again after a failed preload", async () => {
    let attempts = 0
    const { Page, preload } = lazyPage(async () => {
      if (++attempts === 1) throw new Error("offline")
      return () => <p>recipes</p>
    })
    await preload().catch(() => {})
    await act(async () => { render(<Page />) })
    expect(screen.getByText("recipes")).toBeInTheDocument()
  })
})
