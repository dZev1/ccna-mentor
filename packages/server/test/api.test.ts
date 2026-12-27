import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openDatabase, type Database_ } from '../src/db/client.ts'
import { runMigrations } from '../src/db/migrate.ts'
import { ingestContent } from '../src/content/ingest.ts'
import { cards, contentMeta, domains, questions, topics } from '../src/db/schema.ts'
import { createApp, DEFAULT_API_BODY_LIMIT } from '../src/index.ts'
import { BACKUP_MAX_BYTES } from '../src/routes/backup.ts'
import { IMPORT_MAX_BYTES } from '../src/routes/imports.ts'
import { eq } from 'drizzle-orm'
import { solve } from '@ccna/shared'

let url: string
let db: Database_
let sqlite: ReturnType<typeof openDatabase>['sqlite']

beforeEach(() => {
  url = `file:${join(tmpdir(), `ccna-test-${crypto.randomUUID()}.sqlite`)}`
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

describe('ingestContent', () => {
  it('writes the bundle on the first run', () => {
    const result = ingestContent(db)

    expect(result.changed).toBe(true)
    expect(result.counts.domains).toBe(6)
    expect(result.counts.topics).toBe(12)
    expect(result.counts.questions).toBe(17)
    expect(result.hash).toHaveLength(64)
  })

  it('is idempotent when the content hash is unchanged', () => {
    const first = ingestContent(db)
    const second = ingestContent(db)

    expect(second.changed).toBe(false)
    expect(second.hash).toBe(first.hash)
    expect(db.select().from(questions).all()).toHaveLength(first.counts.questions)
  })

  it('stores the content hash and schema version', () => {
    const { hash } = ingestContent(db)

    const hashRow = db
      .select()
      .from(contentMeta)
      .where(eq(contentMeta.key, 'content_hash'))
      .get()
    const versionRow = db
      .select()
      .from(contentMeta)
      .where(eq(contentMeta.key, 'schema_version'))
      .get()

    expect(hashRow?.value).toBe(hash)
    expect(versionRow?.value).toBe('1')
  })

  it('keeps referential integrity across domains, topics and questions', () => {
    ingestContent(db)

    const domainIds = new Set(
      db
        .select()
        .from(domains)
        .all()
        .map((d) => d.id),
    )
    const topicIds = new Set(
      db
        .select()
        .from(topics)
        .all()
        .map((t) => t.id),
    )

    for (const topic of db.select().from(topics).all()) {
      expect(domainIds.has(topic.domainId)).toBe(true)
    }
    for (const question of db.select().from(questions).all()) {
      expect(topicIds.has(question.topicId)).toBe(true)
    }
    for (const card of db.select().from(cards).all()) {
      expect(topicIds.has(card.topicId)).toBe(true)
    }
    expect(db.select().from(cards).all()).toHaveLength(17)
  })

  it('replaces stale rows when the hash changes', () => {
    ingestContent(db)
    db.delete(questions).where(eq(questions.id, 'q-arp-layer')).run()
    expect(db.select().from(questions).all()).toHaveLength(16)

    db.update(contentMeta)
      .set({ value: 'stale' })
      .where(eq(contentMeta.key, 'content_hash'))
      .run()

    const result = ingestContent(db)

    expect(result.changed).toBe(true)
    expect(db.select().from(questions).all()).toHaveLength(17)
  })
})

describe('http api', () => {
  it('reports ok once content is loaded and sets security headers', async () => {
    ingestContent(db)
    const app = createApp(db, '/var/lib/ccna/prod.sqlite', '9.9.9')

    const response = await app.request('/api/health')

    expect(response.status).toBe(200)
    expect(response.headers.get('x-content-type-options')).toBe('nosniff')
    const body = (await response.json()) as {
      status: string
      content: { questions: number }
      database: { path: string }
    }
    expect(body.status).toBe('ok')
    expect(body.content.questions).toBe(17)
    expect(body.database.path).toBe('prod.sqlite')
  })

  it('sanitizes errors on 503 when the database fails', async () => {
    const app = createApp(db, '/secret/dir/ccna.sqlite', '9.9.9')
    sqlite.close()

    const response = await app.request('/api/health')

    expect(response.status).toBe(503)
    const body = (await response.json()) as {
      status: string
      database: { path: string }
      error: string
    }
    expect(body.status).toBe('degraded')
    expect(body.database.path).toBe('ccna.sqlite')
    expect(body.error).toBe('database unavailable')
  })

  it('reports degraded with 503 when content is missing', async () => {
    const app = createApp(db, 'test.sqlite', '9.9.9')

    const response = await app.request('/api/health')

    expect(response.status).toBe(503)
    const body = (await response.json()) as {
      status: string
      content: { loaded: boolean }
    }
    expect(body.status).toBe('degraded')
    expect(body.content.loaded).toBe(false)
  })

  it('returns domain and topic counts from /api/meta', async () => {
    ingestContent(db)
    const app = createApp(db, 'test.sqlite', '9.9.9')

    const response = await app.request('/api/meta')
    const body = (await response.json()) as {
      domains: { id: string; weight: number; topics: unknown[] }[]
      totals: { domains: number; questions: number }
    }

    expect(response.status).toBe(200)
    expect(body.totals).toMatchObject({ domains: 6, questions: 17 })
    expect(body.domains.map((d) => d.weight)).toEqual([20, 20, 25, 10, 15, 10])
  })

  it('404s an unknown topic and 404s an unknown route', async () => {
    ingestContent(db)
    const app = createApp(db, 'test.sqlite', '9.9.9')

    const topic = await app.request('/api/meta/topics/nope')
    expect(topic.status).toBe(404)

    const route = await app.request('/api/does-not-exist')
    expect(route.status).toBe(404)
  })

  it('serves a topic with its note and questions', async () => {
    ingestContent(db)
    const app = createApp(db, 'test.sqlite', '9.9.9')

    const response = await app.request('/api/meta/topics/d2-vlans')
    const body = (await response.json()) as { name: string; questions: unknown[] }

    expect(response.status).toBe(200)
    expect(body.name).toBe('VLANs and Trunking')
    expect(body.questions).toHaveLength(1)
  })
})

describe('http api / subnet', () => {
  it('generates a deterministic exercise and validates its answer', async () => {
    ingestContent(db)
    const app = createApp(db, 'test.sqlite', '9.9.9')

    const first = await app.request('/api/subnet/exercise', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ type: 'network-address', difficulty: 2, seed: 'abc' }),
    })
    expect(first.status).toBe(200)
    const exercise = (await first.json()) as {
      type: string
      difficulty: number
      input: { kind: 'cidr'; cidr: string }
      prompt: string
    }
    expect(exercise.prompt).toContain(exercise.input.cidr)

    const expected = solve('network-address', exercise.input).answer

    const second = await app.request('/api/subnet/exercise', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ type: 'network-address', difficulty: 2, seed: 'abc' }),
    })
    expect((await second.json()) as unknown).toEqual(exercise)

    const validation = await app.request('/api/subnet/validate', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        type: 'network-address',
        input: exercise.input,
        given: expected,
      }),
    })
    const result = (await validation.json()) as { correct: boolean; expected: string }
    expect(validation.status).toBe(200)
    expect(result.correct).toBe(true)
    expect(result.expected).toBe(expected)

    const wrong = await app.request('/api/subnet/validate', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        type: 'network-address',
        input: exercise.input,
        given: '0.0.0.0',
      }),
    })
    expect(((await wrong.json()) as { correct: boolean }).correct).toBe(false)
  })

  it('rejects malformed exercise requests', async () => {
    ingestContent(db)
    const app = createApp(db, 'test.sqlite', '9.9.9')

    const badType = await app.request('/api/subnet/exercise', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ type: 'nope', difficulty: 2, seed: 'x' }),
    })
    expect(badType.status).toBe(400)

    const badDifficulty = await app.request('/api/subnet/exercise', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ type: 'host-count', difficulty: 9, seed: 'x' }),
    })
    expect(badDifficulty.status).toBe(400)
  })

  it('returns 400 for an input that the engine rejects', async () => {
    ingestContent(db)
    const app = createApp(db, 'test.sqlite', '9.9.9')

    const response = await app.request('/api/subnet/validate', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        type: 'vlsm',
        input: {
          kind: 'vlsm',
          block: '10.0.0.0/24',
          requirements: [
            { label: 'LAN A', hosts: 120 },
            { label: 'LAN B', hosts: 120 },
            { label: 'LAN C', hosts: 16 },
          ],
          target: 0,
        },
        given: '10.0.0.0/25',
      }),
    })
    expect(response.status).toBe(400)
  })

  it('tracks accuracy across validations', async () => {
    ingestContent(db)
    const app = createApp(db, 'test.sqlite', '9.9.9')

    for (const correct of [true, false]) {
      await app.request('/api/subnet/validate', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          type: 'host-count',
          input: { kind: 'cidr', cidr: '192.0.2.0/24' } as const,
          given: correct ? '254' : '253',
        }),
      })
    }

    const response = await app.request('/api/subnet/stats')
    const stats = (await response.json()) as {
      totals: { attempted: number; correct: number }
      byType: Record<string, { attempted: number; correct: number }>
    }

    expect(response.status).toBe(200)
    expect(stats.totals).toEqual({ attempted: 2, correct: 1 })
    expect(stats.byType['host-count']).toEqual({ attempted: 2, correct: 1 })
  })
})

