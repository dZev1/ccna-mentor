import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { openDatabase } from './client.ts'

const here = dirname(fileURLToPath(import.meta.url))
const migrationsFolder = resolve(here, '../../drizzle')

export function runMigrations(): void {
  const { db, sqlite } = openDatabase()
  try {
    migrate(db, { migrationsFolder })
  } finally {
    sqlite.close()
  }
}

const isDirectRun =
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))

if (isDirectRun) {
  runMigrations()
  console.log('migrations applied')
}
