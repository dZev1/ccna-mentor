import { useEffect } from 'react'
import type { MetaTopic } from '@ccna/shared'
import { useI18n } from '../../i18n/index.ts'

export function Modal({
  title,
  onClose,
  children,
}: {
  title: string
  onClose: () => void
  children: React.ReactNode
}) {
  const { t } = useI18n()
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  return (
    <div
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
      className="fixed inset-0 z-20 flex items-start justify-center overflow-y-auto bg-black/60 p-4 sm:p-8"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="ubuntu-window w-full max-w-2xl overflow-hidden"
      >
        <div className="ubuntu-titlebar flex items-center justify-between px-3 py-1.5">
          <h3 className="text-sm font-semibold text-ink">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            className="flex items-center gap-1.5 text-xs text-ink-muted hover:text-ink"
          >
            <span>{t('modal.close')}</span>
            <span aria-hidden="true" className="ubuntu-winbtn ubuntu-winbtn-close">
              ×
            </span>
          </button>
        </div>
        <div className="bg-surface-raised p-5">{children}</div>
      </div>
    </div>
  )
}

export function DialogActions({
  busy,
  error,
  submitLabel,
  onClose,
}: {
  busy: boolean
  error: string | null
  submitLabel: string
  onClose: () => void
}) {
  const { t } = useI18n()

  return (
    <div className="flex items-center gap-3 border-t border-ink/10 pt-3">
      <button
        type="submit"
        disabled={busy}
        className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-surface disabled:opacity-50"
      >
        {busy ? t('common.saving') : submitLabel}
      </button>
      <button
        type="button"
        onClick={onClose}
        className="text-sm text-ink-muted hover:text-ink"
      >
        {t('common.cancel')}
      </button>
      {error ? <span className="text-sm text-warn">{error}</span> : null}
    </div>
  )
}

export function TopicSelect({
  value,
  topics,
  onChange,
}: {
  value: string
  topics: readonly MetaTopic[]
  onChange: (id: string) => void
}) {
  const { t } = useI18n()

  return (
    <label className="flex flex-col gap-1 text-sm">
      <span className="text-ink-muted">{t('common.topic')}</span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="rounded-md bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent"
      >
        {topics.map((topic) => (
          <option key={topic.id} value={topic.id}>
            {topic.name}
          </option>
        ))}
      </select>
    </label>
  )
}

export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span className="text-ink-muted">{label}</span>
      {children}
    </label>
  )
}
