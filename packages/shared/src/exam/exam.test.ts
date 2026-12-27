import { describe, expect, it } from 'vitest'
import type { Difficulty, QuestionOption, QuestionType } from '../content/schema.ts'
import type { ExamConfig, PoolQuestion } from './types.ts'
import { buildAttempt } from './select.ts'
import { markAnswer, scoreAttempt } from './score.ts'

const DOMAIN_WEIGHTS: Readonly<Record<string, number>> = {
  '1.0': 20,
  '2.0': 20,
  '3.0': 25,
  '4.0': 10,
  '5.0': 15,
  '6.0': 10,
}

const TYPES: readonly QuestionType[] = ['single', 'multi', 'ordered']

function optionIds(count: number): string[] {
  const ids: string[] = []
  for (let i = 0; i < count; i += 1) {
    ids.push(String.fromCharCode(97 + i))
  }
  return ids
}

function makeQuestion(domainId: string, n: number, type: QuestionType): PoolQuestion {
  const letters = optionIds(6)
  const optionCount = type === 'ordered' ? 3 : 4
  const options: QuestionOption[] = letters.slice(0, optionCount).map((id) => ({
    id,
    text: `option ${id}`,
  }))
  const correct =
    type === 'single' ? ['a'] : type === 'multi' ? ['a', 'b'] : ['a', 'b', 'c']
  const difficulty = ((n % 5) + 1) as Difficulty
  return {
    id: `${domainId}:q${n}`,
    domainId,
    topicId: `topic`,
    type,
    stem: `stem ${domainId} ${n}`,
    options,
    correct,
    explanation: 'expected',
    difficulty,
    tags: [],
  }
}

function makePoolPerDomain(count: number): PoolQuestion[] {
  const pool: PoolQuestion[] = []
  for (const domainId of Object.keys(DOMAIN_WEIGHTS)) {
    for (let i = 0; i < count; i += 1) {
      pool.push(makeQuestion(domainId, i, TYPES[i % TYPES.length] ?? 'single'))
    }
  }
  return pool
}

function makeConfig(overrides: Partial<ExamConfig> = {}): ExamConfig {
  return {
    kind: 'exam',
    count: 100,
    durationMs: 1000,
    cutoff: 825,
    weightByDomain: DOMAIN_WEIGHTS,
    ...overrides,
  }
}

function answer(
  session: ReturnType<typeof buildAttempt>,
  pick: (question: PoolQuestion) => string[],
) {
  for (const item of session.items) {
    markAnswer(item, pick(item.question), 1000)
  }
}

function wrongPick(question: PoolQuestion): string[] {
  const correct = new Set(question.correct)
  if (question.type === 'ordered') {
    return [...question.correct].reverse()
  }
  const wrong = question.options.map((o) => o.id).filter((id) => !correct.has(id))
  return [wrong[0] ?? 'a']
}

function correctPick(question: PoolQuestion): string[] {
  return [...question.correct]
}

