import { Hono } from 'hono';
import { count, eq } from 'drizzle-orm';
import { BACKUP_KIND, BACKUP_VERSION, backupSchema, } from '@ccna/shared';
import { attemptItems, attempts, cards, contentMeta, imports, labSessions, questions, reviewLog, settings, showSessions, srsCards, subnetSessions, topics, } from "../db/schema.js";
import { createBodyLimit, isRecord, readJsonBody } from "./body.js";
import { USER_CARD_FILTER, USER_QUESTION_FILTER, formatZodIssues } from "./shared.js";
/** Guards against a runaway upload before the JSON parser sees it. */
export const BACKUP_MAX_BYTES = 64 * 1024 * 1024;
function readContentHash(db) {
    const row = db
        .select()
        .from(contentMeta)
        .where(eq(contentMeta.key, 'content_hash'))
        .get();
    return row?.value ?? null;
}
/** Difficulty is stored as a plain integer; the backup pins it to 1..5. */
function toDifficulty(value) {
    const rounded = Math.round(value);
    if (rounded < 1)
        return 1;
    if (rounded > 5)
        return 5;
    return rounded;
}
/**
 * Serialises everything the app does not own: user cards and questions, the
 * full FSRS state, the review log, attempts with their items, import history
 * and settings. Shipped content is not included, it ships with the app.
 */
export function buildBackup(db) {
    return {
        kind: BACKUP_KIND,
        version: BACKUP_VERSION,
        exportedAt: new Date().toISOString(),
        contentHash: readContentHash(db),
        settings: Object.fromEntries(db
            .select()
            .from(settings)
            .all()
            .map((row) => [row.key, row.value])),
        imports: db.select().from(imports).all(),
        cards: db
            .select()
            .from(cards)
            .where(USER_CARD_FILTER)
            .all()
            .map((row) => ({
            id: row.id,
            topicId: row.topicId,
            front: row.front,
            back: row.back,
            hint: row.hint,
            source: row.source,
        })),
        questions: db
            .select()
            .from(questions)
            .where(USER_QUESTION_FILTER)
            .all()
            .map((row) => ({
            id: row.id,
            topicId: row.topicId,
            type: row.type,
            stem: row.stem,
            options: row.options,
            correct: row.correct,
            explanation: row.explanation,
            difficulty: toDifficulty(row.difficulty),
            tags: row.tags,
            source: row.source,
        })),
        srsCards: db.select().from(srsCards).all(),
        reviewLog: db.select().from(reviewLog).all(),
        attempts: db.select().from(attempts).all(),
        attemptItems: db
            .select()
            .from(attemptItems)
            .all()
            .map((row) => ({
            id: row.id,
            attemptId: row.attemptId,
            itemIndex: row.itemIndex,
            source: row.source,
            questionId: row.questionId,
            type: row.type,
            stem: row.stem,
            options: row.options,
            correct: row.correct,
            explanation: row.explanation,
            difficulty: toDifficulty(row.difficulty),
            domainId: row.domainId,
            topicId: row.topicId,
            tags: row.tags,
            chosen: row.chosen,
            correctFlag: row.correctFlag,
            timeMs: row.timeMs,
            flagged: row.flagged,
        })),
        subnetSessions: db
            .select()
            .from(subnetSessions)
            .all()
            .map((row) => ({
            id: row.id,
            ts: row.ts,
            type: row.type,
            difficulty: toDifficulty(row.difficulty),
            seed: row.seed,
            score: row.score,
            durationMs: row.durationMs,
        })),
        showSessions: db
            .select()
            .from(showSessions)
            .all()
            .map((row) => ({
            id: row.id,
            ts: row.ts,
            type: row.type,
            difficulty: toDifficulty(row.difficulty),
            seed: row.seed,
            score: row.score,
            durationMs: row.durationMs,
        })),
        labSessions: db.select().from(labSessions).all(),
    };
}
function countRows(db, table, filter) {
    const query = db.select({ n: count() }).from(table);
    return (filter === undefined ? query : query.where(filter)).get()?.n ?? 0;
}
function countBackup(db) {
    return {
        settings: countRows(db, settings),
        imports: countRows(db, imports),
        cards: countRows(db, cards, USER_CARD_FILTER),
        questions: countRows(db, questions, USER_QUESTION_FILTER),
        srsCards: countRows(db, srsCards),
        reviewLog: countRows(db, reviewLog),
        attempts: countRows(db, attempts),
        attemptItems: countRows(db, attemptItems),
        subnetSessions: countRows(db, subnetSessions),
        showSessions: countRows(db, showSessions),
        labSessions: countRows(db, labSessions),
    };
}
/**
 * Restores a backup in one transaction. Rows that point at content this build
 * does not have (a topic or card that moved) or that collide with shipped
 * `original` items are dropped and reported, so shipped curriculum stays intact.
 */
