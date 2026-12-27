import { useOnlineStatus } from '../hooks/useOnlineStatus.ts'
import { useI18n } from '../i18n/index.ts'

export function OfflineBanner() {
  const { t } = useI18n()
  const online = useOnlineStatus()

  if (online) return null

  return (
    <div
      role="status"
      className="rounded-md border border-warn/40 bg-warn/10 px-3 py-2 text-sm text-warn"
    >
      {t('offline.banner')}
    </div>
  )
}
