import { basename } from 'node:path'
import { count, eq } from 'drizzle-orm'
import { Hono } from 'hono'
import type { HealthBody, HealthError } from '@ccna/shared'
import { contentMeta, domains, questions, topics } from '../db/schema.ts'
import type { Database_ } from '../db/client.ts'

const startedAt = Date.now()

function countRows(
  db: Database_,
  table: typeof domains | typeof topics | typeof questions,
): number {
  return db.select({ n: count() }).from(table).all()[0]?.n ?? 0
}

export function healthRoutes(db: Database_, databaseFile: string, version: string) {
  const app = new Hono()
  const dbLabel = basename(databaseFile)

  app.get('/', (c) => {
    try {
      const row = db
        .select()
        .from(contentMeta)
        .where(eq(contentMeta.key, 'content_hash'))
        .get()
      const hash = row?.value ?? null
      const loaded = hash !== null

      const body: HealthBody = {
        status: loaded ? 'ok' : 'degraded',
        version,
        uptimeSeconds: Math.round((Date.now() - startedAt) / 1000),
        content: {
          hash,
          loaded,
          domains: countRows(db, domains),
          topics: countRows(db, topics),
          questions: countRows(db, questions),
        },
        database: { path: dbLabel },
      }

      return c.json(body, loaded ? 200 : 503)
    } catch (caught) {
      console.error(caught)
      return c.json(
        {
          status: 'degraded',
          version,
          uptimeSeconds: Math.round((Date.now() - startedAt) / 1000),
          content: { hash: null, loaded: false, domains: 0, topics: 0, questions: 0 },
          database: { path: dbLabel },
          error: 'database unavailable',
        } satisfies HealthError,
        503,
      )
    }
  })

  return app
}
