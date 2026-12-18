import type { Context, MiddlewareHandler } from 'hono';
/** True for a plain JSON object body; arrays and null are rejected. */
export declare function isRecord(value: unknown): value is Record<string, unknown>;
/**
 * Wraps `hono/body-limit` so chunked/streaming bodies and malformed or
 * under-reported `Content-Length` headers cannot bypass the byte cap.
 */
export declare function createBodyLimit(maxSize: number): MiddlewareHandler;
/**
 * Reads a request's JSON body, returning null when missing or malformed JSON.
 * Rejects non-empty bodies whose `Content-Type` is not `application/json` with 415.
 */
export declare function readJsonBody(c: Context): Promise<unknown>;
//# sourceMappingURL=body.d.ts.map