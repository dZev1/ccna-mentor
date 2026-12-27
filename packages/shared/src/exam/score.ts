import type { AttemptItem, AttemptResult, DomainBreakdown } from './types.ts'

export interface ScoreOptions {
  readonly weightByDomain: Readonly<Record<string, number>>
  readonly cutoff: number
}

export function isAnswerCorrect(item: AttemptItem): boolean {
  if (item.chosen === null) return false
  if (item.chosen.length !== item.question.correct.length) return false
  if (item.question.type === 'ordered') {
    return item.chosen.every((id, i) => item.question.correct[i] === id)
  }
  const correct = new Set(item.question.correct)
  const chosenSet = new Set(item.chosen)
  if (chosenSet.size !== correct.size) return false
  return item.chosen.every((id) => correct.has(id))
}

export function markAnswer(
  item: AttemptItem,
  chosen: readonly string[],
  timeMs: number,
): boolean {
  item.chosen = chosen
  item.correct = isAnswerCorrect(item)
  item.timeMs = timeMs
  return item.correct === true
}

function roundHalfUp(value: number): number {
  return Math.round(value)
}

export function scoreAttempt(
  items: readonly AttemptItem[],
  options: ScoreOptions,
): AttemptResult {
  const count = items.length
  const correct = items.filter((item) => item.correct === true).length

  const totalByDomain = new Map<string, number>()
  const correctByDomain = new Map<string, number>()
  for (const item of items) {
    totalByDomain.set(
      item.question.domainId,
      (totalByDomain.get(item.question.domainId) ?? 0) + 1,
    )
    if (item.correct === true) {
      correctByDomain.set(
        item.question.domainId,
        (correctByDomain.get(item.question.domainId) ?? 0) + 1,
      )
    }
  }

  const breakdown: DomainBreakdown[] = [...totalByDomain.keys()]
    .sort((a, b) => a.localeCompare(b))
    .map((domainId) => {
      const total = totalByDomain.get(domainId) ?? 0
      const domainCorrect = correctByDomain.get(domainId) ?? 0
      return {
        domainId,
        total,
        correct: domainCorrect,
        accuracy: total === 0 ? 0 : domainCorrect / total,
      }
    })

  let weightedSum = 0
  let presentWeight = 0
  for (const entry of breakdown) {
    const weight = options.weightByDomain[entry.domainId] ?? 0
    weightedSum += weight * entry.accuracy
    presentWeight += weight
  }
  const rawScore = count === 0 || presentWeight === 0 ? 0 : weightedSum / presentWeight
  const scaledScore = roundHalfUp(300 + 700 * rawScore)
  const passed = scaledScore >= options.cutoff

  return {
    count,
    correct,
    withDomain: breakdown,
    rawScore,
    scaledScore,
    passed,
    cutoff: options.cutoff,
  }
}
