import { describe, expect, it } from 'vitest'
import { Rating, State } from 'ts-fsrs'
import type { Card } from 'ts-fsrs'
import { createRng } from '../rng/index.ts'
import { createScheduler, type UiGrade } from './scheduler.ts'
import { reviewQueue, type ReviewCard } from './queue.ts'
import {
  persistableCard,
  restoreCard,
  retentionFromLog,
  retentionStats,
  type ReviewEntry,
} from './stats.ts'

interface SimulationResult {
  readonly retention: number
  readonly dueReviews: number
  readonly remembered: number
}

function simulate(
  desiredRetention: number,
  days: number,
  newPerDay: number,
  successProbability = desiredRetention,
): SimulationResult {
  const scheduler = createScheduler({ desiredRetention })
  const rng = createRng(`sim:${desiredRetention}:${days}:${newPerDay}`)
  const cards = new Map<number, Card>()
  const log: ReviewEntry[] = []
  let nextId = 0
  const start = new Date('2026-01-01T00:00:00Z')

  for (let day = 0; day < days; day += 1) {
    const now = new Date(start.getTime() + day * 86_400_000)
    for (let k = 0; k < newPerDay; k += 1) {
      const id = nextId
      nextId += 1
      cards.set(id, scheduler.emptyCard(now))
    }

    for (const [id, card] of cards) {
      if (card.due.getTime() > now.getTime()) continue
      const isDue = card.scheduled_days > 0
      const success = rng.bool(successProbability)
      const grade = (success ? 2 : 0) as UiGrade
      const result = scheduler.grade(card, grade, now)
      if (isDue) {
        log.push({
          cardId: String(id),
          ts: now,
          rating: result.rating,
          state: card.state,
          scheduledDays: card.scheduled_days,
          durationMs: 1000,
          mode: 'review',
        })
      }
      cards.set(id, result.card)
    }
  }

  const dueReviews = log.length
  const remembered = log.filter((entry) => entry.rating !== Rating.Again).length
  return {
    retention: dueReviews === 0 ? 0 : remembered / dueReviews,
    dueReviews,
    remembered,
  }
}

describe('scheduler', () => {
  it('produces a new empty card that is due immediately', () => {
    const scheduler = createScheduler()
    const now = new Date('2026-05-01T12:00:00Z')
    const card = scheduler.emptyCard(now)
    expect(card.state).toBe(State.New)
    expect(card.reps).toBe(0)
    expect(card.due.getTime()).toBeLessThanOrEqual(now.getTime())
    expect(scheduler.desiredRetention).toBe(0.9)
  })

  it('moves a card to review after a good grade and advances the due date', () => {
    const scheduler = createScheduler()
    const now = new Date('2026-05-01T12:00:00Z')
    let card = scheduler.emptyCard(now)
    card = scheduler.grade(card, 2, now).card
    expect(card.reps).toBeGreaterThan(0)
    const good = scheduler.grade(card, 2, now)
    expect(good.card.due.getTime()).toBeGreaterThan(now.getTime())
  })

  it('returns a retrievability between 0 and 1', () => {
    const scheduler = createScheduler()
    const now = new Date('2026-05-01T12:00:00Z')
    const card = scheduler.emptyCard(now)
    const value = scheduler.retrievability(card, now)
    expect(value).toBeGreaterThanOrEqual(0)
    expect(value).toBeLessThanOrEqual(1)
  })
})

describe('gate: measured retention approaches the desired retention', () => {
  it('converges to 0.9 with 90% retention in a long simulation', () => {
    const result = simulate(0.9, 180, 12)
    expect(result.dueReviews).toBeGreaterThan(5000)
    expect(Math.abs(result.retention - 0.9)).toBeLessThan(0.03)
  })

  it('converges to a lower desired retention (0.85)', () => {
    const result = simulate(0.85, 180, 12)
    expect(result.dueReviews).toBeGreaterThan(5000)
    expect(Math.abs(result.retention - 0.85)).toBeLessThan(0.03)
  })
})