export function restoreBackup(db, backup, mode = 'replace') {
    const skipped = db.transaction((tx) => {
        const knownTopicIds = new Set(tx
            .select({ id: topics.id })
            .from(topics)
            .all()
            .map((row) => row.id));
        const originalCardIds = new Set(tx
            .select({ id: cards.id })
            .from(cards)
            .where(eq(cards.source, 'original'))
            .all()
            .map((row) => row.id));
        const originalQuestionIds = new Set(tx
            .select({ id: questions.id })
            .from(questions)
            .where(eq(questions.source, 'original'))
            .all()
            .map((row) => row.id));
        const usableCards = backup.cards.filter((card) => knownTopicIds.has(card.topicId) && !originalCardIds.has(card.id));
        const usableQuestions = backup.questions.filter((question) => knownTopicIds.has(question.topicId) && !originalQuestionIds.has(question.id));
        // Progress rows may only point at cards that survive the restore: the shipped
        // ones plus the ones this backup brings back. In `merge` the cards already in
        // the database are kept too.
        const survivingCardIds = new Set(originalCardIds);
        for (const card of usableCards)
            survivingCardIds.add(card.id);
        if (mode === 'merge') {
            for (const row of tx.select({ id: cards.id }).from(cards).all()) {
                survivingCardIds.add(row.id);
            }
        }
        const usableSrs = backup.srsCards.filter((row) => survivingCardIds.has(row.cardId));
        const usableLog = backup.reviewLog.filter((row) => survivingCardIds.has(row.cardId));
        const attemptIds = new Set(backup.attempts.map((attempt) => attempt.id));
        if (mode === 'merge') {
            for (const row of tx.select({ id: attempts.id }).from(attempts).all()) {
                attemptIds.add(row.id);
            }
        }
        const usableItems = backup.attemptItems.filter((item) => attemptIds.has(item.attemptId));
        if (mode === 'replace') {
            tx.delete(attemptItems).run();
            tx.delete(attempts).run();
            tx.delete(reviewLog).run();
            tx.delete(srsCards).run();
            tx.delete(subnetSessions).run();
            tx.delete(showSessions).run();
            tx.delete(labSessions).run();
            tx.delete(imports).run();
            tx.delete(cards).where(USER_CARD_FILTER).run();
            tx.delete(questions).where(USER_QUESTION_FILTER).run();
            tx.delete(settings).run();
        }
        for (const card of usableCards) {
            tx.insert(cards)
                .values({
                id: card.id,
                topicId: card.topicId,
                front: card.front,
                back: card.back,
                hint: card.hint,
                source: card.source,
            })
                .onConflictDoUpdate({
                target: cards.id,
                set: {
                    topicId: card.topicId,
                    front: card.front,
                    back: card.back,
                    hint: card.hint,
                    source: card.source,
                },
            })
                .run();
        }
        for (const question of usableQuestions) {
            tx.insert(questions)
                .values({
                id: question.id,
                topicId: question.topicId,
                type: question.type,
                stem: question.stem,
                options: question.options,
                correct: question.correct,
                explanation: question.explanation,
                difficulty: question.difficulty,
                tags: question.tags,
                source: question.source,
            })
                .onConflictDoUpdate({
                target: questions.id,
                set: {
                    topicId: question.topicId,
                    type: question.type,
                    stem: question.stem,
                    options: question.options,
                    correct: question.correct,
                    explanation: question.explanation,
                    difficulty: question.difficulty,
                    tags: question.tags,
                    source: question.source,
                },
            })
                .run();
        }
        for (const row of backup.imports) {
            tx.insert(imports)
                .values(row)
                .onConflictDoUpdate({ target: imports.id, set: { ...row } })
                .run();
        }
        for (const row of usableSrs) {
            tx.insert(srsCards)
                .values(row)
                .onConflictDoUpdate({ target: srsCards.cardId, set: { ...row } })
                .run();
        }
        for (const row of usableLog) {
            tx.insert(reviewLog)
                .values(row)
                .onConflictDoUpdate({ target: reviewLog.id, set: { ...row } })
                .run();
        }
        for (const row of backup.attempts) {
            tx.insert(attempts)
                .values(row)
                .onConflictDoUpdate({ target: attempts.id, set: { ...row } })
                .run();
        }
        for (const row of usableItems) {
            tx.insert(attemptItems)
                .values(row)
                .onConflictDoUpdate({ target: attemptItems.id, set: { ...row } })
                .run();
        }
        for (const row of backup.subnetSessions ?? []) {
            tx.insert(subnetSessions)
                .values(row)
                .onConflictDoUpdate({ target: subnetSessions.id, set: { ...row } })
                .run();
        }
        for (const row of backup.showSessions ?? []) {
            tx.insert(showSessions)
                .values(row)
                .onConflictDoUpdate({ target: showSessions.id, set: { ...row } })
                .run();
        }
        for (const row of backup.labSessions ?? []) {
            tx.insert(labSessions)
                .values(row)
                .onConflictDoUpdate({ target: labSessions.id, set: { ...row } })
                .run();
        }
        for (const [key, value] of Object.entries(backup.settings)) {
            tx.insert(settings)
                .values({ key, value })
                .onConflictDoUpdate({ target: settings.key, set: { value } })
                .run();
        }
        return {
            cards: backup.cards.length - usableCards.length,
            questions: backup.questions.length - usableQuestions.length,
            srsCards: backup.srsCards.length - usableSrs.length,
            reviewLog: backup.reviewLog.length - usableLog.length,
            attemptItems: backup.attemptItems.length - usableItems.length,
        };
    });
    return {
        mode,
        counts: countBackup(db),
        skipped,
        contentHashMatches: readContentHash(db) === backup.contentHash,
    };
}
export function backupRoutes(db) {
    const app = new Hono();
    app.post('/backup/export', (c) => c.json(buildBackup(db)));
    app.post('/backup/import', createBodyLimit(BACKUP_MAX_BYTES), async (c) => {
        const body = await readJsonBody(c);
        if (!isRecord(body)) {
            return c.json({ error: 'invalid request body' }, 400);
        }
        if (body.mode !== undefined && body.mode !== 'replace' && body.mode !== 'merge') {
            return c.json({ error: 'mode must be "replace" or "merge"' }, 400);
        }
        const mode = body.mode ?? 'replace';
        const candidate = 'backup' in body ? body.backup : body;
        const parsed = backupSchema.safeParse(candidate);
        if (!parsed.success) {
            return c.json({ error: 'invalid backup file', issues: formatZodIssues(parsed.error, 20) }, 400);
        }
        const result = restoreBackup(db, parsed.data, mode);
        return c.json({ ok: true, ...result });
    });
    return app;
}
//# sourceMappingURL=backup.js.map