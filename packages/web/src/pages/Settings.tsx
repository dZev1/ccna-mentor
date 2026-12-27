import { useCallback, useEffect, useState } from 'react'
import {
  createImport,
  deleteImport,
  fetchImports,
  fetchMeta,
  fetchSettings,
  saveSettings,
  type ImportSummary,
} from '../api.ts'
import { BackupPanel } from './BackupPanel.tsx'
import { errorMessage } from '../hooks/useApi.ts'
import { LOCALES, useI18n, type Locale } from '../i18n/index.ts'

type ImportFormat = 'csv' | 'tsv' | 'apkg'

function isImportFormat(value: string): value is ImportFormat {
  return value === 'csv' || value === 'tsv' || value === 'apkg'
}

export function Settings() {
  const { locale, setLocale, t } = useI18n()
  const [settingsState, setSettingsState] = useState<
    | { status: 'loading' }
    | {
        status: 'ready'
        examDate: string
        minutesPerDay: number
        targetRetention: number
        passThreshold: number
      }
    | { status: 'error'; error: string }
  >({ status: 'loading' })
  const [examDate, setExamDate] = useState('')
  const [minutes, setMinutes] = useState(60)
  const [targetRetention, setTargetRetention] = useState(0.9)
  const [passThreshold, setPassThreshold] = useState(825)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState<string | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)

  const [imports, setImports] = useState<
    | { status: 'loading' }
    | { status: 'ready'; data: ImportSummary[] }
    | { status: 'error'; error: string }
  >({ status: 'loading' })

  const loadAll = useCallback(async () => {
    const [settingsRes, importsRes] = await Promise.allSettled([
      fetchSettings(),
      fetchImports(),
    ])
    if (settingsRes.status === 'fulfilled') {
      const settings = settingsRes.value
      setSettingsState({
        status: 'ready',
        examDate: settings.plan.examDate ?? '',
        minutesPerDay: settings.plan.minutesPerDay,
        targetRetention: settings.plan.targetRetention ?? 0.9,
        passThreshold: settings.plan.passThreshold ?? 825,
      })
      setExamDate(settings.plan.examDate ?? '')
      setMinutes(settings.plan.minutesPerDay)
      setTargetRetention(settings.plan.targetRetention ?? 0.9)
      setPassThreshold(settings.plan.passThreshold ?? 825)
    } else {
      setSettingsState({
        status: 'error',
        error: errorMessage(String(settingsRes.reason)),
      })
    }

    if (importsRes.status === 'fulfilled') {
      setImports({ status: 'ready', data: importsRes.value.imports })
    } else {
      setImports({
        status: 'error',
        error: errorMessage(String(importsRes.reason)),
      })
    }
  }, [])

  useEffect(() => {
    void loadAll()
  }, [loadAll])

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault()
    setSaving(true)
    setSaved(null)
    setSaveError(null)
    try {
      await saveSettings({
        examDate: examDate === '' ? undefined : examDate,
        minutesPerDay: minutes,
        targetRetention,
        passThreshold,
      })
      setSaved(t('settings.saved'))
    } catch (reason) {
      setSaveError(errorMessage(String(reason)))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h2 className="text-lg font-medium">{t('settings.title')}</h2>
        <p className="text-sm text-ink-muted">{t('settings.subtitle')}</p>
      </header>

      <section className="flex flex-col gap-3 rounded-lg bg-surface-raised p-5">
        <div>
          <h3 className="text-sm font-medium tracking-wide uppercase text-ink-muted">
            {t('settings.languageSection')}
          </h3>
          <p className="mt-1 text-sm text-ink-muted">
            {t('settings.languageDescription')}
          </p>
        </div>
        <div role="group" aria-label={t('lang.ariaLabel')} className="flex gap-2">
          {LOCALES.map((code: Locale) => {
            const active = locale === code
            return (
              <button
                key={code}
                type="button"
                aria-pressed={active}
                onClick={() => setLocale(code)}
                className={`rounded-md border px-4 py-1.5 text-sm font-medium ${
                  active
                    ? 'border-accent/50 bg-accent/10 text-accent'
                    : 'border-ink/10 text-ink-muted hover:border-ink/30'
                }`}
              >
                {code === 'es' ? t('lang.es') : t('lang.en')}
              </button>
            )
          })}
        </div>
      </section>

      {settingsState.status === 'error' ? (
        <section className="rounded-lg border border-warn/40 bg-warn/10 p-4 text-sm text-warn">
          {settingsState.error}
        </section>
      ) : null}

      {settingsState.status === 'ready' ? (
        <form onSubmit={handleSave} className="flex flex-col gap-4">
          <section className="flex flex-col gap-4 rounded-lg bg-surface-raised p-5">
            <h3 className="text-sm font-medium tracking-wide uppercase text-ink-muted">
              {t('settings.planSection')}
            </h3>
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-ink-muted">{t('settings.examDate')}</span>
              <input
                type="date"
                value={examDate}
                onChange={(event) => setExamDate(event.target.value)}
                className="rounded-md bg-surface px-3 py-2 outline-none focus:ring-2 focus:ring-accent"
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-ink-muted">
                {t('settings.minutesPerDay', { minutes })}
              </span>
              <input
                type="range"
                min={10}
                max={180}
                step={5}
                value={minutes}
                onChange={(event) => setMinutes(Number(event.target.value))}
                className="accent-accent"
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-ink-muted">
                {t('settings.targetRetention', {
                  percent: Math.round(targetRetention * 100),
                })}
              </span>
              <input
                type="range"
                min={0.7}
                max={0.97}
                step={0.01}
                value={targetRetention}
                onChange={(event) => setTargetRetention(Number(event.target.value))}
                className="accent-accent"
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-ink-muted">
                {t('settings.passThreshold', { threshold: passThreshold })}
              </span>
              <input
                type="range"
                min={600}
                max={950}
                step={5}
                value={passThreshold}
                onChange={(event) => setPassThreshold(Number(event.target.value))}
                className="accent-accent"
              />
            </label>
          </section>

          <div className="flex items-center gap-3">
            <button
              type="submit"
              disabled={saving}
              className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-surface disabled:opacity-50"
            >
              {saving ? t('common.saving') : t('settings.save')}
            </button>
            {saved ? <span className="text-sm text-ok">{saved}</span> : null}
            {saveError ? <span className="text-sm text-warn">{saveError}</span> : null}
          </div>
        </form>
      ) : settingsState.status === 'loading' ? (
        <p className="text-sm text-ink-muted">{t('settings.loading')}</p>
      ) : null}

      <Importer imports={imports} onChanged={() => void loadAll()} />

      <BackupPanel onRestored={() => void loadAll()} />
    </div>
  )
}

