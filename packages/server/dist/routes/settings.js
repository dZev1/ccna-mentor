import { Hono } from 'hono';
import { z } from 'zod';
import { settings } from "../db/schema.js";
import { isRecord, readJsonBody } from "./body.js";
import { formatZodIssues } from "./shared.js";
const MIN_MINUTES_PER_DAY = 10;
const MAX_MINUTES_PER_DAY = 1440;
const DEFAULT_MINUTES_PER_DAY = 60;
const DEFAULT_TARGET_RETENTION = 0.9;
const DEFAULT_PASS_THRESHOLD = 825;
function isIsoDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value))
        return false;
    const parsed = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}
const planUpdateSchema = z.object({
    examDate: z
        .string()
        .refine(isIsoDate, 'plan.examDate must be an ISO date (YYYY-MM-DD)')
        .optional(),
    minutesPerDay: z
        .number()
        .int('plan.minutesPerDay must be an integer between 10 and 1440')
        .min(MIN_MINUTES_PER_DAY, 'plan.minutesPerDay must be an integer between 10 and 1440')
        .max(MAX_MINUTES_PER_DAY, 'plan.minutesPerDay must be an integer between 10 and 1440')
        .optional(),
    targetRetention: z
        .number()
        .finite('plan.targetRetention must be a number between 0.7 and 0.97')
        .min(0.7, 'plan.targetRetention must be a number between 0.7 and 0.97')
        .max(0.97, 'plan.targetRetention must be a number between 0.7 and 0.97')
        .optional(),
    passThreshold: z
        .number()
        .int('plan.passThreshold must be an integer between 300 and 1000')
        .min(300, 'plan.passThreshold must be an integer between 300 and 1000')
        .max(1000, 'plan.passThreshold must be an integer between 300 and 1000')
        .optional(),
});
export function readPlanSettings(db) {
    const rows = db.select().from(settings).all();
    const values = new Map(rows.map((r) => [r.key, r.value]));
    const rawDate = values.get('exam_date');
    const examDate = typeof rawDate === 'string' && isIsoDate(rawDate) ? rawDate : null;
    const minutes = values.get('minutes_per_day');
    const minutesPerDay = typeof minutes === 'number' &&
        Number.isInteger(minutes) &&
        minutes >= MIN_MINUTES_PER_DAY &&
        minutes <= MAX_MINUTES_PER_DAY
        ? minutes
        : DEFAULT_MINUTES_PER_DAY;
    const retention = values.get('target_retention');
    const targetRetention = typeof retention === 'number' &&
        Number.isFinite(retention) &&
        retention >= 0.7 &&
        retention <= 0.97
        ? retention
        : DEFAULT_TARGET_RETENTION;
    const threshold = values.get('pass_threshold');
    const passThreshold = typeof threshold === 'number' &&
        Number.isInteger(threshold) &&
        threshold >= 300 &&
        threshold <= 1000
        ? threshold
        : DEFAULT_PASS_THRESHOLD;
    return { examDate, minutesPerDay, targetRetention, passThreshold };
}
function upsert(db, key, value) {
    db.insert(settings)
        .values({ key, value })
        .onConflictDoUpdate({ target: settings.key, set: { value } })
        .run();
}
export function settingsRoutes(db) {
    const app = new Hono();
    app.get('/settings', (c) => {
        const plan = readPlanSettings(db);
        return c.json({
            plan: {
                examDate: plan.examDate,
                minutesPerDay: plan.minutesPerDay,
                targetRetention: plan.targetRetention,
                passThreshold: plan.passThreshold,
            },
        });
    });
    app.put('/settings', async (c) => {
        const body = await readJsonBody(c);
        if (!isRecord(body))
            return c.json({ error: 'invalid body' }, 400);
        if (body.plan !== undefined && !isRecord(body.plan)) {
            return c.json({ error: 'plan must be an object' }, 400);
        }
        const parsed = planUpdateSchema.safeParse(body.plan ?? {});
        if (!parsed.success) {
            return c.json({ error: formatZodIssues(parsed.error, 1)[0] ?? 'invalid plan settings' }, 400);
        }
        const { examDate, minutesPerDay, targetRetention, passThreshold } = parsed.data;
        db.transaction((tx) => {
            if (examDate !== undefined)
                upsert(tx, 'exam_date', examDate);
            if (minutesPerDay !== undefined)
                upsert(tx, 'minutes_per_day', minutesPerDay);
            if (targetRetention !== undefined)
                upsert(tx, 'target_retention', targetRetention);
            if (passThreshold !== undefined)
                upsert(tx, 'pass_threshold', passThreshold);
        });
        return c.json({ ok: true, plan: readPlanSettings(db) });
    });
    return app;
}
//# sourceMappingURL=settings.js.map