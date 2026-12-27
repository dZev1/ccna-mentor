import { Link } from 'react-router-dom'
import { useI18n } from '../i18n/index.ts'
import { DesktopIcon } from './DesktopIcons.tsx'
import { DESKTOP_WORKSPACES, type DesktopNavItem } from './desktopNav.ts'

interface Props {
  readonly currentItem: DesktopNavItem | undefined
}

export function BottomPanel({ currentItem }: Props) {
  const { t } = useI18n()
  const isLabs = currentItem?.to === '/labs'
  const activeWorkspaceIndex = currentItem?.workspaceIndex ?? 0
  const currentLabel = currentItem ? t(currentItem.labelKey) : t('notFound.title')

  return (
    <footer
      aria-label={t('desktop.panel.bottomAria')}
      className="ubuntu-panel-bottom flex h-7 shrink-0 items-center justify-between gap-2 px-2 text-xs select-none"
    >
      {/* Left Window List */}
      <div className="flex min-w-0 items-center gap-1">
        <Link
          to="/labs"
          className={`flex items-center gap-1.5 rounded-xs px-2.5 py-0.5 text-xs ${
            isLabs ? 'ubuntu-taskbtn-active' : 'ubuntu-taskbtn'
          }`}
        >
          <DesktopIcon name="terminal" size={14} />
          <span className="truncate font-mono">{t('desktop.taskbar.terminal')}</span>
        </Link>

        <Link
          to={isLabs ? '/' : (currentItem?.to ?? '/')}
          className={`flex min-w-0 items-center gap-1.5 rounded-xs px-2.5 py-0.5 text-xs ${
            !isLabs ? 'ubuntu-taskbtn-active' : 'ubuntu-taskbtn'
          }`}
        >
          <DesktopIcon name="folder" size={14} />
          <span className="truncate">
            {t('desktop.window.title')} — {currentLabel}
          </span>
        </Link>
      </div>

      {/* Right 4-Cell Workspace Switcher */}
      <nav
        aria-label={t('desktop.workspace.ariaLabel')}
        className="flex shrink-0 items-center gap-0.5 rounded-xs border border-[#9d988f] bg-[#cbc7be] p-0.5"
      >
        {DESKTOP_WORKSPACES.map((ws) => {
          const active = ws.index === activeWorkspaceIndex
          const label = t(ws.labelKey)
          return (
            <Link
              key={ws.index}
              to={ws.defaultRoute}
              title={label}
              aria-label={t('desktop.workspace.itemAria', {
                n: ws.index + 1,
                label,
              })}
              aria-current={active ? 'page' : undefined}
              className={`flex h-5 w-7 items-center justify-center rounded-[2px] text-[10px] font-semibold ${
                active ? 'ubuntu-workspace-cell-active' : 'ubuntu-workspace-cell'
              }`}
            >
              {ws.index + 1}
            </Link>
          )
        })}
      </nav>
    </footer>
  )
}
