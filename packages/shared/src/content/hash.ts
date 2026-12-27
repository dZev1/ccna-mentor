import { createHash } from 'node:crypto'
import type { ContentBundle } from './schema.ts'

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize)
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    return Object.fromEntries(entries.map(([k, v]) => [k, canonicalize(v)]))
  }
  return value
}

export function hashContent(bundle: ContentBundle): string {
  return createHash('sha256')
    .update(JSON.stringify(canonicalize(bundle)))
    .digest('hex')
}
