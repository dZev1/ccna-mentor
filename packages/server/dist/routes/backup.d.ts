import { Hono } from 'hono';
import { type Backup, type BackupCounts } from '@ccna/shared';
import type { Database_ } from '../db/client.ts';
/** Guards against a runaway upload before the JSON parser sees it. */
export declare const BACKUP_MAX_BYTES: number;
export type RestoreMode = 'replace' | 'merge';
export interface RestoreResult {
    readonly mode: RestoreMode;
    readonly counts: BackupCounts;
    readonly skipped: {
        readonly cards: number;
        readonly questions: number;
        readonly srsCards: number;
        readonly reviewLog: number;
        readonly attemptItems: number;
    };
    readonly contentHashMatches: boolean;
}
/**
 * Serialises everything the app does not own: user cards and questions, the
 * full FSRS state, the review log, attempts with their items, import history
 * and settings. Shipped content is not included, it ships with the app.
 */
export declare function buildBackup(db: Database_): Backup;
/**
 * Restores a backup in one transaction. Rows that point at content this build
 * does not have (a topic or card that moved) or that collide with shipped
 * `original` items are dropped and reported, so shipped curriculum stays intact.
 */
export declare function restoreBackup(db: Database_, backup: Backup, mode?: RestoreMode): RestoreResult;
export declare function backupRoutes(db: Database_): Hono<import("hono/types").BlankEnv, import("hono/types").BlankSchema, "/">;
//# sourceMappingURL=backup.d.ts.map