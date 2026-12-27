import { Ipv6Error, formatIpv6, parseIpv6, type Ipv6Cidr } from './address.ts'

export const LINK_LOCAL_CIDR: Ipv6Cidr = { address: parseIpv6('fe80::'), prefix: 10 }
export const UNIQUE_LOCAL_CIDR: Ipv6Cidr = { address: parseIpv6('fc00::'), prefix: 7 }
export const GUA_CIDR: Ipv6Cidr = { address: parseIpv6('2000::'), prefix: 3 }
export const MULTICAST_CIDR: Ipv6Cidr = { address: parseIpv6('ff00::'), prefix: 8 }
export const LOOPBACK_CIDR: Ipv6Cidr = { address: parseIpv6('::1'), prefix: 128 }

function inCidr(cidr: Ipv6Cidr, address: bigint): boolean {
  const shift = BigInt(128 - cidr.prefix)
  return address >> shift === cidr.address >> shift
}

export function isLinkLocal(address: bigint): boolean {
  return inCidr(LINK_LOCAL_CIDR, address)
}

export function isUniqueLocal(address: bigint): boolean {
  return inCidr(UNIQUE_LOCAL_CIDR, address)
}

export function isGlobalUnicast(address: bigint): boolean {
  return inCidr(GUA_CIDR, address)
}

export function isMulticast(address: bigint): boolean {
  return inCidr(MULTICAST_CIDR, address)
}

export function isLoopback(address: bigint): boolean {
  return address === LOOPBACK_CIDR.address
}

export function isUnspecified(address: bigint): boolean {
  return address === 0n
}

export function addressClassName(address: bigint): string {
  if (isUnspecified(address)) return 'unspecified'
  if (isLoopback(address)) return 'loopback'
  if (isLinkLocal(address)) return 'link local (fe80::/10)'
  if (isUniqueLocal(address)) return 'unique local (fc00::/7)'
  if (isMulticast(address)) return 'multicast (ff00::/8)'
  if (isGlobalUnicast(address)) return 'global unicast (2000::/3)'
  return 'other'
}

export interface MacAddress {
  readonly octets: readonly number[]
}

export function parseMac(text: string): MacAddress {
  const normalized = text.trim().toLowerCase().replace(/-/g, ':')
  const parts = normalized.split(':')

  if (parts.length !== 6) {
    throw new Ipv6Error(`invalid MAC address "${text}": expected six octets`)
  }

  const octets: number[] = []
  for (const part of parts) {
    if (!/^[0-9a-f]{2}$/.test(part)) {
      throw new Ipv6Error(
        `invalid MAC address "${text}": "${part}" is not two hex digits`,
      )
    }
    octets.push(Number.parseInt(part, 16))
  }

  return { octets }
}

export function formatMac(mac: MacAddress): string {
  return mac.octets.map((o) => o.toString(16).padStart(2, '0')).join(':')
}

/**
 * Modified EUI-64 interface identifier, per RFC 4291 appendix A.
 *
 * The MAC is split in half, ff:fe is inserted, and the universal/local bit of
 * the first octet is flipped so the result is always a unicast IID.
 */
export function eui64FromMac(text: string): bigint {
  const { octets } = parseMac(text)

  const first = (octets[0] ?? 0) ^ 0b10
  const parts = [
    first,
    octets[1] ?? 0,
    octets[2] ?? 0,
    0xff,
    0xfe,
    octets[3] ?? 0,
    octets[4] ?? 0,
    octets[5] ?? 0,
  ]

  return parts.reduce((acc, octet) => (acc << 8n) | BigInt(octet), 0n)
}

export function macFromEui64(iid: bigint): string {
  if (iid < 0n || iid > 0xffffffffffffffffn) {
    throw new Ipv6Error('the interface identifier does not fit in 64 bits')
  }

  const octets: number[] = []
  for (let shift = 56n; shift >= 0n; shift -= 8n) {
    octets.push(Number((iid >> shift) & 0xffn))
  }

  if (octets[3] !== 0xff || octets[4] !== 0xfe) {
    throw new Ipv6Error('the interface identifier is not a valid modified EUI-64')
  }

  const mac = [
    octets[0] ?? 0,
    octets[1] ?? 0,
    octets[2] ?? 0,
    octets[5] ?? 0,
    octets[6] ?? 0,
    octets[7] ?? 0,
  ]
  mac[0] = (mac[0] ?? 0) ^ 0b10

  return formatMac({ octets: mac })
}

export function interfaceId(address: bigint): bigint {
  return address & 0xffffffffffffffffn
}

export function linkLocalFromEui64(iid: bigint): bigint {
  return (0xfe80n << 112n) | interfaceId(iid)
}

export function linkLocalFromMac(mac: string): string {
  return formatIpv6(linkLocalFromEui64(eui64FromMac(mac)))
}

export function isEui64Iid(iid: bigint): boolean {
  if (iid < 0n || iid > 0xffffffffffffffffn) return false
  return ((iid >> 24n) & 0xffffn) === 0xfffen
}
