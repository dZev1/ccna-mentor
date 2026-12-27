import { describe, expect, it } from 'vitest'
import { createRng } from '../rng/index.ts'
import { buildOptions } from './distractors.ts'

describe('buildOptions', () => {
  it('fills remaining option slots with distractors without repeating correct answers', () => {
    const built = buildOptions({
      rng: createRng('quizgen-basic'),
      correct: ['a'],
      wrong: ['a', 'b', 'c', 'd', 'e'],
      optionCount: 4,
    })

    expect(built.options).toHaveLength(4)
    expect(built.correct).toHaveLength(1)
    const texts = built.options.map((o) => o.text)
    expect(new Set(texts).size).toBe(4)
    expect(texts).toContain('a')
  })

  it('does not leak extra wrong options when optionCount is smaller than correct.length', () => {
    const built = buildOptions({
      rng: createRng('quizgen-clamp'),
      correct: ['c1', 'c2', 'c3'],
      wrong: ['w1', 'w2', 'w3'],
      optionCount: 2,
    })

    expect(built.options).toHaveLength(3)
    expect(built.correct).toHaveLength(3)
    expect(built.options.map((o) => o.text).sort()).toEqual(['c1', 'c2', 'c3'])
  })
})
