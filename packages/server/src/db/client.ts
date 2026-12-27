import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3/driver'
import { schema } from './schema.ts'

export type Database_ = BetterSQLite3Database<typeof schema>

const DEFAULT_URL = 'file:../../data/ccna.sqlite'

export function databaseUrl(): string {
  return process.env.CCNA_DB_URL ?? DEFAULT_URL
}

export function databasePath(url: string = databaseUrl()): string {
  return resolve(url.replace(/^file:/, ''))
}

export interface OpenDatabase {
  readonly sqlite: Database.Database
  readonly db: Database_
}

export function openDatabase(url: string = databaseUrl()): OpenDatabase {
  const path = databasePath(url)
  mkdirSync(dirname(path), { recursive: true })

  const sqlite = new Database(path)
  sqlite.pragma('journal_mode = WAL')
  sqlite.pragma('foreign_keys = ON')
  sqlite.pragma('busy_timeout = 5000')

  return { sqlite, db: drizzle(sqlite, { schema }) }
}
