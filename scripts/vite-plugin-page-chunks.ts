import type { Plugin, Rolldown } from "vite"

type Bundle = Rolldown.OutputBundle

/** Route name (see App.tsx) to the scripts that its page needs on top of the ones of index.html. */
function pageChunks(bundle: Bundle): Record<string, string[]> {
  const withImports = (fileName: string, found: Set<string>) => {
    const file = bundle[fileName]
    if (file?.type !== "chunk" || found.has(fileName)) return found
    found.add(fileName)
    for (const imported of file.imports) withImports(imported, found)
    return found
  }
  const chunks = Object.values(bundle).filter((file) => file.type === "chunk")
  const startup = new Set(chunks.filter((chunk) => chunk.isEntry).flatMap((chunk) => [...withImports(chunk.fileName, new Set())]))
  return Object.fromEntries(
    chunks.flatMap((chunk) => {
      const page = /^(\w+)Page$/.exec(chunk.name)?.[1]
      if (!page || !chunk.isDynamicEntry) return []
      return [[page.toLowerCase(), [...withImports(chunk.fileName, new Set())].filter((file) => !startup.has(file))]]
    })
  )
}

export function insertPageChunks(html: string, chunks: Record<string, string[]>): string {
  return html.replace('"%PAGE_CHUNKS%"', JSON.stringify(chunks))
}

/** Tells the script of index.html which scripts to request early when the app opens on a page with its own chunk. */
export function pageChunksInHtml(): Plugin {
  return {
    name: "page-chunks",
    transformIndexHtml: { order: "post", handler: (html, { bundle }) => insertPageChunks(html, bundle ? pageChunks(bundle) : {}) },
  }
}
