import { z } from 'zod';
export declare const USER_CARD_FILTER: import("drizzle-orm").SQL<unknown>;
export declare const USER_QUESTION_FILTER: import("drizzle-orm").SQL<unknown>;
export declare const nonNegativeMsSchema: z.ZodPipe<z.ZodNumber, z.ZodTransform<number, number>>;
export declare const seedSchema: z.ZodString;
export interface SlugifyOptions {
    readonly maxLength?: number;
    readonly fallback?: string;
}
export declare function slugify(value: string, options?: SlugifyOptions): string;
export declare function formatZodIssues(error: {
    issues: {
        path: PropertyKey[];
        message: string;
    }[];
}, limit?: number): string[];
//# sourceMappingURL=shared.d.ts.map