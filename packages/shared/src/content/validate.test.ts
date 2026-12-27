import { describe, expect, it } from 'vitest'
import { LAB_CATALOG, checkLabsCatalog } from '../labs/index.ts'
import { checkGenerators, type QuestionGenerator } from '../quizgen/index.ts'
import { assertValidContent, checkContentBundle } from './validate.ts'
import type { ContentBundle } from './schema.ts'

function bundle(overrides: Partial<ContentBundle> = {}): unknown {
  return {
    domains: [
      {
        id: '1.0',
        name: 'Network Fundamentals',
        weight: 20,
        order: 1,
        objectives: ['a'],
      },
      { id: '2.0', name: 'Network Access', weight: 20, order: 2, objectives: ['a'] },
      { id: '3.0', name: 'IP Connectivity', weight: 25, order: 3, objectives: ['a'] },
      { id: '4.0', name: 'IP Services', weight: 10, order: 4, objectives: ['a'] },
      {
        id: '5.0',
        name: 'Security Fundamentals',
        weight: 15,
        order: 5,
        objectives: ['a'],
      },
      {
        id: '6.0',
        name: 'Automation and Programmability',
        weight: 10,
        order: 6,
        objectives: ['a'],
      },
    ],
    topics: [
      {
        id: 'd1-osi-tcpip',
        domainId: '1.0',
        name: 'OSI and TCP/IP Models',
        objectives: [],
        note: '# note',
        generatorIds: [],
      },
    ],
    questions: [
      {
        id: 'q-baseline',
        topicId: 'd1-osi-tcpip',
        type: 'single',
        stem: 'stem',
        options: [
          { id: 'a', text: 'a' },
          { id: 'b', text: 'b' },
        ],
        correct: ['a'],
        explanation: 'because a',
        difficulty: 1,
        tags: [],
        source: 'original',
      },
    ],
    cards: [],
    ...overrides,
  }
}

function pathsOf(issues: readonly { path: string }[]): string[] {
  return issues.map((i) => i.path)
}

