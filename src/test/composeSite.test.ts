// @vitest-environment node
import { execFileSync } from "child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "fs"
import { tmpdir } from "os"
import path from "path"

let dir: string
let builds = 0

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "compose-"))
})
afterEach(() => rmSync(dir, { recursive: true }))

function build(content: string) {
  const dist = path.join(dir, `dist-${builds++}`)
  mkdirSync(dist)
  writeFileSync(path.join(dist, "index.html"), content)
  return dist
}

/** Runs the script like the workflows do, and gives the archive to publish. */
function compose({ content, preview = "", previous = "", open = "" }: { content: string; preview?: string; previous?: string; open?: string }) {
  const archive = path.join(dir, `site-${builds}.tar`)
  execFileSync("bash", ["scripts/compose-site.sh", build(content), archive], {
    env: { ...process.env, PREVIEW_PR: preview, PREVIOUS_SITE: previous, OPEN_PRS: open },
    stdio: "pipe",
  })
  return archive
}

function page(archive: string, folder = "") {
  const out = mkdtempSync(path.join(dir, "read-"))
  execFileSync("tar", ["-xf", archive, "-C", out])
  const file = path.join(out, folder, "index.html")
  return existsSync(file) ? readFileSync(file, "utf8") : undefined
}

describe("site to publish", () => {
  it("adds a preview next to production", () => {
    const previous = compose({ content: "production" })
    const site = compose({ content: "preview 7", preview: "7", previous, open: "7" })
    expect(page(site)).toBe("production")
    expect(page(site, "pr-preview/pr-7")).toBe("preview 7")
  })

  it("replaces a preview, and keeps the ones of the other open pull requests", () => {
    let site = compose({ content: "production" })
    site = compose({ content: "preview 7", preview: "7", previous: site, open: "7" })
    site = compose({ content: "preview 8", preview: "8", previous: site, open: "7 8" })
    site = compose({ content: "preview 7, second push", preview: "7", previous: site, open: "7 8" })
    expect(page(site)).toBe("production")
    expect(page(site, "pr-preview/pr-7")).toBe("preview 7, second push")
    expect(page(site, "pr-preview/pr-8")).toBe("preview 8")
  })

  it("replaces production, and drops the previews of closed pull requests", () => {
    let site = compose({ content: "production" })
    site = compose({ content: "preview 7", preview: "7", previous: site, open: "7" })
    site = compose({ content: "preview 70", preview: "70", previous: site, open: "7 70" })
    site = compose({ content: "production, second push", previous: site, open: "70" })
    expect(page(site)).toBe("production, second push")
    expect(page(site, "pr-preview/pr-7")).toBeUndefined()
    expect(page(site, "pr-preview/pr-70")).toBe("preview 70")
  })

  it("refuses a preview without production: publishing it would take the site down", () => {
    expect(() => compose({ content: "preview 7", preview: "7", open: "7" })).toThrow(/production/)
  })
})
