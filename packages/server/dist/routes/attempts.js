import { Hono } from 'hono';
import { and, asc, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { attemptItems, attempts } from "../db/schema.js";
import { DifficultySchema, buildAttempt, markAnswer, scoreAttempt, } from '@ccna/shared';
import { buildPool, loadDomainWeights, toAttemptItem } from "./attempts-pool.js";
import { isRecord, readJsonBody } from "./body.js";
import { readPlanSettings } from "./settings.js";
import { formatZodIssues, nonNegativeMsSchema, seedSchema } from "./shared.js";
export { buildPool } from "./attempts-pool.js";
const createAttemptSchema = z.object({
    kind: z.enum(['practice', 'exam']).default('exam'),
    count: z
        .number()
        .int('count must be an integer between 1 and 200')
        .min(1, 'count must be an integer between 1 and 200')
        .max(200, 'count must be an integer between 1 and 200')
        .default(100),
    cutoff: z.number().int().min(0).max(1000).optional(),
    seed: seedSchema.optional(),
    domainIds: z.array(z.string().min(1)).min(1, 'domainIds must be non-empty').optional(),
    topicIds: z.array(z.string().min(1)).min(1, 'topicIds must be non-empty').optional(),
    difficulty: DifficultySchema.optional(),
});
const answerAttemptSchema = z.object({
    index: z.number().int('index must be a non-negative integer').min(0),
    chosen: z.array(z.string()),
    timeMs: nonNegativeMsSchema.default(0),
    flagged: z.boolean().default(false),
});
function attemptIdFor(seed) {
    return `attempt-${seed}-${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;
}
export function attemptRoutes(db) {
    const route = new Hono();
    route.post('/attempts', async (c) => {
        const body = await readJsonBody(c);
        if (!isRecord(body))
            return c.json({ error: 'invalid body' }, 400);
        const parsed = createAttemptSchema.safeParse(body);
        if (!parsed.success) {
            return c.json({ error: formatZodIssues(parsed.error, 1)[0] ?? 'invalid attempt request' }, 400);
        }
        const { kind, count, domainIds, topicIds, difficulty } = parsed.data;
        const cutoff = parsed.data.cutoff ?? readPlanSettings(db).passThreshold;
        const seed = parsed.data.seed ?? `seed-${Date.now()}`;
        const weightByDomain = loadDomainWeights(db);
        const pool = buildPool(db, seed, domainIds, { topicIds, difficulty });
        if (pool.length === 0) {
            return c.json({ error: 'no questions available for the requested scope' }, 400);
        }
        const id = attemptIdFor(seed);
        const startedAt = new Date().toISOString();
        const session = buildAttempt({
            pool,
            config: { kind, count, cutoff, weightByDomain },
            seed,
            id,
            startedAt: 0,
        });
        db.transaction((tx) => {
            tx.insert(attempts)
                .values({
                id,
                kind,
                seed,
                count: session.items.length,
                cutoff,
                startedAt,
            })
                .run();
            tx.insert(attemptItems)
                .values(session.items.map((item, index) => ({
                id: `${id}:${index}`,
                attemptId: id,
                itemIndex: index,
                source: (item.question.id.startsWith('authored:')
                    ? 'authored'
                    : 'generated'),
                questionId: item.question.id,
                type: item.question.type,
                stem: item.question.stem,
                options: [...item.question.options],
                correct: [...item.question.correct],
                explanation: item.question.explanation,
                difficulty: item.question.difficulty,
                domainId: item.question.domainId,
                topicId: item.question.topicId,
                tags: [...item.question.tags],
                chosen: null,
                correctFlag: null,
                timeMs: null,
                flagged: 0,
            })))
                .run();
        });
        return c.json({
            id,
            kind,
            seed,
            count: session.items.length,
            startedAt,
            items: session.items.map((item, index) => ({
                index,
                question: {
                    id: item.question.id,
                    type: item.question.type,
                    stem: item.question.stem,
                    options: item.question.options,
                    difficulty: item.question.difficulty,
                    topicId: item.question.topicId,
                    domainId: item.question.domainId,
                },
            })),
        });
    });
    route.post('/attempts/:id/answer', async (c) => {
        const id = c.req.param('id');
        const body = await readJsonBody(c);
        if (!isRecord(body))
            return c.json({ error: 'invalid body' }, 400);
        const parsed = answerAttemptSchema.safeParse(body);
        if (!parsed.success) {
            return c.json({ error: formatZodIssues(parsed.error, 1)[0] ?? 'invalid answer request' }, 400);
        }
        const { index, chosen, timeMs, flagged } = parsed.data;
        const row = db
            .select()
            .from(attemptItems)
            .where(and(eq(attemptItems.attemptId, id), eq(attemptItems.itemIndex, index)))
            .get();
        if (row === undefined)
            return c.json({ error: 'item not found' }, 404);
        const attempt = db.select().from(attempts).where(eq(attempts.id, id)).get();
        if (attempt === undefined)
            return c.json({ error: 'attempt not found' }, 404);
        if (attempt.finishedAt !== null) {
            return c.json({ error: 'attempt already finished' }, 409);
        }
        const allowed = new Set(row.options.map((o) => o.id));
        if (!chosen.every((oid) => allowed.has(oid))) {
            return c.json({ error: 'chosen contains an unknown option id' }, 400);
        }
        const item = toAttemptItem(row);
        if (item === undefined)
            throw new Error(`cannot reconstruct item ${id}:${index}`);
        const correct = markAnswer(item, chosen, timeMs);
        db.update(attemptItems)
            .set({
            chosen,
            correctFlag: correct ? 1 : 0,
            timeMs,
            flagged: flagged ? 1 : 0,
        })
            .where(eq(attemptItems.id, row.id))
            .run();
        return c.json({
            itemIndex: index,
            correct,
            ...(attempt.kind === 'practice'
                ? { correctAnswer: [...row.correct], explanation: row.explanation }
                : {}),
        });
    });
    route.post('/attempts/:id/finish', async (c) => {
        const id = c.req.param('id');
        const attempt = db.select().from(attempts).where(eq(attempts.id, id)).get();
        if (attempt === undefined)
            return c.json({ error: 'attempt not found' }, 404);
        const rows = db
            .select()
            .from(attemptItems)
            .where(eq(attemptItems.attemptId, id))
            .orderBy(asc(attemptItems.itemIndex))
            .all();
        if (attempt.finishedAt !== null) {
            return c.json({
                count: rows.length,
                correct: rows.filter((row) => row.correctFlag === 1).length,
                answered: rows.filter((row) => row.chosen !== null).length,
                scaledScore: attempt.scaledScore ?? 300,
                rawScore: attempt.rawScore ?? 0,
                passed: attempt.passed === 1,
                cutoff: attempt.cutoff,
                breakdown: attempt.breakdown ?? [],
                items: rows.map((row) => ({
                    index: row.itemIndex,
                    chosen: row.chosen,
                    correct: row.chosen === null ? null : row.correctFlag === 1,
                    explanation: row.explanation,
                })),
            });
        }
        const items = [];
        for (const row of rows) {
            const item = toAttemptItem(row);
            if (item === undefined)
                continue;
            items.push(item);
        }
        const weightByDomain = loadDomainWeights(db);
        const result = scoreAttempt(items, { weightByDomain, cutoff: attempt.cutoff });
        const finishedAt = new Date().toISOString();
        db.update(attempts)
            .set({
            finishedAt,
            durationMs: Math.max(0, Date.now() - new Date(attempt.startedAt).getTime()),
            rawScore: result.rawScore,
            scaledScore: result.scaledScore,
            passed: result.passed ? 1 : 0,
            breakdown: result.withDomain.map((d) => ({ ...d })),
        })
            .where(eq(attempts.id, id))
            .run();
        return c.json({
            count: result.count,
            correct: result.correct,
            answered: items.filter((item) => item.chosen !== null).length,
            scaledScore: result.scaledScore,
            rawScore: result.rawScore,
            passed: result.passed,
            cutoff: result.cutoff,
            breakdown: result.withDomain.map((d) => ({ ...d })),
            items: items.map((item) => ({
                index: item.index,
                chosen: item.chosen,
                correct: item.correct,
                explanation: item.question.explanation,
            })),
        });
    });
    route.get('/attempts', (c) => {
        const raw = c.req.query('limit');
        const limit = typeof raw === 'string' && /^\d+$/.test(raw) ? Number(raw) : 20;
        const rows = db
            .select()
            .from(attempts)
            .orderBy(desc(attempts.startedAt))
            .limit(Math.max(1, Math.min(limit, 100)))
            .all();
        return c.json({
            attempts: rows.map((a) => ({
                id: a.id,
                kind: a.kind,
                count: a.count,
                scaledScore: a.scaledScore,
                passed: a.passed === 1,
                startedAt: a.startedAt,
                finishedAt: a.finishedAt,
            })),
        });
    });
    route.get('/attempts/:id/review', (c) => {
        const id = c.req.param('id');
        const attempt = db.select().from(attempts).where(eq(attempts.id, id)).get();
        if (attempt === undefined)
            return c.json({ error: 'attempt not found' }, 404);
        const rows = db
            .select()
            .from(attemptItems)
            .where(eq(attemptItems.attemptId, id))
            .orderBy(asc(attemptItems.itemIndex))
            .all();
        return c.json({
            id,
            kind: attempt.kind,
            count: attempt.count,
            scaledScore: attempt.scaledScore,
            breakdown: attempt.breakdown ?? [],
            items: rows.map((row) => ({
                index: row.itemIndex,
                source: row.source,
                questionId: row.questionId,
                type: row.type,
                stem: row.stem,
                options: row.options,
                correct: row.correct,
                chosen: row.chosen,
                isCorrect: row.correctFlag === 1,
                explanation: row.explanation,
                timeMs: row.timeMs,
                flagged: row.flagged === 1,
            })),
        });
    });
    return route;
}
//# sourceMappingURL=attempts.js.map