import { useEffect, useRef, useState } from 'react'
import type { Meta } from '@ccna/shared'
import {
  answerAttemptItem,
  createAttempt,
  fetchMeta,
  finishAttempt,
  type CreatedAttempt,
  type FinishedAttempt,
} from '../api.ts'
import { QuestionPanel } from '../components/QuestionPanel.tsx'
import { errorMessage } from '../hooks/useApi.ts'
import { useHotkeys } from '../hooks/useHotkeys.ts'
import { useI18n, type MessageKey } from '../i18n/index.ts'
import { formatDomainName } from '../lib/format.ts'

type Phase = 'setup' | 'running' | 'summary'

const COUNTS = [5, 10, 15, 20]

const TYPE_LABEL_KEYS: Record<string, MessageKey> = {
  single: 'quiz.typeSingle',
  multi: 'quiz.typeMulti',
  ordered: 'quiz.typeOrdered',
}

export function Quiz() {
  const { t } = useI18n()
  const [meta, setMeta] = useState<Meta | null>(null)
  const [selected, setSelected] = useState<string[]>([])
  const [topicFilter, setTopicFilter] = useState<string>('all')
  const [difficultyFilter, setDifficultyFilter] = useState<number>(0)
  const [count, setCount] = useState(10)
  const [phase, setPhase] = useState<Phase>('setup')
  const [attempt, setAttempt] = useState<CreatedAttempt | null>(null)
  const [index, setIndex] = useState(0)
  const [chosen, setChosen] = useState<string[]>([])
  const [feedback, setFeedback] = useState<{
    correct: boolean
    correctAnswer: string[]
    explanation: string
  } | null>(null)
  const [result, setResult] = useState<FinishedAttempt | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const shownAt = useRef(Date.now())

  useEffect(() => {
    fetchMeta()
      .then((data) => {
        setMeta(data)
        setSelected(data.domains.map((d) => d.id))
      })
      .catch((reason: unknown) => setError(errorMessage(String(reason))))
  }, [])

  const start = async () => {
    setBusy(true)
    setError(null)
    try {
      const created = await createAttempt({
        kind: 'practice',
        count,
        domainIds: selected.length === meta?.domains.length ? undefined : selected,
        topicIds: topicFilter === 'all' ? undefined : [topicFilter],
        difficulty: difficultyFilter === 0 ? undefined : difficultyFilter,
      })
      setAttempt(created)
      setIndex(0)
      setChosen([])
      setFeedback(null)
      setResult(null)
      shownAt.current = Date.now()
      setPhase('running')
    } catch (reason) {
      setError(errorMessage(String(reason)))
    } finally {
      setBusy(false)
    }
  }

  const current = attempt?.items[index]

  const submit = async () => {
    if (attempt === null || current === undefined || chosen.length === 0 || busy) return
    setBusy(true)
    const elapsedMs = Math.max(0, Date.now() - shownAt.current)
    try {
      const response = await answerAttemptItem(
        attempt.id,
        current.index,
        chosen,
        elapsedMs,
      )
      setFeedback({
        correct: response.correct,
        correctAnswer: response.correctAnswer ?? [],
        explanation: response.explanation ?? '',
      })
    } catch (reason) {
      setError(errorMessage(String(reason)))
    } finally {
      setBusy(false)
    }
  }

  const next = async () => {
    if (attempt === null || busy) return
    if (index + 1 < attempt.items.length) {
      setIndex(index + 1)
      setChosen([])
      setFeedback(null)
      shownAt.current = Date.now()
      return
    }
    setBusy(true)
    try {
      const finished = await finishAttempt(attempt.id)
      setResult(finished)
      setPhase('summary')
    } catch (reason) {
      setError(errorMessage(String(reason)))
    } finally {
      setBusy(false)
    }
  }

  useHotkeys(
    {
      enter: () => {
        if (feedback === null) void submit()
        else void next()
      },
    },
    phase === 'running',
  )

  const toggleDomain = (id: string) => {
    const nextSelected = selected.includes(id)
      ? selected.filter((d) => d !== id)
      : [...selected, id]
    setSelected(nextSelected)
    if (topicFilter !== 'all') {
      const stillVisible = (meta?.domains ?? [])
        .filter((d) => nextSelected.includes(d.id))
        .some((d) => d.topics.some((t) => t.id === topicFilter))
      if (!stillVisible) setTopicFilter('all')
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <header>
        <h2 className="text-lg font-medium">{t('quiz.title')}</h2>
        <p className="text-sm text-ink-muted">{t('quiz.subtitle')}</p>
      </header>

      {error !== null ? (
        <p className="rounded-lg border border-warn/40 bg-warn/10 p-3 text-sm text-warn">
          {error}
        </p>
      ) : null}

      {phase === 'setup' ? (
        <section className="flex flex-col gap-4 rounded-lg bg-surface-raised p-5">
          <div>
            <p className="mb-2 text-sm text-ink-muted">{t('quiz.domains')}</p>
            <div className="flex flex-wrap gap-2">
              {(meta?.domains ?? []).map((domain) => {
                const active = selected.includes(domain.id)
                return (
                  <button
                    key={domain.id}
                    type="button"
                    onClick={() => toggleDomain(domain.id)}
                    className={`rounded-md border px-3 py-1.5 text-sm ${
                      active
                        ? 'border-accent/50 bg-accent/10 text-accent'
                        : 'border-ink/10 text-ink-muted hover:border-ink/30'
                    }`}
                  >
                    {domain.order}. {domain.name}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-ink-muted">{t('quiz.topicOptional')}</span>
              <select
                value={topicFilter}
                onChange={(event) => setTopicFilter(event.target.value)}
                className="rounded-md bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent"
              >
                <option value="all">{t('quiz.allTopics')}</option>
                {(meta?.domains ?? [])
                  .filter((d) => selected.includes(d.id))
                  .flatMap((d) => d.topics)
                  .map((topic) => (
                    <option key={topic.id} value={topic.id}>
                      {topic.name}
                    </option>
                  ))}
              </select>
            </label>

            <label className="flex flex-col gap-1 text-sm">
              <span className="text-ink-muted">{t('quiz.difficultyOptional')}</span>
              <select
                value={difficultyFilter}
                onChange={(event) => setDifficultyFilter(Number(event.target.value))}
                className="rounded-md bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent"
              >
                <option value={0}>{t('quiz.allDifficulties')}</option>
                {[1, 2, 3, 4, 5].map((level) => (
                  <option key={level} value={level}>
                    {level}/5
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div>
            <p className="mb-2 text-sm text-ink-muted">{t('quiz.questionCount')}</p>
            <div className="flex gap-2">
              {COUNTS.map((value) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setCount(value)}
                  className={`rounded-md border px-4 py-1.5 text-sm tabular-nums ${
                    count === value
                      ? 'border-accent/50 bg-accent/10 text-accent'
                      : 'border-ink/10 text-ink-muted hover:border-ink/30'
                  }`}
                >
                  {value}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={() => void start()}
            disabled={busy || selected.length === 0}
            className="self-start rounded-md bg-accent px-4 py-2 text-sm font-medium text-surface disabled:opacity-50"
          >
            {busy ? t('quiz.preparing') : t('quiz.start')}
          </button>
        </section>
      ) : null}

      {phase === 'running' && current !== undefined ? (
        <section className="flex flex-col gap-5 rounded-lg bg-surface-raised p-6">
          <div className="flex items-center justify-between text-xs text-ink-muted">
            <span>
              {t('quiz.questionProgress', {
                current: index + 1,
                total: attempt?.items.length ?? 0,
              })}
            </span>
            <span className="uppercase">
              {TYPE_LABEL_KEYS[current.question.type] !== undefined
                ? t(TYPE_LABEL_KEYS[current.question.type]!)
                : current.question.type}
            </span>
          </div>

          <QuestionPanel
            item={current}
            chosen={chosen}
            onChosen={setChosen}
            disabled={feedback !== null}
            correctAnswer={feedback?.correctAnswer ?? null}
          />

          {feedback !== null ? (
            <div
              className={`rounded-md border p-4 text-sm ${
                feedback.correct ? 'border-ok/40 bg-ok/10' : 'border-warn/40 bg-warn/10'
              }`}
            >
              <p className={`font-medium ${feedback.correct ? 'text-ok' : 'text-warn'}`}>
                {feedback.correct ? t('drill.correct') : t('drill.incorrect')}
              </p>
              <p className="mt-2 leading-relaxed text-ink">{feedback.explanation}</p>
            </div>
          ) : null}

          <div className="flex justify-end">
            {feedback === null ? (
              <button
                type="button"
                onClick={() => void submit()}
                disabled={busy || chosen.length === 0}
                className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-surface disabled:opacity-50"
              >
                {t('drill.check')}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void next()}
                disabled={busy}
                className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-surface disabled:opacity-50"
              >
                {index + 1 < (attempt?.items.length ?? 0)
                  ? t('drill.next')
                  : t('quiz.finish')}
              </button>
            )}
          </div>
        </section>
      ) : null}

      {phase === 'summary' && result !== null ? (
        <section className="flex flex-col gap-4 rounded-lg bg-surface-raised p-6">
          <p className="text-2xl font-semibold tabular-nums">{result.scaledScore}</p>
          <p className="-mt-3 text-sm text-ink-muted">
            {t('quiz.summaryCorrect', { correct: result.correct, total: result.count })}
          </p>
          <div className="flex flex-col gap-2">
            {result.breakdown.map((domain) => (
              <div key={domain.domainId} className="text-sm">
                <div className="flex justify-between">
                  <span>{formatDomainName(domain.domainId)}</span>
                  <span className="tabular-nums text-ink-muted">
                    {domain.correct}/{domain.total}
                  </span>
                </div>
                <div className="mt-1 h-1.5 overflow-hidden rounded bg-surface">
                  <div
                    className="h-full bg-accent"
                    style={{ width: `${Math.round(domain.accuracy * 100)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setPhase('setup')}
            className="self-start rounded-md bg-accent px-4 py-2 text-sm font-medium text-surface"
          >
            {t('quiz.newQuiz')}
          </button>
        </section>
      ) : null}
    </div>
  )
}
