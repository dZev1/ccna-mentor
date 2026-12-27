import { count, eq } from 'drizzle-orm'
import { bundle, generators } from '@ccna/content'
import {
  assertValidContent,
  checkContentBundle,
  checkGenerators,
  hashContent,
  type ContentBundle,
  type ValidationIssue,
} from '@ccna/shared'
import { cards, contentMeta, domains, questions, settings, topics } from '../db/schema.ts'
import type { Database_ } from '../db/client.ts'

const HASH_KEY = 'content_hash'
const IMPORTED_AT_KEY = 'imported_at'
const SCHEMA_VERSION_KEY = 'schema_version'
const SCHEMA_VERSION = 1

export interface IngestResult {
  readonly changed: boolean
  readonly hash: string
  readonly counts: {
    readonly domains: number
    readonly topics: number
    readonly questions: number
    readonly cards: number
  }
}

function assertContentIsSound(raw: unknown): asserts raw is ContentBundle {
  const partial = raw as Partial<ContentBundle>
  const quotaByDomain = Object.fromEntries(
    (partial.domains ?? []).map((d) => [d.id, d.weight]),
  )
  const issues: ValidationIssue[] = [
    ...checkContentBundle(raw),
    ...checkGenerators(partial.topics ?? [], generators, {
      domainCoverage: { quotaByDomain },
    }),
  ]

  if (issues.length > 0) {
    const lines = issues.map((i) => `  - ${i.path}: ${i.message}`).join('\n')
    throw new Error(`content failed validation (${issues.length} issue(s)):\n${lines}`)
  }

  assertValidContent(raw)
}

type Tx = Parameters<Parameters<Database_['transaction']>[0]>[0]

/**
 * Refreshes the versioned content without touching user data: imported and
 * authored cards/questions survive a content update, and only rows the bundle
 * no longer declares are removed.
 */
export function ingestContent(db: Database_): IngestResult {
  assertContentIsSound(bundle)

  const hash = hashContent(bundle)
  const previous = readMeta(db, HASH_KEY)

  if (previous === hash) {
    return {
      changed: false,
      hash,
      counts: countRows(db),
    }
  }

  db.transaction((tx) => {
    syncDomains(tx)
    syncTopics(tx)
    syncQuestions(tx)
    syncCards(tx)

    tx.insert(settings)
      .values({ key: IMPORTED_AT_KEY, value: new Date().toISOString() })
      .onConflictDoUpdate({
        target: settings.key,
        set: { value: new Date().toISOString() },
      })
      .run()

    tx.insert(contentMeta)
      .values({ key: HASH_KEY, value: hash })
      .onConflictDoUpdate({ target: contentMeta.key, set: { value: hash } })
      .run()

    tx.insert(contentMeta)
      .values({ key: SCHEMA_VERSION_KEY, value: String(SCHEMA_VERSION) })
      .onConflictDoUpdate({
        target: contentMeta.key,
        set: { value: String(SCHEMA_VERSION) },
      })
      .run()
  })

  return {
    changed: true,
    hash,
    counts: countRows(db),
  }
}

function syncDomains(tx: Tx): void {
  const keep = new Set(bundle.domains.map((d) => d.id))
  for (const row of tx.select({ id: domains.id }).from(domains).all()) {
    if (!keep.has(row.id)) tx.delete(domains).where(eq(domains.id, row.id)).run()
  }
  for (const d of bundle.domains) {
    tx.insert(domains)
      .values({
        id: d.id,
        name: d.name,
        weight: d.weight,
        order: d.order,
        objectives: d.objectives,
      })
      .onConflictDoUpdate({
        target: domains.id,
        set: {
          name: d.name,
          weight: d.weight,
          order: d.order,
          objectives: d.objectives,
        },
      })
      .run()
  }
}

function syncTopics(tx: Tx): void {
  const keep = new Set(bundle.topics.map((t) => t.id))
  for (const row of tx.select({ id: topics.id }).from(topics).all()) {
    // Removing a topic cascades to its cards and questions, user data included.
    if (!keep.has(row.id)) tx.delete(topics).where(eq(topics.id, row.id)).run()
  }
  for (const t of bundle.topics) {
    tx.insert(topics)
      .values({
        id: t.id,
        domainId: t.domainId,
        name: t.name,
        objectives: t.objectives,
        note: t.note,
        generatorIds: t.generatorIds,
      })
      .onConflictDoUpdate({
        target: topics.id,
        set: {
          domainId: t.domainId,
          name: t.name,
          objectives: t.objectives,
          note: t.note,
          generatorIds: t.generatorIds,
        },
      })
      .run()
  }
}

function syncQuestions(tx: Tx): void {
  const keep = new Set(bundle.questions.map((q) => q.id))
  const shipped = tx
    .select({ id: questions.id })
    .from(questions)
    .where(eq(questions.source, 'original'))
    .all()
  for (const row of shipped) {
    if (!keep.has(row.id)) tx.delete(questions).where(eq(questions.id, row.id)).run()
  }
  for (const q of bundle.questions) {
    const values = {
      topicId: q.topicId,
      type: q.type,
      stem: q.stem,
      options: q.options,
      correct: q.correct,
      explanation: q.explanation,
      difficulty: q.difficulty,
      tags: q.tags,
    }
    tx.insert(questions)
      .values({ id: q.id, source: 'original' as const, ...values })
      .onConflictDoUpdate({ target: questions.id, set: values })
      .run()
  }
}

function syncCards(tx: Tx): void {
  const keep = new Set(bundle.cards.map((c) => c.id))
  const shipped = tx
    .select({ id: cards.id })
    .from(cards)
    .where(eq(cards.source, 'original'))
    .all()
  for (const row of shipped) {
    if (!keep.has(row.id)) tx.delete(cards).where(eq(cards.id, row.id)).run()
  }
  for (const c of bundle.cards) {
    const values = {
      topicId: c.topicId,
      front: c.front,
      back: c.back,
      hint: c.hint ?? null,
    }
    tx.insert(cards)
      .values({ id: c.id, source: 'original' as const, ...values })
      .onConflictDoUpdate({ target: cards.id, set: values })
      .run()
  }
}

function readMeta(db: Database_, key: string): string | undefined {
  const row = db.select().from(contentMeta).where(eq(contentMeta.key, key)).get()
  return row?.value
}

function countTable(
  db: Database_,
  table: typeof domains | typeof topics | typeof questions | typeof cards,
): number {
  return db.select({ n: count() }).from(table).get()?.n ?? 0
}

function countRows(db: Database_) {
  return {
    domains: countTable(db, domains),
    topics: countTable(db, topics),
    questions: countTable(db, questions),
    cards: countTable(db, cards),
  }
}
