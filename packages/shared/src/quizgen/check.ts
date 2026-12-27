import { createRng, type Rng } from '../rng/index.ts'
import {
  GeneratedQuestionSchema,
  type GenerateContext,
  type QuestionGenerator,
} from './types.ts'
import {
  findDuplicates,
  normalizeOptionText,
  type ValidationIssue,
} from '../content/issues.ts'
import type { Difficulty, Topic } from '../content/schema.ts'

export function collectGeneratorIds(topics: readonly Topic[]): string[] {
  return [...new Set(topics.flatMap((t) => t.generatorIds))].sort()
}

export interface GeneratorCheckOptions {
  readonly seedsPerDifficulty?: number
  readonly difficulties?: readonly Difficulty[]
  readonly minDistinctStemsPerDifficulty?: number
  readonly varietyDraws?: number
  readonly domainCoverage?: DomainCoverageOptions
}

export interface DomainCoverageOptions {
  readonly quotaByDomain: Readonly<Record<string, number>>
  readonly draws?: number
  readonly scale?: number
}

const DEFAULT_DIFFICULTIES: readonly Difficulty[] = [1, 2, 3, 4, 5]

export const DEFAULT_MIN_DISTINCT_STEMS = 3
export const DEFAULT_VARIETY_DRAWS = 8

export function checkGenerators(
  topics: readonly Topic[],
  generators: readonly QuestionGenerator[],
  options: GeneratorCheckOptions = {},
): ValidationIssue[] {
  const issues: ValidationIssue[] = []
  const byId = new Map(generators.map((g) => [g.id, g]))
  const seedsPerDifficulty = options.seedsPerDifficulty ?? 4
  const difficulties = options.difficulties ?? DEFAULT_DIFFICULTIES
  const minDistinctStems =
    options.minDistinctStemsPerDifficulty ?? DEFAULT_MIN_DISTINCT_STEMS
  const varietyDraws = Math.max(
    options.varietyDraws ?? DEFAULT_VARIETY_DRAWS,
    minDistinctStems,
  )
  const domainCoverage = options.domainCoverage

  for (const duplicate of findDuplicates(generators.map((g) => g.id))) {
    issues.push({
      path: 'generators',
      message: `duplicate generator id "${duplicate}"`,
    })
  }

  for (const topic of topics) {
    for (const id of topic.generatorIds) {
      if (!byId.has(id)) {
        issues.push({
          path: `topics.${topic.id}.generatorIds`,
          message: `generator "${id}" is referenced but not registered`,
        })
      }
    }
  }

  const referencedIds = new Set(collectGeneratorIds(topics))
  for (const generator of generators) {
    if (!referencedIds.has(generator.id)) {
      issues.push({
        path: `generators.${generator.id}`,
        message: `generator "${generator.id}" is not referenced by any topic`,
      })
    }
    if (generator.minDifficulty > generator.maxDifficulty) {
      issues.push({
        path: `generators.${generator.id}`,
        message: 'minDifficulty is greater than maxDifficulty',
      })
    }
  }

  for (const id of collectGeneratorIds(topics)) {
    const generator = byId.get(id)
    if (generator === undefined) continue

    const topic = topics.find((t) => t.generatorIds.includes(id))
    if (topic === undefined) continue

    for (const difficulty of difficulties) {
      if (difficulty < generator.minDifficulty || difficulty > generator.maxDifficulty) {
        continue
      }
      for (let run = 0; run < seedsPerDifficulty; run += 1) {
        const seed = `${id}:${difficulty}:${run}`
        issues.push(...runOnce(generator, topic, difficulty, createRng(seed), seed))
      }
      issues.push(
        ...checkVariety(generator, topic, difficulty, varietyDraws, minDistinctStems),
      )
    }
  }

  issues.push(...checkDomainCoverage(topics, generators, domainCoverage))

  return issues
}

function checkDomainCoverage(
  topics: readonly Topic[],
  generators: readonly QuestionGenerator[],
  domainCoverage: DomainCoverageOptions | undefined,
): ValidationIssue[] {
  if (domainCoverage === undefined) return []

  const issues: ValidationIssue[] = []
  const draws = domainCoverage.draws ?? DEFAULT_VARIETY_DRAWS
  const scale = domainCoverage.scale ?? 1
  const byId = new Map(generators.map((g) => [g.id, g]))

  for (const [domainId, quota] of Object.entries(domainCoverage.quotaByDomain)) {
    const needed = Math.ceil(quota * scale)
    const domainTopics = topics.filter((t) => t.domainId === domainId)
    const stems = new Set<string>()

    for (const topic of domainTopics) {
      for (const id of topic.generatorIds) {
        const generator = byId.get(id)
        if (generator === undefined) continue
        for (let run = 0; run < draws; run += 1) {
          const seed = `${id}:coverage:${domainId}:${run}`
          try {
            const ctx: GenerateContext = {
              rng: createRng(seed),
              difficulty: generator.minDifficulty,
              topicId: topic.id,
              domainId: topic.domainId,
            }
            stems.add(generator.generate(ctx).stem)
          } catch (error) {
            issues.push({
              path: `generators.${generator.id}[seed=${seed}]`,
              message: `threw ${String(error)}`,
            })
          }
        }
      }
    }

    if (stems.size >= needed) continue

    issues.push({
      path: `domains.${domainId}`,
      message: `only ${stems.size} distinct stems available but the exam needs ${needed} for quota ${quota}`,
    })
  }

  return issues
}

