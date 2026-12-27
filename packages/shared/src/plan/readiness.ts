import type { Readiness, ReadinessInput } from './types.ts'

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value))
}

function normalizeMock(scores: readonly number[]): number {
  if (scores.length === 0) return 0.5
  const avg = scores.reduce((acc, s) => acc + s, 0) / scores.length
  return clamp01((avg - 300) / 700)
}

/**
 * Estimated probability of passing, combining:
 *  - accuracy weighted by domain weight (recent attempts count more)
 *  - coverage of the syllabus (0..1) as a confidence multiplier
 *  - a recency decay: the longer without studying, the lower the estimate
 *  - recent mock exam scores as the strongest signal when available
 */
export function computeReadiness(input: ReadinessInput): Readiness {
  const domains = input.domains
  const weightSum = domains.reduce((acc, d) => acc + d.weight, 0)
  if (weightSum <= 0) {
    return {
      score: 0,
      weightedAccuracy: 0,
      coverage: 0,
      recencyFactor: 0,
      mockFactor: 0.5,
    }
  }

  const weightedAccuracy =
    domains.reduce((acc, d) => acc + d.weight * (d.accuracy ?? 0.5), 0) / weightSum
  const coverage = clamp01(input.coverage)
  const coverageFactor = 0.4 + 0.6 * coverage
  const recencyFactor = Math.exp(-Math.max(0, input.daysSinceStudy) / 60)
  const mockFactor = normalizeMock(input.recentMockScores)

  const score = clamp01(
    weightedAccuracy * coverageFactor * recencyFactor + 0.3 * mockFactor,
  )

  return {
    score,
    weightedAccuracy,
    coverage,
    recencyFactor,
    mockFactor,
  }
}