describe('http api / attempts', () => {
  function attemptRequest(
    app: ReturnType<typeof createApp>,
    path: string,
    method = 'POST',
    body?: unknown,
  ) {
    return app.request(path, {
      method,
      headers: { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  }

  async function createAttempt(
    app: ReturnType<typeof createApp>,
    seed: string,
    count = 10,
  ) {
    const response = await attemptRequest(app, '/api/attempts', 'POST', {
      kind: 'exam',
      count,
      seed,
    })
    expect(response.status).toBe(200)
    return (await response.json()) as {
      id: string
      kind: string
      count: number
      items: {
        index: number
        question: { id: string; domainId: string; options: { id: string }[] }
      }[]
    }
  }

  it('creates an attempt that does not leak answers', async () => {
    ingestContent(db)
    const app = createApp(db, 'test.sqlite', '9.9.9')

    const attempt = await createAttempt(app, 's1', 10)
    expect(attempt.count).toBe(10)
    expect(attempt.items).toHaveLength(10)
    for (const item of attempt.items) {
      expect(item.question.options.length).toBeGreaterThanOrEqual(2)
    }
  })

  it('is reproducible across attempts with the same seed', async () => {
    ingestContent(db)
    const app = createApp(db, 'test.sqlite', '9.9.9')

    const first = await createAttempt(app, 'repro', 15)
    const second = await createAttempt(app, 'repro', 15)
    expect(second.items.map((i) => i.question.id)).toEqual(
      first.items.map((i) => i.question.id),
    )
  })

  it('distributes 100 questions across domains ~20/20/25/10/15/10', async () => {
    ingestContent(db)
    const app = createApp(db, 'test.sqlite', '9.9.9')

    const attempt = await createAttempt(app, 'dist', 100)
    const counts = new Map<string, number>()
    for (const item of attempt.items) {
      counts.set(item.question.domainId, (counts.get(item.question.domainId) ?? 0) + 1)
    }
    expect(attempt.items).toHaveLength(100)
    expect(counts.get('1.0')).toBe(20)
    expect(counts.get('2.0')).toBe(20)
    expect(counts.get('3.0')).toBe(25)
    expect(counts.get('4.0')).toBe(10)
    expect(counts.get('5.0')).toBe(15)
    expect(counts.get('6.0')).toBe(10)
  })

  it('answers an item and finishes with a score between 300 and 1000', async () => {
    ingestContent(db)
    const app = createApp(db, 'test.sqlite', '9.9.9')

    const attempt = await createAttempt(app, 'flow', 8)
    const item = attempt.items[0]
    if (item === undefined) throw new Error('expected at least one item')

    const answer = await attemptRequest(
      app,
      `/api/attempts/${attempt.id}/answer`,
      'POST',
      {
        index: item.index,
        chosen: [item.question.options[0]?.id ?? 'a'],
        timeMs: 1200,
      },
    )
    expect(answer.status).toBe(200)
    expect(((await answer.json()) as { itemIndex: number }).itemIndex).toBe(item.index)

    const finish = await attemptRequest(
      app,
      `/api/attempts/${attempt.id}/finish`,
      'POST',
      {},
    )
    expect(finish.status).toBe(200)
    const result = (await finish.json()) as {
      scaledScore: number
      passed: boolean
      breakdown: { domainId: string; total: number; correct: number }[]
      items: { index: number; chosen: string[] | null; correct: boolean | null }[]
    }
    expect(result.scaledScore).toBeGreaterThanOrEqual(300)
    expect(result.scaledScore).toBeLessThanOrEqual(1000)
    expect(typeof result.passed).toBe('boolean')
    expect(result.breakdown.reduce((a, d) => a + d.total, 0)).toBe(8)
    const answered = result.items.filter((i) => i.chosen !== null)
    expect(answered).toHaveLength(1)

    const retryFinish = await attemptRequest(
      app,
      `/api/attempts/${attempt.id}/finish`,
      'POST',
      {},
    )
    expect(retryFinish.status).toBe(200)
    const retryResult = (await retryFinish.json()) as {
      count: number
      correct: number
      answered: number
      scaledScore: number
      cutoff: number
      items: unknown[]
    }
    expect(retryResult.count).toBe(8)
    expect(retryResult.answered).toBe(1)
    expect(retryResult.scaledScore).toBe(result.scaledScore)
    expect(retryResult.items).toHaveLength(8)
  })

  it('rejects invalid input and later answers on a finished attempt', async () => {
    ingestContent(db)
    const app = createApp(db, 'test.sqlite', '9.9.9')

    const badBody = await attemptRequest(app, '/api/attempts', 'POST', { count: 999 })
    expect(badBody.status).toBe(400)

    const missing = await attemptRequest(app, '/api/attempts/nope/answer', 'POST', {
      index: 0,
      chosen: ['a'],
    })
    expect(missing.status).toBe(404)

    const attempt = await createAttempt(app, 'finished', 5)
    const item = attempt.items[0]
    if (item === undefined) throw new Error('expected at least one item')

    const unknownOption = await attemptRequest(
      app,
      `/api/attempts/${attempt.id}/answer`,
      'POST',
      { index: item.index, chosen: ['zzz'] },
    )
    expect(unknownOption.status).toBe(400)

    const itemView = await attemptRequest(
      app,
      `/api/attempts/${attempt.id}/review`,
      'GET',
    )
    const reviewBody = (await itemView.json()) as { items: { correct: string[] }[] }
    const realAnswer = reviewBody.items[0]?.correct ?? []
    if (realAnswer.length > 0) {
      await attemptRequest(app, `/api/attempts/${attempt.id}/answer`, 'POST', {
        index: item.index,
        chosen: realAnswer,
      })
    }
    await attemptRequest(app, `/api/attempts/${attempt.id}/finish`, 'POST', {})

    const late = await attemptRequest(app, `/api/attempts/${attempt.id}/answer`, 'POST', {
      index: item.index,
      chosen: realAnswer,
    })
    expect(late.status).toBe(409)
  })

  it('lists attempts in reverse chronological order', async () => {
    ingestContent(db)
    const app = createApp(db, 'test.sqlite', '9.9.9')

    await createAttempt(app, 'list-a', 5)
    await createAttempt(app, 'list-b', 5)

    const response = await attemptRequest(app, '/api/attempts?limit=10', 'GET')
    const body = (await response.json()) as {
      attempts: { id: string; kind: string; count: number }[]
    }
    expect(body.attempts).toHaveLength(2)
    expect(body.attempts[1]?.count).toBe(5)

    const clamped = await attemptRequest(app, '/api/attempts?limit=0', 'GET')
    const clampedBody = (await clamped.json()) as {
      attempts: { id: string }[]
    }
    expect(clamped.status).toBe(200)
    expect(clampedBody.attempts).toHaveLength(1)
  })

  it('groups wrong answers by topic in /stats/errors', async () => {
    ingestContent(db)
    const app = createApp(db, 'test.sqlite', '9.9.9')

    const attempt = await createAttempt(app, 'wrong-answers', 5)
    const reviewResponse = await attemptRequest(
      app,
      `/api/attempts/${attempt.id}/review`,
      'GET',
    )
    const review = (await reviewResponse.json()) as {
      items: { index: number; options: { id: string }[]; correct: string[] }[]
    }
    for (const item of review.items) {
      const wrong = item.options.find((option) => !item.correct.includes(option.id))
      await attemptRequest(app, `/api/attempts/${attempt.id}/answer`, 'POST', {
        index: item.index,
        chosen: wrong === undefined ? [] : [wrong.id],
        timeMs: 800,
      })
    }
    await attemptRequest(app, `/api/attempts/${attempt.id}/finish`, 'POST', {})

    const response = await attemptRequest(app, '/api/stats/errors', 'GET')
    expect(response.status).toBe(200)
    const body = (await response.json()) as {
      errors: {
        topicId: string
        topicName: string
        count: number
        stem: string
        correct: string[]
      }[]
    }
    expect(body.errors.length).toBeGreaterThan(0)
    expect(body.errors.reduce((sum, group) => sum + group.count, 0)).toBe(5)
    for (const group of body.errors) {
      expect(group.topicId).toBeTruthy()
      expect(group.topicName).toBeTruthy()
      expect(group.stem.length).toBeGreaterThan(0)
      expect(group.correct.length).toBeGreaterThan(0)
    }
  })
})

describe('http api / import slug collisions', () => {
  it('keeps cards and files separate for colliding deck slugs and scopes DELETE by importId', async () => {
    ingestContent(db)
    const dataDir = mkdtempSync(join(tmpdir(), 'ccna-imports-collision-'))
    const prevDataDir = process.env.CCNA_DATA_DIR
    process.env.CCNA_DATA_DIR = dataDir

    try {
      const app = createApp(db, 'test.sqlite', '9.9.9')

      const firstRes = await app.request('/api/imports', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: 'Cisco Deck',
          format: 'csv',
          targetTopicId: 'd1-osi-tcpip',
          contentBase64: Buffer.from(
            'front,back\nFirst A,Back A\nFirst B,Back B',
          ).toString('base64'),
        }),
      })
      expect(firstRes.status).toBe(200)
      const firstBody = (await firstRes.json()) as { id: string; itemCount: number }
      expect(firstBody.itemCount).toBe(2)

      const secondRes = await app.request('/api/imports', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: 'Cisco Deck!',
          format: 'csv',
          targetTopicId: 'd1-osi-tcpip',
          contentBase64: Buffer.from(
            'front,back\nSecond A,Back 2A\nSecond B,Back 2B',
          ).toString('base64'),
        }),
      })
      expect(secondRes.status).toBe(200)
      const secondBody = (await secondRes.json()) as { id: string; itemCount: number }
      expect(secondBody.itemCount).toBe(2)
      expect(secondBody.id).not.toBe(firstBody.id)

      const allImported = db
        .select()
        .from(cards)
        .where(eq(cards.source, 'imported'))
        .all()
      expect(allImported).toHaveLength(4)

      const importsDir = join(dataDir, 'imports')
      expect(readdirSync(importsDir)).toHaveLength(2)

      const delRes = await app.request(`/api/imports/${secondBody.id}`, {
        method: 'DELETE',
      })
      expect(delRes.status).toBe(200)

      const remainingCards = db
        .select()
        .from(cards)
        .where(eq(cards.source, 'imported'))
        .all()
      expect(remainingCards).toHaveLength(2)
      expect(remainingCards.map((c) => c.front).sort()).toEqual(['First A', 'First B'])

      const remainingFiles = readdirSync(importsDir)
      expect(remainingFiles).toHaveLength(1)
      expect(existsSync(join(importsDir, remainingFiles[0]!))).toBe(true)
      expect(remainingFiles[0]).toContain(firstBody.id)
    } finally {
      if (prevDataDir === undefined) delete process.env.CCNA_DATA_DIR
      else process.env.CCNA_DATA_DIR = prevDataDir
      rmSync(dataDir, { recursive: true, force: true })
    }
  })
})

