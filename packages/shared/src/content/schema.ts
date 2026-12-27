import { z } from 'zod'

export const DifficultySchema = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
  z.literal(5),
])

export type Difficulty = z.infer<typeof DifficultySchema>

export const QuestionTypeSchema = z.enum(['single', 'multi', 'ordered'])
export type QuestionType = z.infer<typeof QuestionTypeSchema>

export const OptionIdSchema = z
  .string()
  .regex(/^[a-z][0-9]?$/, 'option ids must look like "a" or "a1"')

export const QuestionOptionSchema = z.object({
  id: OptionIdSchema,
  text: z.string().min(1),
})
export type QuestionOption = z.infer<typeof QuestionOptionSchema>

export const DomainSchema = z.object({
  id: z.string().regex(/^[0-9]\.[0-9]$/, 'domain ids must look like "1.0"'),
  name: z.string().min(1),
  weight: z.number().int().positive().max(100),
  order: z.number().int().positive(),
  objectives: z.array(z.string().min(1)).min(1),
})
export type Domain = z.infer<typeof DomainSchema>

export const TopicSchema = z.object({
  id: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
  domainId: z.string().regex(/^[0-9]\.[0-9]$/),
  name: z.string().min(1),
  objectives: z.array(z.string().min(1)),
  note: z.string().min(1),
  generatorIds: z.array(z.string().min(1)),
})
export type Topic = z.infer<typeof TopicSchema>

export const QuestionSchema = z.object({
  id: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
  topicId: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
  type: QuestionTypeSchema,
  stem: z.string().min(1),
  options: z.array(QuestionOptionSchema).min(2).max(6),
  correct: z.array(OptionIdSchema).min(1),
  explanation: z.string().min(1),
  difficulty: DifficultySchema,
  tags: z.array(z.string().min(1)),
  source: z.literal('original'),
})
export type AuthoredQuestion = z.infer<typeof QuestionSchema>

export const CardSchema = z.object({
  id: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
  topicId: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
  front: z.string().min(1),
  back: z.string().min(1),
  hint: z.string().min(1).optional(),
  source: z.literal('original'),
})
export type AuthoredCard = z.infer<typeof CardSchema>

export const ContentBundleSchema = z.object({
  domains: z.array(DomainSchema),
  topics: z.array(TopicSchema),
  questions: z.array(QuestionSchema),
  cards: z.array(CardSchema),
})
export type ContentBundle = z.infer<typeof ContentBundleSchema>
