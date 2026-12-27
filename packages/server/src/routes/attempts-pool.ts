import { generators, topics as contentTopics } from '@ccna/content'
import {
  createRng,
  type AttemptItem,
  type GenerateContext,
  type PoolQuestion,
  type QuestionGenerator,
} from '@ccna/shared'
import type { Database_ } from '../db/client.ts'
import { domains, questions, topics, type attemptItems } from '../db/schema.ts'

const GENERATED_DRAWS = 12

export function loadDomainWeights(db: Database_): Record<string, number> {
  const result: Record<string, number> = {}
  for (const row of db.select().from(domains).all()) {
    result[row.id] = row.weight
  }
  return result
}

export function buildPool(
  db: Database_,
  seed: string,
  domainIds: readonly string[] | undefined,
  options?: {
    readonly topicIds?: readonly string[]
    readonly difficulty?: number
  },
): PoolQuestion[] {
  const pool: PoolQuestion[] = []
  const domainFilter = domainIds === undefined ? null : new Set(domainIds)
  const topicFilter = options?.topicIds === undefined ? null : new Set(options.topicIds)
  const difficultyFilter = options?.difficulty ?? null
  const seenStems = new Set<string>()

  const topicById = new Map(
    db
      .select()
      .from(topics)
      .all()
      .map((t) => [t.id, t]),
  )

  for (const question of db.select().from(questions).all()) {
    const topic = topicById.get(question.topicId)
    if (topic === undefined) continue
    if (domainFilter !== null && !domainFilter.has(topic.domainId)) continue
    if (topicFilter !== null && !topicFilter.has(topic.id)) continue
    if (difficultyFilter !== null && question.difficulty !== difficultyFilter) continue
    const stem = stemKey(question.stem)
    if (seenStems.has(stem)) continue
    seenStems.add(stem)
    pool.push({
      id: `authored:${question.id}`,
      domainId: topic.domainId,
      topicId: question.topicId,
      type: question.type,
      stem: question.stem,
      options: question.options,
      correct: question.correct,
      explanation: question.explanation,
      difficulty: question.difficulty as 1 | 2 | 3 | 4 | 5,
      tags: question.tags,
    })
  }

  for (const generator of generators) {
    if (!isRegisteredForScope(generator, domainFilter, topicFilter)) continue
    if (
      difficultyFilter !== null &&
      (difficultyFilter < generator.minDifficulty ||
        difficultyFilter > generator.maxDifficulty)
    ) {
      continue
    }
    const topicId = pickTopic(generator, seed, domainFilter, topicFilter)
    if (topicId === undefined) continue
    const topic = topicById.get(topicId)
    if (topic === undefined) continue
    const rng = createRng(`${seed}:pool:${generator.id}`)
    for (let i = 0; i < GENERATED_DRAWS; i += 1) {
      const chosenDifficulty =
        difficultyFilter !== null
          ? (difficultyFilter as 1 | 2 | 3 | 4 | 5)
          : (rng.int(generator.minDifficulty, generator.maxDifficulty + 1) as
              1 | 2 | 3 | 4 | 5)
      const ctx: GenerateContext = {
        rng,
        difficulty: chosenDifficulty,
        topicId: topic.id,
        domainId: topic.domainId,
      }
      const produced = generator.generate(ctx)
      const stem = stemKey(produced.stem)
      if (seenStems.has(stem)) continue
      seenStems.add(stem)
      pool.push({
        id: `${generator.id}#${i}`,
        domainId: topic.domainId,
        topicId: produced.topicId,
        type: produced.type,
        stem: produced.stem,
        options: produced.options,
        correct: produced.correct,
        explanation: produced.explanation,
        difficulty: produced.difficulty,
        tags: produced.tags,
      })
    }
  }

  return pool
}

function stemKey(stem: string): string {
  return stem.trim().replace(/\s+/g, ' ').toLowerCase()
}

function isRegisteredForScope(
  generator: QuestionGenerator,
  domainFilter: Set<string> | null,
  topicFilter: Set<string> | null,
): boolean {
  const topicsForGenerator = contentTopics.filter((t) =>
    t.generatorIds.includes(generator.id),
  )
  return topicsForGenerator.some(
    (t) =>
      (domainFilter === null || domainFilter.has(t.domainId)) &&
      (topicFilter === null || topicFilter.has(t.id)),
  )
}

function pickTopic(
  generator: QuestionGenerator,
  seed: string,
  domainFilter: Set<string> | null,
  topicFilter: Set<string> | null,
): string | undefined {
  const candidates = contentTopics.filter(
    (t) =>
      t.generatorIds.includes(generator.id) &&
      (domainFilter === null || domainFilter.has(t.domainId)) &&
      (topicFilter === null || topicFilter.has(t.id)),
  )
  if (candidates.length === 0) return undefined
  return createRng(`${seed}:topic:${generator.id}`).pick(candidates).id
}

export function toAttemptItem(
  row: typeof attemptItems.$inferSelect,
): AttemptItem | undefined {
  const question = {
    id: row.questionId,
    domainId: row.domainId,
    topicId: row.topicId,
    type: row.type,
    stem: row.stem,
    options: row.options,
    correct: row.correct,
    explanation: row.explanation,
    difficulty: row.difficulty as 1 | 2 | 3 | 4 | 5,
    tags: row.tags,
  }
  if (row.chosen === null) {
    return {
      index: row.itemIndex,
      question,
      chosen: null,
      correct: null,
      timeMs: null,
      flagged: row.flagged === 1,
    }
  }
  return {
    index: row.itemIndex,
    question,
    chosen: row.chosen,
    correct: row.correctFlag === 1,
    timeMs: row.timeMs,
    flagged: row.flagged === 1,
  }
}
