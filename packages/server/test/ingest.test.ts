import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { eq } from 'drizzle-orm'
import { bundle } from '@ccna/content'
import { openDatabase, type Database_ } from '../src/db/client.ts'
import { runMigrations } from '../src/db/migrate.ts'
import { ingestContent } from '../src/content/ingest.ts'
import { cards, contentMeta, questions } from '../src/db/schema.ts'

let url: string
let db: Database_
let sqlite: ReturnType<typeof openDatabase>['sqlite']

beforeEach(() => {
  url = `file:${join(tmpdir(), `ccna-ingest-test-${crypto.randomUUID()}.sqlite`)}`
  const previous = process.env.CCNA_DB_URL
  process.env.CCNA_DB_URL = url
  try {
    runMigrations()
  } finally {
    if (previous === undefined) delete process.env.CCNA_DB_URL
    else process.env.CCNA_DB_URL = previous
  }
  const opened = openDatabase(url)
  db = opened.db
  sqlite = opened.sqlite
})

afterEach(() => {
  sqlite.close()
  rmSync(url.replace(/^file:/, ''), { force: true })
  rmSync(`${url.replace(/^file:/, '')}-shm`, { force: true })
  rmSync(`${url.replace(/^file:/, '')}-wal`, { force: true })
})

function forceReingest(): void {
  db.delete(contentMeta).where(eq(contentMeta.key, 'content_hash')).run()
  ingestContent(db)
}

describe('ingestContent', () => {
  it('is idempotent while the bundle hash is unchanged', () => {
    const first = ingestContent(db)
    expect(first.changed).toBe(true)

    const second = ingestContent(db)
    expect(second.changed).toBe(false)
    expect(second.hash).toBe(first.hash)
    expect(second.counts).toEqual(first.counts)
  })

  it('keeps imported and authored cards when the content changes', () => {
    ingestContent(db)
    const topicId = bundle.topics[0]!.id

    db.insert(cards)
      .values({
        id: 'mi-import-1',
        topicId,
        front: 'Front importado',
        back: 'Back importado',
        hint: null,
        source: 'imported',
      })
      .run()
    db.insert(cards)
      .values({
        id: 'edit-card-1',
        topicId,
        front: 'Front propio',
        back: 'Back propio',
        hint: null,
        source: 'custom',
      })
      .run()

    forceReingest()

    const imported = db.select().from(cards).where(eq(cards.id, 'mi-import-1')).get()
    const authored = db.select().from(cards).where(eq(cards.id, 'edit-card-1')).get()
    expect(imported?.front).toBe('Front importado')
    expect(authored?.back).toBe('Back propio')
    expect(db.select().from(cards).all().length).toBe(bundle.cards.length + 2)
  })

  it('keeps authored questions when the content changes', () => {
    ingestContent(db)
    const topicId = bundle.topics[0]!.id

    db.insert(questions)
      .values({
        id: 'edit-question-1',
        topicId,
        type: 'single',
        stem: '¿Pregunta propia?',
        options: [
          { id: 'a', text: 'Sí' },
          { id: 'b', text: 'No' },
        ],
        correct: ['a'],
        explanation: 'Porque sí.',
        difficulty: 2,
        tags: ['propia'],
        source: 'custom',
      })
      .run()

    forceReingest()

    const stored = db
      .select()
      .from(questions)
      .where(eq(questions.id, 'edit-question-1'))
      .get()
    expect(stored?.stem).toBe('¿Pregunta propia?')
    expect(db.select().from(questions).all().length).toBe(bundle.questions.length + 1)
  })

  it('restores shipped rows that drifted and drops rows the bundle removed', () => {
    ingestContent(db)
    const shippedCard = bundle.cards[0]!
    const shippedQuestion = bundle.questions[0]!

    db.update(cards)
      .set({ front: 'editado a mano' })
      .where(eq(cards.id, shippedCard.id))
      .run()
    db.update(questions)
      .set({ stem: 'pregunta editada' })
      .where(eq(questions.id, shippedQuestion.id))
      .run()
    db.insert(cards)
      .values({
        id: 'obsolete-original',
        topicId: shippedCard.topicId,
        front: 'Obsoleto',
        back: 'Obsoleto',
        hint: null,
        source: 'original',
      })
      .run()

    forceReingest()

    const restoredCard = db.select().from(cards).where(eq(cards.id, shippedCard.id)).get()
    const restoredQuestion = db
      .select()
      .from(questions)
      .where(eq(questions.id, shippedQuestion.id))
      .get()
    expect(restoredCard?.front).toBe(shippedCard.front)
    expect(restoredQuestion?.stem).toBe(shippedQuestion.stem)
    expect(
      db.select().from(cards).where(eq(cards.id, 'obsolete-original')).get(),
    ).toBeUndefined()
    expect(db.select().from(cards).all().length).toBe(bundle.cards.length)
  })
})
