import { count, eq } from 'drizzle-orm'
import { Hono } from 'hono'
import type { Meta, MetaDomain, MetaTopic } from '@ccna/shared'
import { cards, domains, questions, topics } from '../db/schema.ts'
import type { Database_ } from '../db/client.ts'

function tallyBy(rows: { key: string; n: number }[]): Map<string, number> {
  return new Map(rows.map((r) => [r.key, r.n]))
}

function buildMeta(db: Database_): Meta {
  const domainRows = db.select().from(domains).orderBy(domains.order).all()
  const topicRows = db.select().from(topics).all()

  const questionTotals = tallyBy(
    db
      .select({ key: questions.topicId, n: count() })
      .from(questions)
      .groupBy(questions.topicId)
      .all(),
  )

  const cardTotals = tallyBy(
    db
      .select({ key: cards.topicId, n: count() })
      .from(cards)
      .groupBy(cards.topicId)
      .all(),
  )

  const metaTopics: MetaTopic[] = topicRows.map((t) => ({
    id: t.id,
    name: t.name,
    objectives: t.objectives,
    generatorIds: t.generatorIds,
    questionCount: questionTotals.get(t.id) ?? 0,
    cardCount: cardTotals.get(t.id) ?? 0,
  }))

  const topicsByDomain = new Map<string, MetaTopic[]>()
  for (const row of topicRows) {
    const list = topicsByDomain.get(row.domainId)
    const meta = metaTopics.find((t) => t.id === row.id)
    if (meta === undefined) continue
    if (list === undefined) topicsByDomain.set(row.domainId, [meta])
    else list.push(meta)
  }

  const metaDomains: MetaDomain[] = domainRows.map((d) => ({
    id: d.id,
    name: d.name,
    weight: d.weight,
    order: d.order,
    objectives: d.objectives,
    topics: topicsByDomain.get(d.id) ?? [],
  }))

  const sum = (items: MetaTopic[], pick: (t: MetaTopic) => number): number =>
    items.reduce((acc, t) => acc + pick(t), 0)

  return {
    domains: metaDomains,
    totals: {
      domains: metaDomains.length,
      topics: metaTopics.length,
      questions: sum(metaTopics, (t) => t.questionCount),
      cards: sum(metaTopics, (t) => t.cardCount),
      generators: sum(metaTopics, (t) => t.generatorIds.length),
    },
  }
}

export function metaRoutes(db: Database_) {
  const app = new Hono()

  app.get('/', (c) => c.json(buildMeta(db)))

  app.get('/topics/:id', (c) => {
    const id = c.req.param('id')
    const topic = db.select().from(topics).where(eq(topics.id, id)).get()

    if (topic === undefined) {
      return c.json({ error: `topic "${id}" not found` }, 404)
    }

    return c.json({
      id: topic.id,
      domainId: topic.domainId,
      name: topic.name,
      objectives: topic.objectives,
      note: topic.note,
      generatorIds: topic.generatorIds,
      questions: db.select().from(questions).where(eq(questions.topicId, id)).all(),
      cards: db.select().from(cards).where(eq(cards.topicId, id)).all(),
    })
  })

  return app
}
