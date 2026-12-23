import { Component, type RefObject } from "react"
import { springFrom } from "@/lib/spring"

interface Props {
  /** The highlight of the active tab: it fills its tab, and each tab renders its own. */
  indicator: RefObject<HTMLElement | null>
}

interface Snapshot {
  el: HTMLElement
  /** What is on screen, in the middle of a slide too. */
  shown: DOMRect
  tab: DOMRect
}

const sameBox = (a: DOMRect, b: DOMRect) => a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height

/**
 * Slides the highlight from the previous active tab to the new one. Render it after the tabs.
 * A class: only getSnapshotBeforeUpdate can measure the old tab before React changes the page.
 */
export class IndicatorSlide extends Component<Props> {
  getSnapshotBeforeUpdate(): Snapshot | null {
    const el = this.props.indicator.current
    return el && { el, shown: el.getBoundingClientRect(), tab: el.parentElement!.getBoundingClientRect() }
  }

  componentDidUpdate(_props: Props, _state: unknown, before: Snapshot | null) {
    const el = this.props.indicator.current
    if (!el || !before) return
    const tab = el.parentElement!.getBoundingClientRect()
    if (before.el === el && sameBox(before.tab, tab)) return
    springFrom(el, before.shown, tab)
  }

  render() {
    return null
  }
}
