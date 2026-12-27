import { openDatabase, databasePath } from '../db/client.ts'
import { ingestContent } from '../content/ingest.ts'

const { db, sqlite } = openDatabase()

try {
  const result = ingestContent(db)

  console.log(`database   ${databasePath()}`)
  console.log(`content    ${result.changed ? 'updated' : 'unchanged'}`)
  console.log(`hash       ${result.hash.slice(0, 16)}`)
  console.log(
    `rows       ${result.counts.domains} domains, ${result.counts.topics} topics, ` +
      `${result.counts.questions} questions, ${result.counts.cards} cards`,
  )
} finally {
  sqlite.close()
}
