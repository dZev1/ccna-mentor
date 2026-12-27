import { Hono } from 'hono'
import {
  ShowGenerateRequestSchema,
  ShowScenarioTypeSchema,
  ShowValidateRequestSchema,
  generateShowExercise,
  validateShowAnswer,
  type ShowScenarioType,
  type ShowStats,
  type ShowTypeStats,
} from '@ccna/shared'
import type { Database_ } from '../db/client.ts'
import { showSessions } from '../db/schema.ts'
import { readJsonBody } from './body.ts'

function loadShowStats(db: Database_): ShowStats {
  const rows = db.select().from(showSessions).all()
  let totalAttempted = 0
  let totalCorrect = 0
  const byType: Partial<
    Record<ShowScenarioType, { attempted: number; correct: number }>
  > = {}

  for (const row of rows) {
    totalAttempted += 1
    const isCorrect = row.score === 1
    if (isCorrect) totalCorrect += 1

    const parsedType = ShowScenarioTypeSchema.safeParse(row.type)
    if (!parsedType.success) continue
    const scenarioType = parsedType.data
    const entry = byType[scenarioType] ?? { attempted: 0, correct: 0 }
    entry.attempted += 1
    if (isCorrect) entry.correct += 1
    byType[scenarioType] = entry
  }

  const normalizedByType: Partial<Record<ShowScenarioType, ShowTypeStats>> = byType

  return {
    totals: { attempted: totalAttempted, correct: totalCorrect },
    byType: normalizedByType,
  }
}

export function showRoutes(db: Database_) {
  const route = new Hono()

  route.post('/exercise', async (c) => {
    const body = await readJsonBody(c)
    const parsed = ShowGenerateRequestSchema.safeParse(body)
    if (!parsed.success) {
      const issue = parsed.error.issues[0]
      return c.json({ error: issue?.message ?? 'invalid show exercise request' }, 400)
    }

    const exercise = generateShowExercise(parsed.data)
    return c.json(exercise)
  })

  route.post('/validate', async (c) => {
    const body = await readJsonBody(c)
    const parsed = ShowValidateRequestSchema.safeParse(body)
    if (!parsed.success) {
      const issue = parsed.error.issues[0]
      return c.json({ error: issue?.message ?? 'invalid show validate request' }, 400)
    }

    const result = validateShowAnswer({
      type: parsed.data.type,
      difficulty: parsed.data.difficulty,
      seed: parsed.data.seed,
      chosen: parsed.data.chosen,
    })

    db.insert(showSessions)
      .values({
        id: `show-${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`,
        ts: new Date().toISOString(),
        type: result.resolvedType,
        difficulty: parsed.data.difficulty,
        seed: parsed.data.seed,
        score: result.correct ? 1 : 0,
        durationMs: Math.round(parsed.data.durationMs),
      })
      .run()

    return c.json(result)
  })

  route.get('/stats', (c) => c.json(loadShowStats(db)))

  return route
}
