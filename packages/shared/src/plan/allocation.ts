import type { AllocationOptions, DomainInput } from './types.ts'

export interface DomainAllocation {
  readonly domainId: string
  readonly minutes: number
}

function sum(values: readonly number[]): number {
  return values.reduce((acc, v) => acc + v, 0)
}

/**
 * Distribute `total` minutes across domains so that:
 *  - the sum is exactly `total`
 *  - every domain gets at least `floorMin` (> 0)
 *  - no domain exceeds `ceilMax` (< 100% of the pie)
 *  - weaker domains (lower accuracy) receive more time than equal-weight peers
 */
export function allocateDomainMinutes(
  inputs: readonly DomainInput[],
  total: number,
  options: AllocationOptions = {},
): DomainAllocation[] {
  const n = inputs.length
  if (n === 0) return []
  if (total <= 0) return inputs.map((d) => ({ domainId: d.id, minutes: 0 }))
  if (total < n) return equalSplit(inputs, total)

  const floorFraction = options.floorFraction ?? 0.05
  const ceilFraction = options.ceilFraction ?? 0.4
  const strength = options.weaknessStrength ?? 0.5

  let floorMin = Math.max(1, Math.floor(total * floorFraction))
  let ceilMax = Math.max(floorMin + 1, Math.ceil(total * ceilFraction))
  if (floorMin * n > total) floorMin = Math.max(1, Math.floor(total / n))
  const minFeasibleCeil = Math.ceil(total / n)
  const hardCeiling = total - (n - 1) * floorMin
  if (n * ceilFraction <= 1) {
    ceilMax = hardCeiling
  } else {
    if (ceilMax < minFeasibleCeil) ceilMax = minFeasibleCeil
    if (n >= 2 && ceilMax > hardCeiling) ceilMax = hardCeiling
  }
  if (ceilMax < floorMin) ceilMax = floorMin

  const weightSum = sum(inputs.map((d) => d.weight))
  if (weightSum <= 0) return equalSplit(inputs, total)

  const raw = inputs.map((d) => {
    const base = d.weight / weightSum
    const deficit = 1 - (d.accuracy ?? 0.5)
    return base * (1 + strength * deficit)
  })

  const positiveRaws = raw.filter((r) => r > 0)
  const minPositiveRaw = positiveRaws.length > 0 ? Math.min(...positiveRaws) : 1
  let lo = 0
  let hi = (ceilMax / minPositiveRaw) * 2
  if (!Number.isFinite(hi) || hi <= 0) hi = total

  const clampedSumAt = (lambda: number): number => {
    let acc = 0
    for (let i = 0; i < n; i += 1) {
      acc += clamp(lambda * raw[i]!, floorMin, ceilMax)
    }
    return acc
  }

  for (let iter = 0; iter < 64; iter += 1) {
    const mid = (lo + hi) / 2
    if (clampedSumAt(mid) < total) lo = mid
    else hi = mid
  }

  const lambda = (lo + hi) / 2
  const ideal = raw.map((r) => clamp(lambda * r, floorMin, ceilMax))

  const minutes = ideal.map((f) => Math.floor(f))
  let shortfall = total - sum(minutes)

  while (shortfall > 0) {
    const eligible: number[] = []
    for (let i = 0; i < n; i += 1) {
      if (minutes[i]! < ceilMax) eligible.push(i)
    }
    if (eligible.length === 0) break

    if (shortfall >= eligible.length) {
      let minRoom = Infinity
      for (const idx of eligible) {
        minRoom = Math.min(minRoom, ceilMax - minutes[idx]!)
      }
      const add = Math.max(1, Math.min(Math.floor(shortfall / eligible.length), minRoom))
      for (const idx of eligible) {
        minutes[idx] = minutes[idx]! + add
        shortfall -= add
      }
    } else {
      eligible.sort(
        (a, b) => ideal[b]! - minutes[b]! - (ideal[a]! - minutes[a]!) || a - b,
      )
      for (let k = 0; k < shortfall; k += 1) {
        const idx = eligible[k]!
        minutes[idx] = minutes[idx]! + 1
      }
      shortfall = 0
    }
  }

  while (shortfall < 0) {
    const eligible: number[] = []
    for (let i = 0; i < n; i += 1) {
      if (minutes[i]! > floorMin) eligible.push(i)
    }
    if (eligible.length === 0) break
    eligible.sort((a, b) => ideal[a]! - minutes[a]! - (ideal[b]! - minutes[b]!) || a - b)
    const take = Math.min(-shortfall, eligible.length)
    for (let k = 0; k < take; k += 1) {
      const idx = eligible[k]!
      minutes[idx] = minutes[idx]! - 1
    }
    shortfall += take
  }

  return inputs.map((d, i) => ({ domainId: d.id, minutes: minutes[i]! }))
}

function equalSplit(inputs: readonly DomainInput[], total: number): DomainAllocation[] {
  const n = inputs.length
  const base = Math.floor(total / n)
  const remainder = total - base * n
  return inputs.map((d, i) => ({
    domainId: d.id,
    minutes: i < remainder ? base + 1 : base,
  }))
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

export function sumAllocationMinutes(allocation: readonly DomainAllocation[]): number {
  return sum(allocation.map((a) => a.minutes))
}

export function minAllocationMinutes(allocation: readonly DomainAllocation[]): number {
  return Math.min(...allocation.map((a) => a.minutes))
}
