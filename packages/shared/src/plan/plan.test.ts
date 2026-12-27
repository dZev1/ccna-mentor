import { describe, expect, it } from 'vitest'
import { allocateDomainMinutes, computePlan, computeReadiness } from './index.ts'
import type { PlanConfig } from './types.ts'

const WEIGHTS = [
  { id: 'd1', weight: 20 },
  { id: 'd2', weight: 20 },
  { id: 'd3', weight: 25 },
  { id: 'd4', weight: 10 },
  { id: 'd5', weight: 15 },
  { id: 'd6', weight: 10 },
]

function config(overrides: Partial<PlanConfig> = {}): PlanConfig {
  return {
    examDate: '2026-09-01',
    minutesPerDay: 60,
    now: '2026-06-01',
    ...overrides,
  }
}

describe('allocateDomainMinutes', () => {
  it('sums exactly to the total and leaves no domain at zero', () => {
    const total = 1250
    const allocation = allocateDomainMinutes(WEIGHTS, total)
    const sum = allocation.reduce((acc, a) => acc + a.minutes, 0)
    expect(sum).toBe(total)
    expect(allocation.length).toBe(WEIGHTS.length)
    expect(allocation.every((a) => a.minutes > 0)).toBe(true)
  })

  it('gives more minutes to a weaker equal-weight domain (re-weighting)', () => {
    const total = 600
    const weak = [
      { id: 'a', weight: 20, accuracy: 0.3 },
      { id: 'b', weight: 20, accuracy: 0.9 },
    ]
    const allocation = allocateDomainMinutes(weak, total)
    const minutesA = allocation.find((a) => a.domainId === 'a')!.minutes
    const minutesB = allocation.find((a) => a.domainId === 'b')!.minutes
    expect(minutesA).toBeGreaterThan(minutesB)
  })

  it('respects the ceiling so no domain monopolises the plan', () => {
    const total = 1200
    const skewed = [
      { id: 'd1', weight: 80, accuracy: 0.1 },
      { id: 'd2', weight: 4, accuracy: 0.9 },
      { id: 'd3', weight: 4, accuracy: 0.9 },
      { id: 'd4', weight: 4, accuracy: 0.9 },
      { id: 'd5', weight: 4, accuracy: 0.9 },
      { id: 'd6', weight: 4, accuracy: 0.9 },
    ]
    const allocation = allocateDomainMinutes(skewed, total, { ceilFraction: 0.4 })
    const max = Math.max(...allocation.map((a) => a.minutes))
    expect(max).toBeLessThanOrEqual(480)
    expect(allocation.reduce((acc, a) => acc + a.minutes, 0)).toBe(total)
  })

  it('sums exactly to large totals like 20000 even when clamping creates big shortfalls', () => {
    const skewed = [
      { id: 'd1', weight: 80, accuracy: 0.1 },
      { id: 'd2', weight: 4, accuracy: 0.9 },
      { id: 'd3', weight: 4, accuracy: 0.9 },
      { id: 'd4', weight: 4, accuracy: 0.9 },
      { id: 'd5', weight: 4, accuracy: 0.9 },
      { id: 'd6', weight: 4, accuracy: 0.9 },
    ]
    const allocation = allocateDomainMinutes(skewed, 20000, { ceilFraction: 0.4 })
    expect(allocation.reduce((acc, a) => acc + a.minutes, 0)).toBe(20000)
    expect(Math.max(...allocation.map((a) => a.minutes))).toBeLessThanOrEqual(8000)
  })

  it('delegates to equalSplit when total is smaller than domain count', () => {
    const allocation = allocateDomainMinutes(WEIGHTS, 3)
    expect(allocation.reduce((acc, a) => acc + a.minutes, 0)).toBe(3)
    expect(allocation.map((a) => a.minutes)).toEqual([1, 1, 1, 0, 0, 0])
  })
})

