import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { openDatabase, databasePath } from "./db/client.js";
import { runMigrations } from "./db/migrate.js";
import { ingestContent } from "./content/ingest.js";
import { createApp } from "./index.js";
const here = dirname(fileURLToPath(import.meta.url));
function readVersion() {
    for (const candidate of ['../package.json', '../../package.json']) {
        try {
            const raw = readFileSync(resolve(here, candidate), 'utf8');
            return JSON.parse(raw).version ?? '0.0.0';
        }
        catch {
            continue;
        }
    }
    return '0.0.0';
}
function resolveStaticDir() {
    const candidates = [process.env.CCNA_WEB_DIST, resolve(here, '../../web/dist')].filter((p) => p !== undefined && p.length > 0);
    for (const dir of candidates) {
        const abs = resolve(dir);
        if (existsSync(join(abs, 'index.html')))
            return abs;
    }
    return undefined;
}
const host = process.env.CCNA_HOST ?? '127.0.0.1';
const port = Number(process.env.CCNA_PORT ?? 8787);
const version = readVersion();
const staticDir = resolveStaticDir();
runMigrations();
const { db, sqlite } = openDatabase();
const ingest = ingestContent(db);
const app = createApp(db, databasePath(), version, { staticDir });
const server = serve({ fetch: app.fetch, hostname: host, port }, (info) => {
    console.log(`api  http://${info.address}:${info.port}`);
    if (staticDir !== undefined)
        console.log(`web  ${staticDir}`);
    console.log(`db   ${databasePath()}`);
    console.log(`seed ${ingest.changed ? 'updated' : 'unchanged'}: ${ingest.counts.domains} domains, ` +
        `${ingest.counts.topics} topics, ${ingest.counts.questions} questions`);
    console.log(`ver  ${version}`);
});
let closing = false;
const shutdown = (signal) => {
    if (closing)
        return;
    closing = true;
    console.log(`\n${signal} received, shutting down`);
    server.close(() => {
        sqlite.close();
        process.exit(0);
    });
};
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
//# sourceMappingURL=main.js.map