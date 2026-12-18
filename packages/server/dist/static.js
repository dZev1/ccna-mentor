import { lstatSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve, sep } from 'node:path';
const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.mjs': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.webmanifest': 'application/manifest+json; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.ico': 'image/x-icon',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.txt': 'text/plain; charset=utf-8',
    '.map': 'application/json; charset=utf-8',
};
const NO_CACHE_FILES = new Set([
    '/index.html',
    '/sw.js',
    '/registerSW.js',
    '/manifest.webmanifest',
]);
function cacheControlFor(urlPath) {
    if (urlPath.startsWith('/assets/')) {
        return 'public, max-age=31536000, immutable';
    }
    if (NO_CACHE_FILES.has(urlPath) || /^\/workbox-.*\.js$/.test(urlPath)) {
        return 'no-cache';
    }
    return 'public, max-age=3600';
}
function resolveRealFile(realRoot, candidate) {
    try {
        if (!statSync(candidate).isFile())
            return null;
        const realTarget = realpathSync(candidate);
        if (realTarget !== realRoot && !realTarget.startsWith(`${realRoot}${sep}`)) {
            return null;
        }
        return realTarget;
    }
    catch {
        return null;
    }
}
function isOutsideOrSymlink(realRoot, candidate) {
    try {
        if (lstatSync(candidate).isSymbolicLink())
            return true;
        if (!statSync(candidate).isFile())
            return false;
        const realTarget = realpathSync(candidate);
        return realTarget !== realRoot && !realTarget.startsWith(`${realRoot}${sep}`);
    }
    catch {
        return false;
    }
}
function safeResolve(root, requestPath) {
    let decoded;
    try {
        decoded = decodeURIComponent(requestPath);
    }
    catch {
        return null;
    }
    if (decoded.split(/[/\\]/).includes('..')) {
        return null;
    }
    const clean = normalize(decoded).replace(/^(\.\.(\/|\\|$))+/, '');
    const candidate = resolve(root, clean.replace(/^[/\\]+/, ''));
    if (candidate !== root && !candidate.startsWith(`${root}${sep}`)) {
        return null;
    }
    return candidate;
}
/**
 * Serves the built Vite SPA (`packages/web/dist`) for all non-API GET/HEAD
 * requests, with path-traversal protection, PWA-safe cache headers, and
 * `index.html` fallback for client-side React Router routes.
 */
export function mountStaticFrontend(app, staticDir) {
    let realRoot;
    try {
        realRoot = realpathSync(resolve(staticDir));
    }
    catch {
        return;
    }
    const indexFile = resolveRealFile(realRoot, join(realRoot, 'index.html'));
    if (indexFile === null)
        return;
    app.on(['GET', 'HEAD'], '*', async (c, next) => {
        const reqPath = c.req.path;
        if (reqPath === '/api' || reqPath.startsWith('/api/')) {
            return await next();
        }
        const candidate = reqPath === '/' ? indexFile : safeResolve(realRoot, reqPath);
        const realTarget = candidate === null ? null : resolveRealFile(realRoot, candidate);
        if (realTarget !== null) {
            const ext = extname(realTarget).toLowerCase();
            const contentType = MIME_TYPES[ext] ?? 'application/octet-stream';
            const body = c.req.method === 'HEAD' ? null : readFileSync(realTarget);
            return new Response(body, {
                status: 200,
                headers: {
                    'content-type': contentType,
                    'cache-control': cacheControlFor(reqPath === '/' ? '/index.html' : reqPath),
                },
            });
        }
        // Missing static assets or symlinks escaping staticDir should return 404, not index.html
        if (reqPath.startsWith('/assets/') ||
            extname(reqPath) !== '' ||
            (candidate !== null && isOutsideOrSymlink(realRoot, candidate))) {
            return c.text('Not Found', 404);
        }
        // SPA client-side route fallback (/labs, /study, /exam, /plan, etc.)
        const body = c.req.method === 'HEAD' ? null : readFileSync(indexFile);
        return new Response(body, {
            status: 200,
            headers: {
                'content-type': 'text/html; charset=utf-8',
                'cache-control': 'no-cache',
            },
        });
    });
}
//# sourceMappingURL=static.js.map