describe('checkContentBundle', () => {
  it('accepts a well formed bundle', () => {
    expect(checkContentBundle(bundle())).toEqual([])
  })

  it('rejects a question with an empty explanation', () => {
    const issues = checkContentBundle(
      bundle({
        questions: [
          {
            id: 'q-no-explanation',
            topicId: 'd1-osi-tcpip',
            type: 'single',
            stem: 'stem',
            options: [
              { id: 'a', text: 'a' },
              { id: 'b', text: 'b' },
            ],
            correct: ['a'],
            explanation: '   ',
            difficulty: 1,
            tags: [],
            source: 'original',
          },
        ],
      }),
    )
    expect(pathsOf(issues)).toContain('questions.q-no-explanation.explanation')
  })

  it('rejects a question with no correct option at all', () => {
    const issues = checkContentBundle(
      bundle({
        questions: [
          {
            id: 'q-none',
            topicId: 'd1-osi-tcpip',
            type: 'single',
            stem: 'stem',
            options: [
              { id: 'a', text: 'a' },
              { id: 'b', text: 'b' },
            ],
            correct: [],
            explanation: 'x',
            difficulty: 1,
            tags: [],
            source: 'original',
          },
        ],
      }),
    )
    expect(issues.length).toBeGreaterThan(0)
    expect(issues.some((i) => i.path.endsWith('correct'))).toBe(true)
  })

  it('rejects a single choice question with more than one correct option', () => {
    const issues = checkContentBundle(
      bundle({
        questions: [
          {
            id: 'q-two',
            topicId: 'd1-osi-tcpip',
            type: 'single',
            stem: 'stem',
            options: [
              { id: 'a', text: 'a' },
              { id: 'b', text: 'b' },
            ],
            correct: ['a', 'b'],
            explanation: 'x',
            difficulty: 1,
            tags: [],
            source: 'original',
          },
        ],
      }),
    )
    expect(issues.some((i) => i.message.includes('exactly 1 correct option'))).toBe(true)
  })

  it('rejects a multi question with only one correct option', () => {
    const issues = checkContentBundle(
      bundle({
        questions: [
          {
            id: 'q-multi',
            topicId: 'd1-osi-tcpip',
            type: 'multi',
            stem: 'stem',
            options: [
              { id: 'a', text: 'a' },
              { id: 'b', text: 'b' },
            ],
            correct: ['a'],
            explanation: 'x',
            difficulty: 1,
            tags: [],
            source: 'original',
          },
        ],
      }),
    )
    expect(issues.some((i) => i.message.includes('at least 2 correct options'))).toBe(
      true,
    )
  })

  it('requires an ordered question to cover every option exactly once', () => {
    const issues = checkContentBundle(
      bundle({
        questions: [
          {
            id: 'q-ordered',
            topicId: 'd1-osi-tcpip',
            type: 'ordered',
            stem: 'stem',
            options: [
              { id: 'a', text: 'a' },
              { id: 'b', text: 'b' },
              { id: 'c', text: 'c' },
            ],
            correct: ['b', 'a'],
            explanation: 'x',
            difficulty: 1,
            tags: [],
            source: 'original',
          },
        ],
      }),
    )
    expect(issues.some((i) => i.message.includes('3 expected, 2 found'))).toBe(true)
  })

  it('rejects a correct answer pointing at a non existing option', () => {
    const issues = checkContentBundle(
      bundle({
        questions: [
          {
            id: 'q-dangling',
            topicId: 'd1-osi-tcpip',
            type: 'single',
            stem: 'stem',
            options: [
              { id: 'a', text: 'a' },
              { id: 'b', text: 'b' },
            ],
            correct: ['z'],
            explanation: 'x',
            difficulty: 1,
            tags: [],
            source: 'original',
          },
        ],
      }),
    )
    expect(issues.some((i) => i.message.includes('no such option exists'))).toBe(true)
  })

  it('rejects weights that do not add up to 100', () => {
    const issues = checkContentBundle(
      bundle({
        domains: [
          { id: '1.0', name: 'A', weight: 10, order: 1, objectives: ['a'] },
          { id: '2.0', name: 'B', weight: 20, order: 2, objectives: ['a'] },
          { id: '3.0', name: 'C', weight: 20, order: 3, objectives: ['a'] },
          { id: '4.0', name: 'D', weight: 10, order: 4, objectives: ['a'] },
          { id: '5.0', name: 'E', weight: 15, order: 5, objectives: ['a'] },
          { id: '6.0', name: 'F', weight: 10, order: 6, objectives: ['a'] },
        ],
      }),
    )
    expect(issues.some((i) => i.message.includes('add up to 100, got 85'))).toBe(true)
  })

  it('rejects a bundle that is not the 6 domain blueprint', () => {
    const issues = checkContentBundle(bundle({ domains: [] }))
    expect(issues.some((i) => i.message.includes('6 domains, found 0'))).toBe(true)
  })

  it('rejects a topic pointing at an unknown domain', () => {
    const issues = checkContentBundle(
      bundle({
        topics: [
          {
            id: 'd9-mystery',
            domainId: '9.9',
            name: 'Nope',
            objectives: [],
            note: '# note',
            generatorIds: [],
          },
        ],
        questions: [],
        cards: [],
      }),
    )
    expect(issues.some((i) => i.message.includes('"9.9" is not a known domain'))).toBe(
      true,
    )
  })

  it('rejects a question pointing at an unknown topic', () => {
    const issues = checkContentBundle(
      bundle({
        questions: [
          {
            id: 'q-orphan',
            topicId: 'nope',
            type: 'single',
            stem: 'stem',
            options: [
              { id: 'a', text: 'a' },
              { id: 'b', text: 'b' },
            ],
            correct: ['a'],
            explanation: 'x',
            difficulty: 1,
            tags: [],
            source: 'original',
          },
        ],
      }),
    )
    expect(issues.some((i) => i.message.includes('"nope" is not a known topic'))).toBe(
      true,
    )
  })

  it('rejects a card with an unknown topic', () => {
    const issues = checkContentBundle(
      bundle({
        cards: [
          {
            id: 'c-orphan',
            topicId: 'nope',
            front: 'f',
            back: 'b',
            source: 'original',
          },
        ],
      }),
    )
    expect(issues.some((i) => i.message.includes('"nope" is not a known topic'))).toBe(
      true,
    )
  })

  it('rejects duplicate question ids', () => {
    const question = {
      id: 'q-dup',
      topicId: 'd1-osi-tcpip',
      type: 'single' as const,
      stem: 'stem',
      options: [
        { id: 'a', text: 'a' },
        { id: 'b', text: 'b' },
      ],
      correct: ['a'],
      explanation: 'x',
      difficulty: 1 as const,
      tags: [],
      source: 'original' as const,
    }
    const issues = checkContentBundle(bundle({ questions: [question, { ...question }] }))
    expect(issues.some((i) => i.message.includes('duplicate question id "q-dup"'))).toBe(
      true,
    )
  })

  it('allows a whitespace-only note when at least one generator is registered', () => {
    const issues = checkContentBundle(
      bundle({
        topics: [
          {
            id: 'd1-osi-tcpip',
            domainId: '1.0',
            name: 'OSI',
            objectives: [],
            note: '   ',
            generatorIds: ['gen-x'],
          },
        ],
      }),
    )
    expect(issues).toEqual([])
  })

  it('reports a single issue when a topic has a whitespace-only note and no generators', () => {
    const issues = checkContentBundle(
      bundle({
        topics: [
          {
            id: 'd1-osi-tcpip',
            domainId: '1.0',
            name: 'OSI',
            objectives: [],
            note: '   ',
            generatorIds: [],
          },
        ],
      }),
    )
    expect(issues).toHaveLength(1)
    expect(issues[0]?.path).toBe('topics.d1-osi-tcpip.note')
  })

  it('rejects a generator registered by more than one topic', () => {
    const topic = {
      id: 'd1-osi-tcpip',
      domainId: '1.0',
      name: 'OSI',
      objectives: [],
      note: '# note',
      generatorIds: ['gen-x'],
    }
    const issues = checkContentBundle(
      bundle({
        topics: [topic, { ...topic, id: 'd1-other' }],
        questions: [],
      }),
    )
    expect(
      issues.some((i) => i.message.includes('registered by more than one topic')),
    ).toBe(true)
  })

  it('rejects duplicate normalized option texts within a question', () => {
    const issues = checkContentBundle(
      bundle({
        questions: [
          {
            id: 'q-dup-text',
            topicId: 'd1-osi-tcpip',
            type: 'single',
            stem: 'stem',
            options: [
              { id: 'a', text: 'Spanning Tree' },
              { id: 'b', text: '  spanning   tree ' },
            ],
            correct: ['a'],
            explanation: 'because a',
            difficulty: 1,
            tags: [],
            source: 'original',
          },
        ],
      }),
    )
    expect(issues.some((i) => i.message.includes('duplicate option text'))).toBe(true)
  })

  it('rejects non original source on committed content', () => {
    const issues = checkContentBundle(
      bundle({
        questions: [
          {
            id: 'q-imported',
            topicId: 'd1-osi-tcpip',
            type: 'single',
            stem: 'stem',
            options: [
              { id: 'a', text: 'a' },
              { id: 'b', text: 'b' },
            ],
            correct: ['a'],
            explanation: 'x',
            difficulty: 1,
            tags: [],
            source: 'import:misc',
          } as unknown as ContentBundle['questions'][number],
        ],
      }),
    )
    expect(issues.some((i) => i.path.includes('source'))).toBe(true)
  })

  it('reports every issue instead of stopping at the first', () => {
    const issues = checkContentBundle(
      bundle({
        topics: [],
        questions: [],
        cards: [
          {
            id: 'c1',
            topicId: 'missing',
            front: 'f',
            back: 'b',
            source: 'original',
          },
          {
            id: 'c2',
            topicId: 'missing',
            front: 'f',
            back: 'b',
            source: 'original',
          },
        ],
      }),
    )
    expect(issues.length).toBeGreaterThanOrEqual(2)
  })
})

