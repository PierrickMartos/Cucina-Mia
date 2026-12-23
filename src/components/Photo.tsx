import type { ReactNode } from "react"
import { avifSrcSet } from "@/lib/photo"

interface PhotoProps {
  /** The URL or the srcset of the image. */
  srcSet: string
  sizes?: string
  /** The <img> with the WebP. */
  children: ReactNode
}

/** Offers the AVIF copy of a photo before its WebP, when the build has one. */
export function Photo({ srcSet, sizes, children }: PhotoProps) {
  const avif = avifSrcSet(srcSet)
  if (!avif) return children
  return (
    <picture className="contents">
      <source type="image/avif" srcSet={avif} sizes={sizes} />
      {children}
    </picture>
  )
}
