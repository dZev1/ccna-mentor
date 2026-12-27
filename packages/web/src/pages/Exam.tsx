import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  answerAttemptItem,
  createAttempt,
  fetchSettings,
  finishAttempt,
  type CreatedAttempt,
  type FinishedAttempt,
} from '../api.ts'
import { QuestionPanel } from '../components/QuestionPanel.tsx'
import { formatDomainName, formatPercent } from '../lib/format.ts'
import { errorMessage } from '../hooks/useApi.ts'
import { useHotkeys } from '../hooks/useHotkeys.ts'
import { useI18n } from '../i18n/index.ts'

type Phase = 'setup' | 'running' | 'summary'

const COUNTS = [30, 60, 100]
const SECONDS_PER_QUESTION = 75

export function Exam() {
  const { t } = useI18n()
  const [phase, setPhase] = useState<Phase>('setup')
  const [count, setCount] = useState(60)
  const [attempt, setAttempt] = useState<CreatedAttempt | null>(null)
  const [index, setIndex] = useState(0)
  const [answers, setAnswers] = useState<Record<number, string[]>>({})
  const [flagged, setFlagged] = useState<Set<number>>(new Set())
  const [secondsLeft, setSecondsLeft] = useState(0)
  const [result, setResult] = useState<FinishedAttempt | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [passThreshold, setPassThreshold] = useState(825)
  const submitRef = useRef<() => Promise<void> | void>(() => undefined)
  const submittedRef = useRef(false)
  const timeByItemRef = useRef<Record<number, number>>({})
  const questionEnteredAtRef = useRef<number>(Date.now())

  useEffect(() => {
    let alive = true
    fetchSettings()
      .then((settings) => {
        if (alive && typeof settings.plan.passThreshold === 'number') {
          setPassThreshold(settings.plan.passThreshold)
        }
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [])

  const submit = useCallback(
    async (auto = false) => {
      if (attempt === null || busy) return
      if (!auto) {
        const total = attempt.items.length
        const answered = Object.values(answers).filter((list) => list.length > 0).length
        const unanswered = total - answered
        if (
          unanswered > 0 &&
          !window.confirm(
            unanswered === 1
              ? t('exam.confirmUnansweredOne', { count: unanswered })
              : t('exam.confirmUnansweredMany', { count: unanswered }),
          )
        ) {
          return
        }
      }
      submittedRef.current = true
      setBusy(true)
      setError(null)
      const activeItem = attempt.items[index]
      if (activeItem !== undefined) {
        const elapsed = Math.max(0, Date.now() - questionEnteredAtRef.current)
        timeByItemRef.current[activeItem.index] =
          (timeByItemRef.current[activeItem.index] ?? 0) + elapsed
        questionEnteredAtRef.current = Date.now()
      }
      try {
        for (const item of attempt.items) {
          const chosen = answers[item.index]
          const isFlagged = flagged.has(item.index)
          const spentMs = timeByItemRef.current[item.index] ?? 0
          if ((chosen !== undefined && chosen.length > 0) || isFlagged) {
            await answerAttemptItem(
              attempt.id,
              item.index,
              chosen ?? [],
              spentMs,
              isFlagged,
            )
          }
        }
        const finished = await finishAttempt(attempt.id)
        setResult(finished)
        setPhase('summary')
      } catch (reason) {
        if (!auto) submittedRef.current = false
        setError(errorMessage(String(reason)))
      } finally {
        setBusy(false)
      }
    },
    [attempt, answers, busy, flagged, index, t],
  )

  submitRef.current = () => submit(true)

  const start = async () => {
    setBusy(true)
    setError(null)
    try {
      const created = await createAttempt({ kind: 'exam', count })
      submittedRef.current = false
      setAttempt(created)
      setAnswers({})
      setFlagged(new Set())
      timeByItemRef.current = {}
      questionEnteredAtRef.current = Date.now()
      setIndex(0)
      setSecondsLeft(created.items.length * SECONDS_PER_QUESTION)
      setResult(null)
      setPhase('running')
    } catch (reason) {
      setError(errorMessage(String(reason)))
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    if (phase !== 'running') return
    const id = window.setInterval(() => {
      setSecondsLeft((value) => (value <= 1 ? 0 : value - 1))
    }, 1000)
    return () => window.clearInterval(id)
  }, [phase])

  useEffect(() => {
    if (phase === 'running' && secondsLeft === 0 && !submittedRef.current) {
      submittedRef.current = true
      void submitRef.current()
    }
  }, [phase, secondsLeft])

  const current = attempt?.items[index]
  const chosen = current === undefined ? [] : (answers[current.index] ?? [])

  const setChosen = (next: string[]) => {
    if (current === undefined) return
    setAnswers((prev) => ({ ...prev, [current.index]: next }))
  }

  const goTo = (next: number) => {
    const total = attempt?.items.length ?? 0
    if (next < 0 || next >= total) return
    if (current !== undefined) {
      const elapsed = Math.max(0, Date.now() - questionEnteredAtRef.current)
      timeByItemRef.current[current.index] =
        (timeByItemRef.current[current.index] ?? 0) + elapsed
    }
    questionEnteredAtRef.current = Date.now()
    setIndex(next)
  }

  const toggleFlag = () => {
    setFlagged((prev) => {
      const next = new Set(prev)
      if (next.has(index)) next.delete(index)
      else next.add(index)
      return next
    })
  }

  useHotkeys(
    {
      arrowright: () => goTo(index + 1),
      arrowleft: () => goTo(index - 1),
      f: () => toggleFlag(),
    },
    phase === 'running',
  )

  const answeredCount = useMemo(
    () => Object.values(answers).filter((list) => list.length > 0).length,
    [answers],
  )

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-medium">{t('exam.title')}</h2>
          <p className="text-sm text-ink-muted">{t('exam.subtitle')}</p>
        </div>
        {phase === 'running' ? (
          <div className="text-right">
            <p className="text-xs tracking-wide text-ink-muted uppercase">
              {t('exam.time')}
            </p>
            <p
              className={`text-2xl font-semibold tabular-nums ${
                secondsLeft <= 300 ? 'text-warn' : 'text-ink'
              }`}
            >
              {formatClock(secondsLeft)}
            </p>
          </div>
        ) : null}
      </header>

      {error !== null ? (
        <p className="rounded-lg border border-warn/40 bg-warn/10 p-3 text-sm text-warn">
          {error}
        </p>
      ) : null}

      {phase === 'setup' ? (
        <section className="flex flex-col gap-4 rounded-lg bg-surface-raised p-5">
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
          <p className="text-sm text-ink-muted">
            {t('exam.estimatedDuration', {
              duration: formatClock(count * SECONDS_PER_QUESTION),
              threshold: passThreshold,
            })}
          </p>
          <button
            type="button"
            onClick={() => void start()}
            disabled={busy}
            className="self-start rounded-md bg-accent px-4 py-2 text-sm font-medium text-surface disabled:opacity-50"
          >
            {busy ? t('quiz.preparing') : t('exam.start')}
          </button>
        </section>
      ) : null}

      {phase === 'running' && attempt !== null ? (
        <div className="grid gap-4 lg:grid-cols-[1fr_220px]">
          <section className="flex flex-col gap-5 rounded-lg bg-surface-raised p-6">
            <div className="flex items-center justify-between text-xs text-ink-muted">
              <span>
                {t('quiz.questionProgress', {
                  current: index + 1,
                  total: attempt.items.length,
                })}
              </span>
              <button
                type="button"
                onClick={toggleFlag}
                className={`rounded px-2 py-1 ${
                  flagged.has(index)
                    ? 'bg-warn/20 text-warn'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                {flagged.has(index) ? t('exam.flagged') : t('exam.flag')}
              </button>
            </div>

            {current !== undefined ? (
              <QuestionPanel item={current} chosen={chosen} onChosen={setChosen} />
            ) : null}

            <div className="flex justify-between">
              <button
                type="button"
                onClick={() => goTo(index - 1)}
                disabled={index === 0}
                className="rounded-md border border-ink/15 px-4 py-2 text-sm disabled:opacity-40"
              >
                {t('exam.previous')}
              </button>
              <button
                type="button"
                onClick={() => goTo(index + 1)}
                disabled={index + 1 >= attempt.items.length}
                className="rounded-md border border-ink/15 px-4 py-2 text-sm disabled:opacity-40"
              >
                {t('drill.next')}
              </button>
            </div>
          </section>

          <aside className="flex flex-col gap-4 rounded-lg bg-surface-raised p-4">
            <div>
              <p className="text-xs tracking-wide text-ink-muted uppercase">
                {t('exam.progress')}
              </p>
              <p className="text-sm tabular-nums">
                {t('exam.answeredCount', {
                  answered: answeredCount,
                  total: attempt.items.length,
                })}
              </p>
            </div>
            <div className="grid grid-cols-6 gap-1.5 lg:grid-cols-5">
              {attempt.items.map((item, i) => {
                const isAnswered = (answers[item.index] ?? []).length > 0
                const isCurrent = i === index
                let tone = 'bg-surface text-ink-muted'
                if (isAnswered) tone = 'bg-accent/25 text-ink'
                if (flagged.has(i)) tone = 'bg-warn/25 text-warn'
                if (isCurrent) tone += ' ring-2 ring-accent'
                return (
                  <button
                    key={item.index}
                    type="button"
                    onClick={() => goTo(i)}
                    className={`h-7 rounded text-xs tabular-nums ${tone}`}
                  >
                    {i + 1}
                  </button>
                )
              })}
            </div>
            <button
              type="button"
              onClick={() => void submit()}
              disabled={busy}
              className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-surface disabled:opacity-50"
            >
              {busy ? t('exam.submitting') : t('exam.submit')}
            </button>
          </aside>
        </div>
      ) : null}

      {phase === 'summary' && result !== null ? (
        <section className="flex flex-col gap-4 rounded-lg bg-surface-raised p-6">
          <div className="flex items-baseline gap-3">
            <p className="text-3xl font-semibold tabular-nums">{result.scaledScore}</p>
            <span
              className={`rounded-full px-3 py-1 text-xs font-medium ${
                result.passed ? 'bg-ok/15 text-ok' : 'bg-warn/15 text-warn'
              }`}
            >
              {t('exam.cutoff', {
                verdict: result.passed ? t('exam.passed') : t('exam.failed'),
                cutoff: result.cutoff,
              })}
            </span>
          </div>
          <p className="text-sm text-ink-muted">
            {t('exam.summaryStats', {
              correct: result.correct,
              total: result.count,
              answered: result.answered,
            })}
          </p>

          <div className="flex flex-col gap-2">
            {result.breakdown.map((domain) => (
              <div key={domain.domainId} className="text-sm">
                <div className="flex justify-between">
                  <span>{formatDomainName(domain.domainId)}</span>
                  <span className="tabular-nums text-ink-muted">
                    {domain.correct}/{domain.total} · {formatPercent(domain.accuracy)}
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
            {t('exam.newExam')}
          </button>
        </section>
      ) : null}
    </div>
  )
}

function formatClock(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${minutes}:${String(seconds).padStart(2, '0')}`
}
