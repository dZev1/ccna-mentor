import { describe, expect, it } from 'vitest'
import {
  checkContentBundle,
  checkGenerators,
  hashContent,
  type QuestionGenerator,
} from '@ccna/shared'
import {
  bundle,
  cards,
  domains,
  generators,
  questions,
  topics,
  validatedBundle,
} from '../src/index.ts'

describe('shipped content bundle', () => {
  it('passes the shared content validator with zero issues', () => {
    expect(checkContentBundle(bundle)).toEqual([])
  })

  it('references only generators that exist', () => {
    const known = new Set(generators.map((g) => g.id))

    for (const topic of topics) {
      for (const id of topic.generatorIds) {
        expect(known, `topic ${topic.id} references unknown generator ${id}`).toContain(
          id,
        )
      }
    }
  })

  it('binds every generator to at least one topic', () => {
    const used = new Set(topics.flatMap((t) => t.generatorIds))

    for (const generator of generators) {
      expect(used, `generator ${generator.id} is orphaned`).toContain(generator.id)
    }
  })

  it('generates valid questions for every topic that declares a generator', () => {
    const issues = checkGenerators(topics, generators)

    expect(issues.map((i) => `${i.path}: ${i.message}`)).toEqual([])
  })

  it('gives every generator at least 3 distinct stems per difficulty', () => {
    const issues = checkGenerators(topics, generators, {
      minDistinctStemsPerDifficulty: 3,
      varietyDraws: 8,
    })

    expect(issues.map((i) => `${i.path}: ${i.message}`)).toEqual([])
  })

  it('can supply enough distinct questions for every domain quota', () => {
    const quotaByDomain = Object.fromEntries(domains.map((d) => [d.id, d.weight]))
    const issues = checkGenerators(topics, generators, {
      domainCoverage: { quotaByDomain, draws: 12 },
    })

    expect(issues.map((i) => `${i.path}: ${i.message}`)).toEqual([])
  })

  it('reports a domain that cannot fill its quota', () => {
    const issues = checkGenerators(topics, generators, {
      domainCoverage: { quotaByDomain: { '2.0': 500 }, draws: 4 },
    })

    expect(issues.some((i) => i.path === 'domains.2.0')).toBe(true)
  })

  it('reports a generator that repeats the same stem every draw', () => {
    const staticGenerator: QuestionGenerator = {
      id: 'gen-static',
      type: 'single',
      minDifficulty: 1,
      maxDifficulty: 1,
      generate: () => ({
        generatorId: 'gen-static',
        topicId: 'd1-tcp-udp',
        type: 'single' as const,
        stem: 'Always the same stem',
        options: [
          { id: 'a', text: 'A' },
          { id: 'b', text: 'B' },
        ],
        correct: ['a'],
        explanation: 'A fixed question used to prove the variety check fires.',
        difficulty: 1 as const,
        tags: ['test'],
      }),
    }
    const issues = checkGenerators(
      [{ ...topics[0]!, generatorIds: ['gen-static'] }],
      [staticGenerator],
      { minDistinctStemsPerDifficulty: 3 },
    )

    expect(issues.some((i) => i.message.includes('distinct stems'))).toBe(true)
  })

  it('references only topics that exist', () => {
    const known = new Set(topics.map((t) => t.id))

    for (const question of questions) {
      expect(known, `question ${question.id} references unknown topic`).toContain(
        question.topicId,
      )
    }
  })

  it('covers every domain and every topic with notes', () => {
    expect(domains).toHaveLength(6)

    for (const domain of domains) {
      const owned = topics.filter((t) => t.domainId === domain.id)
      expect(owned.length, `domain ${domain.id} has no topics`).toBeGreaterThan(0)
    }

    for (const topic of topics) {
      expect(
        topic.note.trim().length,
        `topic ${topic.id} has an empty note`,
      ).toBeGreaterThan(0)
      expect(
        topic.objectives.length,
        `topic ${topic.id} has no objectives`,
      ).toBeGreaterThan(0)
    }
  })

  it('uses official domain weights that sum to 100', () => {
    const weights = domains.map((d) => d.weight)

    expect(weights).toEqual([20, 20, 25, 10, 15, 10])
    expect(weights.reduce((a, b) => a + b, 0)).toBe(100)
  })

  it('exercises all three question types', () => {
    const types = new Set(questions.map((q) => q.type))

    expect(types).toEqual(new Set(['single', 'multi', 'ordered']))
  })

  it('gives every question a real explanation', () => {
    for (const question of questions) {
      expect(
        question.explanation.trim().length,
        `question ${question.id}`,
      ).toBeGreaterThan(40)
    }
  })

  it('keeps multi and ordered questions with more than one correct answer', () => {
    for (const question of questions) {
      if (question.type === 'single') {
        expect(question.correct, `question ${question.id}`).toHaveLength(1)
      } else {
        expect(question.correct.length, `question ${question.id}`).toBeGreaterThan(1)
      }
    }
  })

  it('produces a stable content hash', () => {
    expect(hashContent(bundle)).toBe(hashContent(bundle))
    expect(hashContent(bundle)).toHaveLength(64)
  })

  it('only contains original CC0 material', () => {
    for (const question of questions) {
      expect(question.source, `question ${question.id}`).toBe('original')
    }
  })

  it('passes validatedBundle() including generator checks and study-note technical accuracy', () => {
    expect(validatedBundle()).toBe(bundle)

    const d2Vlans = topics.find((t) => t.id === 'd2-vlans')
    expect(d2Vlans?.note).not.toContain('| FCS | 32 |')
    expect(d2Vlans?.note).toContain('0–4095')
    expect(d2Vlans?.note).toContain('1 a 4094')

    const d2Ec = topics.find((t) => t.id === 'd2-etherchannel')
    expect(d2Ec?.note).not.toContain('0x0C')
    expect(d2Ec?.note).not.toContain('0x14')
    expect(d2Ec?.note).toContain('port-channel load-balance')

    const d3Static = topics.find((t) => t.id === 'd3-static-routing')
    expect(d3Static?.note).toContain('Proxy ARP')

    const d4Nat = topics.find((t) => t.id === 'd4-nat')
    expect(d4Nat?.note).toContain('many-to-one')
    expect(d4Nat?.note).not.toContain('many-to-many')
    expect(d4Nat?.note).not.toContain('203.0.113.5:6')

    const d4Dhcp = topics.find((t) => t.id === 'd4-dhcp-dns')
    expect(d4Dhcp?.note).toContain('clear host *')
    expect(d4Dhcp?.note).not.toContain('clear ip dns cache')

    const d5Acl = topics.find((t) => t.id === 'd5-acls')
    expect(d5Acl?.note).toContain('{in | out}')

    const pduCard = cards.find((c) => c.id === 'card-pdu-name-by-layer')
    expect(pduCard?.hint).toContain('D-S-P-T-B')

    const nativeQ = questions.find((q) => q.id === 'q-native-vlan')
    expect(nativeQ?.explanation).toContain('cross-VLAN leak')
    expect(nativeQ?.explanation).toContain('CDP')
    expect(nativeQ?.explanation).toContain('PVST+')
  })
})
