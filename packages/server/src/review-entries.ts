import { desc } from 'drizzle-orm'
import type { ReviewEntry } from '@ccna/shared'
import type { Database_ } from './db/client.ts'
import { reviewLog } from './db/schema.ts'

/** Maps `review_log` rows to the pure ReviewEntry shape shared SRS stats expect. */
export function reviewEntries(db: Database_): ReviewEntry[] {
  return db
    .select()
    .from(reviewLog)
    .orderBy(desc(reviewLog.ts))
    .all()
    .map((row) => ({
      cardId: row.cardId,
      ts: new Date(row.ts),
      rating: (row.grade + 1) as ReviewEntry['rating'],
      state: row.state,
      scheduledDays: row.scheduledDays,
      durationMs: row.durationMs,
      mode: row.mode,
    }))
}
