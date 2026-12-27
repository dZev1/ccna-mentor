import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openDatabase, type Database_ } from '../src/db/client.ts'
import { runMigrations } from '../src/db/migrate.ts'
import { ingestContent } from '../src/content/ingest.ts'
import { cards, reviewLog, settings, showSessions } from '../src/db/schema.ts'
import { createApp } from '../src/index.ts'
import { buildStudySnapshot } from '../src/plan/state.ts'
import { readPlanSettings } from '../src/routes/settings.ts'
import { eq } from 'drizzle-orm'
import {
  buildLegacyApkg,
  buildModernApkg,
  buildPlaceholderOnlyApkg,
} from './helpers/anki.ts'

let url: string
let db: Database_
let sqlite: ReturnType<typeof openDatabase>['sqlite']
let dataDir: string

beforeEach(() => {
  url = `file:${join(tmpdir(), `ccna-plan-test-${crypto.randomUUID()}.sqlite`)}`
  dataDir = mkdtempSync(join(tmpdir(), 'ccna-data-'))
  process.env.CCNA_DATA_DIR = dataDir
  runMigrationsAt(url)
  const opened = openDatabase(url)
  db = opened.db
  sqlite = opened.sqlite
})

afterEach(() => {
  delete process.env.CCNA_DATA_DIR
  sqlite.close()
  rmSync(url.replace(/^file:/, ''), { force: true })
  rmSync(`${url.replace(/^file:/, '')}-shm`, { force: true })
  rmSync(`${url.replace(/^file:/, '')}-wal`, { force: true })
  rmSync(dataDir, { recursive: true, force: true })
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

function inDays(days: number): string {
  return new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10)
}

describe('http api / settings + / plan', () => {
  it('stores plan settings and returns them', async () => {
    const app = setup()
    const put = await request(app, '/api/settings', 'PUT', {
      plan: {
        examDate: inDays(30),
        minutesPerDay: 90,
        targetRetention: 0.92,
        passThreshold: 850,
      },
    })
    expect(put.status).toBe(200)
    const get = await request(app, '/api/settings')
    const body = (await get.json()) as {
      plan: {
        examDate: string
        minutesPerDay: number
        targetRetention: number
        passThreshold: number
      }
    }
    expect(body.plan.examDate).toBe(inDays(30))
    expect(body.plan.minutesPerDay).toBe(90)
    expect(body.plan.targetRetention).toBe(0.92)
    expect(body.plan.passThreshold).toBe(850)
  })

  it('rejects an invalid exam date', async () => {
    const app = setup()
    const put = await request(app, '/api/settings', 'PUT', {
      plan: { examDate: 'not-a-date' },
    })
    expect(put.status).toBe(400)

    const overflow = await request(app, '/api/settings', 'PUT', {
      plan: { examDate: '2026-02-31' },
    })
    expect(overflow.status).toBe(400)

    const nonLeap = await request(app, '/api/settings', 'PUT', {
      plan: { examDate: '2026-02-29' },
    })
    expect(nonLeap.status).toBe(400)
  })

  it('rejects non-object plan, out-of-bounds values, and performs atomic updates', async () => {
    const app = setup()

    const baseline = await request(app, '/api/settings', 'PUT', {
      plan: { examDate: '2026-05-01', minutesPerDay: 60 },
    })
    expect(baseline.status).toBe(200)

    const nonObjectPlan = await request(app, '/api/settings', 'PUT', {
      plan: 'not-an-object',
    })
    expect(nonObjectPlan.status).toBe(400)

    // First field is valid, second field is invalid: nothing may be persisted.
    const partialAttempt = await request(app, '/api/settings', 'PUT', {
      plan: { examDate: '2026-06-15', minutesPerDay: 5 },
    })
    expect(partialAttempt.status).toBe(400)

    const current = (await (await request(app, '/api/settings')).json()) as {
      plan: { examDate: string; minutesPerDay: number }
    }
    expect(current.plan.examDate).toBe('2026-05-01')
    expect(current.plan.minutesPerDay).toBe(60)

    for (const invalidPlan of [
      { minutesPerDay: 1441 },
      { minutesPerDay: 45.5 },
      { targetRetention: 0.69 },
      { targetRetention: 0.98 },
      { passThreshold: 299 },
      { passThreshold: 1001 },
    ]) {
      const res = await request(app, '/api/settings', 'PUT', { plan: invalidPlan })
      expect(res.status).toBe(400)
    }
  })

  it('enforces minutesPerDay bounds when reading stored settings', () => {
    setup()
    db.insert(settings)
      .values({ key: 'minutes_per_day', value: 2 })
      .onConflictDoUpdate({ target: settings.key, set: { value: 2 } })
      .run()
    expect(readPlanSettings(db).minutesPerDay).toBe(60)

    db.insert(settings)
      .values({ key: 'minutes_per_day', value: 9999 })
      .onConflictDoUpdate({ target: settings.key, set: { value: 9999 } })
      .run()
    expect(readPlanSettings(db).minutesPerDay).toBe(60)
  })

  it('returns a full plan that spans until the exam with exact daily minutes', async () => {
    const app = setup()
    await request(app, '/api/settings', 'PUT', {
      plan: { examDate: inDays(21), minutesPerDay: 60 },
    })
    const response = await request(app, '/api/plan/full')
    const body = (await response.json()) as {
      examDate: string
      days: { date: string; minutes: number; blocks: { minutes: number }[] }[]
    }
    expect(body.examDate).toBe(inDays(21))
    expect(body.days).toHaveLength(22)
    for (const day of body.days) {
      const sum = day.blocks.reduce((acc, b) => acc + b.minutes, 0)
      expect(sum).toBe(day.minutes)
    }
  })

  it('answers /plan/today with a concrete day or null after the exam', async () => {
    const app = setup()
    await request(app, '/api/settings', 'PUT', {
      plan: { examDate: inDays(3), minutesPerDay: 60 },
    })
    const todayResponse = await request(app, '/api/plan/today')
    const todayBody = (await todayResponse.json()) as { day: unknown }
    expect(todayBody.day).not.toBeNull()

    await request(app, '/api/settings', 'PUT', { plan: { examDate: inDays(-2) } })
    const past = await request(app, '/api/plan/today')
    const pastBody = (await past.json()) as { day: null }
    expect(pastBody.day).toBeNull()
  })
})

describe('http api / stats', () => {
  it('reports readiness and domain stats even with no activity', async () => {
    const app = setup()
    const overview = await request(app, '/api/stats/overview')
    const body = (await overview.json()) as {
      readiness: number
      coverage: number
      retention: number
      dueCards: number
      recentMockScores: number[]
    }
    expect(body.readiness).toBeGreaterThanOrEqual(0)
    expect(body.readiness).toBeLessThanOrEqual(1)
    expect(body.coverage).toBe(0)
    expect(body.retention).toBe(0)
    expect(body.dueCards).toBe(0)
    expect(body.recentMockScores).toEqual([])

    const domains = await request(app, '/api/stats/domains')
    const domainsBody = (await domains.json()) as { domains: { domainId: string }[] }
    expect(domainsBody.domains).toHaveLength(6)
  })

  it('counts show_sessions.ts in daysSinceStudy', () => {
    setup()
    const cardId = db.select().from(cards).all()[0]!.id
    const tenDaysAgo = new Date(Date.now() - 10 * 86_400_000).toISOString()

    db.insert(reviewLog)
      .values({
        id: 'old-review-1',
        cardId,
        ts: tenDaysAgo,
        grade: 2,
        durationMs: 1000,
        mode: 'review',
        state: 0,
        scheduledDays: 0,
        stability: 1,
        difficulty: 5,
      })
      .run()

    expect(buildStudySnapshot(db).daysSinceStudy).toBe(10)

    db.insert(showSessions)
      .values({
        id: 'recent-show-1',
        ts: new Date().toISOString(),
        type: 'ip-route',
        difficulty: 2,
        seed: 'recency-seed',
        score: 1,
        durationMs: 1200,
      })
      .run()

    expect(buildStudySnapshot(db).daysSinceStudy).toBe(0)
  })
})

describe('http api / imports', () => {
  it('imports a csv into cards with source=imported', async () => {
    const app = setup()
    const csv =
      'front,back,hint\n¿Qué es?,Respuesta A,pista\nSegunda,Pregunta 2,Respuesta 2'
    const response = await request(app, '/api/imports', 'POST', {
      name: 'mi-deck',
      format: 'csv',
      targetTopicId: 'd1-osi-tcpip',
      contentBase64: Buffer.from(csv).toString('base64'),
    })
    expect(response.status).toBe(200)
    const body = (await response.json()) as { id: string; itemCount: number }
    expect(body.itemCount).toBe(2)

    const imported = db.select().from(cards).where(eq(cards.source, 'imported')).all()
    expect(imported).toHaveLength(2)
    expect(imported.every((card) => card.source === 'imported')).toBe(true)

    const list = await request(app, '/api/imports')
    const listBody = (await list.json()) as { imports: { id: string }[] }
    expect(listBody.imports).toHaveLength(1)

    const del = await request(app, `/api/imports/${body.id}`, 'DELETE')
    expect(del.status).toBe(200)
    expect(
      db.select().from(cards).where(eq(cards.source, 'imported')).all(),
    ).toHaveLength(0)
  })

  it('imports a modern apkg package (collection.anki21b) and reports its layout', async () => {
    const app = setup()

    const response = await request(app, '/api/imports', 'POST', {
      name: 'modern-deck',
      format: 'apkg',
      targetTopicId: 'd1-ipv4-addressing',
      contentBase64: buildModernApkg().toString('base64'),
    })
    expect(response.status).toBe(200)
    const body = (await response.json()) as {
      itemCount: number
      layout: string
      noteCount: number
      notetypes: string[]
    }
    expect(body.layout).toBe('modern')
    expect(body.itemCount).toBe(3)
    expect(body.noteCount).toBe(3)
    expect(body.notetypes).toEqual(['Redesigned Basic'])

    const imported = db.select().from(cards).where(eq(cards.source, 'imported')).all()
    expect(imported).toHaveLength(3)
    expect(imported[0]!.hint).toBe('Pista')
  })

  it('imports a legacy apkg fixture and maps note fields', async () => {
    const app = setup()
    const apkg = buildLegacyApkg()

    const response = await request(app, '/api/imports', 'POST', {
      name: 'apkg-deck',
      format: 'apkg',
      targetTopicId: 'd1-ipv4-addressing',
      contentBase64: apkg.toString('base64'),
    })
    expect(response.status).toBe(200)
    const imported = db.select().from(cards).where(eq(cards.source, 'imported')).all()
    expect(imported).toHaveLength(3)
    expect(imported[0]!.front).toContain('máscara')
  })

  it('rejects a placeholder-only apkg package', async () => {
    const app = setup()
    const response = await request(app, '/api/imports', 'POST', {
      name: 'placeholder',
      format: 'apkg',
      targetTopicId: 'd1-ipv4-addressing',
      contentBase64: buildPlaceholderOnlyApkg().toString('base64'),
    })
    expect(response.status).toBe(400)
    const body = (await response.json()) as { error: string }
    expect(body.error).toMatch(/placeholder/)
  })

  it('does not delete cards from another deck sharing a slug prefix', async () => {
    const app = setup()
    const csv = 'front,back\nPregunta A,Respuesta A'
    const first = await request(app, '/api/imports', 'POST', {
      name: 'ospf',
      format: 'csv',
      targetTopicId: 'd3-ospf',
      contentBase64: Buffer.from(csv).toString('base64'),
    })
    const second = await request(app, '/api/imports', 'POST', {
      name: 'ospf-lab',
      format: 'csv',
      targetTopicId: 'd3-ospf',
      contentBase64: Buffer.from('front,back\nPregunta B,Respuesta B').toString('base64'),
    })
    const firstBody = (await first.json()) as { id: string }
    const secondBody = (await second.json()) as { id: string }
    expect(second.status).toBe(200)

    const del = await request(app, `/api/imports/${firstBody.id}`, 'DELETE')
    expect(del.status).toBe(200)

    const remaining = db.select().from(cards).where(eq(cards.source, 'imported')).all()
    expect(remaining).toHaveLength(1)
    expect(remaining[0]!.id).toBe(`imp-${secondBody.id}-1`)
    expect(remaining[0]!.front).toBe('Pregunta B')
  })

  it('rejects an import with an unknown target topic', async () => {
    const app = setup()
    const response = await request(app, '/api/imports', 'POST', {
      name: 'bad',
      format: 'csv',
      targetTopicId: 'nope',
      contentBase64: Buffer.from('front,back\nx,y').toString('base64'),
    })
    expect(response.status).toBe(400)
  })
})
