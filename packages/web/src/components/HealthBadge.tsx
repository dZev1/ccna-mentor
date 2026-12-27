import type { HealthBody } from '@ccna/shared'
import { useI18n } from '../i18n/index.ts'

export type HealthBadgeState =
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly data: HealthBody }
  | { readonly status: 'error'; readonly error: string }

interface Props {
  readonly health: HealthBadgeState
}

export function HealthBadge({ health }: Props) {
  const { t } = useI18n()

  if (health.status === 'loading') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded border border-[#b6b2a9] bg-[#ebe9e3] px-2 py-0.5 text-[11px] text-ink-muted">
        <span className="h-2 w-2 rounded-full bg-[#9a968e]" aria-hidden="true" />
        {t('health.checking')}
      </span>
    )
  }

  if (health.status === 'error') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded border border-warn/45 bg-[#faeaea] px-2 py-0.5 text-[11px] font-medium text-warn">
        <span className="h-2 w-2 rounded-full bg-warn" aria-hidden="true" />
        {t('health.unavailable')}
      </span>
    )
  }

  const { status, version, content } = health.data
  const isOk = status === 'ok'
  const tone = isOk
    ? 'border-ok/40 bg-[#eef6ee] text-ok'
    : 'border-warn/45 bg-[#faeaea] text-warn'
  const dot = isOk ? 'bg-ok' : 'bg-warn'

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 text-[11px] font-medium ${tone}`}
    >
      <span className={`h-2 w-2 rounded-full ${dot}`} aria-hidden="true" />
      {t('health.summary', {
        status: isOk ? t('health.ready') : t('health.degraded'),
        version,
        count: content.questions,
      })}
    </span>
  )
}
