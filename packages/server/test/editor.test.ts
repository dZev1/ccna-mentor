import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openDatabase, type Database_ } from '../src/db/client.ts'
import { runMigrations } from '../src/db/migrate.ts'
import { ingestContent } from '../src/content/ingest.ts'
import { eq } from 'drizzle-orm'
import { cards, questions, srsCards } from '../src/db/schema.ts'
import { buildPool } from '../src/routes/attempts.ts'
import { createApp } from '../src/index.ts'

let url: string
let db: Database_
let sqlite: ReturnType<typeof openDatabase>['sqlite']

beforeEach(() => {
  url = `file:${join(tmpdir(), `ccna-editor-test-${crypto.randomUUID()}.sqlite`)}`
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
  return createApp(db, 'test.sqlite', '9.9.9')
}

const topicId = 'd1-osi-tcpip'

describe('editor / cards', () => {
  it('lists only user cards and counts the shipped ones', async () => {
    const app = setup()
    await request(app, '/api/editor/cards', 'POST', {
      topicId,
      front: '¿Qué es una ACL?',
      back: 'Una lista de control de acceso',
      hint: 'permisos',
    })

    const response = await request(app, '/api/editor/content')
    const body = (await response.json()) as {
      cards: { id: string; source: string; hint: string | null }[]
      counts: Record<string, number>
    }
    expect(body.cards).toHaveLength(1)
    expect(body.cards[0]!.id).toBe('edit-que-es-una-acl')
    expect(body.cards[0]!.source).toBe('custom')
    expect(body.counts.customCards).toBe(1)
    expect(body.counts.shippedCards).toBeGreaterThan(0)
  })

  it('creates, updates and deletes a card', async () => {
    const app = setup()
    const created = await request(app, '/api/editor/cards', 'POST', {
      topicId,
      front: '¿Qué es OSPF?',
      back: 'Un IGP de link state',
    })
    expect(created.status).toBe(201)
    const { card } = (await created.json()) as {
      card: { id: string; hint: string | null }
    }
    expect(card.hint).toBeNull()

    const updated = await request(app, `/api/editor/cards/${card.id}`, 'PUT', {
      topicId,
      front: '¿Qué es OSPF?',
      back: 'Un IGP de link state con áreas',
      hint: 'areas',
    })
    expect(updated.status).toBe(200)
    const body = (await updated.json()) as { card: { back: string; hint: string } }
    expect(body.card.back).toContain('áreas')
    expect(body.card.hint).toBe('areas')

    const deleted = await request(app, `/api/editor/cards/${card.id}`, 'DELETE')
    expect(deleted.status).toBe(200)
    expect(db.select().from(cards).where(eqId(card.id)).all()).toHaveLength(0)
  })

  it('gives a unique id to a repeated front', async () => {
    const app = setup()
    const first = await request(app, '/api/editor/cards', 'POST', {
      topicId,
      front: 'Repetida',
      back: 'A',
    })
    const second = await request(app, '/api/editor/cards', 'POST', {
      topicId,
      front: 'Repetida',
      back: 'B',
    })
    const a = (await first.json()) as { card: { id: string } }
    const b = (await second.json()) as { card: { id: string } }
    expect(a.card.id).toBe('edit-repetida')
    expect(b.card.id).toBe('edit-repetida-2')
  })

  it('rejects an invalid card and an unknown topic', async () => {
    const app = setup()
    const empty = await request(app, '/api/editor/cards', 'POST', {
      topicId,
      front: '   ',
      back: 'B',
    })
    expect(empty.status).toBe(400)
    const unknown = await request(app, '/api/editor/cards', 'POST', {
      topicId: 'd9-nope',
      front: 'F',
      back: 'B',
    })
    expect(unknown.status).toBe(400)
    const body = (await unknown.json()) as { error: string }
    expect(body.error).toMatch(/unknown topic/)
  })

  it('refuses to touch shipped cards', async () => {
    const app = setup()
    const shipped = db
      .select()
      .from(cards)
      .all()
      .find((row) => row.source === 'original')!

    const update = await request(app, `/api/editor/cards/${shipped.id}`, 'PUT', {
      topicId,
      front: 'Otra cosa',
      back: 'Otra',
    })
    expect(update.status).toBe(409)
    const remove = await request(app, `/api/editor/cards/${shipped.id}`, 'DELETE')
    expect(remove.status).toBe(409)
    expect(db.select().from(cards).where(eqId(shipped.id)).all()).toHaveLength(1)
  })

  it('drops the srs state when a card is deleted', async () => {
    const app = setup()
    const created = await request(app, '/api/editor/cards', 'POST', {
      topicId,
      front: 'Con SRS',
      back: 'B',
    })
    const { card } = (await created.json()) as { card: { id: string } }

    const graded = await request(app, `/api/reviews/${card.id}/grade`, 'POST', {
      grade: 2,
    })
    expect(graded.status).toBe(200)
    expect(db.select().from(srsCards).where(eqSrs(card.id)).all()).toHaveLength(1)

    await request(app, `/api/editor/cards/${card.id}`, 'DELETE')
    expect(db.select().from(srsCards).where(eqSrs(card.id)).all()).toHaveLength(0)
  })
})

describe('editor / questions', () => {
  it('creates, updates and deletes a question', async () => {
    const app = setup()
    const created = await request(app, '/api/editor/questions', 'POST', {
      topicId,
      type: 'single',
      stem: '¿Cuántas capas tiene OSI?',
      options: [
        { id: 'a', text: '7' },
        { id: 'b', text: '5' },
      ],
      correct: ['a'],
      explanation: 'Siete capas.',
      difficulty: 1,
      tags: ['osi'],
    })
    expect(created.status).toBe(201)
    const { question } = (await created.json()) as {
      question: { id: string; difficulty: number }
    }
    expect(question.difficulty).toBe(1)

    const updated = await request(app, `/api/editor/questions/${question.id}`, 'PUT', {
      topicId,
      type: 'multi',
      stem: '¿Qué capas son de red?',
      options: [
        { id: 'a', text: 'Red' },
        { id: 'b', text: 'Transporte' },
        { id: 'c', text: 'Aplicación' },
      ],
      correct: ['a', 'c'],
    })
    expect(updated.status).toBe(200)
    const body = (await updated.json()) as {
      question: { type: string; correct: string[] }
    }
    expect(body.question.type).toBe('multi')
    expect(body.question.correct).toEqual(['a', 'c'])

    const deleted = await request(app, `/api/editor/questions/${question.id}`, 'DELETE')
    expect(deleted.status).toBe(200)
    expect(db.select().from(questions).where(eqQid(question.id)).all()).toHaveLength(0)
  })

  it('enforces the rules per question type', async () => {
    const app = setup()
    const base = {
      topicId,
      type: 'single',
      stem: '¿Cuál?',
      options: [
        { id: 'a', text: 'A' },
        { id: 'b', text: 'B' },
      ],
      correct: ['a'],
    }

    const twoCorrect = await request(app, '/api/editor/questions', 'POST', {
      ...base,
      correct: ['a', 'b'],
    })
    expect(twoCorrect.status).toBe(400)
    expect(((await twoCorrect.json()) as { issues: string[] }).issues[0]).toMatch(
      /exactly one/,
    )

    const missing = await request(app, '/api/editor/questions', 'POST', {
      ...base,
      correct: ['z'],
    })
    expect(missing.status).toBe(400)

    const oneOption = await request(app, '/api/editor/questions', 'POST', {
      ...base,
      options: [{ id: 'a', text: 'A' }],
    })
    expect(oneOption.status).toBe(400)
  })

  it('adds a custom question to the exam pool', async () => {
    const app = setup()
    const created = await request(app, '/api/editor/questions', 'POST', {
      topicId,
      type: 'single',
      stem: '¿Pregunta propia en el pool?',
      options: [
        { id: 'a', text: 'Sí' },
        { id: 'b', text: 'No' },
      ],
      correct: ['a'],
      explanation: 'Porque es mía.',
    })
    const { question } = (await created.json()) as { question: { id: string } }

    const pool = buildPool(db, 'seed-editor', undefined)
    const entry = pool.find((item) => item.id === `authored:${question.id}`)
    expect(entry).toBeDefined()
    expect(entry?.stem).toContain('¿Pregunta propia')
    expect(entry?.correct).toEqual(['a'])
  })

  it('refuses to touch shipped questions', async () => {
    const app = setup()
    const shipped = db
      .select()
      .from(questions)
      .all()
      .find((row) => row.source === 'original')!

    const update = await request(app, `/api/editor/questions/${shipped.id}`, 'PUT', {
      topicId,
      type: 'single',
      stem: 'Cambiada',
      options: [
        { id: 'a', text: 'A' },
        { id: 'b', text: 'B' },
      ],
      correct: ['a'],
    })
    expect(update.status).toBe(409)
    const remove = await request(app, `/api/editor/questions/${shipped.id}`, 'DELETE')
    expect(remove.status).toBe(409)
  })
})

function eqId(id: string) {
  return eq(cards.id, id)
}
function eqQid(id: string) {
  return eq(questions.id, id)
}
function eqSrs(id: string) {
  return eq(srsCards.cardId, id)
}
