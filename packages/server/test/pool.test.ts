import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openDatabase, type Database_ } from '../src/db/client.ts'
import { runMigrations } from '../src/db/migrate.ts'
import { ingestContent } from '../src/content/ingest.ts'
import { buildPool } from '../src/routes/attempts.ts'

let url: string
let db: Database_
let sqlite: ReturnType<typeof openDatabase>['sqlite']

beforeEach(() => {
  url = `file:${join(tmpdir(), `ccna-pool-test-${crypto.randomUUID()}.sqlite`)}`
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
  ingestContent(db)
})

afterEach(() => {
  sqlite.close()
  rmSync(url.replace(/^file:/, ''), { force: true })
  rmSync(`${url.replace(/^file:/, '')}-shm`, { force: true })
  rmSync(`${url.replace(/^file:/, '')}-wal`, { force: true })
})

function key(stem: string): string {
  return stem.trim().replace(/\s+/g, ' ').toLowerCase()
}

describe('buildPool', () => {
  it('no contiene dos preguntas con el mismo stem', () => {
    const pool = buildPool(db, 'seed-unique', undefined)
    const seen = new Map<string, number>()
    for (const item of pool) {
      seen.set(key(item.stem), (seen.get(key(item.stem)) ?? 0) + 1)
    }
    const duplicates = [...seen.entries()].filter(([, count]) => count > 1)
    expect(duplicates).toEqual([])
  })

  it('el pool tiene preguntas suficientes para un examen de 100 items', () => {
    const pool = buildPool(db, 'seed-size', undefined)
    expect(pool.length).toBeGreaterThanOrEqual(150)
  })

  it('el filtro por dominio no introduce duplicados', () => {
    const pool = buildPool(db, 'seed-domain', ['2.0'])
    const seen = new Set<string>()
    for (const item of pool) {
      expect(item.domainId).toBe('2.0')
      expect(seen.has(key(item.stem))).toBe(false)
      seen.add(key(item.stem))
    }
    expect(pool.length).toBeGreaterThan(0)
  })
})