describe('computePlan invariants', () => {
  it('generates one day per calendar day up to the exam', () => {
    const plan = computePlan(config(), WEIGHTS)
    const days =
      Math.round(
        (Date.parse('2026-09-01T00:00:00Z') - Date.parse('2026-06-01T00:00:00Z')) /
          86_400_000,
      ) + 1
    expect(plan.days).toHaveLength(days)
  })

  it('keeps the sum of block minutes exactly equal to the available minutes', () => {
    const plan = computePlan(config(), WEIGHTS)
    let total = 0
    for (const day of plan.days) {
      expect(day.blocks.reduce((acc, b) => acc + b.minutes, 0)).toBe(day.minutes)
      total += day.minutes
    }
    expect(total).toBe(plan.days.length * 60)
  })

  it('schedules a mock exam every ~7 days', () => {
    const plan = computePlan(config(), WEIGHTS)
    const examDays = plan.days.filter((d) => d.kind === 'exam')
    expect(examDays.length).toBeGreaterThan(0)
    for (const day of plan.days.slice(7)) {
      if ((dayIndex(day) + 1) % 7 === 0) expect(day.kind).toBe('exam')
    }
  })

  it('plies the final week with mocks + error review and zero new material', () => {
    const plan = computePlan(config(), WEIGHTS)
    const finalWeek = plan.days.slice(-7)
    for (const day of finalWeek) {
      expect(day.isFinalWeek).toBe(true)
      expect(day.kind).toBe('exam')
      expect(day.blocks.some((b) => b.kind === 'exam')).toBe(true)
      expect(day.blocks.some((b) => b.kind === 'review-errors')).toBe(true)
      expect(day.blocks.some((b) => b.kind === 'cards')).toBe(false)
    }
  })

  it('distributes learning minutes across domains without leaving any at zero', () => {
    const plan = computePlan(config(), WEIGHTS)
    const sum = plan.allocation.reduce((acc, a) => acc + a.minutes, 0)
    expect(sum).toBe(plan.learningMinutes)
    expect(plan.allocation.every((a) => a.minutes > 0)).toBe(true)
  })
})

function dayIndex(day: { date: string }): number {
  return Math.round(
    (Date.parse(`${day.date}T00:00:00Z`) - Date.parse('2026-06-01T00:00:00Z')) /
      86_400_000,
  )
}

describe('computeReadiness', () => {
  it('monotonically improves with accuracy and coverage', () => {
    const low = computeReadiness({
      domains: WEIGHTS,
      coverage: 0.2,
      daysSinceStudy: 0,
      recentMockScores: [],
    })
    const high = computeReadiness({
      domains: WEIGHTS.map((d) => ({ ...d, accuracy: 0.95 })),
      coverage: 0.9,
      daysSinceStudy: 0,
      recentMockScores: [],
    })
    expect(high.score).toBeGreaterThan(low.score)
  })

  it('decays when the student has not studied recently', () => {
    const fresh = computeReadiness({
      domains: WEIGHTS,
      coverage: 0.5,
      daysSinceStudy: 0,
      recentMockScores: [],
    })
    const stale = computeReadiness({
      domains: WEIGHTS,
      coverage: 0.5,
      daysSinceStudy: 30,
      recentMockScores: [],
    })
    expect(fresh.score).toBeGreaterThan(stale.score)
  })

  it('is boosted by strong mock scores and kept in [0, 1]', () => {
    const weak = computeReadiness({
      domains: WEIGHTS,
      coverage: 0.5,
      daysSinceStudy: 2,
      recentMockScores: [320],
    })
    const strong = computeReadiness({
      domains: WEIGHTS,
      coverage: 0.5,
      daysSinceStudy: 2,
      recentMockScores: [980, 950],
    })
    expect(strong.score).toBeGreaterThan(weak.score)
    expect(strong.score).toBeGreaterThanOrEqual(0)
    expect(strong.score).toBeLessThanOrEqual(1)
  })
})
