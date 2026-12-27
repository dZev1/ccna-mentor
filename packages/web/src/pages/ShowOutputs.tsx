import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type {
  Difficulty,
  ShowExercise,
  ShowExerciseType,
  ShowOptionId,
  ShowScenarioType,
  ShowStats,
  ShowValidationResult,
} from '@ccna/shared/show'
import { createShowExercise, fetchShowStats, validateShowExercise } from '../api.ts'
import { StatChip } from '../components/StatChip.tsx'
import { errorMessage } from '../hooks/useApi.ts'
import { useHotkeys } from '../hooks/useHotkeys.ts'
import { useI18n } from '../i18n/index.ts'
import { formatPercent } from '../lib/format.ts'

const COMMAND_LABELS: Record<ShowScenarioType, string> = {
  'ip-route': 'show ip route',
  'spanning-tree': 'show spanning-tree',
  'interfaces-trunk': 'show interfaces trunk',
  'ospf-neighbor': 'show ip ospf neighbor',
  'access-lists': 'show access-lists',
  'mac-address-table': 'show mac address-table',
}

const SHOW_SCENARIO_TYPES: readonly ShowScenarioType[] = [
  'ip-route',
  'spanning-tree',
  'interfaces-trunk',
  'ospf-neighbor',
  'access-lists',
  'mac-address-table',
]

const SHOW_EXERCISE_TYPES: readonly ShowExerciseType[] = ['mixed', ...SHOW_SCENARIO_TYPES]

function isShowExerciseType(value: string): value is ShowExerciseType {
  return (SHOW_EXERCISE_TYPES as readonly string[]).includes(value)
}

function isDifficulty(value: number): value is Difficulty {
  return Number.isInteger(value) && value >= 1 && value <= 5
}

type DrillState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'error'; readonly message: string }
  | {
      readonly kind: 'ready'
      readonly exercise: ShowExercise
      readonly selected: ShowOptionId | null
      readonly submitting: boolean
      readonly validation: ShowValidationResult | null
    }

