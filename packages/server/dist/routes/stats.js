import { Hono } from 'hono';
import { eq, isNotNull } from 'drizzle-orm';
import { findLab } from '@ccna/shared';
import { buildStudySnapshot } from "../plan/state.js";
import { attemptItems, attempts, labSessions, topics } from "../db/schema.js";
export function statsRoutes(db) {
    const app = new Hono();
    app.get('/stats/overview', (c) => {
        const snapshot = buildStudySnapshot(db);
        return c.json({
            readiness: snapshot.readiness.score,
            readinessDetails: snapshot.readiness,
            coverage: snapshot.coverage,
            daysSinceStudy: snapshot.daysSinceStudy,
            retention: snapshot.retention,
            dueCards: snapshot.dueCards,
            learnedCards: snapshot.learnedCards,
            streakDays: snapshot.streakDays,
            recentMockScores: snapshot.recentMockScores,
        });
    });
    app.get('/stats/domains', (c) => {
        const snapshot = buildStudySnapshot(db);
        return c.json({
            domains: snapshot.states.map((s) => ({
                domainId: s.domainId,
                weight: s.weight,
                accuracy: round(s.accuracy),
                breakdownSamples: s.breakdownSamples,
            })),
        });
    });
    app.get('/stats/errors', (c) => {
        const finished = new Set(db
            .select({ id: attempts.id })
            .from(attempts)
            .where(isNotNull(attempts.finishedAt))
            .all()
            .map((row) => row.id));
        const wrongRows = db
            .select()
            .from(attemptItems)
            .where(eq(attemptItems.correctFlag, 0))
            .all()
            .filter((row) => row.chosen !== null && finished.has(row.attemptId));
        const topicById = new Map(db
            .select()
            .from(topics)
            .all()
            .map((t) => [t.id, t]));
        const groups = new Map();
        for (const row of wrongRows) {
            const topicId = row.topicId;
            const current = groups.get(topicId);
            if (current !== undefined) {
                current.count += 1;
                continue;
            }
            groups.set(topicId, {
                topicId,
                count: 1,
                stem: row.stem,
                options: row.options,
                yourAnswer: [...(row.chosen ?? [])],
                correct: [...row.correct],
                explanation: row.explanation,
            });
        }
        const failedLabs = db
            .select()
            .from(labSessions)
            .where(eq(labSessions.status, 'gave-up'))
            .all();
        for (const labRow of failedLabs) {
            const lab = findLab(labRow.labId);
            if (lab === undefined || lab.kind === 'sandbox')
                continue;
            const topicId = lab.topics[0];
            if (topicId === undefined)
                continue;
            const current = groups.get(topicId);
            if (current !== undefined) {
                current.count += 1;
                continue;
            }
            const solutionLines = Object.entries(lab.solution)
                .filter(([, cmds]) => cmds.length > 0)
                .map(([devId, cmds]) => `${devId.toUpperCase()}: ${cmds.join(' ; ')}`)
                .join('\n');
            groups.set(topicId, {
                topicId,
                count: 1,
                stem: `[Lab ${lab.id}] ${lab.title}\n${lab.summary}`,
                options: [
                    { id: 'a', text: solutionLines || lab.summary },
                    { id: 'b', text: 'Me rendí sin completar la configuración' },
                ],
                yourAnswer: ['b'],
                correct: ['a'],
                explanation: lab.hints.length > 0
                    ? `Pistas:\n${lab.hints.join('\n')}\n\nEscenario: ${lab.scenario}`
                    : lab.scenario,
            });
        }
        return c.json({
            errors: [...groups.values()].map((g) => ({
                topicId: g.topicId,
                topicName: topicById.get(g.topicId)?.name ?? g.topicId,
                count: g.count,
                stem: g.stem,
                options: g.options,
                yourAnswer: g.yourAnswer,
                correct: g.correct,
                explanation: g.explanation,
            })),
        });
    });
    return app;
}
function round(value) {
    return Math.round(value * 1000) / 1000;
}
//# sourceMappingURL=stats.js.map