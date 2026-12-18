import { Hono } from 'hono';
import type { Database_ } from '../db/client.ts';
/**
 * CRUD for the material the user owns: imported and authored cards and
 * questions. Shipped content stays read-only, it is edited in
 * `packages/content` and ships with the app.
 */
export declare function editorRoutes(db: Database_): Hono<import("hono/types").BlankEnv, import("hono/types").BlankSchema, "/">;
//# sourceMappingURL=editor.d.ts.map