export function ShowOutputs() {
  const { t } = useI18n()
  const [type, setType] = useState<ShowExerciseType>('mixed')
  const [difficulty, setDifficulty] = useState<Difficulty>(2)
  const [drill, setDrill] = useState<DrillState>({ kind: 'loading' })
  const [streak, setStreak] = useState(0)
  const [best, setBest] = useState(0)
  const [session, setSession] = useState({ attempted: 0, correct: 0 })
  const [stats, setStats] = useState<ShowStats | null>(null)
  const [elapsed, setElapsed] = useState(0)
  const [submitError, setSubmitError] = useState<string | null>(null)

  const startedAt = useRef(Date.now())
  const requestSeq = useRef(0)

  const loadExercise = useCallback(
    async (nextType: ShowExerciseType, nextDifficulty: Difficulty) => {
      const seq = requestSeq.current + 1
      requestSeq.current = seq
      setSubmitError(null)
      setDrill({ kind: 'loading' })
      try {
        const exercise = await createShowExercise(nextType, nextDifficulty)
        if (requestSeq.current !== seq) return
        startedAt.current = Date.now()
        setElapsed(0)
        setDrill({
          kind: 'ready',
          exercise,
          selected: null,
          submitting: false,
          validation: null,
        })
      } catch (reason) {
        if (requestSeq.current !== seq) return
        setDrill({
          kind: 'error',
          message: errorMessage(String(reason)),
        })
      }
    },
    [],
  )

  useEffect(() => {
    void loadExercise('mixed', 2)
  }, [loadExercise])

  useEffect(() => {
    fetchShowStats()
      .then(setStats)
      .catch(() => undefined)
  }, [])

  const timerActive = drill.kind === 'ready' && drill.validation === null
  useEffect(() => {
    if (!timerActive) return
    const id = window.setInterval(() => {
      setElapsed(Math.floor((Date.now() - startedAt.current) / 1000))
    }, 1000)
    return () => window.clearInterval(id)
  }, [timerActive])

  const selectOption = useCallback((id: ShowOptionId) => {
    setDrill((current) => {
      if (current.kind !== 'ready' || current.validation !== null || current.submitting) {
        return current
      }
      return { ...current, selected: id }
    })
  }, [])

  const submitAnswer = useCallback(async () => {
    if (
      drill.kind !== 'ready' ||
      drill.selected === null ||
      drill.validation !== null ||
      drill.submitting
    ) {
      return
    }
    const { exercise, selected } = drill
    const durationMs = Math.max(0, Date.now() - startedAt.current)
    setSubmitError(null)
    setDrill({ ...drill, submitting: true })

    try {
      const validation = await validateShowExercise(exercise, selected, durationMs)
      setDrill((current) => {
        if (current.kind !== 'ready' || current.exercise.seed !== exercise.seed) {
          return current
        }
        return { ...current, submitting: false, validation }
      })
      setSession((s) => ({
        attempted: s.attempted + 1,
        correct: s.correct + (validation.correct ? 1 : 0),
      }))
      if (validation.correct) {
        setStreak((s) => {
          const nextValue = s + 1
          setBest((b) => Math.max(b, nextValue))
          return nextValue
        })
      } else {
        setStreak(0)
      }
      fetchShowStats()
        .then(setStats)
        .catch(() => undefined)
    } catch (reason) {
      setSubmitError(errorMessage(String(reason)))
      setDrill((current) =>
        current.kind === 'ready' ? { ...current, submitting: false } : current,
      )
    }
  }, [drill])

  const hotkeys = useMemo(
    () => ({
      '1': () => selectOption('a'),
      '2': () => selectOption('b'),
      '3': () => selectOption('c'),
      '4': () => selectOption('d'),
      a: () => selectOption('a'),
      b: () => selectOption('b'),
      c: () => selectOption('c'),
      d: () => selectOption('d'),
      Enter: () => {
        if (drill.kind !== 'ready') return
        if (drill.validation === null) {
          void submitAnswer()
        } else {
          void loadExercise(type, difficulty)
        }
      },
    }),
    [selectOption, submitAnswer, loadExercise, drill, type, difficulty],
  )

  useHotkeys(hotkeys, drill.kind === 'ready')

  const highlightedSet = useMemo(() => {
    if (drill.kind !== 'ready' || drill.validation === null) {
      return new Set<number>()
    }
    return new Set(drill.validation.highlightLines)
  }, [drill])

  return (
    <div className="flex flex-col gap-4">
      <header>
        <h2 className="text-lg font-medium">{t('show.title')}</h2>
        <p className="text-sm text-ink-muted">{t('show.subtitle')}</p>
      </header>

      <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-ink-muted">{t('show.command')}</span>
          <select
            value={type}
            onChange={(event) => {
              const nextType = event.target.value
              if (!isShowExerciseType(nextType)) return
              setType(nextType)
              void loadExercise(nextType, difficulty)
            }}
            className="rounded-md bg-surface-raised px-3 py-2 outline-none focus:ring-2 focus:ring-accent"
          >
            {SHOW_EXERCISE_TYPES.map((item) => (
              <option key={item} value={item}>
                {item === 'mixed' ? t('show.mixed') : COMMAND_LABELS[item]}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1 text-sm">
          <span className="text-ink-muted">
            {t('show.difficulty', { level: difficulty })}
          </span>
          <input
            type="range"
            min={1}
            max={5}
            value={difficulty}
            onChange={(event) => {
              const nextDifficulty = Number(event.target.value)
              if (!isDifficulty(nextDifficulty)) return
              setDifficulty(nextDifficulty)
              void loadExercise(type, nextDifficulty)
            }}
            className="accent-accent"
          />
        </label>

        <button
          type="button"
          onClick={() => void loadExercise(type, difficulty)}
          disabled={drill.kind === 'loading'}
          className="rounded-md bg-surface-raised px-4 py-2 text-sm font-medium text-ink transition hover:bg-surface disabled:opacity-50"
        >
          {t('show.new')}
        </button>
      </div>

      <div className="flex flex-wrap gap-3 text-sm">
        <StatChip label={t('drill.streak')} value={String(streak)} tone="text-accent" />
        <StatChip label={t('drill.best')} value={String(best)} tone="text-ok" />
        <StatChip
          label={t('drill.session')}
          value={`${session.correct}/${session.attempted}`}
          tone="text-ink"
        />
        <StatChip label={t('drill.time')} value={`${elapsed}s`} tone="text-ink-muted" />
        {stats !== null ? (
          <StatChip
            label={t('drill.global')}
            value={`${stats.totals.correct}/${stats.totals.attempted}`}
            tone="text-ink-muted"
          />
        ) : null}
      </div>

      {submitError !== null ? (
        <p className="rounded-lg border border-warn/40 bg-warn/10 p-3 text-sm text-warn">
          {submitError}
        </p>
      ) : null}

      {drill.kind === 'loading' ? (
        <p className="text-sm text-ink-muted">{t('show.generating')}</p>
      ) : drill.kind === 'error' ? (
        <section className="flex flex-col gap-3 rounded-lg border border-warn/40 bg-warn/10 p-4 text-sm text-warn">
          <p>{drill.message}</p>
          <div>
            <button
              type="button"
              onClick={() => void loadExercise(type, difficulty)}
              className="rounded-md bg-accent px-3 py-1.5 text-xs font-medium text-surface"
            >
              {t('show.retry')}
            </button>
          </div>
        </section>
      ) : (
        <section className="flex flex-col gap-4 rounded-lg bg-surface-raised p-5">
          <div className="overflow-hidden rounded-lg border border-slate-700/80 bg-[#0b1524] font-mono text-xs text-[#dce8f8] shadow-inner sm:text-[13px]">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-700/70 bg-[#101e33] px-3.5 py-2">
              <span className="font-semibold text-sky-300">
                {drill.exercise.devicePrompt} {drill.exercise.command}
              </span>
              <span className="text-[11px] text-slate-400">
                {t('show.domainLevel', {
                  domain: drill.exercise.domainId,
                  level: drill.exercise.difficulty,
                })}
              </span>
            </div>
            <div className="overflow-x-auto py-2.5">
              {drill.exercise.output.map((line, index) => {
                const lineNo = index + 1
                const isHighlighted = highlightedSet.has(lineNo)
                return (
                  <div
                    key={lineNo}
                    className={`flex px-3.5 leading-relaxed ${
                      isHighlighted
                        ? 'border-l-2 border-amber-300 bg-amber-400/20 text-amber-100'
                        : 'border-l-2 border-transparent'
                    }`}
                  >
                    <span
                      className={`mr-3 inline-block w-6 shrink-0 select-none text-right tabular-nums ${
                        isHighlighted ? 'font-semibold text-amber-300' : 'text-slate-500'
                      }`}
                    >
                      {lineNo}
                    </span>
                    <span className="whitespace-pre">{line.length > 0 ? line : ' '}</span>
                  </div>
                )
              })}
            </div>
          </div>

          {drill.exercise.context !== null ? (
            <div className="rounded-md border border-accent/30 bg-accent/10 px-3.5 py-2.5 font-mono text-xs text-ink sm:text-sm">
              {drill.exercise.context}
            </div>
          ) : null}

          <p className="text-base font-medium leading-relaxed text-ink">
            {drill.exercise.question}
          </p>

          <div className="grid gap-2">
            {drill.exercise.options.map((option, idx) => {
              const isSelected = drill.selected === option.id
              const validation = drill.validation
              let style = 'border-transparent bg-surface text-ink hover:border-accent/50'

              if (validation !== null) {
                if (option.id === validation.correctOptionId) {
                  style = 'border-ok bg-ok/15 text-ink'
                } else if (isSelected && !validation.correct) {
                  style = 'border-warn bg-warn/15 text-ink'
                } else {
                  style = 'border-transparent bg-surface/70 text-ink-muted'
                }
              } else if (isSelected) {
                style = 'border-accent bg-accent/15 text-ink'
              }

              return (
                <button
                  key={option.id}
                  type="button"
                  disabled={validation !== null || drill.submitting}
                  onClick={() => selectOption(option.id)}
                  className={`flex items-start gap-3 rounded-md border px-3.5 py-2.5 text-left text-sm transition ${style}`}
                >
                  <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded bg-surface-raised font-mono text-xs font-semibold uppercase text-ink-muted">
                    {option.id}
                  </span>
                  <span className="flex-1 leading-snug">{option.text}</span>
                  <span className="shrink-0 font-mono text-[11px] text-ink-muted">
                    {idx + 1}
                  </span>
                </button>
              )
            })}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {drill.validation === null ? (
              <button
                type="button"
                onClick={() => void submitAnswer()}
                disabled={drill.selected === null || drill.submitting}
                className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-surface disabled:opacity-50"
              >
                {drill.submitting ? t('show.checking') : t('drill.check')}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void loadExercise(type, difficulty)}
                className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-surface"
              >
                {t('drill.next')}
              </button>
            )}
          </div>

          {drill.validation !== null ? (
            <div
              className={`rounded-md border p-4 text-sm ${
                drill.validation.correct
                  ? 'border-ok/40 bg-ok/10'
                  : 'border-warn/40 bg-warn/10'
              }`}
            >
              <p
                className={`font-medium ${
                  drill.validation.correct ? 'text-ok' : 'text-warn'
                }`}
              >
                {drill.validation.correct
                  ? t('drill.correct')
                  : t('show.incorrectAnswer', {
                      answer: drill.validation.correctOptionId.toUpperCase(),
                    })}
              </p>
              <p className="mt-2 leading-relaxed text-ink">
                {drill.validation.explanation}
              </p>
            </div>
          ) : null}
        </section>
      )}

      {stats !== null && stats.totals.attempted > 0 ? (
        <section className="rounded-lg bg-surface-raised p-4">
          <h3 className="mb-2.5 text-xs font-medium tracking-wide text-ink-muted uppercase">
            {t('show.accuracyByCommand')}
          </h3>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {SHOW_SCENARIO_TYPES.map((scenarioType) => {
              const entry = stats.byType[scenarioType]
              if (entry === undefined || entry.attempted === 0) return null
              const accuracy = entry.correct / entry.attempted
              return (
                <CommandStatRow
                  key={scenarioType}
                  scenarioType={scenarioType}
                  attempted={entry.attempted}
                  correct={entry.correct}
                  accuracy={accuracy}
                />
              )
            })}
          </div>
        </section>
      ) : null}
    </div>
  )
}

function CommandStatRow({
  scenarioType,
  attempted,
  correct,
  accuracy,
}: {
  scenarioType: ShowScenarioType
  attempted: number
  correct: number
  accuracy: number
}) {
  const tone = accuracy >= 0.7 ? 'text-ok' : accuracy >= 0.4 ? 'text-accent' : 'text-warn'
  return (
    <div className="flex items-center justify-between rounded-md bg-surface px-3 py-2 text-xs">
      <span className="font-mono text-ink">{COMMAND_LABELS[scenarioType]}</span>
      <span className={`font-medium tabular-nums ${tone}`}>
        {formatPercent(accuracy)} ({correct}/{attempted})
      </span>
    </div>
  )
}
