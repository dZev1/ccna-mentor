import type { ParsedCard } from '@ccna/shared';
/** Bounds decompressed Anki SQLite collections to guard against zip/zstd bombs. */
export declare const APKG_MAX_DECOMPRESSED_BYTES: number;
/** How the Anki collection inside the upload was laid out. */
export type ApkgLayout = 'modern' | 'legacy' | 'sqlite';
export interface ApkgParseResult {
    readonly cards: ParsedCard[];
    readonly layout: ApkgLayout;
    readonly notetypeNames: string[];
    readonly noteCount: number;
    readonly skipped: number;
}
export interface ProtoField {
    readonly number: number;
    readonly wireType: number;
    readonly bytes: Buffer;
    readonly value: number;
}
export declare function readProtoFields(bytes: Buffer): ProtoField[];
/**
 * Decodes Anki packages: the modern `.apkg` ZIP (`collection.anki21b`, zstd
 * framed) and legacy ZIP or bare SQLite collections. Field order comes from
 * the notetype metadata, so `front`/`back`/`hint` keep their meaning.
 */
export declare function parseApkg(bytes: Uint8Array): ApkgParseResult;
//# sourceMappingURL=apkg.d.ts.map