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
      className="rounded border border-[#b84417] bg-accent px-2 py-0.5 text-[11px] font-medium text-white shadow-xs hover:brightness-105 disabled:opacity-60"
    >
      {busy ? t('install.installing') : t('install.label')}
    </button>
  )
}
