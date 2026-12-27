import {
  createEmptyCard,
  fsrs,
  generatorParameters,
  Rating,
  type FSRS,
  type Grade,
} from 'ts-fsrs'
import type { Card } from 'ts-fsrs'

export type UiGrade = 0 | 1 | 2 | 3

export const GRADES: readonly Grade[] = [
  Rating.Again,
  Rating.Hard,
  Rating.Good,
  Rating.Easy,
]

export interface GradeResult {
  readonly card: Card
  readonly rating: Rating
  readonly scheduledDays: number
}

export type { Grade } from 'ts-fsrs'

export interface Scheduler {
  readonly desiredRetention: number
  readonly srs: FSRS
  emptyCard(now: Date): Card
  grade(card: Card, grade: UiGrade, now: Date): GradeResult
  retrievability(card: Card, now: Date): number
}

export interface SchedulerOptions {
  readonly desiredRetention?: number
}

export function createScheduler(options: SchedulerOptions = {}): Scheduler {
  const desiredRetention = options.desiredRetention ?? 0.9
  const params = generatorParameters({ request_retention: desiredRetention })
  const srs = fsrs(params)

  return {
    desiredRetention,
    srs,
    emptyCard(now: Date): Card {
      return createEmptyCard(now)
    },
    grade(card: Card, grade: UiGrade, now: Date): GradeResult {
      const rating = GRADES[grade] ?? Rating.Good
      const record = srs.next(card, now, rating)
      return {
        card: record.card,
        rating: record.log.rating,
        scheduledDays: record.card.scheduled_days,
      }
    },
    retrievability(card: Card, now: Date): number {
      return srs.get_retrievability(card, now, false)
    },
  }
}
