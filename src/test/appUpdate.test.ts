// The browser's service worker API is the system boundary here: it is faked, the update policy is real.
async function setup({ controlled }: { controlled: boolean }) {
  vi.resetModules()
  const container = new EventTarget() as EventTarget & { controller: object | null }
  container.controller = controlled ? {} : null
  Object.defineProperty(navigator, "serviceWorker", { value: container, configurable: true })
  const registration = { update: vi.fn(() => Promise.resolve()) }
  const reload = vi.fn()
  Object.defineProperty(window, "location", { value: { ...window.location, reload }, configurable: true })
  const { watchForUpdates, reloadIfUpdated } = await import("@/lib/serviceWorker")
  watchForUpdates(registration as unknown as ServiceWorkerRegistration)
  const takeControl = () => {
    container.controller = {}
    container.dispatchEvent(new Event("controllerchange"))
  }
  return { registration, reload, reloadIfUpdated, takeControl }
}

function setVisibility(state: DocumentVisibilityState) {
  Object.defineProperty(document, "visibilityState", { value: state, configurable: true })
  document.dispatchEvent(new Event("visibilitychange"))
}

describe("app update", () => {
  it("loads a new version on the next page change, not in the middle of the current page", async () => {
    const { reload, reloadIfUpdated, takeControl } = await setup({ controlled: true })
    takeControl()
    expect(reload).not.toHaveBeenCalled()
    reloadIfUpdated()
    expect(reload).toHaveBeenCalledOnce()
  })

  it("does not reload when the first install takes control of the page", async () => {
    const { reload, reloadIfUpdated, takeControl } = await setup({ controlled: false })
    takeControl()
    reloadIfUpdated()
    expect(reload).not.toHaveBeenCalled()
  })

  it("looks for a new version when the home screen app comes back to the foreground", async () => {
    const { registration } = await setup({ controlled: true })
    setVisibility("hidden")
    expect(registration.update).not.toHaveBeenCalled()
    setVisibility("visible")
    expect(registration.update).toHaveBeenCalledOnce()
  })
})