function Importer({
  imports,
  onChanged,
}: {
  imports:
    | { status: 'loading' }
    | { status: 'ready'; data: ImportSummary[] }
    | { status: 'error'; error: string }
  onChanged: () => void
}) {
  const { t } = useI18n()
  const [meta, setMeta] = useState<{ id: string; name: string }[] | null>(null)
  const [name, setName] = useState('')
  const [format, setFormat] = useState<ImportFormat>('csv')
  const [topicId, setTopicId] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null)

  useEffect(() => {
    fetchMeta()
      .then((data) => {
        const topics = data.domains.flatMap((domain) => domain.topics)
        setTopicId(topics[0]?.id ?? '')
        setMeta(topics.map((topic) => ({ id: topic.id, name: topic.name })))
      })
      .catch(() => setMeta([]))
  }, [])

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (file === null) {
      setMessage({ text: t('settings.importerChooseFile'), ok: false })
      return
    }
    setBusy(true)
    setMessage(null)
    try {
      const contentBase64 = await file
        .arrayBuffer()
        .then((buf) => toBase64(buf, t('settings.fileReadError')))
      const result = await createImport({
        name: name.trim() !== '' ? name.trim() : file.name.replace(/\.[^.]+$/, ''),
        format,
        targetTopicId: topicId === '' ? null : topicId,
        contentBase64: contentBase64,
      })
      setMessage({
        text: t('settings.importerSuccess', { count: result.itemCount }),
        ok: true,
      })
      setFile(null)
      setName('')
      onChanged()
    } catch (reason) {
      setMessage({
        text: errorMessage(String(reason)),
        ok: false,
      })
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="flex flex-col gap-4 rounded-lg bg-surface-raised p-5">
      <h3 className="text-sm font-medium tracking-wide uppercase text-ink-muted">
        {t('settings.importerSection')}
      </h3>

      <form onSubmit={handleSubmit} className="flex flex-col gap-3">
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-ink-muted">{t('settings.importerName')}</span>
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder={t('settings.importerNamePlaceholder')}
              className="rounded-md bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent"
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-ink-muted">{t('settings.importerFormat')}</span>
            <select
              value={format}
              onChange={(event) => {
                const next = event.target.value
                if (isImportFormat(next)) setFormat(next)
              }}
              className="rounded-md bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent"
            >
              <option value="csv">csv</option>
              <option value="tsv">tsv</option>
              <option value="apkg">{t('settings.importerFormatApkg')}</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-ink-muted">{t('settings.importerTargetTopic')}</span>
            <select
              value={topicId}
              onChange={(event) => setTopicId(event.target.value)}
              className="rounded-md bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent"
            >
              <option value="">{t('settings.importerNoTopic')}</option>
              {(meta ?? []).map((topic) => (
                <option key={topic.id} value={topic.id}>
                  {topic.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        <label className="flex flex-col gap-1 text-sm">
          <span className="text-ink-muted">{t('settings.importerFile')}</span>
          <input
            type="file"
            accept=".csv,.tsv,.txt,.apkg"
            onChange={(event) => {
              const selected = event.target.files?.[0] ?? null
              setFile(selected)
              if (selected !== null) {
                const lower = selected.name.toLowerCase()
                if (lower.endsWith('.apkg')) setFormat('apkg')
                else if (lower.endsWith('.tsv')) setFormat('tsv')
                else if (lower.endsWith('.csv')) setFormat('csv')
              }
            }}
            className="text-sm"
          />
        </label>

        <div className="flex items-center gap-3">
          <button
            type="submit"
            disabled={busy}
            className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-surface disabled:opacity-50"
          >
            {busy ? t('settings.importing') : t('settings.import')}
          </button>
          {message ? (
            <span className={`text-sm ${message.ok ? 'text-ok' : 'text-warn'}`}>
              {message.text}
            </span>
          ) : null}
        </div>
      </form>

      <ImportsList imports={imports} onDeleted={onChanged} />
    </section>
  )
}

function ImportsList({
  imports,
  onDeleted,
}: {
  imports:
    | { status: 'loading' }
    | { status: 'ready'; data: ImportSummary[] }
    | { status: 'error'; error: string }
  onDeleted: () => void
}) {
  const { t } = useI18n()
  const [deleteError, setDeleteError] = useState<string | null>(null)

  if (imports.status === 'loading') {
    return <p className="text-sm text-ink-muted">{t('settings.loadingImports')}</p>
  }

  if (imports.status === 'error') {
    return <p className="text-sm text-warn">{imports.error}</p>
  }

  if (imports.data.length === 0) {
    return <p className="text-sm text-ink-muted">{t('settings.noImports')}</p>
  }

  return (
    <div className="flex flex-col gap-2">
      {deleteError ? <p className="text-sm text-warn">{deleteError}</p> : null}
      <ul className="flex flex-col gap-2">
        {imports.data.map((item) => (
          <li key={item.id} className="flex items-baseline justify-between gap-3 text-sm">
            <span>
              <span className="font-medium">{item.name}</span>
              <span className="ml-2 text-xs text-ink-muted">
                {t('settings.importItemMeta', {
                  format: item.format,
                  count: item.itemCount,
                  date: item.importedAt.slice(0, 10),
                })}
              </span>
            </span>
            <button
              type="button"
              onClick={() => {
                if (
                  !window.confirm(t('settings.confirmDeleteImport', { name: item.name }))
                )
                  return
                setDeleteError(null)
                void deleteImport(item.id)
                  .then(() => onDeleted())
                  .catch((reason: unknown) =>
                    setDeleteError(errorMessage(String(reason))),
                  )
              }}
              className="text-xs text-warn hover:underline"
            >
              {t('settings.deleteImport')}
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

function toBase64(buffer: ArrayBuffer, readErrorMessage: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '')
    reader.onerror = () => reject(reader.error ?? new Error(readErrorMessage))
    reader.readAsDataURL(new Blob([buffer]))
  })
}
