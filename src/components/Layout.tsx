import { Outlet, Link, useLocation } from "react-router-dom"
import { Home, BookOpen, Heart, PlusCircle, Info, WifiOff } from "lucide-react"
import { useTranslation } from "react-i18next"
import { useState, useRef, useEffect, useId } from "react"
import { preloadMammaMia, sayMammaMia } from "@/lib/mammaMia"
import { runInBackground } from "@/lib/background"
import { TimerTray } from "@/components/CookingTimers"
import { InstallBanner } from "@/components/InstallBanner"
import { IndicatorSlide } from "@/components/IndicatorSlide"
import { useReducedMotion } from "@/hooks/useReducedMotion"
import { LANG_STORAGE_KEY } from "@/i18n/languages"
import { useOnline } from "@/lib/serviceWorker"

const LANGUAGES = [
  { code: "en", label: "English" },
  { code: "fr", label: "Français" },
  { code: "it", label: "Italiano" },
]

function LanguageSwitcher() {
  const { t, i18n } = useTranslation()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const menuId = useId()

  useEffect(() => {
    function handlePointerDown(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setOpen(false)
      }
    }
    document.addEventListener("mousedown", handlePointerDown)
    document.addEventListener("keydown", handleKeyDown)
    return () => {
      document.removeEventListener("mousedown", handlePointerDown)
      document.removeEventListener("keydown", handleKeyDown)
    }
  }, [])

  const currentCode = i18n.language?.slice(0, 2) ?? "en"

  function selectLanguage(code: string) {
    i18n.changeLanguage(code)
    localStorage.setItem(LANG_STORAGE_KEY, code)
    setOpen(false)
  }

  return (
    <div ref={ref} className="relative w-10 flex justify-end">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="cursor-pointer text-sm font-semibold uppercase tracking-widest text-outline hover:text-primary transition-colors px-2 py-1"
        aria-label={t("language.switch")}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
      >
        {currentCode}
      </button>
      {open && (
        <div
          id={menuId}
          role="menu"
          className="absolute top-7 right-0 bg-surface/70 backdrop-blur-[20px] rounded-xl shadow-ambient overflow-hidden z-50 min-w-[110px]"
        >
          {LANGUAGES.map(({ code, label }) => (
            <button
              type="button"
              key={code}
              role="menuitemradio"
              aria-checked={currentCode === code}
              onClick={() => selectLanguage(code)}
              className={`cursor-pointer w-full text-left px-4 py-2.5 text-xs font-medium transition-colors hover:bg-primary/10 ${
                currentCode === code ? "text-primary font-semibold" : "text-outline"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

export function Layout() {
  const { pathname } = useLocation()
  const { t } = useTranslation()
  const reduceMotion = useReducedMotion()
  const online = useOnline()
  const navIndicatorRef = useRef<HTMLSpanElement>(null)

  // Not needed for the first paint: wait until the page has settled
  useEffect(() => runInBackground(preloadMammaMia, 5000), [])

  const navItems = [
    { to: "/", icon: Home, label: t("nav.home") },
    { to: "/recipes", icon: BookOpen, label: t("nav.recipes") },
    { to: "/favorites", icon: Heart, label: t("nav.favorites") },
    { to: "/about", icon: Info, label: t("nav.about") },
  ]
  const isActive = (to: string) => (to === "/" ? pathname === "/" : pathname.startsWith(to))
  const clearFilters = (to: string) =>
    to === "/recipes" ? () => localStorage.removeItem("cucina-mia-filters") : undefined
  const addRecipeUrl = "https://github.com/PierrickMartos/Cucina-Mia/issues"

  return (
    <div className="h-dvh flex flex-col bg-surface overflow-hidden pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]">
      <a
        href="#main-content"
        onClick={(e) => {
          e.preventDefault()
          document.getElementById("main-content")?.focus()
        }}
        className="sr-only focus:not-sr-only focus:absolute focus:top-4 focus:left-4 focus:z-50 focus:px-4 focus:py-2 focus:bg-white focus:text-black focus:rounded"
      >
        {t("common.skipToContent")}
      </a>
      {/* Top App Bar */}
      <nav className="shrink-0 relative flex items-center gap-6 px-6 h-14 box-content pt-[env(safe-area-inset-top)] bg-surface/70 backdrop-blur-md z-50 print:hidden">
        {/* Holds the recipe page's back button: left of the centred logo on small screens, after the logo on large ones */}
        <div id="header-left-slot" className="w-24 shrink-0 lg:order-2 lg:w-auto" />
        <Link to="/" onClick={sayMammaMia} className="absolute left-1/2 -translate-x-1/2 lg:static lg:translate-x-0 lg:order-1">
          <h1
            key={pathname}
            className={`text-3xl font-headline text-primary font-bold tracking-[-0.05em] whitespace-nowrap ${reduceMotion ? "" : "logo-enter"}`}
          >
            CUCINA MIA
          </h1>
        </Link>
        {/* Large screens: the navigation lives in the top bar instead of the bottom tab bar */}
        <div className="hidden lg:flex lg:order-3 ml-auto items-center gap-1">
          {navItems.map(({ to, label }) => (
            <Link
              key={to}
              to={to}
              onClick={clearFilters(to)}
              aria-current={isActive(to) ? "page" : undefined}
              className={`rounded-full px-4 py-1.5 text-sm font-medium transition-colors ${
                isActive(to) ? "bg-primary/10 text-primary" : "text-muted-foreground hover:text-primary"
              }`}
            >
              {label}
            </Link>
          ))}
          <a
            href={addRecipeUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="ml-2 inline-flex items-center gap-1.5 rounded-full border border-border px-4 py-1.5 text-sm font-medium text-muted-foreground hover:text-primary hover:border-primary/40 transition-colors"
          >
            <PlusCircle className="h-4 w-4" />
            {t("nav.add")}
          </a>
        </div>
        <div className="ml-auto lg:ml-0 lg:order-4 w-24 lg:w-auto flex justify-end shrink-0">
          <LanguageSwitcher />
        </div>
      </nav>

      {!online && (
        <p role="status" className="shrink-0 flex items-center justify-center gap-2 px-4 py-1.5 bg-inverse-surface text-inverse-on-surface text-xs font-medium text-center print:hidden">
          <WifiOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {t("common.offline")}
        </p>
      )}

      <InstallBanner />

      {/* Main Content */}
      <main id="main-content" tabIndex={-1} className="focus:outline-none flex-1 overflow-y-auto overflow-x-hidden">
        <div key={pathname} className={reduceMotion ? undefined : "page-enter"}>
          <Outlet />
        </div>
      </main>

      <TimerTray />

      {/* Bottom Nav Bar */}
      <nav className="lg:hidden shrink-0 flex justify-around items-center px-1 sm:px-4 pb-[max(0.375rem,env(safe-area-inset-bottom))] pt-1.5 bg-surface/70 backdrop-blur-[20px] rounded-t-xl z-50 print:hidden">
        {navItems.map(({ to, icon: Icon, label }) => {
          const active = isActive(to)
          return (
            <Link
              key={to}
              to={to}
              onClick={clearFilters(to)}
              aria-current={active ? "page" : undefined}
              className={
                active
                  ? "relative flex flex-col items-center justify-center text-primary-foreground rounded-xl px-4 py-1 scale-95 transition-transform"
                  : "relative flex flex-col items-center justify-center text-outline px-1 sm:px-5 py-1 hover:text-primary transition-colors"
              }
            >
              {active && <span ref={navIndicatorRef} className="absolute inset-0 gradient-primary rounded-xl" />}
              <Icon className="relative z-10 h-5 w-5" strokeWidth={active ? 2.5 : 2} />
              <span className="relative z-10 text-xs uppercase tracking-wider whitespace-nowrap font-semibold mt-0.5">
                {label}
              </span>
            </Link>
          )
        })}
        <IndicatorSlide indicator={navIndicatorRef} />
        <a
          href={addRecipeUrl}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={t("nav.add")}
          className="flex max-[360px]:hidden flex-col items-center justify-center text-outline px-1 sm:px-5 py-1 hover:text-primary transition-colors"
        >
          <PlusCircle className="h-5 w-5" strokeWidth={2} />
          <span className="text-xs uppercase tracking-wider whitespace-nowrap font-semibold mt-0.5">
            {t("nav.add")}
          </span>
        </a>
      </nav>
    </div>
  )
}
