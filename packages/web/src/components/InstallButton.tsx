import { useState } from 'react'
import { useInstallPrompt } from '../hooks/useInstallPrompt.ts'
import { useI18n } from '../i18n/index.ts'

export function InstallButton() {
  const { t } = useI18n()
  const { canInstall, installed, install } = useInstallPrompt()
  const [busy, setBusy] = useState(false)

  if (installed || !canInstall) return null

  return (
    <button
      type="button"
      disabled={busy}
      onClick={() => {
        setBusy(true)
        void install().finally(() => setBusy(false))
      }}
      className="rounded-md border border-accent/40 bg-accent/10 px-3 py-1 text-sm text-accent hover:bg-accent/20 disabled:opacity-60"
    >
      {busy ? t('install.installing') : t('install.label')}
    </button>
  )
}
