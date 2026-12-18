import { Hono } from 'hono';
import type { Database_ } from '../db/client.ts';
export interface SubnetStatsState {
    totals: {
        attempted: number;
        correct: number;
    };
    byType: Record<string, {
        attempted: number;
        correct: number;
    }>;
}
export declare function subnetRoutes(db: Database_): Hono<import("hono/types").BlankEnv, import("hono/types").BlankSchema, "/">;
//# sourceMappingURL=subnet.d.ts.map