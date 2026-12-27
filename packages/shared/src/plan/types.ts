export type BlockKind =
  'cards' | 'review' | 'quiz' | 'subnet' | 'read' | 'lab' | 'exam' | 'review-errors'

export interface Block {
  readonly kind: BlockKind
  readonly minutes: number
  readonly label: string
  readonly domainId: string | null
}

export interface PlanDay {
  readonly date: string
  readonly minutes: number
  readonly kind: 'study' | 'exam'
  readonly label: string
  readonly focus: string | null
  readonly isFinalWeek: boolean
  readonly blocks: Block[]
}

export interface DomainInput {
  readonly id: string
  readonly weight: number
  readonly accuracy?: number
}

export interface PlanConfig {
  readonly examDate: string
  readonly minutesPerDay: number
  readonly now: string
  readonly newCardsPerDay?: number
  readonly examEveryDays?: number
  readonly finalWeekDays?: number
}

export interface Plan {
  readonly days: PlanDay[]
  readonly allocation: readonly { domainId: string; minutes: number }[]
  readonly learningMinutes: number
  readonly studyDays: number
  readonly examDays: number
  readonly dailyMinutes: number
}

export interface AllocationOptions {
  readonly floorFraction?: number
  readonly ceilFraction?: number
  readonly weaknessStrength?: number
}

export interface ReadinessInput {
  readonly domains: readonly DomainInput[]
  readonly coverage: number
  readonly daysSinceStudy: number
  readonly recentMockScores: readonly number[]
}

export interface Readiness {
  readonly score: number
  readonly weightedAccuracy: number
  readonly coverage: number
  readonly recencyFactor: number
  readonly mockFactor: number
}
