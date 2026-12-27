import { z } from 'zod'
import {
  DifficultySchema,
  OptionIdSchema,
  QuestionTypeSchema,
} from '../content/schema.ts'
import { PersistedCardSchema } from '../srs/stats.ts'

const TOPIC_ID = z
  .string()
  .min(1)
  .max(120)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'topicId must be a slug such as "d1-osi-tcpip"')

const USER_SOURCE = z.enum(['imported', 'custom'])

export const cardInputSchema = z.object({
  topicId: TOPIC_ID,
  front: z.string().trim().min(1, 'front is required').max(2000),
  back: z.string().trim().min(1, 'back is required').max(2000),
  hint: z.string().trim().max(500).nullish(),
})
export type CardInput = z.infer<typeof cardInputSchema>

export const questionInputSchema = z
  .object({
    topicId: TOPIC_ID,
    type: QuestionTypeSchema,
    stem: z.string().trim().min(1, 'stem is required').max(2000),
    options: z
      .array(
        z.object({
          id: OptionIdSchema,
          text: z.string().trim().min(1, 'option text is required').max(500),
        }),
      )
      .min(2, 'a question needs at least two options')
      .max(6, 'a question supports at most six options'),
    correct: z.array(OptionIdSchema).min(1, 'mark at least one option as correct'),
    explanation: z.string().trim().max(2000).default(''),
    difficulty: DifficultySchema.default(2),
    tags: z.array(z.string().trim().min(1)).max(10, 'at most ten tags').default([]),
  })
  .superRefine((value, ctx) => {
    const ids = value.options.map((option) => option.id)
    if (new Set(ids).size !== ids.length) {
      ctx.addIssue({
        code: 'custom',
        path: ['options'],
        message: 'option ids must be unique',
      })
    }
    const unknown = value.correct.filter((id) => !ids.includes(id))
    if (unknown.length > 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['correct'],
        message: `correct refers to missing option(s): ${unknown.join(', ')}`,
      })
    }
    if (value.type === 'single' && value.correct.length !== 1) {
      ctx.addIssue({
        code: 'custom',
        path: ['correct'],
        message: 'a single-choice question needs exactly one correct option',
      })
    }
    if (value.type === 'multi' && value.correct.length < 2) {
      ctx.addIssue({
        code: 'custom',
        path: ['correct'],
        message: 'a multi-choice question needs at least two correct options',
      })
    }
    if (value.type === 'ordered' && value.correct.length !== ids.length) {
      ctx.addIssue({
        code: 'custom',
        path: ['correct'],
        message: 'an ordered question needs every option in order',
      })
    }
    if (new Set(value.correct).size !== value.correct.length) {
      ctx.addIssue({
        code: 'custom',
        path: ['correct'],
        message: 'correct options must be unique',
      })
    }
  })
export type QuestionInput = z.infer<typeof questionInputSchema>

export const backupUserCardSchema = z.object({
  id: z.string().min(1).max(160),
  topicId: TOPIC_ID,
  front: z.string().min(1).max(2000),
  back: z.string().min(1).max(2000),
  hint: z.string().max(500).nullable(),
  source: USER_SOURCE,
})
export type BackupUserCard = z.infer<typeof backupUserCardSchema>

export const backupUserQuestionSchema = z.object({
  id: z.string().min(1).max(160),
  topicId: TOPIC_ID,
  type: QuestionTypeSchema,
  stem: z.string().min(1).max(2000),
  options: z
    .array(z.object({ id: OptionIdSchema, text: z.string().min(1).max(500) }))
    .min(2)
    .max(6),
  correct: z.array(OptionIdSchema).min(1),
  explanation: z.string().max(2000),
  difficulty: DifficultySchema,
  tags: z.array(z.string().min(1)).max(20),
  source: USER_SOURCE,
})
export type BackupUserQuestion = z.infer<typeof backupUserQuestionSchema>

export const backupSrsCardSchema = z.object({
  cardId: z.string().min(1).max(160),
  fsrsState: z
    .string()
    .min(1)
    .max(8000)
    .refine((raw) => {
      try {
        return PersistedCardSchema.safeParse(JSON.parse(raw)).success
      } catch {
        return false
      }
    }, 'fsrsState must be valid persisted FSRS card JSON'),
  due: z.string().min(1).max(40),
  stability: z.number(),
  difficulty: z.number(),
  reps: z.number().int().nonnegative(),
  lapses: z.number().int().nonnegative(),
  source: z.string().min(1).max(40),
})
export type BackupSrsCard = z.infer<typeof backupSrsCardSchema>

export const backupReviewLogSchema = z.object({
  id: z.string().min(1).max(160),
  cardId: z.string().min(1).max(160),
  ts: z.string().min(1).max(40),
  grade: z.number().int().min(0).max(4),
  durationMs: z.number().int().nonnegative(),
  mode: z.string().min(1).max(40),
  state: z.number().int().min(0).max(6),
  scheduledDays: z.number(),
  stability: z.number(),
  difficulty: z.number(),
})
export type BackupReviewLog = z.infer<typeof backupReviewLogSchema>

