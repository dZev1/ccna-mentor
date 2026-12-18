import { Hono } from 'hono';
import type { Database_ } from '../db/client.ts';
export { buildPool } from './attempts-pool.ts';
export declare function attemptRoutes(db: Database_): Hono<import("hono/types").BlankEnv, import("hono/types").BlankSchema, "/">;
//# sourceMappingURL=attempts.d.ts.map