import { useEffect, useRef, useState } from 'react'
import { SUBNET_EXERCISE_TYPES } from '@ccna/shared/subnet'
import type { Difficulty, SubnetExercise } from '@ccna/shared/subnet'
import {
  createSubnetExercise,
  fetchSubnetStats,
  validateSubnet,
  type SubnetStats,
  type SubnetValidation,
} from '../api.ts'
import { StatChip } from '../components/StatChip.tsx'
import { errorMessage } from '../hooks/useApi.ts'
import { useI18n, type MessageKey } from '../i18n/index.ts'

const TYPE_LABEL_KEYS: Record<string, MessageKey> = {
  'network-address': 'subnet.type.network-address',
  'broadcast-address': 'subnet.type.broadcast-address',
  'first-usable': 'subnet.type.first-usable',
  'last-usable': 'subnet.type.last-usable',
  'host-count': 'subnet.type.host-count',
  'prefix-from-mask': 'subnet.type.prefix-from-mask',
  'mask-from-prefix': 'subnet.type.mask-from-prefix',
  'wildcard-from-prefix': 'subnet.type.wildcard-from-prefix',
  'split-equal': 'subnet.type.split-equal',
  vlsm: 'subnet.type.vlsm',
  summarize: 'subnet.type.summarize',
  'ipv6-split-64': 'subnet.type.ipv6-split-64',
  'ipv6-eui64': 'subnet.type.ipv6-eui64',
  'ipv6-link-local': 'subnet.type.ipv6-link-local',
}

type SubnetExerciseType = (typeof SUBNET_EXERCISE_TYPES)[number]

function isSubnetExerciseType(value: string): value is SubnetExerciseType {
  return (SUBNET_EXERCISE_TYPES as readonly string[]).includes(value)
}

function isDifficulty(value: number): value is Difficulty {
  return Number.isInteger(value) && value >= 1 && value <= 5
}

export function Subnetting() {
  const { t } = useI18n()
  const [type, setType] = useState<SubnetExerciseType>('network-address')
  const [difficulty, setDifficulty] = useState<Difficulty>(2)
  const [exercise, setExercise] = useState<SubnetExercise | null>(null)
  const [answer, setAnswer] = useState('')
  const [result, setResult] = useState<SubnetValidation | null>(null)
  const [streak, setStreak] = useState(0)
  const [best, setBest] = useState(0)
  const [session, setSession] = useState({ attempted: 0, correct: 0 })
  const [stats, setStats] = useState<SubnetStats | null>(null)
  const [elapsed, setElapsed] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const startedAt = useRef(Date.now())
  const inputRef = useRef<HTMLInputElement>(null)
  const requestSeq = useRef(0)

  const next = async (
    nextType: (typeof SUBNET_EXERCISE_TYPES)[number] = type,
    nextDifficulty: Difficulty = difficulty,
  ) => {
    const seq = ++requestSeq.current
    setBusy(true)
    setError(null)
    setResult(null)
    setAnswer('')
    try {
      const ex = await createSubnetExercise(nextType, nextDifficulty)
      if (seq !== requestSeq.current) return
      setExercise(ex)
      startedAt.current = Date.now()
      setElapsed(0)
      inputRef.current?.focus()
    } catch (reason) {
      if (seq !== requestSeq.current) return
      setError(errorMessage(String(reason)))
    } finally {
      if (seq === requestSeq.current) setBusy(false)
    }
  }

  useEffect(() => {
    void next()
  }, [])

  useEffect(() => {
    fetchSubnetStats()
      .then(setStats)
      .catch(() => undefined)
  }, [])

  useEffect(() => {
    if (exercise === null || result !== null) return
    const id = window.setInterval(() => {
      setElapsed(Math.floor((Date.now() - startedAt.current) / 1000))
    }, 1000)
    return () => window.clearInterval(id)
  }, [exercise, result])

  const submit = async () => {
    if (busy || exercise === null || answer.trim() === '' || result !== null) return
    const seq = requestSeq.current
    setBusy(true)
    setError(null)
    const durationMs = Math.max(0, Date.now() - startedAt.current)
    try {
      const validation = await validateSubnet(exercise, answer.trim(), durationMs)
      if (seq !== requestSeq.current) return
      setResult(validation)
      setSession((s) => ({
        attempted: s.attempted + 1,
        correct: s.correct + (validation.correct ? 1 : 0),
      }))
      if (validation.correct) {
        setStreak((s) => {
          const value = s + 1
          setBest((b) => Math.max(b, value))
          return value
        })
      } else {
        setStreak(0)
      }
      fetchSubnetStats()
        .then(setStats)
        .catch(() => undefined)
    } catch (reason) {
      if (seq !== requestSeq.current) return
      setError(errorMessage(String(reason)))
    } finally {
      if (seq === requestSeq.current) setBusy(false)
    }
  }

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      if (busy) return
      if (result === null) void submit()
      else void next()
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <header>
        <h2 className="text-lg font-medium">{t('subnet.title')}</h2>
        <p className="text-sm text-ink-muted">{t('subnet.subtitle')}</p>
      </header>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-ink-muted">{t('subnet.type')}</span>
          <select
            value={type}
            onChange={(event) => {
              const nextType = event.target.value
              if (!isSubnetExerciseType(nextType)) return
              setType(nextType)
              void next(nextType, difficulty)
            }}
            className="rounded-md bg-surface-raised px-3 py-2 outline-none focus:ring-2 focus:ring-accent"
          >
            {SUBNET_EXERCISE_TYPES.map((item) => {
              const labelKey = TYPE_LABEL_KEYS[item]
              return (
                <option key={item} value={item}>
                  {labelKey !== undefined ? t(labelKey) : item}
                </option>
              )
            })}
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
              void next(type, nextDifficulty)
            }}
            className="accent-accent"
          />
        </label>
      </div>

      <div className="flex flex-wrap gap-4 text-sm">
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

      {error !== null ? (
        <p className="rounded-lg border border-warn/40 bg-warn/10 p-3 text-sm text-warn">
          {error}
        </p>
      ) : null}

      {exercise !== null ? (
        <section className="flex flex-col gap-4 rounded-lg bg-surface-raised p-6">
          <p className="text-base leading-relaxed">{exercise.prompt}</p>

          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              ref={inputRef}
              value={answer}
              disabled={busy || result !== null}
              onChange={(event) => setAnswer(event.target.value)}
              onKeyDown={onKeyDown}
              placeholder={t('subnet.placeholder')}
              className="flex-1 rounded-md bg-surface px-3 py-2 font-mono text-sm outline-none focus:ring-2 focus:ring-accent disabled:opacity-60"
            />
            {result === null ? (
              <button
                type="button"
                onClick={() => void submit()}
                disabled={busy || answer.trim() === ''}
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
                {t('drill.next')}
              </button>
            )}
          </div>

          {result !== null ? (
            <div
              className={`rounded-md border p-4 text-sm ${
                result.correct ? 'border-ok/40 bg-ok/10' : 'border-warn/40 bg-warn/10'
              }`}
            >
              <p className={`font-medium ${result.correct ? 'text-ok' : 'text-warn'}`}>
                {result.correct
                  ? t('drill.correct')
                  : t('subnet.incorrectExpected', {
                      expected: String(result.expected),
                    })}
              </p>
              <p className="mt-2 leading-relaxed text-ink">{result.explanation}</p>
            </div>
          ) : null}
        </section>
      ) : (
        <p className="text-sm text-ink-muted">{t('subnet.generating')}</p>
      )}
    </div>
  )
}
