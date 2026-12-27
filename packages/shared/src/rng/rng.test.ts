import { describe, expect, it } from 'vitest'
import { createRng } from './index.ts'

describe('createRng', () => {
  it('is deterministic for the same seed', () => {
    const a = createRng('seed-1')
    const b = createRng('seed-1')
    expect([a.next(), a.next(), a.next()]).toEqual([b.next(), b.next(), b.next()])
  })

  it('produces different streams for different seeds', () => {
    const a = createRng('seed-1')
    const b = createRng('seed-2')
    expect(a.next()).not.toBe(b.next())
  })

  it('stays inside [0, 1)', () => {
    const rng = createRng('range')
    for (let i = 0; i < 1000; i += 1) {
      const value = rng.next()
      expect(value).toBeGreaterThanOrEqual(0)
      expect(value).toBeLessThan(1)
    }
  })

  it('int() respects its bounds', () => {
    const rng = createRng('int')
    for (let i = 0; i < 500; i += 1) {
      const value = rng.int(3, 7)
      expect(value).toBeGreaterThanOrEqual(3)
      expect(value).toBeLessThan(7)
      expect(Number.isInteger(value)).toBe(true)
    }
  })

  it('int() returns the minimum when the range is empty', () => {
    expect(createRng('x').int(5, 5)).toBe(5)
    expect(createRng('x').int(5, 1)).toBe(5)
  })

  it('shuffle() is a permutation and does not mutate the input', () => {
    const input = [1, 2, 3, 4, 5, 6, 7, 8]
    const rng = createRng('shuffle')
    const result = rng.shuffle(input)
    expect([...result].sort((a, b) => a - b)).toEqual(input)
    expect(input).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
  })

  it('shuffle() eventually reorders, so it is not accidentally identity', () => {
    const input = [1, 2, 3, 4, 5, 6, 7, 8]
    let sawChange = false
    for (let i = 0; i < 20 && !sawChange; i += 1) {
      if (JSON.stringify(createRng(`s${i}`).shuffle(input)) !== JSON.stringify(input)) {
        sawChange = true
      }
    }
    expect(sawChange).toBe(true)
  })

  it('sample() returns the requested count without duplicates', () => {
    const rng = createRng('sample')
    const pool = ['a', 'b', 'c', 'd', 'e']
    for (let i = 0; i < 100; i += 1) {
      const picked = rng.sample(pool, 3)
      expect(picked).toHaveLength(3)
      expect(new Set(picked).size).toBe(3)
      for (const value of picked) expect(pool).toContain(value)
    }
  })

  it('sample() rejects a count larger than the pool', () => {
    expect(() => createRng('x').sample([1, 2], 3)).toThrow(/exceeds the pool size/)
  })

  it('sample() throws RangeError for negative or non-integer counts', () => {
    const rng = createRng('x')
    expect(() => rng.sample([1, 2], -1)).toThrow(RangeError)
    expect(() => rng.sample([1, 2], 1.5)).toThrow(RangeError)
    expect(() => rng.sample([1, 2], Number.NaN)).toThrow(RangeError)
    expect(() => rng.sample([1, 2], Number.POSITIVE_INFINITY)).toThrow(RangeError)
  })

  it('pick() rejects an empty pool', () => {
    expect(() => createRng('x').pick([])).toThrow(/non-empty/)
  })

  it('bool() honours the given probability roughly', () => {
    const rng = createRng('bool')
    let trues = 0
    const runs = 10000
    for (let i = 0; i < runs; i += 1) {
      if (rng.bool(0.25)) trues += 1
    }
    expect(trues / runs).toBeGreaterThan(0.22)
    expect(trues / runs).toBeLessThan(0.28)
  })
})
