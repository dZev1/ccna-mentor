import { desc } from 'drizzle-orm';
import { reviewLog } from "./db/schema.js";
/** Maps `review_log` rows to the pure ReviewEntry shape shared SRS stats expect. */
export function reviewEntries(db) {
    return db
        .select()
        .from(reviewLog)
        .orderBy(desc(reviewLog.ts))
        .all()
        .map((row) => ({
        cardId: row.cardId,
        ts: new Date(row.ts),
        rating: (row.grade + 1),
        state: row.state,
        scheduledDays: row.scheduledDays,
        durationMs: row.durationMs,
        mode: row.mode,
    }));
}
//# sourceMappingURL=review-entries.js.map