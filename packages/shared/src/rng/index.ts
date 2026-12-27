export interface Rng {
  next(): number
  int(minInclusive: number, maxExclusive: number): number
  pick<T>(items: readonly T[]): T
  sample<T>(items: readonly T[], count: number): T[]
  shuffle<T>(items: readonly T[]): T[]
  bool(probability?: number): boolean
}

function xmur3(input: string): () => number {
  let h = 1779033703 ^ input.length
  for (let i = 0; i < input.length; i += 1) {
    h = Math.imul(h ^ input.charCodeAt(i), 3432918353)
    h = (h << 13) | (h >>> 19)
  }
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507)
    h = Math.imul(h ^ (h >>> 13), 3266489909)
    h ^= h >>> 16
    return h >>> 0
  }
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function createRng(seed: string): Rng {
  const nextRaw = mulberry32(xmur3(seed)())

  const next = (): number => nextRaw()

  const int = (minInclusive: number, maxExclusive: number): number => {
    if (maxExclusive <= minInclusive) return minInclusive
    return minInclusive + Math.floor(next() * (maxExclusive - minInclusive))
  }

  const shuffle = <T>(items: readonly T[]): T[] => {
    const result = [...items]
    for (let i = result.length - 1; i > 0; i -= 1) {
      const j = int(0, i + 1)
      const a = result[i]
      const b = result[j]
      if (a === undefined || b === undefined) continue
      result[i] = b
      result[j] = a
    }
    return result
  }

  const pick = <T>(items: readonly T[]): T => {
    if (items.length === 0) {
      throw new Error('pick() requires a non-empty array')
    }
    const value = items[int(0, items.length)]
    if (value === undefined) {
      throw new Error('pick() produced an out of bounds index')
    }
    return value
  }

  const sample = <T>(items: readonly T[], count: number): T[] => {
    if (!Number.isInteger(count) || count < 0) {
      throw new RangeError(`sample() count must be a non-negative integer, got ${count}`)
    }
    if (count > items.length) {
      throw new Error(`sample(${count}) exceeds the pool size (${items.length})`)
    }
    return shuffle(items).slice(0, count)
  }

  return {
    next,
    int,
    pick,
    sample,
    shuffle,
    bool: (probability = 0.5) => next() < probability,
  }
}
