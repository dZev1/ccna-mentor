import { Hono } from 'hono';
import { type Database_ } from '../db/client.ts';
/** Caps raw upload size to prevent OOM on low-RAM hosts like Raspberry Pi. */
export declare const IMPORT_MAX_BYTES: number;
export declare function importRoutes(db: Database_): Hono<import("hono/types").BlankEnv, import("hono/types").BlankSchema, "/">;
//# sourceMappingURL=imports.d.ts.map