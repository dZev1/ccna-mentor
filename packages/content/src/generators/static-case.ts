import type { Difficulty, GenerateContext, QuestionGenerator } from '@ccna/shared'
import { buildOptions } from '@ccna/shared'

export interface StaticCase {
  readonly stem: string
  readonly correct: string
  readonly wrong: readonly string[] | ((ctx: GenerateContext) => readonly string[])
  readonly explanation: string
}

export interface StaticCaseGeneratorConfig {
  readonly id: string
  readonly minDifficulty: Difficulty
  readonly maxDifficulty: Difficulty
  readonly tags: readonly string[]
  readonly optionCount?: number
  readonly cases:
    readonly StaticCase[] | ((ctx: GenerateContext) => readonly StaticCase[])
}

/**
 * Builds a single-choice QuestionGenerator from a fixed or context-parameterized
 * list of cases. Static-case generators intentionally span multi-level
 * minDifficulty..maxDifficulty ranges so server difficulty filtering and
 * checkGenerators domain quotas/variety checks remain satisfied without
 * splitting small case pools per difficulty tier.
 */
export function createStaticCaseGenerator(
  config: StaticCaseGeneratorConfig,
): QuestionGenerator {
  const optionCount = config.optionCount ?? 4
  return {
    id: config.id,
    type: 'single',
    minDifficulty: config.minDifficulty,
    maxDifficulty: config.maxDifficulty,
    generate(ctx: GenerateContext) {
      const cases = typeof config.cases === 'function' ? config.cases(ctx) : config.cases
      const entry = ctx.rng.pick(cases)
      const wrong = typeof entry.wrong === 'function' ? entry.wrong(ctx) : entry.wrong
      const built = buildOptions({
        rng: ctx.rng,
        correct: [entry.correct],
        wrong,
        optionCount,
      })
      return {
        generatorId: config.id,
        topicId: ctx.topicId,
        type: 'single',
        stem: entry.stem,
        options: built.options,
        correct: built.correct,
        explanation: entry.explanation,
        difficulty: ctx.difficulty,
        tags: [...config.tags],
      }
    },
  }
}
