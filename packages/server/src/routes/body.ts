import type { Context, MiddlewareHandler } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { HTTPException } from 'hono/http-exception'

function isJsonContentType(header: string | undefined): boolean {
  if (header === undefined) return false
  const mediaType = header.split(';', 1)[0]?.trim().toLowerCase() ?? ''
  return mediaType === 'application/json'
}

/** True for a plain JSON object body; arrays and null are rejected. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Wraps `hono/body-limit` so chunked/streaming bodies and malformed or
 * under-reported `Content-Length` headers cannot bypass the byte cap.
 */
export function createBodyLimit(maxSize: number): MiddlewareHandler {
  const limit = bodyLimit({
    maxSize,
    onError: (c) => c.json({ error: 'request too large' }, 413),
  })

  return async (c, next) => {
    const rawLength = c.req.raw.headers.get('content-length')
    if (rawLength !== null) {
      const trimmed = rawLength.trim()
      if (/^\d+$/.test(trimmed) && Number(trimmed) > maxSize) {
        return c.json({ error: 'request too large' }, 413)
      }
      if (c.req.raw.body !== null) {
        const headers = new Headers(c.req.raw.headers)
        headers.delete('content-length')
        const req = c.req.raw
        c.req.raw = new Request(req.url, {
          method: req.method,
          headers,
          body: req.body,
          duplex: 'half',
        } as RequestInit)
      }
    }
    return limit(c, next)
  }
}

/**
 * Reads a request's JSON body, returning null when missing or malformed JSON.
 * Rejects non-empty bodies whose `Content-Type` is not `application/json` with 415.
 */
export async function readJsonBody(c: Context): Promise<unknown> {
  if (c.req.raw.body === null) return null
  const text = await c.req.text().catch(() => '')
  if (text.length === 0) return null
  if (!isJsonContentType(c.req.header('content-type'))) {
    throw new HTTPException(415, {
      res: c.json({ error: 'content-type must be application/json' }, 415),
    })
  }
  try {
    return JSON.parse(text) as unknown
  } catch {
    return null
  }
}
