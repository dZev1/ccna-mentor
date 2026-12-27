import {
  IPV4_BITS,
  assertPrefix,
  assertUint32,
  formatIpv4,
  parseIpv4,
} from './address.ts'
import { NonContiguousMaskError } from './errors.ts'

export function maskFromPrefix(prefix: number): number {
  assertPrefix(prefix)
  if (prefix === 0) return 0
  return (0xffffffff << (IPV4_BITS - prefix)) >>> 0
}

function isContiguousTrailingOnes(value: number): boolean {
  return (value & (value + 1)) === 0
}

export function prefixFromMask(mask: number): number {
  assertUint32(mask, 'mask')

  const host = ~mask >>> 0
  if (!isContiguousTrailingOnes(host)) {
    throw new NonContiguousMaskError('mask', mask >>> 0)
  }

  return IPV4_BITS - popcount(host)
}

export function isContiguousMask(mask: number): boolean {
  if (!Number.isInteger(mask) || mask < 0 || mask > 0xffffffff) return false
  return isContiguousTrailingOnes(~mask >>> 0)
}

export function wildcardFromPrefix(prefix: number): number {
  return wildcardFromMask(maskFromPrefix(prefix))
}

export function wildcardFromMask(mask: number): number {
  assertUint32(mask, 'mask')
  return (mask ^ 0xffffffff) >>> 0
}

export function prefixFromWildcard(wildcard: number): number {
  assertUint32(wildcard, 'wildcard')

  const value = wildcard >>> 0

  if (!isContiguousTrailingOnes(value)) {
    throw new NonContiguousMaskError('wildcard', value)
  }

  return popcount(~value >>> 0)
}

export function popcount(value: number): number {
  let v = value >>> 0
  let count = 0
  while (v !== 0) {
    v &= v - 1
    count += 1
  }
  return count
}

export function formatMask(prefix: number): string {
  return formatIpv4(maskFromPrefix(prefix))
}

export function formatWildcard(prefix: number): string {
  return formatIpv4(wildcardFromPrefix(prefix))
}

export function parseMask(text: string): number {
  return parseIpv4(text)
}
