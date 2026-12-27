import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  SHOW_OPTION_IDS,
  solveShowExercise,
  type ShowExercise,
  type ShowStats,
  type ShowValidationResult,
} from '@ccna/shared'
import { openDatabase, type Database_ } from '../src/db/client.ts'
import { runMigrations } from '../src/db/migrate.ts'
import { showSessions } from '../src/db/schema.ts'
import { createApp } from '../src/index.ts'

let url: string
let db: Database_
let sqlite: ReturnType<typeof openDatabase>['sqlite']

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

beforeEach(() => {
  url = `file:${join(tmpdir(), `ccna-show-test-${crypto.randomUUID()}.sqlite`)}`
  runMigrationsAt(url)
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

function jsonPost(path: string, body: unknown): Request {
  return new Request(`http://localhost${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

describe('http api / show', () => {
  it('generates deterministic answer-free exercises', async () => {
    const app = createApp(db, 'test.sqlite', '9.9.9')

    const firstRes = await app.request(
      jsonPost('/api/show/exercise', {
        type: 'ip-route',
        difficulty: 3,
        seed: 'route-seed-1',
      }),
    )
    expect(firstRes.status).toBe(200)
    const first = (await firstRes.json()) as Record<string, unknown>

    expect('correctOptionId' in first).toBe(false)
    expect('explanation' in first).toBe(false)
    expect('highlightLines' in first).toBe(false)
    expect(first.type).toBe('ip-route')
    expect(first.resolvedType).toBe('ip-route')
    expect(first.command).toBe('show ip route')

    const secondRes = await app.request(
      jsonPost('/api/show/exercise', {
        type: 'ip-route',
        difficulty: 3,
        seed: 'route-seed-1',
      }),
    )
    expect(secondRes.status).toBe(200)
    expect((await secondRes.json()) as unknown).toEqual(first)
  })

  it('validates answers, persists rows in SQLite, and attributes mixed drills to concrete resolvedType', async () => {
    const app = createApp(db, 'test.sqlite', '9.9.9')

    const emptyStatsRes = await app.request('/api/show/stats')
    expect(emptyStatsRes.status).toBe(200)
    expect((await emptyStatsRes.json()) as ShowStats).toEqual({
      totals: { attempted: 0, correct: 0 },
      byType: {},
    })

    const mixedRes = await app.request(
      jsonPost('/api/show/exercise', {
        type: 'mixed',
        difficulty: 4,
        seed: 'mixed-seed-42',
      }),
    )
    expect(mixedRes.status).toBe(200)
    const mixedExercise = (await mixedRes.json()) as ShowExercise
    const solvedMixed = solveShowExercise({
      type: 'mixed',
      difficulty: 4,
      seed: 'mixed-seed-42',
    })
    expect(mixedExercise.resolvedType).toBe(solvedMixed.exercise.resolvedType)

    const correctRes = await app.request(
      jsonPost('/api/show/validate', {
        type: mixedExercise.type,
        difficulty: mixedExercise.difficulty,
        seed: mixedExercise.seed,
        chosen: solvedMixed.correctOptionId,
        durationMs: 4250.4,
      }),
    )
    expect(correctRes.status).toBe(200)
    const correctBody = (await correctRes.json()) as ShowValidationResult
    expect(correctBody.correct).toBe(true)
    expect(correctBody.correctOptionId).toBe(solvedMixed.correctOptionId)
    expect(correctBody.resolvedType).toBe(solvedMixed.exercise.resolvedType)
    expect(correctBody.highlightLines).toEqual(solvedMixed.highlightLines)
    expect(correctBody.explanation.length).toBeGreaterThan(10)

    const wrongOption = SHOW_OPTION_IDS.find((id) => id !== solvedMixed.correctOptionId)
    if (wrongOption === undefined) throw new Error('expected a wrong option id')

    const wrongRes = await app.request(
      jsonPost('/api/show/validate', {
        type: 'access-lists',
        difficulty: 2,
        seed: 'acl-seed-7',
        chosen:
          SHOW_OPTION_IDS.find(
            (id) =>
              id !==
              solveShowExercise({
                type: 'access-lists',
                difficulty: 2,
                seed: 'acl-seed-7',
              }).correctOptionId,
          ) ?? wrongOption,
        durationMs: 3100,
      }),
    )
    expect(wrongRes.status).toBe(200)
    const wrongBody = (await wrongRes.json()) as ShowValidationResult
    expect(wrongBody.correct).toBe(false)
    expect(wrongBody.resolvedType).toBe('access-lists')

    const persisted = db.select().from(showSessions).all()
    expect(persisted).toHaveLength(2)
    expect(persisted[0]?.type).toBe(solvedMixed.exercise.resolvedType)
    expect(persisted[0]?.score).toBe(1)
    expect(persisted[0]?.durationMs).toBe(4250)
    expect(persisted[1]?.type).toBe('access-lists')
    expect(persisted[1]?.score).toBe(0)

    const statsRes = await app.request('/api/show/stats')
    expect(statsRes.status).toBe(200)
    const stats = (await statsRes.json()) as ShowStats
    expect(stats.totals).toEqual({ attempted: 2, correct: 1 })
    expect('mixed' in stats.byType).toBe(false)
    if (solvedMixed.exercise.resolvedType === 'access-lists') {
      expect(stats.byType['access-lists']).toEqual({ attempted: 2, correct: 1 })
    } else {
      expect(stats.byType[solvedMixed.exercise.resolvedType]).toEqual({
        attempted: 1,
        correct: 1,
      })
      expect(stats.byType['access-lists']).toEqual({ attempted: 1, correct: 0 })
    }
  })

  it('rejects malformed exercise and validation requests with 400', async () => {
    const app = createApp(db, 'test.sqlite', '9.9.9')

    const badExerciseCases: unknown[] = [
      null,
      { type: 'invalid-cmd', difficulty: 2, seed: 'x' },
      { type: 'ip-route', difficulty: 0, seed: 'x' },
      { type: 'ip-route', difficulty: 6, seed: 'x' },
      { type: 'ip-route', difficulty: 2, seed: '' },
    ]
    for (const payload of badExerciseCases) {
      const res = await app.request(jsonPost('/api/show/exercise', payload))
      expect(res.status).toBe(400)
    }

    const badValidateCases: unknown[] = [
      null,
      { type: 'ip-route', difficulty: 2, seed: 'x', chosen: 'e' },
      { type: 'ip-route', difficulty: 2, seed: '', chosen: 'a' },
      { type: 'ip-route', difficulty: 9, seed: 'x', chosen: 'a' },
      { type: 'ip-route', difficulty: 2, seed: 'x', chosen: 'a', durationMs: -1 },
    ]
    for (const payload of badValidateCases) {
      const res = await app.request(jsonPost('/api/show/validate', payload))
      expect(res.status).toBe(400)
    }
  })
})
