import { Hono } from 'hono';
import type { Database_ } from '../db/client.ts';
export interface PlanSettings {
    examDate: string | null;
    minutesPerDay: number;
    targetRetention: number;
    passThreshold: number;
}
export declare function readPlanSettings(db: Database_): PlanSettings;
export declare function settingsRoutes(db: Database_): Hono<import("hono/types").BlankEnv, import("hono/types").BlankSchema, "/">;
//# sourceMappingURL=settings.d.ts.map