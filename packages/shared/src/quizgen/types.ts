import { z } from 'zod'
import type { Rng } from '../rng/index.ts'
import {
  DifficultySchema,
  OptionIdSchema,
  QuestionTypeSchema,
  type Difficulty,
  type QuestionType,
} from '../content/schema.ts'

export const GeneratedQuestionSchema = z.object({
  generatorId: z.string().min(1),
  topicId: z.string().min(1),
  type: QuestionTypeSchema,
  stem: z.string().min(1),
  options: z
    .array(
      z.object({
        id: OptionIdSchema,
        text: z.string().min(1),
      }),
    )
    .min(2)
    .max(6),
  correct: z.array(OptionIdSchema).min(1),
  explanation: z.string().min(1),
  difficulty: DifficultySchema,
  tags: z.array(z.string().min(1)),
})
export type GeneratedQuestion = z.infer<typeof GeneratedQuestionSchema>

export interface GenerateContext {
  readonly rng: Rng
  readonly difficulty: Difficulty
  readonly topicId: string
  readonly domainId: string
}

export interface QuestionGenerator {
  readonly id: string
  readonly type: QuestionType
  readonly minDifficulty: Difficulty
  readonly maxDifficulty: Difficulty
  generate(ctx: GenerateContext): GeneratedQuestion
}
