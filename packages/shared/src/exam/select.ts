import type { QuestionType } from '../content/schema.ts'
import { createRng, type Rng } from '../rng/index.ts'
import type { AttemptItem, AttemptSession, ExamConfig, PoolQuestion } from './types.ts'

export interface BuildAttemptOptions {
  readonly pool: readonly PoolQuestion[]
  readonly config: ExamConfig
  readonly seed: string
  readonly id: string
  readonly startedAt: number
}

function largestRemainder(target: number, weights: readonly number[]): number[] {
  const result = weights.map(() => 0)
  const total = weights.reduce((a, b) => a + b, 0)
  if (total === 0) return result

  const remainders = weights
    .map((w, i) => ({
      remainder: (target * w) / total - Math.floor((target * w) / total),
      index: i,
    }))
    .sort((a, b) => b.remainder - a.remainder || a.index - b.index)

  let assigned = 0
  for (let i = 0; i < weights.length; i += 1) {
    const exact = (target * (weights[i] ?? 0)) / total
    const floor = Math.floor(exact)
    result[i] = floor
    assigned += floor
  }

  let i = 0
  while (assigned < target) {
    const entry = remainders[i % remainders.length]
    if (entry === undefined) break
    result[entry.index] = (result[entry.index] ?? 0) + 1
    assigned += 1
    i += 1
  }
  return result
}

function rampDifficulty(position: number, count: number): number {
  if (count <= 1) return 3
  return 1 + Math.round((4 * position) / (count - 1))
}

function bucketByDomainAndType(
  pool: readonly PoolQuestion[],
): Map<string, Map<QuestionType, PoolQuestion[]>> {
  const byDomain = new Map<string, Map<QuestionType, PoolQuestion[]>>()
  for (const question of pool) {
    let byType = byDomain.get(question.domainId)
    if (byType === undefined) {
      byType = new Map()
      byDomain.set(question.domainId, byType)
    }
    let sameType = byType.get(question.type)
    if (sameType === undefined) {
      sameType = []
      byType.set(question.type, sameType)
    }
    sameType.push(question)
  }
  return byDomain
}

function pickForSlot(
  rng: Rng,
  typePool: readonly PoolQuestion[],
  used: ReadonlySet<string>,
  usedStems: ReadonlySet<string>,
  preferredDifficulty: number,
): PoolQuestion | undefined {
  const free = typePool.filter((q) => !used.has(q.id))
  if (free.length === 0) return undefined
  const unseen = free.filter((q) => !usedStems.has(q.stem))
  const candidates = unseen.length > 0 ? unseen : free
  const matching = candidates.filter((q) => q.difficulty === preferredDifficulty)
  return matching.length > 0 ? rng.pick(matching) : rng.pick(candidates)
}

interface Slot {
  readonly byType: Map<QuestionType, PoolQuestion[]>
  readonly quota: number
}

export function buildAttempt(options: BuildAttemptOptions): AttemptSession {
  const { pool, config, seed, id, startedAt } = options
  const rng = createRng(`${seed}:${config.kind}:${config.count}`)
  const byDomain = bucketByDomainAndType(pool)
  const used = new Set<string>()
  const usedStems = new Set<string>()
  const items: AttemptItem[] = []

  const domainIds = [...byDomain.keys()].sort()
  const domainWeights = domainIds.map((d) => config.weightByDomain[d] ?? 0)
  const domainQuota = largestRemainder(config.count, domainWeights)
  const slots: Slot[] = []

  for (let d = 0; d < domainIds.length; d += 1) {
    const domainId = domainIds[d]
    if (domainId === undefined) continue
    const byType = byDomain.get(domainId)
    if (byType === undefined) continue
    const quota = domainQuota[d] ?? 0
    if (quota === 0) continue
    slots.push({ byType, quota })
  }

  const queues: PoolQuestion[][] = []
  const capacities: number[] = []

  for (const slot of slots) {
    const typeIds = [...slot.byType.keys()].sort()
    const typeSizes = typeIds.map((t) => slot.byType.get(t)?.length ?? 0)
    const typeQuota = largestRemainder(slot.quota, typeSizes)
    const slotCap = Math.max(...typeQuota, 1)

    for (let t = 0; t < typeIds.length; t += 1) {
      const type = typeIds[t]
      if (type === undefined) continue
      const typePool = slot.byType.get(type)
      if (typePool === undefined || typePool.length === 0) continue
      const target = Math.min(typeQuota[t] ?? 0, typePool.length)
      const queue: PoolQuestion[] = []

      for (let k = 0; k < target; k += 1) {
        const question = pickForSlot(
          rng,
          typePool,
          used,
          usedStems,
          rampDifficulty(k, slotCap),
        )
        if (question === undefined) break
        used.add(question.id)
        usedStems.add(question.stem)
        queue.push(question)
      }

      if (queue.length > 0) {
        queues.push(queue)
        capacities.push(queue.length)
      }
    }
  }

  const heads = new Array<number>(queues.length).fill(0)
  let remaining = capacities.reduce((a, b) => a + b, 0)
  while (remaining > 0) {
    for (let s = 0; s < queues.length && remaining > 0; s += 1) {
      const queue = queues[s]
      if (queue === undefined) continue
      const head = heads[s]
      if (head === undefined) continue
      const question = queue[head]
      heads[s] = head + 1
      remaining -= question === undefined ? 0 : 1
      if (question === undefined) continue
      items.push({
        index: items.length,
        question,
        chosen: null,
        correct: null,
        timeMs: null,
        flagged: false,
      })
    }
  }

  return { id, config, seed, startedAt, items }
}