describe('reviewQueue', () => {
  function card(
    id: string,
    dueAt: Date,
    overrides: Partial<ReviewCard> = {},
  ): ReviewCard {
    return {
      cardId: id,
      topicId: 't1',
      front: `front ${id}`,
      back: `back ${id}`,
      hint: null,
      due: dueAt,
      stability: 1,
      difficulty: 1,
      reps: 0,
      lapses: 0,
      isNew: dueAt.getTime() <= new Date('2026-05-01T12:00:00Z').getTime(),
      ...overrides,
    }
  }

  it('returns due cards first, filling remaining space with overthrust', () => {
    const now = new Date('2026-05-01T12:00:00Z')
    const cards = [
      card('d1', new Date('2026-04-30T00:00:00Z')),
      card('d2', new Date('2026-05-01T00:00:00Z')),
      card('u1', new Date('2026-05-02T00:00:00Z')),
      card('u2', new Date('2026-05-03T00:00:00Z')),
    ]
    const queue = reviewQueue(cards, { limit: 3, now })
    expect(queue.map((c) => c.cardId)).toEqual(['d1', 'd2', 'u1'])
  })

  it('prioritises higher lapse counts ahead of later due dates', () => {
    const now = new Date('2026-05-01T12:00:00Z')
    const cards = [
      card('u1', new Date('2026-05-05T00:00:00Z'), { lapses: 3 }),
      card('d1', new Date('2026-05-02T00:00:00Z'), { lapses: 0 }),
    ]
    const queue = reviewQueue(cards, { limit: 1, now })
    expect(queue.map((c) => c.cardId)).toEqual(['d1'])
  })
})

describe('retention stats', () => {
  it('counts goals over due reviews only and reports streaks', () => {
    const entry = (ts: Date, rating: Rating, scheduledDays: number): ReviewEntry => ({
      cardId: 'c1',
      ts,
      rating,
      state: State.Review,
      scheduledDays,
      durationMs: 500,
      mode: 'review',
    })
    const base = new Date('2026-05-01T00:00:00Z')
    const log = [
      entry(base, Rating.Good, 7),
      entry(new Date(base.getTime() + 86_400_000), Rating.Again, 3),
      entry(new Date(base.getTime() + 2 * 86_400_000), Rating.Good, 5),
      entry(base, Rating.Again, 0),
    ]
    expect(retentionFromLog(log)).toBe(2 / 4)
    const stats = retentionStats(log)
    expect(stats.totalReviews).toBe(4)
    expect(stats.dueReviews).toBe(4)
    expect(stats.remembered).toBe(2)
    expect(stats.retention).toBe(0.5)
    expect(stats.streakDays).toBe(3)
  })
})

describe('state persistence roundtrip', () => {
  it('restores a card identical to the saved one', () => {
    const scheduler = createScheduler()
    const now = new Date('2026-05-01T12:00:00Z')
    let card: Card = scheduler.emptyCard(now)
    card = scheduler.grade(card, 2, now).card
    const json = persistableCard(card)
    const restored = restoreCard(json)
    expect(restored.due.getTime()).toBe(card.due.getTime())
    expect(restored.stability).toBeCloseTo(card.stability, 6)
    expect(restored.state).toBe(card.state)
    expect(restored.lapses).toBe(card.lapses)
  })

  it('treats missing or null last_review as undefined instead of Invalid Date', () => {
    const scheduler = createScheduler()
    const card = scheduler.emptyCard(new Date('2026-05-01T12:00:00Z'))
    const payload = JSON.parse(persistableCard(card)) as Record<string, unknown>

    expect(
      restoreCard(JSON.stringify({ ...payload, last_review: null })).last_review,
    ).toBeUndefined()

    const { last_review: _omitted, ...withoutLastReview } = payload
    expect(restoreCard(JSON.stringify(withoutLastReview)).last_review).toBeUndefined()
  })

  it('rejects persisted card payloads missing required fields', () => {
    expect(() => restoreCard(JSON.stringify({ due: 123 }))).toThrow()
  })
})
