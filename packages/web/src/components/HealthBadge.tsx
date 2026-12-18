import type { HealthBody } from '@ccna/shared'
import { useI18n } from '../i18n/index.ts'

interface Props {
  health:
    | { status: 'loading' }
    | { status: 'ready'; data: HealthBody }
    | { status: 'error'; error: string }
}

export function HealthBadge({ health }: Props) {
  const { t } = useI18n()

  if (health.status === 'loading') {
    return (
      <span className="rounded-full border border-white/70 bg-white/65 px-3 py-0.5 text-xs text-ink-muted backdrop-blur-xs">
        {t('health.checking')}
      </span>
    )
  }

  if (health.status === 'error') {
    return (
      <span className="rounded-full border border-warn/50 bg-white/80 px-3 py-0.5 text-xs font-medium text-warn backdrop-blur-xs">
        {t('health.unavailable')}
      </span>
    )
  }

  const { status, version, content } = health.data
  const tone =
    status === 'ok'
      ? 'border-ok/45 bg-white/80 text-ok'
      : 'border-warn/50 bg-white/80 text-warn'

  return (
    <span
      className={`rounded-full border px-3 py-0.5 text-xs font-medium backdrop-blur-xs ${tone}`}
    >
      {t('health.summary', {
        status: status === 'ok' ? t('health.ready') : t('health.degraded'),
        version,
        count: content.questions,
      })}
    </span>
  )
}
