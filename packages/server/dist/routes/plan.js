import { Hono } from 'hono';
import { computePlan } from '@ccna/shared';
import { buildStudySnapshot } from "../plan/state.js";
import { readPlanSettings } from "./settings.js";
export function planRoutes(db) {
    const app = new Hono();
    function buildConfig() {
        const settings = readPlanSettings(db);
        const today = new Date().toISOString().slice(0, 10);
        return {
            examDate: settings.examDate ?? defaultExamDate(),
            minutesPerDay: settings.minutesPerDay,
            now: today,
        };
    }
    app.get('/plan/full', (c) => {
        const snapshot = buildStudySnapshot(db);
        const config = buildConfig();
        const plan = computePlan(config, snapshot.states.map((s) => ({
            id: s.domainId,
            weight: s.weight,
            accuracy: s.accuracy,
        })));
        return c.json({
            examDate: config.examDate,
            dailyMinutes: plan.dailyMinutes,
            studyDays: plan.studyDays,
            examDays: plan.examDays,
            allocation: plan.allocation,
            days: plan.days,
        });
    });
    app.get('/plan/today', (c) => {
        const snapshot = buildStudySnapshot(db);
        const config = buildConfig();
        const plan = computePlan(config, snapshot.states.map((s) => ({
            id: s.domainId,
            weight: s.weight,
            accuracy: s.accuracy,
        })));
        const day = plan.days.find((d) => d.date === config.now);
        return c.json({
            date: config.now,
            examDate: config.examDate,
            readiness: snapshot.readiness.score,
            day: day ?? null,
        });
    });
    return app;
}
function defaultExamDate() {
    const date = new Date(Date.now() + 60 * 86_400_000);
    return date.toISOString().slice(0, 10);
}
//# sourceMappingURL=plan.js.map