describe('buildAttempt', () => {
  it('distributes 100 questions across domains ~20/20/25/10/15/10', () => {
    const session = buildAttempt({
      pool: makePoolPerDomain(120),
      config: makeConfig({ count: 100 }),
      seed: 'dist',
      id: 'a-1',
      startedAt: 0,
    })
    const countByDomain = new Map<string, number>()
    for (const item of session.items) {
      countByDomain.set(
        item.question.domainId,
        (countByDomain.get(item.question.domainId) ?? 0) + 1,
      )
    }
    expect(session.items).toHaveLength(100)
    expect(countByDomain.get('1.0')).toBe(20)
    expect(countByDomain.get('2.0')).toBe(20)
    expect(countByDomain.get('3.0')).toBe(25)
    expect(countByDomain.get('4.0')).toBe(10)
    expect(countByDomain.get('5.0')).toBe(15)
    expect(countByDomain.get('6.0')).toBe(10)
    const total = [...countByDomain.values()].reduce((a, b) => a + b, 0)
    expect(total).toBe(100)
  })

  it('never repeats a question within one attempt', () => {
    const session = buildAttempt({
      pool: makePoolPerDomain(120),
      config: makeConfig(),
      seed: 'unique',
      id: 'a-2',
      startedAt: 0,
    })
    const ids = session.items.map((i) => i.question.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('never repeats a stem, even when the pool holds copies of the same question', () => {
    const pool = makePoolPerDomain(120)
    const template = makeQuestion('1.0', 7, 'single')
    for (let i = 0; i < 40; i += 1) {
      pool.push({ ...template, id: `dup-${i}` })
    }
    const session = buildAttempt({
      pool,
      config: makeConfig(),
      seed: 'dup-stems',
      id: 'a-7',
      startedAt: 0,
    })

    expect(session.items).toHaveLength(100)
    const stems = session.items.map((item) => item.question.stem)
    expect(new Set(stems).size).toBe(stems.length)
  })

  it('is reproducible: same seed yields the identical attempt', () => {
    const a = buildAttempt({
      pool: makePoolPerDomain(120),
      config: makeConfig(),
      seed: 'repro',
      id: 'a-3',
      startedAt: 42,
    })
    const b = buildAttempt({
      pool: makePoolPerDomain(120),
      config: makeConfig(),
      seed: 'repro',
      id: 'a-4',
      startedAt: 99,
    })
    expect(b.items.map((i) => i.question.id)).toEqual(a.items.map((i) => i.question.id))
    const c = buildAttempt({
      pool: makePoolPerDomain(120),
      config: makeConfig(),
      seed: 'repro-other',
      id: 'a-5',
      startedAt: 0,
    })
    expect(c.items.map((i) => i.question.id)).not.toEqual(
      a.items.map((i) => i.question.id),
    )
  })

  it('clamps quotas when the domain pool is smaller than the quota', () => {
    const smallPool = makePoolPerDomain(120).filter((q) => q.domainId !== '6.0')
    smallPool.push(makeQuestion('6.0', 0, 'single'))
    const session = buildAttempt({
      pool: smallPool,
      config: makeConfig(),
      seed: 'clamp',
      id: 'a-6',
      startedAt: 0,
    })
    expect(session.items.filter((i) => i.question.domainId === '6.0')).toHaveLength(1)
  })
})

describe('scoreAttempt', () => {
  function sessionFor(
    pool: PoolQuestion[],
    count: number,
    config: ExamConfig,
    seed = 's',
  ) {
    return buildAttempt({ pool, config, seed, id: `a-${seed}`, startedAt: 0 })
  }

  it('all wrong = 300 (floor of the scale)', () => {
    const session = sessionFor(makePoolPerDomain(120), 100, makeConfig())
    answer(session, wrongPick)
    const result = scoreAttempt(session.items, {
      weightByDomain: DOMAIN_WEIGHTS,
      cutoff: 825,
    })
    expect(result.scaledScore).toBe(300)
    expect(result.correct).toBe(0)
    expect(result.passed).toBe(false)
  })

  it('perfect = 1000 and passed', () => {
    const session = sessionFor(makePoolPerDomain(120), 100, makeConfig())
    answer(session, correctPick)
    const result = scoreAttempt(session.items, {
      weightByDomain: DOMAIN_WEIGHTS,
      cutoff: 825,
    })
    expect(result.scaledScore).toBe(1000)
    expect(result.correct).toBe(100)
    expect(result.passed).toBe(true)
  })

  it('rounds half up (527.5 -> 528)', () => {
    const pool = [
      ...Array.from({ length: 10 }, (_, i) => makeQuestion('1.0', i, 'single')),
      ...Array.from({ length: 10 }, (_, i) => makeQuestion('2.0', i, 'single')),
    ]
    const session = sessionFor(
      pool,
      3,
      makeConfig({ count: 3, weightByDomain: { '1.0': 65, '2.0': 35 } }),
    )
    const d1Items = session.items.filter((i) => i.question.domainId === '1.0')
    const d2Items = session.items.filter((i) => i.question.domainId === '2.0')
    expect(d1Items).toHaveLength(2)
    expect(d2Items).toHaveLength(1)
    markAnswer(d1Items[0]!, ['a'], 5)
    markAnswer(d1Items[1]!, wrongPick(d1Items[1]!.question), 5)
    markAnswer(d2Items[0]!, wrongPick(d2Items[0]!.question), 5)
    const result = scoreAttempt(session.items, {
      weightByDomain: { '1.0': 65, '2.0': 35 },
      cutoff: 825,
    })
    expect(result.scaledScore).toBe(528)
  })

  it('normalises weights to the domains present in a subset attempt', () => {
    const pool = Array.from({ length: 20 }, (_, i) => makeQuestion('4.0', i, 'single'))
    const session = sessionFor(
      pool,
      5,
      makeConfig({ kind: 'practice', count: 5, weightByDomain: DOMAIN_WEIGHTS }),
    )
    answer(session, correctPick)
    const result = scoreAttempt(session.items, {
      weightByDomain: DOMAIN_WEIGHTS,
      cutoff: 825,
    })
    expect(result.withDomain.map((d) => d.domainId)).toEqual(['4.0'])
    expect(result.scaledScore).toBe(1000)
    expect(result.passed).toBe(true)
  })

  it('rejects duplicate option ids in multi-choice answers', () => {
    const item = {
      index: 0,
      question: makeQuestion('1.0', 1, 'multi'),
      chosen: null,
      correct: null,
      timeMs: null,
      flagged: false,
    }
    expect(markAnswer(item, ['a', 'a'], 500)).toBe(false)
    expect(markAnswer(item, ['b', 'a'], 500)).toBe(true)
  })

  it('produces a per-domain breakdown that adds up', () => {
    const session = sessionFor(makePoolPerDomain(120), 100, makeConfig())
    const seen = new Set<string>()
    for (const item of session.items) {
      markAnswer(
        item,
        seen.has(item.question.domainId)
          ? wrongPick(item.question)
          : correctPick(item.question),
        1000,
      )
      seen.add(item.question.domainId)
    }
    const result = scoreAttempt(session.items, {
      weightByDomain: DOMAIN_WEIGHTS,
      cutoff: 825,
    })
    expect(result.correct).toBe(6)
    const total = result.withDomain.reduce((a, d) => a + d.total, 0)
    expect(total).toBe(100)
    for (const entry of result.withDomain) {
      expect(entry.accuracy).toBe(entry.correct / entry.total)
    }
  })
})
