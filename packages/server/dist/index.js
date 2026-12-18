import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { secureHeaders } from 'hono/secure-headers';
import { attemptRoutes } from "./routes/attempts.js";
import { backupRoutes } from "./routes/backup.js";
import { createBodyLimit } from "./routes/body.js";
import { editorRoutes } from "./routes/editor.js";
import { healthRoutes } from "./routes/health.js";
import { importRoutes } from "./routes/imports.js";
import { labRoutes } from "./routes/labs.js";
import { metaRoutes } from "./routes/meta.js";
import { planRoutes } from "./routes/plan.js";
import { reviewRoutes } from "./routes/reviews.js";
import { settingsRoutes } from "./routes/settings.js";
import { showRoutes } from "./routes/show.js";
import { statsRoutes } from "./routes/stats.js";
import { subnetRoutes } from "./routes/subnet.js";
import { mountStaticFrontend } from "./static.js";
export const API_PREFIX = '/api';
export const DEFAULT_API_BODY_LIMIT = 2 * 1024 * 1024;
const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
function isLoopbackHostname(hostname) {
    const normalized = hostname.toLowerCase();
    return (normalized === 'localhost' ||
        normalized === '127.0.0.1' ||
        normalized === '[::1]' ||
        normalized === '::1');
}
function isAllowedOrigin(originHeader, c) {
    let originUrl;
    try {
        originUrl = new URL(originHeader);
    }
    catch {
        return false;
    }
    if (originUrl.protocol !== 'http:' && originUrl.protocol !== 'https:') {
        return false;
    }
    const requestUrl = new URL(c.req.url);
    const hostHeader = c.req.header('host');
    let requestHost = requestUrl.host.toLowerCase();
    let requestHostname = requestUrl.hostname;
    if (hostHeader !== undefined) {
        try {
            const parsed = new URL(`${requestUrl.protocol}//${hostHeader}`);
            requestHost = parsed.host.toLowerCase();
            requestHostname = parsed.hostname;
        }
        catch {
            return false;
        }
    }
    if (originUrl.host.toLowerCase() === requestHost) {
        return true;
    }
    return isLoopbackHostname(originUrl.hostname) && isLoopbackHostname(requestHostname);
}
export function createApp(db, databaseFile, version, options = {}) {
    const app = new Hono();
    app.use('*', secureHeaders());
    app.use(`${API_PREFIX}/*`, async (c, next) => {
        if (MUTATING_METHODS.has(c.req.method)) {
            const origin = c.req.header('origin');
            if (origin !== undefined && !isAllowedOrigin(origin, c)) {
                return c.json({ error: 'cross-origin request blocked' }, 403);
            }
        }
        return next();
    });
    const defaultBodyLimit = createBodyLimit(DEFAULT_API_BODY_LIMIT);
    app.use(`${API_PREFIX}/*`, async (c, next) => {
        if (c.req.method === 'POST' &&
            (c.req.path === `${API_PREFIX}/imports` ||
                c.req.path === `${API_PREFIX}/backup/import`)) {
            return next();
        }
        return defaultBodyLimit(c, next);
    });
    app.route(`${API_PREFIX}/health`, healthRoutes(db, databaseFile, version));
    app.route(`${API_PREFIX}/meta`, metaRoutes(db));
    app.route(`${API_PREFIX}/labs`, labRoutes(db));
    app.route(`${API_PREFIX}/show`, showRoutes(db));
    app.route(`${API_PREFIX}/subnet`, subnetRoutes(db));
    app.route(`${API_PREFIX}`, attemptRoutes(db));
    app.route(`${API_PREFIX}`, reviewRoutes(db));
    app.route(`${API_PREFIX}`, settingsRoutes(db));
    app.route(`${API_PREFIX}`, statsRoutes(db));
    app.route(`${API_PREFIX}`, planRoutes(db));
    app.route(`${API_PREFIX}`, importRoutes(db));
    app.route(`${API_PREFIX}`, backupRoutes(db));
    app.route(`${API_PREFIX}`, editorRoutes(db));
    if (options.staticDir !== undefined) {
        mountStaticFrontend(app, options.staticDir);
    }
    app.notFound((c) => c.json({ error: 'not found' }, 404));
    app.onError((error, c) => {
        if (error instanceof HTTPException) {
            return error.getResponse();
        }
        console.error(error);
        return c.json({ error: 'internal server error' }, 500);
    });
    return app;
}
//# sourceMappingURL=index.js.map