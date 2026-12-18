import { Hono } from 'hono';
import { asc, count, eq } from 'drizzle-orm';
import { cardInputSchema, questionInputSchema, } from '@ccna/shared';
import { cards, questions, topics } from "../db/schema.js";
import { isRecord, readJsonBody } from "./body.js";
import { USER_CARD_FILTER, USER_QUESTION_FILTER, formatZodIssues, slugify, } from "./shared.js";
function slug(value) {
    return slugify(value, { maxLength: 40, fallback: 'sin-titulo' });
}
function topicExists(db, topicId) {
    return (db.select({ id: topics.id }).from(topics).where(eq(topics.id, topicId)).get() !==
        undefined);
}
/** `edit-<slug>`, with a numeric suffix when the slug is taken. */
function uniqueCardId(db, front) {
    const base = `edit-${slug(front)}`;
    let candidate = base;
    let suffix = 2;
    while (db.select({ id: cards.id }).from(cards).where(eq(cards.id, candidate)).get() !==
        undefined) {
        candidate = `${base}-${suffix}`;
        suffix += 1;
    }
    return candidate;
}
function uniqueQuestionId(db, stem) {
    const base = `edit-${slug(stem)}`;
    let candidate = base;
    let suffix = 2;
    while (db
        .select({ id: questions.id })
        .from(questions)
        .where(eq(questions.id, candidate))
        .get() !== undefined) {
        candidate = `${base}-${suffix}`;
        suffix += 1;
    }
    return candidate;
}
/**
 * CRUD for the material the user owns: imported and authored cards and
 * questions. Shipped content stays read-only, it is edited in
 * `packages/content` and ships with the app.
 */
