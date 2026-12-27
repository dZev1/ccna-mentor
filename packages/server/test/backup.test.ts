import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { eq } from 'drizzle-orm'
import { openDatabase, type Database_ } from '../src/db/client.ts'
import { runMigrations } from '../src/db/migrate.ts'
import { ingestContent } from '../src/content/ingest.ts'
import {
  attemptItems,
  attempts,
  cards,
  labSessions,
  questions,
  reviewLog,
  showSessions,
  srsCards,
} from '../src/db/schema.ts'
import { createApp } from '../src/index.ts'
import { buildBackup } from '../src/routes/backup.ts'
import { createScheduler, persistableCard, type Backup } from '@ccna/shared'

let url: string
let db: Database_
let sqlite: ReturnType<typeof openDatabase>['sqlite']
let dataDir: string

beforeEach(() => {
  url = `file:${join(tmpdir(), `ccna-backup-test-${crypto.randomUUID()}.sqlite`)}`
  dataDir = mkdtempSync(join(tmpdir(), 'ccna-backup-data-'))
  process.env.CCNA_DATA_DIR = dataDir
  runMigrationsAt(url)
  const opened = openDatabase(url)
  db = opened.db
  sqlite = opened.sqlite
  ingestContent(db)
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
  delete process.env.CCNA_DATA_DIR
  sqlite.close()
  rmSync(url.replace(/^file:/, ''), { force: true })
  rmSync(`${url.replace(/^file:/, '')}-shm`, { force: true })
  rmSync(`${url.replace(/^file:/, '')}-wal`, { force: true })
  rmSync(dataDir, { recursive: true, force: true })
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
  return createApp(db, 'test.sqlite', '9.9.9')
}

function validFsrsState(): string {
  return persistableCard(
    createScheduler().emptyCard(new Date('2026-01-01T00:00:00.000Z')),
  )
}

/** Creates a full user state: an imported card, a custom card, a review and an exam. */
async function seedUserState(app: ReturnType<typeof createApp>): Promise<void> {
  const topicId = db.select().from(cards).all()[0]!.topicId

  await request(app, '/api/imports', 'POST', {
    name: 'mi deck',
    format: 'csv',
    targetTopicId: topicId,
    contentBase64: Buffer.from('front,back,hint\nImportada,Respuesta,Pista').toString(
      'base64',
    ),
  })

  const queue = await request(app, '/api/reviews/queue', 'POST', { limit: 1 })
  const body = (await queue.json()) as { queue: { cardId: string }[] }
  await request(app, `/api/reviews/${body.queue[0]!.cardId}/grade`, 'POST', { grade: 2 })

  const created = await request(app, '/api/attempts', 'POST', {
    kind: 'practice',
    count: 3,
  })
  const attemptBody = (await created.json()) as {
    id: string
    items: { index: number; question: { options: { id: string }[] } }[]
  }
  for (const item of attemptBody.items) {
    await request(app, `/api/attempts/${attemptBody.id}/answer`, 'POST', {
      index: item.index,
      chosen: [item.question.options[0]!.id],
      timeMs: 1200,
    })
  }
  await request(app, `/api/attempts/${attemptBody.id}/finish`, 'POST', {})

  await request(app, '/api/labs/d3-ospf-area-mismatch/sessions', 'POST', {})
}

describe('backup export', () => {
  it('exports user data only, never the shipped content', async () => {
    const app = setup()
    await request(app, '/api/settings', 'PUT', { plan: { examDate: '2026-03-01' } })
    await seedUserState(app)

    const response = await request(app, '/api/backup/export', 'POST')
    expect(response.status).toBe(200)
    const backup = (await response.json()) as Backup

    expect(backup.kind).toBe('ccna-mentor-backup')
    expect(backup.version).toBe(1)
    expect(backup.contentHash).toHaveLength(64)
    expect(backup.cards).toHaveLength(1)
    expect(backup.cards[0]!.source).toBe('imported')
    expect(backup.questions).toHaveLength(0)
    expect(backup.srsCards.length).toBeGreaterThan(0)
    expect(backup.reviewLog).toHaveLength(1)
    expect(backup.attempts).toHaveLength(1)
    expect(backup.attemptItems).toHaveLength(3)
    expect(backup.imports).toHaveLength(1)
    expect(backup.labSessions).toHaveLength(1)
    expect(backup.settings).toMatchObject({ exam_date: '2026-03-01' })
  })

  it('validates against the shared schema', async () => {
    const app = setup()
    await seedUserState(app)

    const backup = buildBackup(db)
    const { backupSchema } = await import('@ccna/shared')
    expect(backupSchema.safeParse(backup).success).toBe(true)
  })
})

describe('backup import', () => {
  it('round trips a full user state', async () => {
    const app = setup()
    await seedUserState(app)
    const backup = buildBackup(db)

    const wiped = await request(app, '/api/backup/import', 'POST', {
      backup: {
        ...backup,
        cards: [],
        questions: [],
        srsCards: [],
        reviewLog: [],
        attempts: [],
        attemptItems: [],
        imports: [],
        labSessions: [],
        settings: {},
      },
    })
    expect(wiped.status).toBe(200)
    expect(db.select().from(reviewLog).all()).toHaveLength(0)
    expect(db.select().from(attemptItems).all()).toHaveLength(0)
    expect(db.select().from(labSessions).all()).toHaveLength(0)
    expect(db.select().from(cards).where(eqSource('imported')).all()).toHaveLength(0)

    const restored = await request(app, '/api/backup/import', 'POST', { backup })
    expect(restored.status).toBe(200)
    const body = (await restored.json()) as {
      ok: boolean
      mode: string
      skipped: Record<string, number>
      contentHashMatches: boolean
    }
    expect(body.mode).toBe('replace')
    expect(body.contentHashMatches).toBe(true)
    expect(body.skipped).toEqual({
      cards: 0,
      questions: 0,
      srsCards: 0,
      reviewLog: 0,
      attemptItems: 0,
    })

    expect(db.select().from(reviewLog).all()).toHaveLength(1)
    expect(db.select().from(attempts).all()).toHaveLength(1)
    expect(db.select().from(attemptItems).all()).toHaveLength(3)
    expect(db.select().from(labSessions).all()).toHaveLength(1)
    expect(db.select().from(cards).where(eqSource('imported')).all()).toHaveLength(1)
    const srs = db.select().from(srsCards).all()
    expect(srs.length).toBe(backup.srsCards.length)
    expect(srs.some((row) => row.cardId === backup.reviewLog[0]!.cardId)).toBe(true)
  })

  it('drops rows that point at content this build does not have', async () => {
    const app = setup()
    await seedUserState(app)
    const backup = buildBackup(db)

    const polluted: Backup = {
      ...backup,
      cards: [
        ...backup.cards,
        {
          id: 'ghost-card',
          topicId: 'd9-topic-que-no-existe',
          front: 'Fantasma',
          back: 'Fantasma',
          hint: null,
          source: 'custom',
        },
      ],
      srsCards: [
        ...backup.srsCards,
        {
          cardId: 'ghost-card',
          fsrsState: validFsrsState(),
          due: '2026-01-01T00:00:00.000Z',
          stability: 1,
          difficulty: 5,
          reps: 0,
          lapses: 0,
          source: 'fsrs-6',
        },
      ],
      reviewLog: [
        ...backup.reviewLog,
        {
          id: 'ghost-log',
          cardId: 'ghost-card',
          ts: '2026-01-01T00:00:00.000Z',
          grade: 2,
          durationMs: 10,
          mode: 'review',
          state: 2,
          scheduledDays: 1,
          stability: 1,
          difficulty: 5,
        },
      ],
      attemptItems: [
        ...backup.attemptItems,
        { ...backup.attemptItems[0]!, id: 'ghost-item', attemptId: 'no-existe' },
      ],
    }

    const response = await request(app, '/api/backup/import', 'POST', {
      backup: polluted,
    })
    expect(response.status).toBe(200)
    const body = (await response.json()) as { skipped: Record<string, number> }
    expect(body.skipped.cards).toBe(1)
    expect(body.skipped.srsCards).toBe(1)
    expect(body.skipped.reviewLog).toBe(1)
    expect(body.skipped.attemptItems).toBe(1)
    expect(db.select().from(cards).where(eqSource('custom')).all()).toHaveLength(0)
    expect(db.select().from(reviewLog).all()).toHaveLength(1)
  })

  it('drops progress of a user card missing from the backup in replace mode', async () => {
    const app = setup()
    await seedUserState(app)
    const backup = buildBackup(db)
    const importedCardId = backup.cards[0]!.id

    // The card is gone from the backup but still in the database, so `replace`
    // deletes it: its FSRS state has to be dropped instead of violating the FK.
    const response = await request(app, '/api/backup/import', 'POST', {
      backup: {
        ...backup,
        cards: [],
        srsCards: [
          {
            cardId: importedCardId,
            fsrsState: validFsrsState(),
            due: '2026-01-01T00:00:00.000Z',
            stability: 1,
            difficulty: 5,
            reps: 0,
            lapses: 0,
            source: 'fsrs-6',
          },
        ],
        reviewLog: [
          {
            id: 'orphan-log',
            cardId: importedCardId,
            ts: '2026-01-01T00:00:00.000Z',
            grade: 2,
            durationMs: 10,
            mode: 'review',
            state: 2,
            scheduledDays: 1,
            stability: 1,
            difficulty: 5,
          },
        ],
      },
    })

    expect(response.status).toBe(200)
    const body = (await response.json()) as { skipped: Record<string, number> }
    expect(body.skipped.srsCards).toBe(1)
    expect(body.skipped.reviewLog).toBe(1)
    expect(
      db
        .select()
        .from(cards)
        .all()
        .some((row) => row.id === importedCardId),
    ).toBe(false)
    expect(
      db
        .select()
        .from(srsCards)
        .all()
        .some((row) => row.cardId === importedCardId),
    ).toBe(false)
    expect(db.select().from(reviewLog).all()).toHaveLength(0)
  })

  it('keeps existing rows in merge mode', async () => {
    const app = setup()
    await seedUserState(app)
    const backup = buildBackup(db)
    const topicId = db.select().from(cards).all()[0]!.topicId

    db.insert(cards)
      .values({
        id: 'otra-importacion',
        topicId,
        front: 'Otra',
        back: 'Otra',
        hint: null,
        source: 'imported',
      })
      .run()

    const response = await request(app, '/api/backup/import', 'POST', {
      backup,
      mode: 'merge',
    })
    expect(response.status).toBe(200)
    expect(db.select().from(cards).where(eqSource('imported')).all()).toHaveLength(2)
    expect(db.select().from(reviewLog).all()).toHaveLength(1)
  })

  it('rejects a malformed backup with the failing fields', async () => {
    const app = setup()
    const response = await request(app, '/api/backup/import', 'POST', {
      backup: { kind: 'ccna-mentor-backup', version: 99 },
    })
    expect(response.status).toBe(400)
    const body = (await response.json()) as { error: string; issues: string[] }
    expect(body.error).toBe('invalid backup file')
    expect(body.issues.length).toBeGreaterThan(0)
  })

  it('rejects a backup that is not an object', async () => {
    const app = setup()
    const response = await request(app, '/api/backup/import', 'POST', { backup: 'nope' })
    expect(response.status).toBe(400)
  })

  it('rejects corrupt fsrsState JSON like "{}" with 400', async () => {
    const app = setup()
    await seedUserState(app)
    const backup = buildBackup(db)

    const response = await request(app, '/api/backup/import', 'POST', {
      backup: {
        ...backup,
        srsCards: [
          {
            ...backup.srsCards[0]!,
            fsrsState: '{}',
          },
        ],
      },
    })
    expect(response.status).toBe(400)
  })

  it('rejects an unrecognized restore mode instead of defaulting to replace', async () => {
    const app = setup()
    await seedUserState(app)
    const backup = buildBackup(db)

    const badMode = await request(app, '/api/backup/import', 'POST', {
      mode: 'merg',
      backup: { ...backup, reviewLog: [], attempts: [], attemptItems: [] },
    })
    expect(badMode.status).toBe(400)

    const nullMode = await request(app, '/api/backup/import', 'POST', {
      mode: null,
      backup,
    })
    expect(nullMode.status).toBe(400)

    // Existing rows must remain untouched.
    expect(db.select().from(reviewLog).all()).toHaveLength(1)
    expect(db.select().from(attempts).all()).toHaveLength(1)
  })

  it('does not overwrite shipped original cards or questions on restore', async () => {
    const app = setup()
    const backup = buildBackup(db)
    const originalCard = db
      .select()
      .from(cards)
      .where(eq(cards.source, 'original'))
      .all()[0]!
    const originalQuestion = db
      .select()
      .from(questions)
      .where(eq(questions.source, 'original'))
      .all()[0]!

    const response = await request(app, '/api/backup/import', 'POST', {
      mode: 'replace',
      backup: {
        ...backup,
        cards: [
          {
            id: originalCard.id,
            topicId: originalCard.topicId,
            front: 'HIJACKED FRONT',
            back: 'HIJACKED BACK',
            hint: null,
            source: 'custom',
          },
        ],
        questions: [
          {
            id: originalQuestion.id,
            topicId: originalQuestion.topicId,
            type: originalQuestion.type,
            stem: 'HIJACKED STEM',
            options: originalQuestion.options,
            correct: originalQuestion.correct,
            explanation: originalQuestion.explanation,
            difficulty: 1,
            tags: [],
            source: 'custom',
          },
        ],
      },
    })

    expect(response.status).toBe(200)
    const body = (await response.json()) as {
      skipped: { cards: number; questions: number }
    }
    expect(body.skipped.cards).toBe(1)
    expect(body.skipped.questions).toBe(1)

    const cardAfter = db.select().from(cards).where(eq(cards.id, originalCard.id)).get()!
    expect(cardAfter.source).toBe('original')
    expect(cardAfter.front).toBe(originalCard.front)

    const questionAfter = db
      .select()
      .from(questions)
      .where(eq(questions.id, originalQuestion.id))
      .get()!
    expect(questionAfter.source).toBe('original')
    expect(questionAfter.stem).toBe(originalQuestion.stem)
  })

  it('exports, wipes in replace mode, restores, and merges showSessions', async () => {
    const app = setup()
    const showRes = await request(app, '/api/show/validate', 'POST', {
      type: 'ip-route',
      difficulty: 2,
      seed: 'backup-show-seed',
      chosen: 'a',
      durationMs: 1234.6,
    })
    expect(showRes.status).toBe(200)

    const exportRes = await request(app, '/api/backup/export', 'POST')
    expect(exportRes.status).toBe(200)
    const exported = (await exportRes.json()) as Backup
    expect(exported.showSessions).toHaveLength(1)
    expect(exported.showSessions[0]!.durationMs).toBe(1235)

    // Replace mode with empty showSessions wipes existing rows.
    const wipeRes = await request(app, '/api/backup/import', 'POST', {
      mode: 'replace',
      backup: { ...exported, showSessions: [] },
    })
    expect(wipeRes.status).toBe(200)
    expect(db.select().from(showSessions).all()).toHaveLength(0)

    // Restore brings showSessions back and reports count.
    const restoreRes = await request(app, '/api/backup/import', 'POST', {
      mode: 'replace',
      backup: exported,
    })
    expect(restoreRes.status).toBe(200)
    const restoreBody = (await restoreRes.json()) as {
      counts: { showSessions?: number }
    }
    expect(restoreBody.counts.showSessions).toBe(1)
    expect(db.select().from(showSessions).all()).toHaveLength(1)

    // Merge mode preserves existing showSessions alongside restored ones.
    await request(app, '/api/show/validate', 'POST', {
      type: 'access-lists',
      difficulty: 1,
      seed: 'backup-show-seed-2',
      chosen: 'b',
      durationMs: 900,
    })
    const mergeRes = await request(app, '/api/backup/import', 'POST', {
      mode: 'merge',
      backup: exported,
    })
    expect(mergeRes.status).toBe(200)
    expect(db.select().from(showSessions).all()).toHaveLength(2)
  })

  it('round-trips normalized write-endpoint payloads through export and import', async () => {
    const app = setup()
    const topicId = db.select().from(cards).all()[0]!.topicId

    await request(app, '/api/imports', 'POST', {
      name: 'Roundtrip Deck',
      format: 'csv',
      targetTopicId: topicId,
      contentBase64: Buffer.from('front,back\nF1,B1').toString('base64'),
    })
    const queue = await request(app, '/api/reviews/queue', 'POST', { limit: 1 })
    const cardId = ((await queue.json()) as { queue: { cardId: string }[] }).queue[0]!
      .cardId
    await request(app, `/api/reviews/${cardId}/grade`, 'POST', {
      grade: 2,
      durationMs: 425.7,
    })
    const createdAttempt = await request(app, '/api/attempts', 'POST', {
      kind: 'practice',
      count: 2,
      cutoff: 750,
      seed: 'roundtrip-seed',
    })
    const attemptBody = (await createdAttempt.json()) as {
      id: string
      items: { index: number; question: { options: { id: string }[] } }[]
    }
    await request(app, `/api/attempts/${attemptBody.id}/answer`, 'POST', {
      index: 0,
      chosen: [attemptBody.items[0]!.question.options[0]!.id],
      timeMs: 999.4,
    })
    await request(app, `/api/attempts/${attemptBody.id}/finish`, 'POST', {})
    await request(app, '/api/subnet/validate', 'POST', {
      type: 'host-count',
      difficulty: 2,
      seed: 'roundtrip-subnet',
      input: { kind: 'cidr', cidr: '192.0.2.0/24' },
      given: '254',
      durationMs: 312.8,
    })
    await request(app, '/api/show/validate', 'POST', {
      type: 'ip-route',
      difficulty: 2,
      seed: 'roundtrip-show',
      chosen: 'a',
      durationMs: 210.2,
    })

    const exported = (await (
      await request(app, '/api/backup/export', 'POST')
    ).json()) as Backup
    const reimported = await request(app, '/api/backup/import', 'POST', {
      mode: 'replace',
      backup: exported,
    })
    expect(reimported.status).toBe(200)
  })
})

function eqSource(source: 'imported' | 'custom') {
  return eq(cards.source, source)
}
