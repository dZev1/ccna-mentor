import type { Difficulty, QuestionOption, QuestionType } from '../content/schema.ts'

export interface PoolQuestion {
  readonly id: string
  readonly domainId: string
  readonly topicId: string
  readonly type: QuestionType
  readonly stem: string
  readonly options: readonly QuestionOption[]
  readonly correct: readonly string[]
  readonly explanation: string
  readonly difficulty: Difficulty
  readonly tags: readonly string[]
}

export type AttemptKind = 'practice' | 'exam'

export interface ExamConfig {
  readonly kind: AttemptKind
  readonly count: number
  readonly durationMs?: number
  readonly cutoff: number
  readonly weightByDomain: Readonly<Record<string, number>>
}

export interface AttemptItem {
  readonly index: number
  readonly question: PoolQuestion
  chosen: readonly string[] | null
  correct: boolean | null
  timeMs: number | null
  flagged: boolean
}

export interface DomainBreakdown {
  readonly domainId: string
  readonly total: number
  readonly correct: number
  readonly accuracy: number
}

export interface AttemptResult {
  readonly count: number
  readonly correct: number
  readonly withDomain: readonly DomainBreakdown[]
  readonly rawScore: number
  readonly scaledScore: number
  readonly passed: boolean
  readonly cutoff: number
}

export interface AttemptSession {
  readonly id: string
  readonly config: ExamConfig
  readonly seed: string
  readonly items: readonly AttemptItem[]
  readonly startedAt: number
}
