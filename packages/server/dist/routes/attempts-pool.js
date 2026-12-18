import { generators, topics as contentTopics } from '@ccna/content';
import { createRng, } from '@ccna/shared';
import { domains, questions, topics } from "../db/schema.js";
const GENERATED_DRAWS = 12;
export function loadDomainWeights(db) {
    const result = {};
    for (const row of db.select().from(domains).all()) {
        result[row.id] = row.weight;
    }
    return result;
}
export function buildPool(db, seed, domainIds, options) {
    const pool = [];
    const domainFilter = domainIds === undefined ? null : new Set(domainIds);
    const topicFilter = options?.topicIds === undefined ? null : new Set(options.topicIds);
    const difficultyFilter = options?.difficulty ?? null;
    const seenStems = new Set();
    const topicById = new Map(db
        .select()
        .from(topics)
        .all()
        .map((t) => [t.id, t]));
    for (const question of db.select().from(questions).all()) {
        const topic = topicById.get(question.topicId);
        if (topic === undefined)
            continue;
        if (domainFilter !== null && !domainFilter.has(topic.domainId))
            continue;
        if (topicFilter !== null && !topicFilter.has(topic.id))
            continue;
        if (difficultyFilter !== null && question.difficulty !== difficultyFilter)
            continue;
        const stem = stemKey(question.stem);
        if (seenStems.has(stem))
            continue;
        seenStems.add(stem);
        pool.push({
            id: `authored:${question.id}`,
            domainId: topic.domainId,
            topicId: question.topicId,
            type: question.type,
            stem: question.stem,
            options: question.options,
            correct: question.correct,
            explanation: question.explanation,
            difficulty: question.difficulty,
            tags: question.tags,
        });
    }
    for (const generator of generators) {
        if (!isRegisteredForScope(generator, domainFilter, topicFilter))
            continue;
        if (difficultyFilter !== null &&
            (difficultyFilter < generator.minDifficulty ||
                difficultyFilter > generator.maxDifficulty)) {
            continue;
        }
        const topicId = pickTopic(generator, seed, domainFilter, topicFilter);
        if (topicId === undefined)
            continue;
        const topic = topicById.get(topicId);
        if (topic === undefined)
            continue;
        const rng = createRng(`${seed}:pool:${generator.id}`);
        for (let i = 0; i < GENERATED_DRAWS; i += 1) {
            const chosenDifficulty = difficultyFilter !== null
                ? difficultyFilter
                : rng.int(generator.minDifficulty, generator.maxDifficulty + 1);
            const ctx = {
                rng,
                difficulty: chosenDifficulty,
                topicId: topic.id,
                domainId: topic.domainId,
            };
            const produced = generator.generate(ctx);
            const stem = stemKey(produced.stem);
            if (seenStems.has(stem))
                continue;
            seenStems.add(stem);
            pool.push({
                id: `${generator.id}#${i}`,
                domainId: topic.domainId,
                topicId: produced.topicId,
                type: produced.type,
                stem: produced.stem,
                options: produced.options,
                correct: produced.correct,
                explanation: produced.explanation,
                difficulty: produced.difficulty,
                tags: produced.tags,
            });
        }
    }
    return pool;
}
function stemKey(stem) {
    return stem.trim().replace(/\s+/g, ' ').toLowerCase();
}
function isRegisteredForScope(generator, domainFilter, topicFilter) {
    const topicsForGenerator = contentTopics.filter((t) => t.generatorIds.includes(generator.id));
    return topicsForGenerator.some((t) => (domainFilter === null || domainFilter.has(t.domainId)) &&
        (topicFilter === null || topicFilter.has(t.id)));
}
function pickTopic(generator, seed, domainFilter, topicFilter) {
    const candidates = contentTopics.filter((t) => t.generatorIds.includes(generator.id) &&
        (domainFilter === null || domainFilter.has(t.domainId)) &&
        (topicFilter === null || topicFilter.has(t.id)));
    if (candidates.length === 0)
        return undefined;
    return createRng(`${seed}:topic:${generator.id}`).pick(candidates).id;
}
export function toAttemptItem(row) {
    const question = {
        id: row.questionId,
        domainId: row.domainId,
        topicId: row.topicId,
        type: row.type,
        stem: row.stem,
        options: row.options,
        correct: row.correct,
        explanation: row.explanation,
        difficulty: row.difficulty,
        tags: row.tags,
    };
    if (row.chosen === null) {
        return {
            index: row.itemIndex,
            question,
            chosen: null,
            correct: null,
            timeMs: null,
            flagged: row.flagged === 1,
        };
    }
    return {
        index: row.itemIndex,
        question,
        chosen: row.chosen,
        correct: row.correctFlag === 1,
        timeMs: row.timeMs,
        flagged: row.flagged === 1,
    };
}
//# sourceMappingURL=attempts-pool.js.map