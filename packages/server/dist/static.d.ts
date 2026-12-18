import type { Hono } from 'hono';
/**
 * Serves the built Vite SPA (`packages/web/dist`) for all non-API GET/HEAD
 * requests, with path-traversal protection, PWA-safe cache headers, and
 * `index.html` fallback for client-side React Router routes.
 */
export declare function mountStaticFrontend(app: Hono, staticDir: string): void;
//# sourceMappingURL=static.d.ts.map