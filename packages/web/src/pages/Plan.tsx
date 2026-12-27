import { useState } from 'react'
import { fetchPlanFull, saveSettings, type PlanFull } from '../api.ts'
import { errorMessage, useApi } from '../hooks/useApi.ts'
import { useI18n, type MessageKey } from '../i18n/index.ts'
import { formatDate, formatDomainName } from '../lib/format.ts'

const BLOCK_LABEL_KEYS: Record<string, MessageKey> = {
  cards: 'plan.block.cards',
  review: 'plan.block.review',
  quiz: 'plan.block.quiz',
  subnet: 'plan.block.subnet',
  read: 'plan.block.read',
  lab: 'plan.block.lab',
  exam: 'plan.block.exam',
  'review-errors': 'plan.block.review-errors',
}

export function Plan() {
  const { t } = useI18n()
  const plan = useApi(fetchPlanFull)
  const [editing, setEditing] = useState(false)

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-medium">{t('plan.title')}</h2>
          <p className="text-sm text-ink-muted">{t('plan.subtitle')}</p>
        </div>
        <button
          type="button"
          onClick={() => setEditing((value) => !value)}
          className="rounded-md border border-ink/15 px-3 py-1.5 text-sm text-ink-muted hover:text-ink"
        >
          {editing ? t('plan.closeSettings') : t('plan.editSettings')}
        </button>
      </header>

      {editing ? (
        <PlanForm
          initialExamDate={plan.status === 'ready' ? plan.data.examDate : ''}
          initialMinutes={plan.status === 'ready' ? plan.data.dailyMinutes : 60}
          onSaved={() => {
            setEditing(false)
            plan.reload()
          }}
        />
      ) : null}

      {plan.status === 'loading' ? (
        <p className="text-sm text-ink-muted">{t('plan.calculating')}</p>
      ) : null}

      {plan.status === 'error' ? (
        <p className="rounded-lg border border-warn/40 bg-warn/10 p-3 text-sm text-warn">
          {errorMessage(plan.error)}
        </p>
      ) : null}

      {plan.status === 'ready' ? <PlanView plan={plan.data} /> : null}
    </div>
  )
}

function PlanView({ plan }: { plan: PlanFull }) {
  const { locale, t } = useI18n()

  return (
    <div className="flex flex-col gap-5">
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label={t('plan.statExam')} value={formatDate(plan.examDate, locale)} />
        <Stat label={t('plan.statMinPerDay')} value={`${plan.dailyMinutes}`} />
        <Stat label={t('plan.statStudyDays')} value={`${plan.studyDays}`} />
        <Stat label={t('plan.statExams')} value={`${plan.examDays}`} />
      </section>

      <section className="rounded-lg bg-surface-raised p-4">
        <p className="text-xs tracking-wide text-ink-muted uppercase">
          {t('plan.allocation')}
        </p>
        <ul className="mt-2 flex flex-col gap-1 text-sm">
          {plan.allocation.map((entry) => (
            <li key={entry.domainId} className="flex justify-between">
              <span>{formatDomainName(entry.domainId)}</span>
              <span className="tabular-nums text-ink-muted">{entry.minutes} min</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="flex flex-col gap-2">
        {plan.days.map((day) => (
          <article
            key={day.date}
            className={`rounded-lg border p-4 ${
              day.kind === 'exam'
                ? 'border-accent/40 bg-accent/5'
                : 'border-ink/10 bg-surface-raised'
            }`}
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-sm font-medium">{formatDate(day.date, locale)}</span>
              <span className="text-xs text-ink-muted">
                {day.kind === 'exam' ? t('plan.block.exam') : `${day.minutes} min`}
                {day.isFinalWeek ? t('plan.finalWeek') : ''}
              </span>
            </div>
            <p className="mt-1 text-sm">{day.label}</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {day.blocks.map((block, i) => {
                const labelKey = BLOCK_LABEL_KEYS[block.kind]
                return (
                  <span
                    key={`${block.kind}-${i}`}
                    className="rounded bg-surface px-2 py-0.5 text-xs text-ink-muted"
                  >
                    {labelKey !== undefined ? t(labelKey) : block.kind}
                    {block.minutes > 0 ? ` ${block.minutes}m` : ''}
                  </span>
                )
              })}
            </div>
          </article>
        ))}
      </section>
    </div>
  )
}

function PlanForm({
  initialExamDate,
  initialMinutes,
  onSaved,
}: {
  initialExamDate: string
  initialMinutes: number
  onSaved: () => void
}) {
  const { t } = useI18n()
  const [examDate, setExamDate] = useState(initialExamDate)
  const [minutes, setMinutes] = useState(initialMinutes)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await saveSettings({
        examDate: examDate === '' ? undefined : examDate,
        minutesPerDay: minutes,
      })
      onSaved()
    } catch (reason) {
      setError(errorMessage(String(reason)))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form
      onSubmit={submit}
      className="flex flex-wrap items-end gap-3 rounded-lg bg-surface-raised p-4 text-sm"
    >
      <label className="flex flex-col gap-1">
        <span className="text-ink-muted">{t('plan.examDateLabel')}</span>
        <input
          type="date"
          value={examDate}
          onChange={(event) => setExamDate(event.target.value)}
          className="rounded-md bg-surface px-3 py-2 outline-none focus:ring-2 focus:ring-accent"
        />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-ink-muted">{t('plan.minutesPerDay', { minutes })}</span>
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
      <button
        type="submit"
        disabled={busy}
        className="rounded-md bg-accent px-4 py-2 font-medium text-surface disabled:opacity-50"
      >
        {busy ? t('common.saving') : t('common.save')}
      </button>
      {error !== null ? <span className="text-warn">{error}</span> : null}
    </form>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-surface-raised px-4 py-3">
      <p className="text-xs tracking-wide text-ink-muted uppercase">{label}</p>
      <p className="mt-1 text-lg font-medium tabular-nums">{value}</p>
    </div>
  )
}
