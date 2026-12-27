import { useState } from 'react'
import { fetchErrors, type ErrorGroup } from '../api.ts'
import { errorMessage, useApi } from '../hooks/useApi.ts'
import { useI18n } from '../i18n/index.ts'

export function Review() {
  const { t } = useI18n()
  const errors = useApi(fetchErrors)

  return (
    <div className="flex flex-col gap-4">
      <header>
        <h2 className="text-lg font-medium">{t('review.title')}</h2>
        <p className="text-sm text-ink-muted">{t('review.subtitle')}</p>
      </header>

      {errors.status === 'loading' ? (
        <p className="text-sm text-ink-muted">{t('review.loading')}</p>
      ) : null}

      {errors.status === 'error' ? (
        <p className="rounded-lg border border-warn/40 bg-warn/10 p-3 text-sm text-warn">
          {errorMessage(errors.error)}
        </p>
      ) : null}

      {errors.status === 'ready' && errors.data.errors.length === 0 ? (
        <div className="rounded-lg bg-surface-raised p-8 text-center">
          <p className="text-lg font-medium">{t('review.emptyTitle')}</p>
          <p className="mt-1 text-sm text-ink-muted">{t('review.emptySubtitle')}</p>
        </div>
      ) : null}

      {errors.status === 'ready' && errors.data.errors.length > 0 ? (
        <ul className="flex flex-col gap-3">
          {errors.data.errors.map((group) => (
            <ErrorCard key={group.topicId} group={group} />
          ))}
        </ul>
      ) : null}
    </div>
  )
}

function ErrorCard({ group }: { group: ErrorGroup }) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const optionById = new Map(group.options.map((option) => [option.id, option.text]))

  return (
    <li className="rounded-lg bg-surface-raised">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
      >
        <span>
          <span className="font-medium">{group.topicName}</span>
          <span className="ml-2 rounded-full bg-warn/15 px-2 py-0.5 text-xs text-warn">
            {group.count === 1
              ? t('review.missOne', { count: group.count })
              : t('review.missMany', { count: group.count })}
          </span>
        </span>
        <span aria-hidden="true" className="text-ink-muted">
          {open ? '−' : '+'}
        </span>
      </button>

      {open ? (
        <div className="flex flex-col gap-3 border-t border-ink/10 px-4 py-4 text-sm">
          <p className="leading-relaxed whitespace-pre-line">{group.stem}</p>

          <div className="flex flex-col gap-1.5">
            {group.options.map((option) => {
              const isCorrect = group.correct.includes(option.id)
              const isChosen = group.yourAnswer.includes(option.id)
              const tone = isCorrect
                ? 'border-ok/40 bg-ok/10'
                : isChosen
                  ? 'border-warn/40 bg-warn/10'
                  : 'border-ink/10'
              return (
                <div
                  key={option.id}
                  className={`flex items-start gap-2 rounded-md border px-3 py-1.5 ${tone}`}
                >
                  <span className="text-xs uppercase text-ink-muted">{option.id}</span>
                  <span>{option.text}</span>
                  {isChosen ? (
                    <span className="ml-auto shrink-0 text-xs text-warn">
                      {t('review.yourAnswer')}
                    </span>
                  ) : isCorrect ? (
                    <span className="ml-auto shrink-0 text-xs text-ok">
                      {t('review.correctOption')}
                    </span>
                  ) : null}
                </div>
              )
            })}
            {group.yourAnswer.length === 0 ? (
              <p className="text-xs text-warn">
                {t('review.unanswered', {
                  answer: group.correct.map((id) => optionById.get(id) ?? id).join(', '),
                })}
              </p>
            ) : null}
          </div>

          <p className="leading-relaxed text-ink-muted">{group.explanation}</p>
        </div>
      ) : null}
    </li>
  )
}
