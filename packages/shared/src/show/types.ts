import type { Difficulty } from '../content/schema.ts'

export type { Difficulty }

export const SHOW_SCENARIO_TYPES = [
  'ip-route',
  'spanning-tree',
  'interfaces-trunk',
  'ospf-neighbor',
  'access-lists',
  'mac-address-table',
] as const

export type ShowScenarioType = (typeof SHOW_SCENARIO_TYPES)[number]

export const SHOW_EXERCISE_TYPES = ['mixed', ...SHOW_SCENARIO_TYPES] as const

export type ShowExerciseType = (typeof SHOW_EXERCISE_TYPES)[number]

export const SHOW_OPTION_IDS = ['a', 'b', 'c', 'd'] as const

export type ShowOptionId = (typeof SHOW_OPTION_IDS)[number]

export type ShowDomainId = '2.0' | '3.0' | '5.0'

export interface ShowOption {
  readonly id: ShowOptionId
  readonly text: string
}

export interface ShowExercise {
  readonly type: ShowExerciseType
  readonly resolvedType: ShowScenarioType
  readonly difficulty: Difficulty
  readonly seed: string
  readonly domainId: ShowDomainId
  readonly devicePrompt: string
  readonly command: string
  readonly output: readonly string[]
  readonly context: string | null
  readonly question: string
  readonly options: readonly [ShowOption, ShowOption, ShowOption, ShowOption]
}

export interface SolvedShowExercise {
  readonly exercise: ShowExercise
  readonly correctOptionId: ShowOptionId
  readonly explanation: string
  readonly highlightLines: readonly number[]
}

export interface ShowValidationResult {
  readonly correct: boolean
  readonly correctOptionId: ShowOptionId
  readonly resolvedType: ShowScenarioType
  readonly explanation: string
  readonly highlightLines: readonly number[]
}

export interface ShowGenerationOptions {
  readonly type: ShowExerciseType
  readonly difficulty: Difficulty
  readonly seed: string
}

export interface ShowValidationInput {
  readonly type: ShowExerciseType
  readonly difficulty: Difficulty
  readonly seed: string
  readonly chosen: ShowOptionId
}

export interface ShowTypeStats {
  readonly attempted: number
  readonly correct: number
}

export interface ShowStats {
  readonly totals: ShowTypeStats
  readonly byType: Partial<Record<ShowScenarioType, ShowTypeStats>>
}

export interface RawShowScenario {
  readonly domainId: ShowDomainId
  readonly devicePrompt: string
  readonly command: string
  readonly output: readonly string[]
  readonly context: string | null
  readonly question: string
  readonly correctAnswer: string
  readonly distractors: readonly [string, string, string]
  readonly explanation: string
  readonly highlightLines: readonly number[]
}
