import { InvalidAddressError, InvalidPrefixError } from './errors.ts'

export const IPV4_BITS = 32
export const IPV4_MAX = 0xffffffff

export interface Ipv4Cidr {
  readonly address: number
  readonly prefix: number
}

export function assertUint32(value: number, label: string): void {
  if (!Number.isInteger(value) || value < 0 || value > IPV4_MAX) {
    throw new InvalidAddressError(
      `${label} ${String(value)} is not a 32 bit unsigned integer`,
    )
  }
}

export function assertPrefix(prefix: number): void {
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > IPV4_BITS) {
    throw new InvalidPrefixError(prefix)
  }
}

const OCTET = /^(0|[1-9]\d{0,2})$/

export function parseIpv4(text: string): number {
  const parts = text.trim().split('.')

  if (parts.length !== 4) {
    throw new InvalidAddressError(
      `invalid IPv4 address "${text}": expected four dot separated octets`,
    )
  }

  let value = 0

  for (const part of parts) {
    if (!OCTET.test(part)) {
      throw new InvalidAddressError(
        `invalid IPv4 address "${text}": "${part}" is not a valid octet ` +
          `(leading zeros are rejected because they are ambiguous with octal)`,
      )
    }

    const octet = Number(part)
    if (octet > 255) {
      throw new InvalidAddressError(
        `invalid IPv4 address "${text}": octet ${octet} exceeds 255`,
      )
    }

    value = value * 256 + octet
  }

  return value
}

export function tryParseIpv4(text: string): number | null {
  try {
    return parseIpv4(text)
  } catch {
    return null
  }
}

export function ipv4FromOctets(a: number, b: number, c: number, d: number): number {
  return ((a << 24) | (b << 16) | (c << 8) | d) >>> 0
}

export function formatIpv4(value: number): string {
  assertUint32(value, 'address')
  return [
    (value >>> 24) & 255,
    (value >>> 16) & 255,
    (value >>> 8) & 255,
    value & 255,
  ].join('.')
}

export function parseCidr(text: string): Ipv4Cidr {
  const trimmed = text.trim()
  const slash = trimmed.indexOf('/')

  if (slash === -1) {
    return { address: parseIpv4(trimmed), prefix: IPV4_BITS }
  }

  const address = parseIpv4(trimmed.slice(0, slash))
  const prefixText = trimmed.slice(slash + 1)

  if (!/^\d{1,2}$/.test(prefixText)) {
    throw new InvalidPrefixError(prefixText)
  }

  const prefix = Number(prefixText)
  assertPrefix(prefix)

  return { address, prefix }
}

export function formatCidr(cidr: Ipv4Cidr): string {
  assertPrefix(cidr.prefix)
  assertUint32(cidr.address, 'address')
  return `${formatIpv4(cidr.address)}/${cidr.prefix}`
}

export function toHex(value: number): string {
  assertUint32(value, 'address')
  return (value >>> 0).toString(16).padStart(8, '0').toUpperCase()
}

export function parseHex(text: string): number {
  const trimmed = text.trim().replace(/^0[xX]/, '')

  if (!/^[0-9a-fA-F]{1,8}$/.test(trimmed)) {
    throw new InvalidAddressError(`invalid hex address "${text}"`)
  }

  return Number.parseInt(trimmed, 16) >>> 0
}

export function toBinary(value: number): string {
  assertUint32(value, 'address')
  return [(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255]
    .map((octet) => octet.toString(2).padStart(8, '0'))
    .join('.')
}

export function toNibbleBinary(value: number, groupSize: 4 | 8 = 4): string {
  assertUint32(value, 'address')
  const step = groupSize === 4 ? 4 : 8

  return [24, 16, 8, 0]
    .map((shift) => {
      const octet = (value >>> shift) & 255
      const groups: string[] = []
      for (let bit = 8 - step; bit >= 0; bit -= step) {
        groups.push(
          ((octet >>> bit) & (step === 4 ? 0b1111 : 0b11111111))
            .toString(2)
            .padStart(step, '0'),
        )
      }
      return groups.join(' ')
    })
    .join('.')
}
