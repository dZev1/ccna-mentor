import type { MessageKey } from '../i18n/index.ts'

export type NavGroupId = 'study' | 'practice' | 'system'

export type DesktopIconName =
  | 'ubuntu'
  | 'dashboard'
  | 'terminal'
  | 'subnet'
  | 'quiz'
  | 'exam'
  | 'review'
  | 'plan'
  | 'content'
  | 'labs'
  | 'settings'
  | 'folder'
  | 'home'
  | 'network'

export interface DesktopNavItem {
  readonly to: string
  readonly labelKey: MessageKey
  readonly group: NavGroupId
  readonly icon: DesktopIconName
  readonly breadcrumbSlug: string
  readonly workspaceIndex: 0 | 1 | 2 | 3
}

export const DESKTOP_NAV_ITEMS: readonly DesktopNavItem[] = [
  {
    to: '/',
    labelKey: 'nav.dashboard',
    group: 'study',
    icon: 'dashboard',
    breadcrumbSlug: 'dashboard',
    workspaceIndex: 0,
  },
  {
    to: '/plan',
    labelKey: 'nav.plan',
    group: 'study',
    icon: 'plan',
    breadcrumbSlug: 'plan',
    workspaceIndex: 0,
  },
  {
    to: '/content',
    labelKey: 'nav.content',
    group: 'study',
    icon: 'content',
    breadcrumbSlug: 'content',
    workspaceIndex: 0,
  },
  {
    to: '/show-outputs',
    labelKey: 'nav.showOutputs',
    group: 'practice',
    icon: 'terminal',
    breadcrumbSlug: 'show-outputs',
    workspaceIndex: 1,
  },
  {
    to: '/subnetting',
    labelKey: 'nav.subnetting',
    group: 'practice',
    icon: 'subnet',
    breadcrumbSlug: 'subnetting',
    workspaceIndex: 1,
  },
  {
    to: '/quiz',
    labelKey: 'nav.quiz',
    group: 'practice',
    icon: 'quiz',
    breadcrumbSlug: 'quiz',
    workspaceIndex: 2,
  },
  {
    to: '/exam',
    labelKey: 'nav.exam',
    group: 'practice',
    icon: 'exam',
    breadcrumbSlug: 'exam',
    workspaceIndex: 2,
  },
  {
    to: '/review',
    labelKey: 'nav.review',
    group: 'practice',
    icon: 'review',
    breadcrumbSlug: 'review',
    workspaceIndex: 2,
  },
  {
    to: '/labs',
    labelKey: 'nav.labs',
    group: 'practice',
    icon: 'labs',
    breadcrumbSlug: 'labs',
    workspaceIndex: 3,
  },
  {
    to: '/settings',
    labelKey: 'nav.settings',
    group: 'system',
    icon: 'settings',
    breadcrumbSlug: 'settings',
    workspaceIndex: 0,
  },
]

export const DESKTOP_WORKSPACES: readonly {
  readonly index: 0 | 1 | 2 | 3
  readonly defaultRoute: string
  readonly labelKey: MessageKey
}[] = [
  { index: 0, defaultRoute: '/', labelKey: 'nav.dashboard' },
  { index: 1, defaultRoute: '/show-outputs', labelKey: 'nav.showOutputs' },
  { index: 2, defaultRoute: '/exam', labelKey: 'nav.exam' },
  { index: 3, defaultRoute: '/labs', labelKey: 'nav.labs' },
]

export function findNavItem(pathname: string): DesktopNavItem | undefined {
  if (pathname === '/') {
    return DESKTOP_NAV_ITEMS.find((item) => item.to === '/')
  }
  return DESKTOP_NAV_ITEMS.find(
    (item) =>
      item.to !== '/' && (pathname === item.to || pathname.startsWith(`${item.to}/`)),
  )
}