export const backupAttemptSchema = z.object({
  id: z.string().min(1).max(160),
  kind: z.enum(['practice', 'exam']),
  seed: z.string().min(1).max(120),
  count: z.number().int().nonnegative(),
  cutoff: z.number().int(),
  startedAt: z.string().min(1).max(40),
  finishedAt: z.string().max(40).nullable(),
  durationMs: z.number().int().nonnegative().nullable(),
  rawScore: z.number().nullable(),
  scaledScore: z.number().int().nullable(),
  passed: z.number().int().nullable(),
  breakdown: z
    .array(
      z.object({
        domainId: z.string().min(1).max(8),
        total: z.number().int().nonnegative(),
        correct: z.number().int().nonnegative(),
        accuracy: z.number(),
      }),
    )
    .nullable(),
})
export type BackupAttempt = z.infer<typeof backupAttemptSchema>

export const backupAttemptItemSchema = z.object({
  id: z.string().min(1).max(200),
  attemptId: z.string().min(1).max(160),
  itemIndex: z.number().int().nonnegative(),
  source: z.enum(['authored', 'generated']),
  questionId: z.string().min(1).max(200),
  type: QuestionTypeSchema,
  stem: z.string().max(4000),
  options: z
    .array(z.object({ id: OptionIdSchema, text: z.string().max(500) }))
    .min(2)
    .max(6),
  correct: z.array(OptionIdSchema).min(1),
  explanation: z.string().max(2000),
  difficulty: DifficultySchema,
  domainId: z.string().min(1).max(8),
  topicId: z.string().min(1).max(120),
  tags: z.array(z.string().min(1)).max(20),
  chosen: z.array(OptionIdSchema).nullable(),
  correctFlag: z.number().int().nullable(),
  timeMs: z.number().int().nonnegative().nullable(),
  flagged: z.number().int(),
})
export type BackupAttemptItem = z.infer<typeof backupAttemptItemSchema>

export const backupImportSchema = z.object({
  id: z.string().min(1).max(160),
  name: z.string().min(1).max(200),
  format: z.string().min(1).max(20),
  importedAt: z.string().min(1).max(40),
  itemCount: z.number().int().nonnegative(),
})
export type BackupImport = z.infer<typeof backupImportSchema>

export const backupSubnetSessionSchema = z.object({
  id: z.string().min(1).max(160),
  ts: z.string().min(1).max(40),
  type: z.string().min(1).max(40),
  difficulty: DifficultySchema,
  seed: z.string().min(1).max(120),
  score: z.number().int().min(0).max(1),
  durationMs: z.number().int().nonnegative(),
})
export type BackupSubnetSession = z.infer<typeof backupSubnetSessionSchema>

export const backupShowSessionSchema = z.object({
  id: z.string().min(1).max(160),
  ts: z.string().min(1).max(40),
  type: z.string().min(1).max(40),
  difficulty: DifficultySchema,
  seed: z.string().min(1).max(128),
  score: z.number().int().min(0).max(1),
  durationMs: z.number().int().nonnegative(),
})
export type BackupShowSession = z.infer<typeof backupShowSessionSchema>

export const backupLabSessionSchema = z.object({
  id: z.string().min(1).max(160),
  labId: z.string().min(1).max(120),
  status: z.enum(['in-progress', 'downloaded', 'deployed', 'solved', 'gave-up']),
  startedAt: z.string().min(1).max(40),
  updatedAt: z.string().min(1).max(40),
})
export type BackupLabSession = z.infer<typeof backupLabSessionSchema>

export const BACKUP_KIND = 'ccna-mentor-backup'
export const BACKUP_VERSION = 1
/** Keep the restore transactional: anything bigger is a malformed upload. */
export const BACKUP_MAX_ROWS = {
  cards: 20000,
  questions: 20000,
  reviewLog: 200000,
  attempts: 5000,
  subnetSessions: 200000,
  showSessions: 200000,
  labSessions: 5000,
} as const

export const backupSchema = z.object({
  kind: z.literal(BACKUP_KIND),
  version: z.literal(BACKUP_VERSION),
  exportedAt: z.string().min(1).max(40),
  contentHash: z.string().max(120).nullable(),
  settings: z.record(z.string(), z.unknown()),
  imports: z.array(backupImportSchema).max(2000),
  cards: z.array(backupUserCardSchema).max(BACKUP_MAX_ROWS.cards),
  questions: z.array(backupUserQuestionSchema).max(BACKUP_MAX_ROWS.questions),
  srsCards: z.array(backupSrsCardSchema).max(BACKUP_MAX_ROWS.cards),
  reviewLog: z.array(backupReviewLogSchema).max(BACKUP_MAX_ROWS.reviewLog),
  attempts: z.array(backupAttemptSchema).max(BACKUP_MAX_ROWS.attempts),
  attemptItems: z.array(backupAttemptItemSchema).max(BACKUP_MAX_ROWS.attempts * 200),
  subnetSessions: z
    .array(backupSubnetSessionSchema)
    .max(BACKUP_MAX_ROWS.subnetSessions)
    .default([]),
  showSessions: z
    .array(backupShowSessionSchema)
    .max(BACKUP_MAX_ROWS.showSessions)
    .default([]),
  labSessions: z
    .array(backupLabSessionSchema)
    .max(BACKUP_MAX_ROWS.labSessions)
    .default([]),
})
export type Backup = z.infer<typeof backupSchema>

export interface BackupCounts {
  readonly settings: number
  readonly imports: number
  readonly cards: number
  readonly questions: number
  readonly srsCards: number
  readonly reviewLog: number
  readonly attempts: number
  readonly attemptItems: number
  readonly subnetSessions?: number
  readonly showSessions?: number
  readonly labSessions?: number
}
