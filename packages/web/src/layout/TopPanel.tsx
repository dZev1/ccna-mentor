import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { HealthBadge, type HealthBadgeState } from '../components/HealthBadge.tsx'
import { InstallButton } from '../components/InstallButton.tsx'
import { useInstallPrompt } from '../hooks/useInstallPrompt.ts'
import { LOCALES, useI18n } from '../i18n/index.ts'
import { DesktopIcon } from './DesktopIcons.tsx'
import { DESKTOP_NAV_ITEMS, type DesktopNavItem } from './desktopNav.ts'

type OpenMenu = 'applications' | 'places' | 'system' | null

interface Props {
  readonly health: HealthBadgeState
}

const PLACES_PATHS = ['/', '/content', '/plan', '/labs', '/review'] as const

function formatClock(now: Date, locale: 'es' | 'en'): string {
  return new Intl.DateTimeFormat(locale === 'es' ? 'es-ES' : 'en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(now)
}

export function TopPanel({ health }: Props) {
  const { locale, setLocale, t } = useI18n()
  const location = useLocation()
  const [openMenu, setOpenMenu] = useState<OpenMenu>(null)
  const [now, setNow] = useState<Date>(() => new Date())
  const panelRef = useRef<HTMLElement>(null)
  const { canInstall, installed, install } = useInstallPrompt()

  useEffect(() => {
    setOpenMenu(null)
  }, [location.pathname])

  useEffect(() => {
    if (openMenu === null) return

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpenMenu(null)
      }
    }

    const onMouseDown = (event: MouseEvent) => {
      const target = event.target
      if (
        panelRef.current &&
        target instanceof Node &&
        !panelRef.current.contains(target)
      ) {
        setOpenMenu(null)
      }
    }

    window.addEventListener('keydown', onKeyDown)
    document.addEventListener('mousedown', onMouseDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('mousedown', onMouseDown)
    }
  }, [openMenu])

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(new Date())
    }, 30_000)
    return () => window.clearInterval(timer)
  }, [])

  const studyItems = DESKTOP_NAV_ITEMS.filter((item) => item.group === 'study')
  const practiceItems = DESKTOP_NAV_ITEMS.filter((item) => item.group === 'practice')
  const placesItems: DesktopNavItem[] = PLACES_PATHS.map((path) =>
    DESKTOP_NAV_ITEMS.find((item) => item.to === path),
  ).filter((item): item is DesktopNavItem => item !== undefined)
  const settingsItem = DESKTOP_NAV_ITEMS.find((item) => item.to === '/settings')

  const toggleMenu = (menu: Exclude<OpenMenu, null>) => {
    setOpenMenu((prev) => (prev === menu ? null : menu))
  }

  return (
    <header
      ref={panelRef}
      aria-label={t('desktop.panel.topAria')}
      className="ubuntu-panel-top relative z-30 flex h-7 shrink-0 items-center justify-between px-2 text-xs select-none"
    >
      {/* Left GNOME 2 Menu Bar */}
      <nav aria-label={t('desktop.menu.ariaLabel')} className="flex items-center gap-0.5">
        {/* Applications */}
        <div className="relative">
          <button
            type="button"
            aria-expanded={openMenu === 'applications'}
            aria-haspopup="menu"
            onClick={() => toggleMenu('applications')}
            className={`ubuntu-panel-menubtn flex items-center gap-1.5 px-2 py-0.5 font-semibold ${
              openMenu === 'applications' ? 'ubuntu-panel-menubtn-open' : ''
            }`}
          >
            <DesktopIcon name="ubuntu" size={14} />
            <span>{t('desktop.menu.applications')}</span>
          </button>

          {openMenu === 'applications' ? (
            <div
              role="menu"
              className="ubuntu-menu absolute left-0 top-full mt-0.5 w-56 py-1"
            >
              <div className="px-2.5 py-1 text-[10px] font-semibold tracking-wider text-ink-muted uppercase">
                {t('desktop.group.study')}
              </div>
              {studyItems.map((item) => (
                <Link
                  key={item.to}
                  to={item.to}
                  role="menuitem"
                  onClick={() => setOpenMenu(null)}
                  className="ubuntu-menu-item flex items-center gap-2 px-3 py-1.5 text-xs"
                >
                  <DesktopIcon name={item.icon} size={14} />
                  <span>{t(item.labelKey)}</span>
                </Link>
              ))}
              <div className="my-1 border-t border-[#d8d4cc]" />
              <div className="px-2.5 py-1 text-[10px] font-semibold tracking-wider text-ink-muted uppercase">
                {t('desktop.group.practice')}
              </div>
              {practiceItems.map((item) => (
                <Link
                  key={item.to}
                  to={item.to}
                  role="menuitem"
                  onClick={() => setOpenMenu(null)}
                  className="ubuntu-menu-item flex items-center gap-2 px-3 py-1.5 text-xs"
                >
                  <DesktopIcon name={item.icon} size={14} />
                  <span>{t(item.labelKey)}</span>
                </Link>
              ))}
            </div>
          ) : null}
        </div>

        {/* Places */}
        <div className="relative">
          <button
            type="button"
            aria-expanded={openMenu === 'places'}
            aria-haspopup="menu"
            onClick={() => toggleMenu('places')}
            className={`ubuntu-panel-menubtn px-2 py-0.5 font-medium ${
              openMenu === 'places' ? 'ubuntu-panel-menubtn-open' : ''
            }`}
          >
            {t('desktop.menu.places')}
          </button>

          {openMenu === 'places' ? (
            <div
              role="menu"
              className="ubuntu-menu absolute left-0 top-full mt-0.5 w-52 py-1"
            >
              {placesItems.map((item) => (
                <Link
                  key={item.to}
                  to={item.to}
                  role="menuitem"
                  onClick={() => setOpenMenu(null)}
                  className="ubuntu-menu-item flex items-center gap-2 px-3 py-1.5 text-xs"
                >
                  <DesktopIcon name={item.to === '/' ? 'home' : item.icon} size={14} />
                  <span>{t(item.labelKey)}</span>
                </Link>
              ))}
            </div>
          ) : null}
        </div>

        {/* System */}
        <div className="relative">
          <button
            type="button"
            aria-expanded={openMenu === 'system'}
            aria-haspopup="menu"
            onClick={() => toggleMenu('system')}
            className={`ubuntu-panel-menubtn px-2 py-0.5 font-medium ${
              openMenu === 'system' ? 'ubuntu-panel-menubtn-open' : ''
            }`}
          >
            {t('desktop.menu.system')}
          </button>

          {openMenu === 'system' ? (
            <div
              role="menu"
              className="ubuntu-menu absolute left-0 top-full mt-0.5 w-56 py-1"
            >
              {settingsItem ? (
                <Link
                  to={settingsItem.to}
                  role="menuitem"
                  onClick={() => setOpenMenu(null)}
                  className="ubuntu-menu-item flex items-center gap-2 px-3 py-1.5 text-xs"
                >
                  <DesktopIcon name="settings" size={14} />
                  <span>{t(settingsItem.labelKey)}</span>
                </Link>
              ) : null}
              <div className="my-1 border-t border-[#d8d4cc]" />
              <div className="px-2.5 py-1 text-[10px] font-semibold tracking-wider text-ink-muted uppercase">
                {t('desktop.system.language')}
              </div>
              {LOCALES.map((code) => (
                <button
                  key={code}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setLocale(code)
                    setOpenMenu(null)
                  }}
                  className="ubuntu-menu-item flex w-full items-center justify-between px-3 py-1.5 text-left text-xs"
                >
                  <span>{code === 'es' ? t('lang.es') : t('lang.en')}</span>
                  {locale === code ? (
                    <span className="font-bold" aria-hidden="true">
                      ✓
                    </span>
                  ) : null}
                </button>
              ))}
              {canInstall && !installed ? (
                <>
                  <div className="my-1 border-t border-[#d8d4cc]" />
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setOpenMenu(null)
                      void install()
                    }}
                    className="ubuntu-menu-item flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs"
                  >
                    <DesktopIcon name="ubuntu" size={14} />
                    <span>{t('install.label')}</span>
                  </button>
                </>
              ) : null}
            </div>
          ) : null}
        </div>
      </nav>

      {/* Right System Tray */}
      <div className="flex items-center gap-2">
        <InstallButton />
        <div
          role="group"
          aria-label={t('lang.ariaLabel')}
          className="inline-flex overflow-hidden rounded border border-[#a8a39a] bg-[#eceae5] text-[11px]"
        >
          {LOCALES.map((code) => {
            const active = locale === code
            return (
              <button
                key={code}
                type="button"
                aria-pressed={active}
                onClick={() => setLocale(code)}
                className={`px-1.5 py-0.5 font-semibold uppercase transition-colors ${
                  active
                    ? 'bg-accent text-white'
                    : 'text-ink-muted hover:bg-[#e1ded7] hover:text-ink'
                }`}
              >
                {code}
              </button>
            )
          })}
        </div>
        <HealthBadge health={health} />
        <time
          dateTime={now.toISOString()}
          className="pl-1 font-medium text-ink tabular-nums"
        >
          {formatClock(now, locale)}
        </time>
      </div>
    </header>
  )
}
