import { Hono } from 'hono';
import { z } from 'zod';
import { DifficultySchema, SUBNET_EXERCISE_TYPES, generateExercise, validateAnswer, } from '@ccna/shared';
import { subnetSessions } from "../db/schema.js";
import { isRecord, readJsonBody } from "./body.js";
import { formatZodIssues, nonNegativeMsSchema, seedSchema } from "./shared.js";
const subnetExerciseTypeSchema = z.enum(SUBNET_EXERCISE_TYPES, { error: `type must be one of ${SUBNET_EXERCISE_TYPES.join(', ')}` });
const subnetExerciseSchema = z.object({
    type: subnetExerciseTypeSchema,
    difficulty: DifficultySchema,
    seed: seedSchema.default('default'),
});
const subnetValidateSchema = z.object({
    type: subnetExerciseTypeSchema,
    input: z.record(z.string(), z.unknown()),
    given: z.string(),
    difficulty: DifficultySchema.default(2),
    seed: seedSchema.default('default'),
    durationMs: nonNegativeMsSchema.default(0),
});
function loadSubnetStats(db) {
    const rows = db.select().from(subnetSessions).all();
    const stats = { totals: { attempted: 0, correct: 0 }, byType: {} };
    for (const row of rows) {
        const entry = stats.byType[row.type] ?? { attempted: 0, correct: 0 };
        entry.attempted += 1;
        if (row.score === 1)
            entry.correct += 1;
        stats.byType[row.type] = entry;
        stats.totals.attempted += 1;
        if (row.score === 1)
            stats.totals.correct += 1;
    }
    return stats;
}
export function subnetRoutes(db) {
    const route = new Hono();
    route.post('/exercise', async (c) => {
        const body = await readJsonBody(c);
        if (!isRecord(body))
            return c.json({ error: 'invalid body' }, 400);
        const parsed = subnetExerciseSchema.safeParse(body);
        if (!parsed.success) {
            return c.json({ error: formatZodIssues(parsed.error, 1)[0] ?? 'invalid subnet exercise' }, 400);
        }
        const exercise = generateExercise(parsed.data);
        return c.json(exercise);
    });
    route.post('/validate', async (c) => {
        const body = await readJsonBody(c);
        if (!isRecord(body))
            return c.json({ error: 'invalid body' }, 400);
        const parsed = subnetValidateSchema.safeParse(body);
        if (!parsed.success) {
            return c.json({ error: formatZodIssues(parsed.error, 1)[0] ?? 'invalid subnet validation' }, 400);
        }
        try {
            const result = validateAnswer(parsed.data.type, parsed.data.input, parsed.data.given);
            db.insert(subnetSessions)
                .values({
                id: `subnet-${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`,
                ts: new Date().toISOString(),
                type: parsed.data.type,
                difficulty: parsed.data.difficulty,
                seed: parsed.data.seed,
                score: result.correct ? 1 : 0,
                durationMs: parsed.data.durationMs,
            })
                .run();
            return c.json(result);
        }
        catch (error) {
            const message = error instanceof Error ? error.message : 'invalid exercise input';
            return c.json({ error: message }, 400);
        }
    });
    route.get('/stats', (c) => c.json(loadSubnetStats(db)));
    return route;
}
//# sourceMappingURL=subnet.js.map