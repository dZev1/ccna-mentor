import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openDatabase, type Database_ } from '../src/db/client.ts'
import { runMigrations } from '../src/db/migrate.ts'
import { ingestContent } from '../src/content/ingest.ts'
import { reviewLog, srsCards } from '../src/db/schema.ts'
import { createApp } from '../src/index.ts'
import { desc, eq } from 'drizzle-orm'

let url: string
let db: Database_
let sqlite: ReturnType<typeof openDatabase>['sqlite']

beforeEach(() => {
  url = `file:${join(tmpdir(), `ccna-reviews-test-${crypto.randomUUID()}.sqlite`)}`
  runMigrationsAt(url)
  const opened = openDatabase(url)
  db = opened.db
  sqlite = opened.sqlite
})

function runMigrationsAt(target: string): void {
  const previous = process.env.CCNA_DB_URL
  process.env.CCNA_DB_URL = target
  try {
    runMigrations()
  } finally {
    if (previous === undefined) delete process.env.CCNA_DB_URL
    else process.env.CCNA_DB_URL = previous
  }
}

afterEach(() => {
  sqlite.close()
  rmSync(url.replace(/^file:/, ''), { force: true })
  rmSync(`${url.replace(/^file:/, '')}-shm`, { force: true })
  rmSync(`${url.replace(/^file:/, '')}-wal`, { force: true })
})

function request(
  app: ReturnType<typeof createApp>,
  path: string,
  method = 'GET',
  body?: unknown,
) {
  return app.request(path, {
    method,
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}

function setup(): ReturnType<typeof createApp> {
  ingestContent(db)
  return createApp(db, 'test.sqlite', '9.9.9')
}

describe('http api / reviews', () => {
  it('serves a queue of new cards and respects the limit', async () => {
    const app = setup()

    const response = await request(app, '/api/reviews/queue', 'POST', { limit: 10 })
    expect(response.status).toBe(200)
    const body = (await response.json()) as {
      queue: { cardId: string; isNew: boolean; due: string }[]
      dueCount: number
    }
    expect(body.dueCount).toBe(17)
    expect(body.queue).toHaveLength(10)
    expect(body.queue.every((card) => card.isNew)).toBe(true)
    expect(body.queue.every((card) => new Date(card.due).getTime() <= Date.now())).toBe(
      true,
    )
  })

  it('rejects an invalid queue limit', async () => {
    const app = setup()
    const response = await request(app, '/api/reviews/queue', 'POST', { limit: 0 })
    expect(response.status).toBe(400)
  })

  it('grades a new card, persists state and progresses it to review', async () => {
    const app = setup()
    const queue = await request(app, '/api/reviews/queue', 'POST', { limit: 1 })
    const cardId = ((await queue.json()) as { queue: { cardId: string }[] }).queue[0]!
      .cardId

    const first = await request(app, `/api/reviews/${cardId}/grade`, 'POST', {
      grade: 2,
      durationMs: 500,
    })
    expect(first.status).toBe(200)
    const second = await request(app, `/api/reviews/${cardId}/grade`, 'POST', {
      grade: 2,
    })
    const body = (await second.json()) as {
      reps: number
      state: number
      due: string
      scheduledDays: number
    }
    expect(body.reps).toBe(2)
    expect(body.scheduledDays).toBeGreaterThan(0)
    expect(new Date(body.due).getTime()).toBeGreaterThan(Date.now())

    const srsRow = db.select().from(srsCards).where(eq(srsCards.cardId, cardId)).get()
    expect(srsRow).toBeDefined()
    expect(srsRow!.reps).toBe(2)
    expect(db.select().from(reviewLog).all()).toHaveLength(2)
  })

  it('treats a forgotten card as relearning and logs the lapse', async () => {
    const app = setup()
    const queue = await request(app, '/api/reviews/queue', 'POST', { limit: 1 })
    const cardId = ((await queue.json()) as { queue: { cardId: string }[] }).queue[0]!
      .cardId

    await request(app, `/api/reviews/${cardId}/grade`, 'POST', { grade: 2 })
    await request(app, `/api/reviews/${cardId}/grade`, 'POST', { grade: 2 })
    const failed = await request(app, `/api/reviews/${cardId}/grade`, 'POST', {
      grade: 0,
    })
    expect(failed.status).toBe(200)
    const body = (await failed.json()) as { state: number; scheduledDays: number }
    expect(body.state).toBe(3)

    const logRow = db
      .select()
      .from(reviewLog)
      .where(eq(reviewLog.cardId, cardId))
      .orderBy(desc(reviewLog.ts))
      .get()
    expect(logRow!.grade).toBe(0)
  })

  it('rejects an invalid grade and an unknown card', async () => {
    const app = setup()
    const badGrade = await request(app, '/api/reviews/x/grade', 'POST', { grade: 7 })
    expect(badGrade.status).toBe(400)

    const missing = await request(app, '/api/reviews/does-not-exist/grade', 'POST', {
      grade: 2,
    })
    expect(missing.status).toBe(404)
  })

  it('reports retention, streak and card counts from the log', async () => {
    const app = setup()
    const queue = await request(app, '/api/reviews/queue', 'POST', { limit: 2 })
    const ids = ((await queue.json()) as { queue: { cardId: string }[] }).queue.map(
      (c) => c.cardId,
    )

    await request(app, `/api/reviews/${ids[0]}/grade`, 'POST', { grade: 2 })
    await request(app, `/api/reviews/${ids[0]}/grade`, 'POST', { grade: 2 })
    await request(app, `/api/reviews/${ids[0]}/grade`, 'POST', { grade: 2 })
    await request(app, `/api/reviews/${ids[1]}/grade`, 'POST', { grade: 2 })
    await request(app, `/api/reviews/${ids[1]}/grade`, 'POST', { grade: 2 })
    await request(app, `/api/reviews/${ids[1]}/grade`, 'POST', { grade: 0 })

    const response = await request(app, '/api/reviews/stats')
    const body = (await response.json()) as {
      cards: { total: number; due: number; learned: number }
      retention: number
      totalReviews: number
      dueReviews: number
      streakDays: number
    }
    expect(body.cards.learned).toBe(2)
    expect(body.totalReviews).toBe(6)
    expect(body.dueReviews).toBe(2)
    expect(body.retention).toBe(0.5)
    expect(body.streakDays).toBeGreaterThanOrEqual(1)
  })
})
