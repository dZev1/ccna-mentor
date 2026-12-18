import type { Database_ } from '../db/client.ts';
export interface IngestResult {
    readonly changed: boolean;
    readonly hash: string;
    readonly counts: {
        readonly domains: number;
        readonly topics: number;
        readonly questions: number;
        readonly cards: number;
    };
}
/**
 * Refreshes the versioned content without touching user data: imported and
 * authored cards/questions survive a content update, and only rows the bundle
 * no longer declares are removed.
 */
export declare function ingestContent(db: Database_): IngestResult;
//# sourceMappingURL=ingest.d.ts.map