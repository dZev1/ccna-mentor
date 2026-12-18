import { type AttemptItem, type PoolQuestion } from '@ccna/shared';
import type { Database_ } from '../db/client.ts';
import { type attemptItems } from '../db/schema.ts';
export declare function loadDomainWeights(db: Database_): Record<string, number>;
export declare function buildPool(db: Database_, seed: string, domainIds: readonly string[] | undefined, options?: {
    readonly topicIds?: readonly string[];
    readonly difficulty?: number;
}): PoolQuestion[];
export declare function toAttemptItem(row: typeof attemptItems.$inferSelect): AttemptItem | undefined;
//# sourceMappingURL=attempts-pool.d.ts.map