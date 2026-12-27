import { useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { fetchHealth } from '../api.ts'
import type { HealthBadgeState } from '../components/HealthBadge.tsx'
import { OfflineBanner } from '../components/OfflineBanner.tsx'
import { useI18n, type MessageKey } from '../i18n/index.ts'
import { BottomPanel } from './BottomPanel.tsx'
import { DesktopIcon } from './DesktopIcons.tsx'
import { DESKTOP_NAV_ITEMS, findNavItem, type NavGroupId } from './desktopNav.ts'
import { TopPanel } from './TopPanel.tsx'

const SIDEBAR_GROUPS: readonly {
  readonly id: NavGroupId
  readonly labelKey: MessageKey
}[] = [
  { id: 'study', labelKey: 'desktop.group.study' },
  { id: 'practice', labelKey: 'desktop.group.practice' },
  { id: 'system', labelKey: 'desktop.group.system' },
]

export function AppShell() {
  const { t } = useI18n()
  const location = useLocation()
  const [health, setHealth] = useState<HealthBadgeState>({ status: 'loading' })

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

  const currentItem = findNavItem(location.pathname)
  const currentPageLabel = currentItem ? t(currentItem.labelKey) : t('notFound.title')
  const currentIcon = currentItem?.icon ?? 'folder'

  return (
    <div className="ubuntu-wallpaper flex h-screen w-screen flex-col overflow-hidden">
      <TopPanel health={health} />

      {/* Desktop workspace area framing the maximized Radiance window */}
      <div className="flex min-h-0 flex-1 flex-col p-1.5">
        <div className="ubuntu-window flex min-h-0 flex-1 flex-col overflow-hidden">
          {/* Ubuntu Radiance Window Title Bar */}
          <div className="ubuntu-titlebar flex shrink-0 items-center justify-between gap-3 px-3 py-1.5 select-none">
            <div className="flex min-w-0 items-center gap-2">
              <DesktopIcon name={currentIcon} size={16} />
              <div className="flex min-w-0 items-baseline gap-2">
                <h1 className="truncate text-sm font-semibold text-ink">
                  {t('desktop.window.title')} — {currentPageLabel}
                </h1>
                <span className="truncate text-[11px] text-ink-muted">
                  {t('app.subtitle')}
                </span>
              </div>
            </div>

            <div aria-hidden="true" className="flex shrink-0 items-center gap-1.5">
              <span className="ubuntu-winbtn">−</span>
              <span className="ubuntu-winbtn">□</span>
              <span className="ubuntu-winbtn ubuntu-winbtn-close">×</span>
            </div>
          </div>

          {/* Nautilus Location / Path Toolbar */}
          <div
            aria-label={t('desktop.breadcrumb.ariaLabel')}
            className="ubuntu-toolbar flex shrink-0 items-center gap-1 px-2.5 py-1 text-xs"
          >
            <Link to="/" className="ubuntu-pathbtn flex items-center gap-1.5 px-2 py-0.5">
              <DesktopIcon name="home" size={14} />
              <span>{t('desktop.places.home')}</span>
            </Link>
            <Link to="/" className="ubuntu-pathbtn flex items-center gap-1 px-2 py-0.5">
              <DesktopIcon name="folder" size={14} />
              <span>{t('desktop.breadcrumb.root')}</span>
            </Link>
            <span className="ubuntu-pathbtn ubuntu-pathbtn-active flex items-center gap-1.5 px-2 py-0.5">
              <DesktopIcon name={currentIcon} size={14} />
              <span>{currentItem?.breadcrumbSlug ?? currentPageLabel}</span>
            </span>
          </div>

          {/* Two-Pane Nautilus Body */}
          <div className="flex min-h-0 flex-1 overflow-hidden">
            <nav
              aria-label={t('nav.ariaLabel')}
              className="ubuntu-sidebar flex w-56 shrink-0 flex-col gap-3 overflow-y-auto py-2"
            >
              {SIDEBAR_GROUPS.map((group) => {
                const items = DESKTOP_NAV_ITEMS.filter((item) => item.group === group.id)
                return (
                  <div key={group.id} className="flex flex-col gap-0.5">
                    <div className="px-3 pb-1 text-[10px] font-semibold tracking-wider text-ink-muted uppercase">
                      {t(group.labelKey)}
                    </div>
                    {items.map((item) => (
                      <NavLink
                        key={item.to}
                        to={item.to}
                        end={item.to === '/'}
                        className={({ isActive }) =>
                          `flex items-center gap-2 px-3 py-1.5 text-sm ${
                            isActive
                              ? 'ubuntu-sidebar-item-active'
                              : 'ubuntu-sidebar-item'
                          }`
                        }
                      >
                        <DesktopIcon name={item.icon} size={15} />
                        <span className="truncate">{t(item.labelKey)}</span>
                      </NavLink>
                    ))}
                  </div>
                )
              })}
            </nav>

            <div className="min-w-0 flex-1 overflow-y-auto bg-white p-6">
              <div className="flex flex-col gap-5">
                <OfflineBanner />
                <main className="flex flex-col gap-5">
                  <Outlet />
                </main>
              </div>
            </div>
          </div>

          {/* Window Status Bar */}
          <div className="ubuntu-statusbar flex shrink-0 items-center justify-between px-3 py-1 text-xs text-ink-muted">
            <span>{t('app.footerLeft')}</span>
            <span>{t('app.footerRight')}</span>
          </div>
        </div>
      </div>

      <BottomPanel currentItem={currentItem} />
    </div>
  )
}
