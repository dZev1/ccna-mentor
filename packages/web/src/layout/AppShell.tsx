import { NavLink, Outlet } from 'react-router-dom'
import { useEffect, useState } from 'react'
import type { HealthBody } from '@ccna/shared'
import { fetchHealth } from '../api.ts'
import { HealthBadge } from '../components/HealthBadge.tsx'
import { InstallButton } from '../components/InstallButton.tsx'
import { OfflineBanner } from '../components/OfflineBanner.tsx'
import { LOCALES, useI18n, type MessageKey } from '../i18n/index.ts'

const NAV_ITEMS: readonly { readonly to: string; readonly labelKey: MessageKey }[] = [
  { to: '/', labelKey: 'nav.dashboard' },
  { to: '/show-outputs', labelKey: 'nav.showOutputs' },
  { to: '/subnetting', labelKey: 'nav.subnetting' },
  { to: '/quiz', labelKey: 'nav.quiz' },
  { to: '/exam', labelKey: 'nav.exam' },
  { to: '/review', labelKey: 'nav.review' },
  { to: '/plan', labelKey: 'nav.plan' },
  { to: '/content', labelKey: 'nav.content' },
  { to: '/labs', labelKey: 'nav.labs' },
  { to: '/settings', labelKey: 'nav.settings' },
]

type BadgeState =
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly data: HealthBody }
  | { readonly status: 'error'; readonly error: string }

export function AppShell() {
  const { locale, setLocale, t } = useI18n()
  const [health, setHealth] = useState<BadgeState>({ status: 'loading' })

  useEffect(() => {
    let alive = true
    Promise.resolve()
      .then(fetchHealth)
      .then((data) => {
        if (alive) setHealth({ status: 'ready', data })
      })
      .catch((reason: unknown) => {
        if (alive) setHealth({ status: 'error', error: String(reason) })
      })
    return () => {
      alive = false
    }
  }, [])

  return (
    <div className="mx-auto flex min-h-screen max-w-6xl flex-col px-3 py-4 sm:px-6 sm:py-6">
      <div className="aero-window flex flex-1 flex-col p-2 sm:p-2.5">
        {/* Aero Glass Title Bar */}
        <header className="aero-titlebar flex flex-wrap items-center justify-between gap-3 rounded-t-md px-2 pb-2 pt-0.5">
          <div className="flex items-center gap-2.5">
            <span
              aria-hidden="true"
              className="aero-orb flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white"
            >
              IOS
            </span>
            <div className="leading-tight">
              <h1 className="aero-title-glow text-sm font-semibold tracking-tight sm:text-base">
                CCNA Mentor
              </h1>
              <p className="aero-title-glow text-[11px] opacity-85">
                {t('app.subtitle')}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <InstallButton />
            <div
              role="group"
              aria-label={t('lang.ariaLabel')}
              className="inline-flex overflow-hidden rounded-full border border-white/70 bg-white/65 text-xs backdrop-blur-xs"
            >
              {LOCALES.map((code) => {
                const active = locale === code
                return (
                  <button
                    key={code}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setLocale(code)}
                    className={`px-2 py-0.5 font-medium uppercase transition-colors ${
                      active
                        ? 'bg-accent text-white'
                        : 'text-ink-muted hover:bg-white/80 hover:text-ink'
                    }`}
                  >
                    {code}
                  </button>
                )
              })}
            </div>
            <HealthBadge health={health} />
            <div
              aria-hidden="true"
              className="aero-caption-group -mt-2.5 ml-1 hidden sm:inline-flex"
            >
              <span className="aero-caption-btn">─</span>
              <span className="aero-caption-btn">□</span>
              <span className="aero-caption-btn aero-caption-close">✕</span>
            </div>
          </div>
        </header>

        {/* Inner Aero Window Client Area */}
        <div className="aero-client flex flex-1 flex-col overflow-hidden">
          {/* Windows 7 Explorer-style Command Bar Navigation */}
          <nav
            aria-label={t('nav.ariaLabel')}
            className="aero-commandbar flex flex-wrap items-center gap-1 px-3 py-1.5"
          >
            {NAV_ITEMS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                className={({ isActive }) =>
                  isActive
                    ? 'aero-nav-tab-active rounded px-3 py-1 text-sm'
                    : 'aero-nav-tab px-3 py-1 text-sm'
                }
              >
                {t(item.labelKey)}
              </NavLink>
            ))}
          </nav>

          <div className="flex flex-1 flex-col gap-5 p-4 sm:p-6">
            <OfflineBanner />
            <main className="flex-1">
              <Outlet />
            </main>
          </div>

          {/* Windows 7 Status Bar */}
          <footer className="aero-statusbar flex flex-wrap items-center justify-between gap-2 px-4 py-1.5 text-xs text-ink-muted">
            <span>{t('app.footerLeft')}</span>
            <span>{t('app.footerRight')}</span>
          </footer>
        </div>
      </div>
    </div>
  )
}