export function editorRoutes(db) {
    const app = new Hono();
    app.get('/editor/content', (c) => {
        const cardRows = db
            .select()
            .from(cards)
            .where(USER_CARD_FILTER)
            .orderBy(asc(cards.id))
            .all();
        const questionRows = db
            .select()
            .from(questions)
            .where(USER_QUESTION_FILTER)
            .orderBy(asc(questions.id))
            .all();
        return c.json({
            cards: cardRows,
            questions: questionRows,
            counts: {
                cards: cardRows.length,
                importedCards: cardRows.filter((row) => row.source === 'imported').length,
                customCards: cardRows.filter((row) => row.source === 'custom').length,
                questions: questionRows.length,
                shippedCards: db.select({ n: count() }).from(cards).where(eq(cards.source, 'original')).get()
                    ?.n ?? 0,
                shippedQuestions: db
                    .select({ n: count() })
                    .from(questions)
                    .where(eq(questions.source, 'original'))
                    .get()?.n ?? 0,
            },
        });
    });
    app.post('/editor/cards', async (c) => {
        const body = await readJsonBody(c);
        if (!isRecord(body))
            return c.json({ error: 'invalid body' }, 400);
        const parsed = cardInputSchema.safeParse(body);
        if (!parsed.success) {
            return c.json({ error: 'invalid card', issues: formatZodIssues(parsed.error) }, 400);
        }
        const input = parsed.data;
        if (!topicExists(db, input.topicId)) {
            return c.json({ error: `unknown topic "${input.topicId}"` }, 400);
        }
        const id = uniqueCardId(db, input.front);
        db.insert(cards)
            .values({
            id,
            topicId: input.topicId,
            front: input.front,
            back: input.back,
            hint: input.hint ?? null,
            source: 'custom',
        })
            .run();
        return c.json({ card: db.select().from(cards).where(eq(cards.id, id)).get() }, 201);
    });
    app.put('/editor/cards/:id', async (c) => {
        const id = c.req.param('id');
        const existing = db.select().from(cards).where(eq(cards.id, id)).get();
        if (existing === undefined)
            return c.json({ error: 'card not found' }, 404);
        if (existing.source === 'original') {
            return c.json({ error: 'shipped cards are read-only; edit packages/content instead' }, 409);
        }
        const body = await readJsonBody(c);
        if (!isRecord(body))
            return c.json({ error: 'invalid body' }, 400);
        const parsed = cardInputSchema.safeParse(body);
        if (!parsed.success) {
            return c.json({ error: 'invalid card', issues: formatZodIssues(parsed.error) }, 400);
        }
        const input = parsed.data;
        if (!topicExists(db, input.topicId)) {
            return c.json({ error: `unknown topic "${input.topicId}"` }, 400);
        }
        db.update(cards)
            .set({
            topicId: input.topicId,
            front: input.front,
            back: input.back,
            hint: input.hint ?? null,
        })
            .where(eq(cards.id, id))
            .run();
        return c.json({ card: db.select().from(cards).where(eq(cards.id, id)).get() });
    });
    app.delete('/editor/cards/:id', (c) => {
        const id = c.req.param('id');
        const existing = db.select().from(cards).where(eq(cards.id, id)).get();
        if (existing === undefined)
            return c.json({ error: 'card not found' }, 404);
        if (existing.source === 'original') {
            return c.json({ error: 'shipped cards are read-only' }, 409);
        }
        db.delete(cards).where(eq(cards.id, id)).run();
        return c.json({ ok: true, id });
    });
    app.post('/editor/questions', async (c) => {
        const body = await readJsonBody(c);
        if (!isRecord(body))
            return c.json({ error: 'invalid body' }, 400);
        const parsed = questionInputSchema.safeParse(body);
        if (!parsed.success) {
            return c.json({ error: 'invalid question', issues: formatZodIssues(parsed.error) }, 400);
        }
        const input = parsed.data;
        if (!topicExists(db, input.topicId)) {
            return c.json({ error: `unknown topic "${input.topicId}"` }, 400);
        }
        const id = uniqueQuestionId(db, input.stem);
        db.insert(questions)
            .values({
            id,
            topicId: input.topicId,
            type: input.type,
            stem: input.stem,
            options: input.options,
            correct: input.correct,
            explanation: input.explanation,
            difficulty: input.difficulty,
            tags: input.tags,
            source: 'custom',
        })
            .run();
        return c.json({ question: db.select().from(questions).where(eq(questions.id, id)).get() }, 201);
    });
    app.put('/editor/questions/:id', async (c) => {
        const id = c.req.param('id');
        const existing = db.select().from(questions).where(eq(questions.id, id)).get();
        if (existing === undefined)
            return c.json({ error: 'question not found' }, 404);
        if (existing.source === 'original') {
            return c.json({ error: 'shipped questions are read-only; edit packages/content instead' }, 409);
        }
        const body = await readJsonBody(c);
        if (!isRecord(body))
            return c.json({ error: 'invalid body' }, 400);
        const parsed = questionInputSchema.safeParse(body);
        if (!parsed.success) {
            return c.json({ error: 'invalid question', issues: formatZodIssues(parsed.error) }, 400);
        }
        const input = parsed.data;
        if (!topicExists(db, input.topicId)) {
            return c.json({ error: `unknown topic "${input.topicId}"` }, 400);
        }
        db.update(questions)
            .set({
            topicId: input.topicId,
            type: input.type,
            stem: input.stem,
            options: input.options,
            correct: input.correct,
            explanation: input.explanation,
            difficulty: input.difficulty,
            tags: input.tags,
        })
            .where(eq(questions.id, id))
            .run();
        return c.json({
            question: db.select().from(questions).where(eq(questions.id, id)).get(),
        });
    });
    app.delete('/editor/questions/:id', (c) => {
        const id = c.req.param('id');
        const existing = db.select().from(questions).where(eq(questions.id, id)).get();
        if (existing === undefined)
            return c.json({ error: 'question not found' }, 404);
        if (existing.source === 'original') {
            return c.json({ error: 'shipped questions are read-only' }, 409);
        }
        db.delete(questions).where(eq(questions.id, id)).run();
        return c.json({ ok: true, id });
    });
    return app;
}
//# sourceMappingURL=editor.js.map