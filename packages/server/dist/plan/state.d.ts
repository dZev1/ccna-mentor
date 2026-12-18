import type { Database_ } from '../db/client.ts';
import { type Readiness } from '@ccna/shared';
export interface DomainStudyState {
    readonly domainId: string;
    readonly weight: number;
    readonly accuracy: number;
    readonly breakdownSamples: number;
}
export interface StudySnapshot {
    readonly states: readonly DomainStudyState[];
    readonly coverage: number;
    readonly daysSinceStudy: number;
    readonly retention: number;
    readonly dueCards: number;
    readonly learnedCards: number;
    readonly streakDays: number;
    readonly recentMockScores: readonly number[];
    readonly readiness: Readiness;
}
/**
 * Builds the "estado actual" the plan needs: per-domain accuracy from finished
 * attempts, coverage of topics seen, study recency and SRS retention.
 */
export declare function buildStudySnapshot(db: Database_): StudySnapshot;
//# sourceMappingURL=state.d.ts.map