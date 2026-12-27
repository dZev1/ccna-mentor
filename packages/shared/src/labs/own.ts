const RESERVED_RECORD_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

export function isSafeRecordKey(key: string): boolean {
  return key.length > 0 && !RESERVED_RECORD_KEYS.has(key)
}

export function ownGet<T>(record: Record<string, T>, key: string): T | undefined {
  return isSafeRecordKey(key) && Object.hasOwn(record, key) ? record[key] : undefined
}

export function ownHas(record: object, key: string | number): boolean {
  const str = String(key)
  return isSafeRecordKey(str) && Object.hasOwn(record, str)
}

export function ownSet<T>(record: Record<string, T>, key: string, value: T): boolean {
  if (!isSafeRecordKey(key)) return false
  Object.defineProperty(record, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  })
  return true
}

export function ownDelete(record: Record<string, unknown>, key: string): boolean {
  if (!isSafeRecordKey(key) || !Object.hasOwn(record, key)) return false
  delete record[key]
  return true
}
