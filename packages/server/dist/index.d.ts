import { Hono } from 'hono';
import type { Database_ } from './db/client.ts';
export declare const API_PREFIX = "/api";
export declare const DEFAULT_API_BODY_LIMIT: number;
export interface CreateAppOptions {
    readonly staticDir?: string;
}
export declare function createApp(db: Database_, databaseFile: string, version: string, options?: CreateAppOptions): Hono<import("hono/types").BlankEnv, import("hono/types").BlankSchema, "/">;
//# sourceMappingURL=index.d.ts.map