function checkVariety(
  generator: QuestionGenerator,
  topic: Topic,
  difficulty: Difficulty,
  draws: number,
  minDistinctStems: number,
): ValidationIssue[] {
  if (minDistinctStems <= 0) return []

  const stems = new Set<string>()
  const issues: ValidationIssue[] = []

  for (let run = 0; run < draws; run += 1) {
    const seed = `${generator.id}:variety:${difficulty}:${run}`
    try {
      const ctx: GenerateContext = {
        rng: createRng(seed),
        difficulty,
        topicId: topic.id,
        domainId: topic.domainId,
      }
      stems.add(generator.generate(ctx).stem)
    } catch (error) {
      issues.push({
        path: `generators.${generator.id}[seed=${seed}]`,
        message: `threw ${String(error)}`,
      })
      return issues
    }
  }

  if (stems.size >= minDistinctStems) return []

  return [
    {
      path: `generators.${generator.id}`,
      message: `only ${stems.size} distinct stems across ${draws} draws at difficulty ${difficulty} (needs ${minDistinctStems})`,
    },
  ]
}

function runOnce(
  generator: QuestionGenerator,
  topic: Topic | undefined,
  difficulty: Difficulty,
  rng: Rng,
  seed: string,
): ValidationIssue[] {
  const issues: ValidationIssue[] = []
  const path = `generators.${generator.id}[seed=${seed}]`

  if (topic === undefined) return issues

  const ctx: GenerateContext = {
    rng,
    difficulty,
    topicId: topic.id,
    domainId: topic.domainId,
  }

  let produced: unknown
  try {
    produced = generator.generate(ctx)
  } catch (error) {
    return [{ path, message: `threw ${String(error)}` }]
  }

  const parsed = GeneratedQuestionSchema.safeParse(produced)
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      issues.push({ path: `${path}.${issue.path.join('.')}`, message: issue.message })
    }
    return issues
  }

  const question = parsed.data

  if (question.difficulty !== difficulty) {
    issues.push({
      path: `${path}.difficulty`,
      message: `asked for difficulty ${difficulty} but produced ${question.difficulty}`,
    })
  }

  if (question.topicId !== topic.id) {
    issues.push({
      path: `${path}.topicId`,
      message: `produced for topic "${question.topicId}" but registered on "${topic.id}"`,
    })
  }

  if (question.generatorId !== generator.id) {
    issues.push({
      path: `${path}.generatorId`,
      message: `produced "${question.generatorId}" but the generator id is "${generator.id}"`,
    })
  }

  if (question.type !== generator.type) {
    issues.push({
      path: `${path}.type`,
      message: `generator declares type "${generator.type}" but produced "${question.type}"`,
    })
  }

  const optionIds = new Set(question.options.map((o) => o.id))
  if (optionIds.size !== question.options.length) {
    issues.push({ path: `${path}.options`, message: 'duplicate option ids' })
  }

  for (const duplicate of findDuplicates(
    question.options.map((o) => normalizeOptionText(o.text)),
  )) {
    issues.push({
      path: `${path}.options`,
      message: `duplicate option text "${duplicate}"`,
    })
  }

  if (findDuplicates(question.correct).length > 0) {
    issues.push({
      path: `${path}.correct`,
      message: 'the correct answer list has repeated ids',
    })
  }

  for (const id of question.correct) {
    if (!optionIds.has(id)) {
      issues.push({
        path: `${path}.correct`,
        message: `"${id}" is correct but no such option exists`,
      })
    }
  }

  const correctText = question.options.filter((o) => question.correct.includes(o.id))
  if (question.type === 'single' && correctText.length !== 1) {
    issues.push({
      path: `${path}.correct`,
      message: `a "single" question needs exactly 1 correct option, found ${correctText.length}`,
    })
  }

  if (question.type === 'multi' && correctText.length < 2) {
    issues.push({
      path: `${path}.correct`,
      message: `a "multi" question needs at least 2 correct options, found ${correctText.length}`,
    })
  }

  if (question.type === 'ordered' && correctText.length !== question.options.length) {
    issues.push({
      path: `${path}.correct`,
      message: `an "ordered" question must order all ${question.options.length} options, found ${correctText.length}`,
    })
  }

  return issues
}