describe('assertValidContent', () => {
  it('does not throw for a valid bundle', () => {
    expect(() => assertValidContent(bundle())).not.toThrow()
  })

  it('throws with the full issue list', () => {
    expect(() => assertValidContent({ domains: [], topics: [], questions: [] })).toThrow(
      /Invalid content/,
    )
  })
})

describe('checkGenerators', () => {
  const validBundle = bundle() as ContentBundle
  const baseTopic = {
    ...validBundle.topics[0]!,
    generatorIds: ['gen-test'],
  }

  function makeGen(
    overrides: Partial<QuestionGenerator> = {},
    produceOverrides: Record<string, unknown> = {},
  ): QuestionGenerator {
    return {
      id: 'gen-test',
      type: 'single',
      minDifficulty: 1,
      maxDifficulty: 1,
      generate: (ctx) => ({
        generatorId: 'gen-test',
        topicId: baseTopic.id,
        type: 'single',
        stem: `Stem ${ctx.rng.int(0, 1_000_000)}`,
        options: [
          { id: 'a', text: 'First' },
          { id: 'b', text: 'Second' },
        ],
        correct: ['a'],
        explanation: 'Explanation',
        difficulty: 1,
        tags: [],
        ...produceOverrides,
      }),
      ...overrides,
    }
  }

  it('rejects duplicate correct IDs and duplicate normalized option texts', () => {
    const dupCorrect = makeGen({}, { correct: ['a', 'a'] })
    const dupCorrectIssues = checkGenerators([baseTopic], [dupCorrect], {
      minDistinctStemsPerDifficulty: 0,
    })
    expect(dupCorrectIssues.some((i) => i.message.includes('repeated ids'))).toBe(true)

    const dupOptionText = makeGen(
      {},
      {
        options: [
          { id: 'a', text: 'Same Option' },
          { id: 'b', text: ' same  option ' },
        ],
      },
    )
    const dupTextIssues = checkGenerators([baseTopic], [dupOptionText], {
      minDistinctStemsPerDifficulty: 0,
    })
    expect(dupTextIssues.some((i) => i.message.includes('duplicate option text'))).toBe(
      true,
    )
  })

  it('rejects orphaned generators not referenced by any topic', () => {
    const orphan = makeGen({ id: 'gen-orphan' })
    const issues = checkGenerators(validBundle.topics, [orphan], {
      minDistinctStemsPerDifficulty: 0,
    })
    expect(issues.some((i) => i.message.includes('not referenced by any topic'))).toBe(
      true,
    )
  })

  it('does not swallow generator exceptions in variety or domainCoverage checks', () => {
    const throwsOnVariety = makeGen({
      generate: (ctx) => {
        if (ctx.rng.int(0, 10) >= 0) {
          // Throw only during variety/coverage seeds, or unconditionally
        }
        // Only throw when invoked with variety seed behavior simulated via call counter
        throw new Error('boom inside generator')
      },
    })
    let calls = 0
    const throwsOnlyInVariety = makeGen({
      generate: (ctx) => {
        calls += 1
        if (calls > 4) throw new Error('variety boom')
        return {
          generatorId: 'gen-test',
          topicId: baseTopic.id,
          type: 'single',
          stem: `Stem ${ctx.rng.int(0, 1_000_000)}`,
          options: [
            { id: 'a', text: 'First' },
            { id: 'b', text: 'Second' },
          ],
          correct: ['a'],
          explanation: 'Explanation',
          difficulty: 1,
          tags: [],
        }
      },
    })

    const varietyIssues = checkGenerators([baseTopic], [throwsOnlyInVariety], {
      seedsPerDifficulty: 4,
      minDistinctStemsPerDifficulty: 3,
      varietyDraws: 4,
    })
    expect(varietyIssues.some((i) => i.message.includes('variety boom'))).toBe(true)

    const coverageIssues = checkGenerators([baseTopic], [throwsOnVariety], {
      seedsPerDifficulty: 0,
      minDistinctStemsPerDifficulty: 0,
      domainCoverage: { quotaByDomain: { '1.0': 1 }, draws: 2 },
    })
    expect(coverageIssues.some((i) => i.message.includes('boom inside generator'))).toBe(
      true,
    )
  })
})

describe('checkLabsCatalog', () => {
  it('verifies link endpoint devices and solution keys exist in lab.devices', () => {
    const validBundle = bundle() as ContentBundle
    const baseLab = LAB_CATALOG[0]!
    const brokenLab = {
      ...baseLab,
      id: 'lab-broken-refs',
      domains: [validBundle.domains[0]!.id],
      topics: [validBundle.topics[0]!.id],
      links: [
        {
          id: 'l-bad',
          a: { device: 'ghost-a', iface: 'Gi0/0' },
          b: { device: baseLab.devices[0]!.id, iface: 'Gi0/0' },
        },
      ],
      solution: {
        'ghost-sol': ['enable'],
      },
    }

    const issues = checkLabsCatalog([brokenLab], {
      domains: validBundle.domains,
      topics: validBundle.topics,
    })
    expect(issues.some((i) => i.path.includes('links.l-bad.a.device'))).toBe(true)
    expect(issues.some((i) => i.path.includes('solution.ghost-sol'))).toBe(true)
  })
})
