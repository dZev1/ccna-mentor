import { Rating, State } from 'ts-fsrs'
import type { Card } from 'ts-fsrs'
import { z } from 'zod'

export interface ReviewEntry {
  readonly cardId: string
  readonly ts: Date
  readonly rating: Rating
  readonly state: State
  readonly scheduledDays: number
  readonly durationMs: number
  readonly mode: string
}

export interface RetentionStats {
  readonly totalReviews: number
  readonly dueReviews: number
  readonly remembered: number
  readonly retention: number
  readonly streakDays: number
}

function isDueReview(entry: ReviewEntry): boolean {
  return entry.state === State.Review || entry.scheduledDays > 0
}

export function retentionFromLog(entries: readonly ReviewEntry[]): number {
  const due = entries.filter(isDueReview)
  if (due.length === 0) return 0
  const remembered = due.filter((entry) => entry.rating !== Rating.Again).length
  return remembered / due.length
}

export function retentionStats(entries: readonly ReviewEntry[]): RetentionStats {
  const due = entries.filter(isDueReview)
  const remembered = due.filter((entry) => entry.rating !== Rating.Again).length
  const retention = due.length === 0 ? 0 : remembered / due.length

  const days = [...new Set(entries.map((entry) => dateKey(entry.ts)))].sort()
  let streakDays = 1
  if (days.length > 1) {
    let current = 1
    for (let i = 1; i < days.length; i += 1) {
      const previous = days[i - 1]
      const currentDay = days[i]
      if (currentDay === undefined || previous === undefined) continue
      if (dayDiffInDays(previous, currentDay) === 1) {
        current += 1
      } else {
        current = 1
      }
      streakDays = Math.max(streakDays, current)
    }
  }

  return {
    totalReviews: entries.length,
    dueReviews: due.length,
    remembered,
    retention,
    streakDays: days.length === 0 ? 0 : streakDays,
  }
}

export function persistableCard(card: Card): string {
  return JSON.stringify({
    due: card.due.getTime(),
    stability: card.stability,
    difficulty: card.difficulty,
    elapsed_days: card.elapsed_days,
    scheduled_days: card.scheduled_days,
    learning_steps: card.learning_steps,
    reps: card.reps,
    lapses: card.lapses,
    state: card.state,
    last_review: card.last_review === undefined ? null : card.last_review.getTime(),
  })
}

export const PersistedCardSchema = z.object({
  due: z.number().finite(),
  stability: z.number().finite(),
  difficulty: z.number().finite(),
  elapsed_days: z.number().finite(),
  scheduled_days: z.number().finite(),
  learning_steps: z.number().finite(),
  reps: z.number().finite(),
  lapses: z.number().finite(),
  state: z.enum(State),
  last_review: z.number().finite().nullish(),
})

export function restoreCard(json: string): Card {
  const raw = PersistedCardSchema.parse(JSON.parse(json))
  return {
    due: new Date(raw.due),
    stability: raw.stability,
    difficulty: raw.difficulty,
    elapsed_days: raw.elapsed_days,
    scheduled_days: raw.scheduled_days,
    learning_steps: raw.learning_steps,
    reps: raw.reps,
    lapses: raw.lapses,
    state: raw.state,
    last_review: raw.last_review == null ? undefined : new Date(raw.last_review),
  }
}

function dateKey(date: Date): string {
  const year = date.getUTCFullYear()
  const month = String(date.getUTCMonth() + 1).padStart(2, '0')
  const day = String(date.getUTCDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function dayDiffInDays(a: string, b: string): number {
  const msA = new Date(`${a}T00:00:00Z`).getTime()
  const msB = new Date(`${b}T00:00:00Z`).getTime()
  return Math.round((msB - msA) / 86_400_000)
}
