import { Hono } from 'hono';
import { asc, count, eq, gt, lt } from 'drizzle-orm';
import { z } from 'zod';
import { cards as cardTable, reviewLog, srsCards } from "../db/schema.js";
import { reviewEntries } from "../review-entries.js";
import { createScheduler, persistableCard, restoreCard, retentionStats, reviewQueue, } from '@ccna/shared';
import { isRecord, readJsonBody } from "./body.js";
import { readPlanSettings } from "./settings.js";
import { formatZodIssues, nonNegativeMsSchema } from "./shared.js";
const DEFAULT_LIMIT = 20;
const queueSchema = z.object({
    limit: z
        .number()
        .int('limit must be an integer between 1 and 100')
        .min(1, 'limit must be an integer between 1 and 100')
        .max(100, 'limit must be an integer between 1 and 100')
        .default(DEFAULT_LIMIT),
});
const gradeSchema = z.object({
    grade: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)], {
        error: 'grade must be 0 (again), 1 (hard), 2 (good) or 3 (easy)',
    }),
    durationMs: nonNegativeMsSchema.default(0),
    mode: z.string().trim().min(1).max(40).default('review'),
});
function cardStateOrNew(row, now) {
    if (row === undefined)
        return createScheduler().emptyCard(now);
    return restoreCard(row.fsrsState);
}
export function reviewRoutes(db) {
    const route = new Hono();
    route.post('/reviews/queue', async (c) => {
        const body = await readJsonBody(c);
        if (!isRecord(body))
            return c.json({ error: 'invalid body' }, 400);
        const parsed = queueSchema.safeParse(body);
        if (!parsed.success) {
            return c.json({ error: formatZodIssues(parsed.error, 1)[0] ?? 'invalid queue request' }, 400);
        }
        const { limit } = parsed.data;
        const now = new Date();
        const srsByCard = new Map(db
            .select()
            .from(srsCards)
            .all()
            .map((r) => [r.cardId, r]));
        const allCards = db.select().from(cardTable).orderBy(asc(cardTable.id)).all();
        const cards = allCards.map((card) => {
            const state = cardStateOrNew(srsByCard.get(card.id), now);
            return {
                cardId: card.id,
                topicId: card.topicId,
                front: card.front,
                back: card.back,
                hint: card.hint,
                due: new Date(state.due),
                stability: state.stability,
                difficulty: state.difficulty,
                reps: state.reps,
                lapses: state.lapses,
                isNew: srsByCard.get(card.id) === undefined,
            };
        });
        const queue = reviewQueue(cards, { limit, now });
        return c.json({
            now: now.toISOString(),
            dueCount: cards.filter((card) => card.due.getTime() <= now.getTime()).length,
            queue: queue.map((card) => ({ ...card, due: card.due.toISOString() })),
        });
    });
    route.post('/reviews/:cardId/grade', async (c) => {
        const cardId = c.req.param('cardId');
        const body = await readJsonBody(c);
        if (!isRecord(body))
            return c.json({ error: 'invalid body' }, 400);
        const parsed = gradeSchema.safeParse(body);
        if (!parsed.success) {
            return c.json({ error: formatZodIssues(parsed.error, 1)[0] ?? 'invalid grade request' }, 400);
        }
        const grade = parsed.data.grade;
        const { durationMs, mode } = parsed.data;
        const card = db.select().from(cardTable).where(eq(cardTable.id, cardId)).get();
        if (card === undefined)
            return c.json({ error: 'card not found' }, 404);
        const now = new Date();
        const { targetRetention } = readPlanSettings(db);
        const scheduler = createScheduler({ desiredRetention: targetRetention });
        const srsRow = db.select().from(srsCards).where(eq(srsCards.cardId, cardId)).get();
        const state = cardStateOrNew(srsRow, now);
        const result = scheduler.grade(state, grade, now);
        const nowIso = now.toISOString();
        db.transaction((tx) => {
            tx.insert(reviewLog)
                .values({
                id: `review-${now.getTime().toString(36)}-${crypto.randomUUID().slice(0, 12)}`,
                cardId,
                ts: nowIso,
                grade,
                durationMs,
                mode,
                state: state.state,
                scheduledDays: state.scheduled_days,
                stability: result.card.stability,
                difficulty: result.card.difficulty,
            })
                .run();
            if (srsRow === undefined) {
                tx.insert(srsCards)
                    .values({
                    cardId,
                    fsrsState: persistableCard(result.card),
                    due: result.card.due.toISOString(),
                    stability: result.card.stability,
                    difficulty: result.card.difficulty,
                    reps: result.card.reps,
                    lapses: result.card.lapses,
                    source: 'fsrs-6',
                })
                    .run();
            }
            else {
                tx.update(srsCards)
                    .set({
                    fsrsState: persistableCard(result.card),
                    due: result.card.due.toISOString(),
                    stability: result.card.stability,
                    difficulty: result.card.difficulty,
                    reps: result.card.reps,
                    lapses: result.card.lapses,
                })
                    .where(eq(srsCards.cardId, cardId))
                    .run();
            }
        });
        return c.json({
            cardId,
            grade,
            due: result.card.due.toISOString(),
            stability: result.card.stability,
            difficulty: result.card.difficulty,
            reps: result.card.reps,
            lapses: result.card.lapses,
            state: result.card.state,
            scheduledDays: result.card.scheduled_days,
        });
    });
    route.get('/reviews/stats', (c) => {
        const now = new Date();
        const dueCount = db
            .select({ n: count() })
            .from(srsCards)
            .where(lt(srsCards.due, now.toISOString()))
            .get()?.n ?? 0;
        const totalCount = db.select({ n: count() }).from(srsCards).get()?.n ?? 0;
        const learned = db.select({ n: count() }).from(srsCards).where(gt(srsCards.reps, 0)).get()?.n ?? 0;
        const entries = reviewEntries(db);
        const stats = retentionStats(entries);
        return c.json({
            cards: {
                total: totalCount,
                due: dueCount,
                learned,
            },
            retention: stats.retention,
            totalReviews: stats.totalReviews,
            dueReviews: stats.dueReviews,
            remembered: stats.remembered,
            streakDays: stats.streakDays,
        });
    });
    return route;
}
//# sourceMappingURL=reviews.js.map