import Database from 'better-sqlite3';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3/driver';
import { schema } from './schema.ts';
export type Database_ = BetterSQLite3Database<typeof schema>;
export declare function databaseUrl(): string;
export declare function databasePath(url?: string): string;
export interface OpenDatabase {
    readonly sqlite: Database.Database;
    readonly db: Database_;
}
export declare function openDatabase(url?: string): OpenDatabase;
//# sourceMappingURL=client.d.ts.map