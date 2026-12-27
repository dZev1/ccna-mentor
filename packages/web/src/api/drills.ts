import type {
  Difficulty,
  ShowExercise,
  ShowExerciseType,
  ShowOptionId,
  ShowStats,
  ShowValidationResult,
  SubnetAnswer,
  SubnetExercise,
  SubnetExerciseType,
} from '@ccna/shared'
import { jsonInit, request } from './client.ts'

export interface SubnetStats {
  totals: { attempted: number; correct: number }
  byType: Record<string, { attempted: number; correct: number }>
}

export interface SubnetValidation {
  correct: boolean
  expected: SubnetAnswer
  explanation: string
}

export function fetchSubnetStats(): Promise<SubnetStats> {
  return request<SubnetStats>('/api/subnet/stats')
}

export function fetchShowStats(): Promise<ShowStats> {
  return request<ShowStats>('/api/show/stats')
}

export function createShowExercise(
  type: ShowExerciseType,
  difficulty: Difficulty,
): Promise<ShowExercise> {
  return request<ShowExercise>(
    '/api/show/exercise',
    jsonInit('POST', {
      type,
      difficulty,
      seed: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    }),
  )
}

export function validateShowExercise(
  exercise: ShowExercise,
  chosen: ShowOptionId,
  durationMs = 0,
): Promise<ShowValidationResult> {
  return request<ShowValidationResult>(
    '/api/show/validate',
    jsonInit('POST', {
      type: exercise.type,
      difficulty: exercise.difficulty,
      seed: exercise.seed,
      chosen,
      durationMs,
    }),
  )
}

export function createSubnetExercise(
  type: SubnetExerciseType,
  difficulty: Difficulty,
): Promise<SubnetExercise> {
  return request<SubnetExercise>(
    '/api/subnet/exercise',
    jsonInit('POST', {
      type,
      difficulty,
      seed: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    }),
  )
}

export function validateSubnet(
  exercise: SubnetExercise,
  given: SubnetAnswer,
  durationMs = 0,
): Promise<SubnetValidation> {
  return request<SubnetValidation>(
    '/api/subnet/validate',
    jsonInit('POST', {
      type: exercise.type,
      difficulty: exercise.difficulty,
      seed: exercise.seed,
      input: exercise.input,
      given,
      durationMs,
    }),
  )
}
