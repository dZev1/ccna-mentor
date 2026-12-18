import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { schema } from "./schema.js";
const DEFAULT_URL = 'file:../../data/ccna.sqlite';
export function databaseUrl() {
    return process.env.CCNA_DB_URL ?? DEFAULT_URL;
}
export function databasePath(url = databaseUrl()) {
    return resolve(url.replace(/^file:/, ''));
}
export function openDatabase(url = databaseUrl()) {
    const path = databasePath(url);
    mkdirSync(dirname(path), { recursive: true });
    const sqlite = new Database(path);
    sqlite.pragma('journal_mode = WAL');
    sqlite.pragma('foreign_keys = ON');
    sqlite.pragma('busy_timeout = 5000');
    return { sqlite, db: drizzle(sqlite, { schema }) };
}
//# sourceMappingURL=client.js.map