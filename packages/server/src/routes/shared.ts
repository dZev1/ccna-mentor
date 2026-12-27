import { ne } from 'drizzle-orm'
import { z } from 'zod'
import { cards, questions } from '../db/schema.ts'

export const USER_CARD_FILTER = ne(cards.source, 'original')
export const USER_QUESTION_FILTER = ne(questions.source, 'original')

export const nonNegativeMsSchema = z
  .number()
  .finite()
  .min(0)
  .max(Number.MAX_SAFE_INTEGER)
  .transform((value) => Math.round(value))

export const seedSchema = z.string().trim().min(1).max(120)

export interface SlugifyOptions {
  readonly maxLength?: number
  readonly fallback?: string
}

export function slugify(value: string, options: SlugifyOptions = {}): string {
  const maxLength = options.maxLength ?? 48
  const fallback = options.fallback ?? 'item'
  const cleaned = value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return cleaned.length > 0 ? cleaned.slice(0, maxLength) : fallback
}

export function formatZodIssues(
  error: { issues: { path: PropertyKey[]; message: string }[] },
  limit = 10,
): string[] {
  return error.issues.slice(0, limit).map((issue) => {
    const path = issue.path.join('.')
    return path.length > 0 ? `${path}: ${issue.message}` : issue.message
  })
}
