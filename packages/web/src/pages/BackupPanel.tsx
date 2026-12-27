import { useState } from 'react'
import { exportBackup, importBackup } from '../api.ts'
import { errorMessage } from '../hooks/useApi.ts'
import { useOnlineStatus } from '../hooks/useOnlineStatus.ts'
import { useI18n, type MessageKey } from '../i18n/index.ts'

type Mode = 'replace' | 'merge'

const MODE_LABEL_KEYS: Record<Mode, MessageKey> = {
  replace: 'backup.modeReplace',
  merge: 'backup.modeMerge',
}

function isMode(value: string): value is Mode {
  return value === 'replace' || value === 'merge'
}

export function BackupPanel({ onRestored }: { onRestored?: () => void }) {
  const { t } = useI18n()
  const online = useOnlineStatus()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [file, setFile] = useState<File | null>(null)
  const [mode, setMode] = useState<Mode>('replace')
  const [summary, setSummary] = useState<string | null>(null)

  const handleExport = async () => {
    setBusy(true)
    setMessage(null)
    setError(null)
    try {
      const backup = await exportBackup()
      const stamp = backup.exportedAt.slice(0, 19).replace(/[:T]/g, '-')
      const blob = new Blob([JSON.stringify(backup, null, 2)], {
        type: 'application/json',
      })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `ccna-mentor-backup-${stamp}.json`
      link.click()
      URL.revokeObjectURL(url)
      setSummary(
        t('backup.exportSummary', {
          cards: backup.cards.length,
          questions: backup.questions.length,
          srs: backup.srsCards.length,
          reviews: backup.reviewLog.length,
          attempts: backup.attempts.length,
        }),
      )
    } catch (reason) {
      setError(errorMessage(String(reason)))
    } finally {
      setBusy(false)
    }
  }

  const handleImport = async (event: React.FormEvent) => {
    event.preventDefault()
    if (file === null) {
      setError(t('backup.chooseFile'))
      return
    }
    if (mode === 'replace' && !window.confirm(t('backup.confirmReplace'))) {
      return
    }
    setBusy(true)
    setMessage(null)
    setError(null)
    try {
      const parsed: unknown = JSON.parse(await file.text())
      const result = await importBackup(parsed, mode)
      const skipped = Object.entries(result.skipped)
        .filter(([, count]) => count > 0)
        .map(([key, count]) => `${key}: ${count}`)
      setMessage(
        t('backup.restoreSummary', {
          mode: t(MODE_LABEL_KEYS[result.mode]),
          cards: result.counts.cards,
          questions: result.counts.questions,
          reviews: result.counts.reviewLog,
          attempts: result.counts.attempts,
        }) +
          (skipped.length > 0
            ? t('backup.restoreSkipped', { items: skipped.join(', ') })
            : '') +
          (result.contentHashMatches ? '' : t('backup.restoreHashMismatch')),
      )
      setFile(null)
      onRestored?.()
    } catch (reason) {
      setError(errorMessage(String(reason)))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="flex flex-col gap-4 rounded-lg bg-surface-raised p-5">
      <h3 className="text-sm font-medium tracking-wide uppercase text-ink-muted">
        {t('backup.title')}
      </h3>
      <p className="text-sm text-ink-muted">{t('backup.description')}</p>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => void handleExport()}
          disabled={busy || !online}
          className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-surface disabled:opacity-50"
        >
          {busy ? t('backup.working') : t('backup.exportButton')}
        </button>
        {summary ? <span className="text-sm text-ok">{summary}</span> : null}
      </div>

      <form
        onSubmit={handleImport}
        className="flex flex-col gap-3 border-t border-ink/10 pt-4"
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-ink-muted">{t('backup.fileLabel')}</span>
            <input
              type="file"
              accept="application/json,.json"
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
              className="text-sm"
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-ink-muted">{t('backup.modeLabel')}</span>
            <select
              value={mode}
              onChange={(event) => {
                const next = event.target.value
                if (isMode(next)) setMode(next)
              }}
              className="rounded-md bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent"
            >
              <option value="replace">{t('backup.modeReplace')}</option>
              <option value="merge">{t('backup.modeMerge')}</option>
            </select>
          </label>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="submit"
            disabled={busy || !online}
            className="rounded-md border border-accent/40 bg-accent/10 px-4 py-2 text-sm text-accent disabled:opacity-50"
          >
            {t('backup.restoreButton')}
          </button>
          {message ? <span className="text-sm text-ok">{message}</span> : null}
          {error ? <span className="text-sm text-warn">{error}</span> : null}
        </div>
      </form>
    </section>
  )
}
