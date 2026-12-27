import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openDatabase, type Database_ } from '../src/db/client.ts'
import { runMigrations } from '../src/db/migrate.ts'
import { ingestContent } from '../src/content/ingest.ts'
import { createApp } from '../src/index.ts'

let url: string
let db: Database_
let sqlite: ReturnType<typeof openDatabase>['sqlite']
let distDir: string

beforeEach(() => {
  url = `file:${join(tmpdir(), `ccna-static-${crypto.randomUUID()}.sqlite`)}`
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

  distDir = join(tmpdir(), `ccna-web-dist-${crypto.randomUUID()}`)
  mkdirSync(join(distDir, 'assets'), { recursive: true })
  writeFileSync(
    join(distDir, 'index.html'),
    '<!doctype html><html><body>CCNA</body></html>',
  )
  writeFileSync(join(distDir, 'assets', 'app-1234.js'), 'console.log("ok")')
  writeFileSync(join(distDir, 'sw.js'), '// service worker')
})

afterEach(() => {
  sqlite.close()
  rmSync(url.replace(/^file:/, ''), { force: true })
  rmSync(`${url.replace(/^file:/, '')}-shm`, { force: true })
  rmSync(`${url.replace(/^file:/, '')}-wal`, { force: true })
  rmSync(distDir, { recursive: true, force: true })
})

describe('static frontend serving', () => {
  it('serves index.html on / and SPA fallback routes', async () => {
    const app = createApp(db, 'test.sqlite', '1.0.0', { staticDir: distDir })

    const root = await app.request('/')
    expect(root.status).toBe(200)
    expect(root.headers.get('content-type')).toContain('text/html')
    expect(root.headers.get('cache-control')).toBe('no-cache')
    expect(await root.text()).toContain('CCNA')

    const spa = await app.request('/labs')
    expect(spa.status).toBe(200)
    expect(await spa.text()).toContain('CCNA')
  })

  it('serves hashed assets with immutable caching and sw.js with no-cache', async () => {
    const app = createApp(db, 'test.sqlite', '1.0.0', { staticDir: distDir })

    const asset = await app.request('/assets/app-1234.js')
    expect(asset.status).toBe(200)
    expect(asset.headers.get('content-type')).toContain('application/javascript')
    expect(asset.headers.get('cache-control')).toContain('immutable')

    const sw = await app.request('/sw.js')
    expect(sw.status).toBe(200)
    expect(sw.headers.get('cache-control')).toBe('no-cache')

    const missing = await app.request('/assets/nope.js')
    expect(missing.status).toBe(404)
  })

  it('keeps /api/* 404 responses as JSON and blocks path traversal', async () => {
    const app = createApp(db, 'test.sqlite', '1.0.0', { staticDir: distDir })

    const api404 = await app.request('/api/nope')
    expect(api404.status).toBe(404)
    expect(await api404.json()).toEqual({ error: 'not found' })

    const traversal = await app.request('/..%2F..%2Fpackage.json')
    expect(traversal.status).toBe(404)
  })

  it('blocks symlinks pointing outside staticDir with 404', async () => {
    const outsideDir = join(tmpdir(), `ccna-outside-${crypto.randomUUID()}`)
    mkdirSync(outsideDir, { recursive: true })
    const secretFile = join(outsideDir, 'secret.txt')
    writeFileSync(secretFile, 'TOP_SECRET')
    symlinkSync(secretFile, join(distDir, 'assets', 'leak.txt'))
    symlinkSync(secretFile, join(distDir, 'leak'))

    try {
      const app = createApp(db, 'test.sqlite', '1.0.0', { staticDir: distDir })

      const escapedAsset = await app.request('/assets/leak.txt')
      expect(escapedAsset.status).toBe(404)

      const escapedNoExt = await app.request('/leak')
      expect(escapedNoExt.status).toBe(404)
    } finally {
      rmSync(outsideDir, { recursive: true, force: true })
    }
  })
})