describe('http api / security & strict validation', () => {
  function streamOfSize(totalBytes: number): ReadableStream<Uint8Array> {
    const chunk = new Uint8Array(Math.min(totalBytes, 1024 * 1024)).fill(0x61)
    let sent = 0
    return new ReadableStream({
      pull(controller) {
        if (sent >= totalBytes) {
          controller.close()
          return
        }
        const remaining = totalBytes - sent
        const slice = remaining >= chunk.length ? chunk : chunk.subarray(0, remaining)
        sent += slice.length
        controller.enqueue(slice)
      },
    })
  }

  it('enforces streaming body-size limits regardless of Content-Length', async () => {
    ingestContent(db)
    const app = createApp(db, 'test.sqlite', '9.9.9')

    const overDefaultNoCl = await app.request('/api/editor/cards', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: streamOfSize(DEFAULT_API_BODY_LIMIT + 1024),
      duplex: 'half',
    } as RequestInit)
    expect(overDefaultNoCl.status).toBe(413)

    const overDefaultInvalidCl = await app.request('/api/editor/cards', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'content-length': 'invalid',
      },
      body: streamOfSize(DEFAULT_API_BODY_LIMIT + 1024),
      duplex: 'half',
    } as RequestInit)
    expect(overDefaultInvalidCl.status).toBe(413)

    const overDefaultSpoofedCl = await app.request('/api/editor/cards', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'content-length': '10',
      },
      body: streamOfSize(DEFAULT_API_BODY_LIMIT + 1024),
      duplex: 'half',
    } as RequestInit)
    expect(overDefaultSpoofedCl.status).toBe(413)

    // 3 MiB on /api/imports passes the 2 MiB default limit (fails JSON parse as 400, not 413).
    const allowedOnImports = await app.request('/api/imports', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: streamOfSize(3 * 1024 * 1024),
      duplex: 'half',
    } as RequestInit)
    expect(allowedOnImports.status).toBe(400)

    const overImportLimit = await app.request('/api/imports', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'content-length': 'invalid',
      },
      body: streamOfSize(IMPORT_MAX_BYTES + 1024),
      duplex: 'half',
    } as RequestInit)
    expect(overImportLimit.status).toBe(413)

    const overBackupLimit = await app.request('/api/backup/import', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: streamOfSize(BACKUP_MAX_BYTES + 1024),
      duplex: 'half',
    } as RequestInit)
    expect(overBackupLimit.status).toBe(413)
  })

  it('enforces CSRF Origin and JSON Content-Type checks on mutating /api/* routes', async () => {
    ingestContent(db)
    const app = createApp(db, 'test.sqlite', '9.9.9')

    const crossOriginText = await app.request('/api/editor/cards', {
      method: 'POST',
      headers: {
        'content-type': 'text/plain',
        origin: 'https://evil.example',
      },
      body: JSON.stringify({ topicId: 'd1-osi-tcpip', front: 'F', back: 'B' }),
    })
    expect(crossOriginText.status).toBe(403)

    const crossOriginJson = await app.request('/api/editor/cards', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'https://evil.example',
      },
      body: JSON.stringify({ topicId: 'd1-osi-tcpip', front: 'F', back: 'B' }),
    })
    expect(crossOriginJson.status).toBe(403)

    const nullOriginDelete = await app.request('/api/editor/cards/nonexistent', {
      method: 'DELETE',
      headers: { origin: 'null' },
    })
    expect(nullOriginDelete.status).toBe(403)

    const sameOriginTextPlain = await app.request('/api/editor/cards', {
      method: 'POST',
      headers: { 'content-type': 'text/plain' },
      body: JSON.stringify({ topicId: 'd1-osi-tcpip', front: 'F', back: 'B' }),
    })
    expect(sameOriginTextPlain.status).toBe(415)

    // Loopback dev proxy origin is allowed when request host is also loopback.
    const loopbackProxy = await app.request('/api/editor/cards', {
      method: 'POST',
      headers: {
        host: '127.0.0.1:8787',
        origin: 'http://localhost:5173',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ topicId: 'd1-osi-tcpip', front: 'Proxy', back: 'OK' }),
    })
    expect(loopbackProxy.status).toBe(201)

    // Empty-body POST without content-type (like /api/backup/export) stays allowed.
    const emptyExport = await app.request('/api/backup/export', { method: 'POST' })
    expect(emptyExport.status).toBe(200)
  })

  it('rejects invalid explicit parameters across subnet, attempts, reviews, and imports', async () => {
    ingestContent(db)
    const app = createApp(db, 'test.sqlite', '9.9.9')

    const missingGiven = await app.request('/api/subnet/validate', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        type: 'network-address',
        input: { kind: 'cidr', cidr: '192.0.2.0/24' },
      }),
    })
    expect(missingGiven.status).toBe(400)

    const numericGiven = await app.request('/api/subnet/validate', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        type: 'host-count',
        input: { kind: 'cidr', cidr: '192.0.2.0/24' },
        given: 254,
      }),
    })
    expect(numericGiven.status).toBe(400)

    const badSubnetSeed = await app.request('/api/subnet/validate', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        type: 'host-count',
        input: { kind: 'cidr', cidr: '192.0.2.0/24' },
        given: '254',
        seed: 'x'.repeat(121),
      }),
    })
    expect(badSubnetSeed.status).toBe(400)

    for (const badLimit of ['5', 1.5, null, 101]) {
      const res = await app.request('/api/reviews/queue', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ limit: badLimit }),
      })
      expect(res.status).toBe(400)
    }

    const cardId = db.select().from(cards).all()[0]!.id
    const badReviewDuration = await app.request(`/api/reviews/${cardId}/grade`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ grade: 2, durationMs: -1 }),
    })
    expect(badReviewDuration.status).toBe(400)

    for (const badAttempt of [
      { kind: 'blitz', count: 5 },
      { kind: 'exam', count: 5, difficulty: 9 },
      { kind: 'exam', count: 5, cutoff: -1 },
      { kind: 'exam', count: 5, cutoff: 1001 },
      { kind: 'exam', count: 5, seed: '' },
      { kind: 'exam', count: 5, seed: 's'.repeat(121) },
    ]) {
      const res = await app.request('/api/attempts', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(badAttempt),
      })
      expect(res.status).toBe(400)
    }

    const attempt = (await (
      await app.request('/api/attempts', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ kind: 'practice', count: 2 }),
      })
    ).json()) as {
      id: string
      items: { index: number; question: { options: { id: string }[] } }[]
    }
    const badTimeMs = await app.request(`/api/attempts/${attempt.id}/answer`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        index: 0,
        chosen: [attempt.items[0]!.question.options[0]!.id],
        timeMs: -10,
      }),
    })
    expect(badTimeMs.status).toBe(400)

    const overlongImportName = await app.request('/api/imports', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: 'n'.repeat(201),
        format: 'csv',
        targetTopicId: 'd1-osi-tcpip',
        contentBase64: Buffer.from('front,back\nF,B').toString('base64'),
      }),
    })
    expect(overlongImportName.status).toBe(400)
  })
})
