import { describe, expect, it } from 'vitest'
import { hashContent } from './hash.ts'
import type { ContentBundle } from './schema.ts'

const base: ContentBundle = {
  domains: [
    { id: '1.0', name: 'A', weight: 20, order: 1, objectives: ['x'] },
    { id: '2.0', name: 'B', weight: 20, order: 2, objectives: ['x'] },
    { id: '3.0', name: 'C', weight: 25, order: 3, objectives: ['x'] },
    { id: '4.0', name: 'D', weight: 10, order: 4, objectives: ['x'] },
    { id: '5.0', name: 'E', weight: 15, order: 5, objectives: ['x'] },
    { id: '6.0', name: 'F', weight: 10, order: 6, objectives: ['x'] },
  ],
  topics: [
    {
      id: 't1',
      domainId: '1.0',
      name: 'T',
      objectives: [],
      note: '# n',
      generatorIds: [],
    },
  ],
  questions: [
    {
      id: 'q1',
      topicId: 't1',
      type: 'single',
      stem: 's',
      options: [
        { id: 'a', text: 'a' },
        { id: 'b', text: 'b' },
      ],
      correct: ['a'],
      explanation: 'e',
      difficulty: 1,
      tags: [],
      source: 'original',
    },
  ],
  cards: [],
}

describe('hashContent', () => {
  it('is stable across calls', () => {
    expect(hashContent(base)).toBe(hashContent(base))
  })

  it('does not depend on key insertion order', () => {
    const reordered: ContentBundle = {
      cards: base.cards,
      questions: base.questions,
      topics: base.topics,
      domains: base.domains,
    }
    expect(hashContent(reordered)).toBe(hashContent(base))
  })

  it('changes when the content changes', () => {
    const changed: ContentBundle = {
      ...base,
      questions: [{ ...base.questions[0]!, stem: 'different' }],
    }
    expect(hashContent(changed)).not.toBe(hashContent(base))
  })

  it('produces a sha256 hex digest', () => {
    expect(hashContent(base)).toMatch(/^[0-9a-f]{64}$/)
  })
})
