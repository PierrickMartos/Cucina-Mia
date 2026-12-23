import { useLayoutEffect, useState, type ComponentType } from "react"

/**
 * A component in its own chunk: renders nothing until the chunk is there, then the component at once.
 * React.lazy is not used: it suspends, and React can hold back what follows a fallback by up to 300 ms.
 */
export function lazyPage<Props extends object>(load: () => Promise<ComponentType<Props>>) {
  let loaded: ComponentType<Props> | undefined
  let loading: Promise<ComponentType<Props>> | undefined
  const preload = () =>
    (loading ??= load().then(
      (component) => (loaded = component),
      (error) => {
        loading = undefined
        throw error
      }
    ))

  /** A chunk that cannot be loaded throws here, or calls `onLoadError` when there is one. */
  function Page({ onLoadError, ...props }: Props & { onLoadError?: () => void }) {
    const [Component, setComponent] = useState(() => loaded)
    const [failure, setFailure] = useState<{ error: unknown } | null>(null)
    useLayoutEffect(() => {
      if (Component) return
      let cancelled = false
      preload().then(
        (component) => { if (!cancelled) setComponent(() => component) },
        (error) => {
          if (cancelled) return
          if (onLoadError) onLoadError()
          else setFailure({ error })
        }
      )
      return () => { cancelled = true }
      // eslint-disable-next-line react-hooks/exhaustive-deps -- one load per mount
    }, [])
    if (failure) throw failure.error
    return Component ? <Component {...(props as unknown as Props)} /> : null
  }
  return { Page, preload }
}
