import { z } from 'zod'
import { DifficultySchema } from '../content/schema.ts'
import { SHOW_EXERCISE_TYPES, SHOW_OPTION_IDS, SHOW_SCENARIO_TYPES } from './types.ts'

export const ShowDifficultySchema = DifficultySchema
export const ShowScenarioTypeSchema = z.enum(SHOW_SCENARIO_TYPES)
export const ShowExerciseTypeSchema = z.enum(SHOW_EXERCISE_TYPES)
export const ShowOptionIdSchema = z.enum(SHOW_OPTION_IDS)

export const ShowGenerateRequestSchema = z.object({
  type: ShowExerciseTypeSchema,
  difficulty: DifficultySchema,
  seed: z.string().trim().min(1).max(128).default('default'),
})

export type ShowGenerateRequest = z.infer<typeof ShowGenerateRequestSchema>

export const ShowValidateRequestSchema = z.object({
  type: ShowExerciseTypeSchema,
  difficulty: DifficultySchema,
  seed: z.string().trim().min(1).max(128),
  chosen: ShowOptionIdSchema,
  durationMs: z.number().finite().min(0).max(3_600_000).default(0),
})

export type ShowValidateRequest = z.infer<typeof ShowValidateRequestSchema>
