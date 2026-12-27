import {
  formatIpv4,
  parseIpv4,
  parseMask,
  prefixFromMask,
  formatMask,
} from '../ipv4/index.ts'
import {
  containsAddress,
  eui64FromMac,
  formatIpv6,
  isLinkLocal,
  linkLocalFromMac,
  networkAddress,
  parseCidr,
  parseIpv6,
} from '../ipv6/index.ts'
import type { InterfaceConfig } from './types.ts'

/**
 * Normalizes Cisco IOS interface abbreviations into canonical full names.
 * Examples:
 *  - "g0/0", "gi0/0", "GigabitEthernet0/0" -> "GigabitEthernet0/0"
 *  - "g0/0.10" -> "GigabitEthernet0/0.10"
 *  - "fa0/1", "f0/1" -> "FastEthernet0/1"
 *  - "lo0", "loopback 0" -> "Loopback0"
 *  - "po1", "port-channel 1" -> "Port-channel1"
 *  - "vl10", "vlan 10" -> "Vlan10"
 */
export function normalizeInterfaceName(raw: string): string | null {
  const compact = raw.trim().replace(/\s+/g, '')
  const match = /^([a-zA-Z-]+)(\d+(?:\/\d+)*(?:\.\d+)?)$/.exec(compact)
  if (match === null) return null

  const prefix = match[1]!.toLowerCase()
  const suffix = match[2]!

  if (
    'gigabitethernet'.startsWith(prefix) &&
    prefix.length >= 1 &&
    prefix.startsWith('g')
  ) {
    return `GigabitEthernet${suffix}`
  }
  if ('fastethernet'.startsWith(prefix) && prefix.length >= 1 && prefix.startsWith('f')) {
    return `FastEthernet${suffix}`
  }
  if ('ethernet'.startsWith(prefix) && prefix.length >= 1 && prefix.startsWith('e')) {
    if (prefix === 'eth') return `eth${suffix}`
    return `Ethernet${suffix}`
  }
  if ('loopback'.startsWith(prefix) && prefix.startsWith('lo')) {
    return `Loopback${suffix}`
  }
  if ('port-channel'.startsWith(prefix) && prefix.startsWith('po')) {
    return `Port-channel${suffix}`
  }
  if ('vlan'.startsWith(prefix) && prefix.startsWith('vl')) {
    return `Vlan${suffix}`
  }
  if ('serial'.startsWith(prefix) && prefix.startsWith('s')) {
    return `Serial${suffix}`
  }
  return null
}

/** Short label for topology diagrams (e.g. "GigabitEthernet0/0" -> "Gi0/0"). */
export function shortInterfaceName(canonical: string): string {
  return canonical
    .replace(/^GigabitEthernet/, 'Gi')
    .replace(/^FastEthernet/, 'Fa')
    .replace(/^Loopback/, 'Lo')
    .replace(/^Port-channel/, 'Po')
    .replace(/^Serial/, 'Se')
}

export function isValidIpv4(value: string): boolean {
  try {
    parseIpv4(value)
    return true
  } catch {
    return false
  }
}

export function isValidSubnetMask(value: string): boolean {
  try {
    prefixFromMask(parseMask(value))
    return true
  } catch {
    return false
  }
}

export function isValidWildcard(value: string): boolean {
  return isValidIpv4(value)
}

export function ipv4ToInt(ip: string): number {
  return parseIpv4(ip) >>> 0
}

export function intToIpv4(value: number): string {
  return formatIpv4(value >>> 0)
}

export function maskToPrefix(mask: string): number {
  return prefixFromMask(parseMask(mask))
}

export function prefixToMask(prefix: number): string {
  return formatMask(prefix)
}

export function networkOf(ip: string, mask: string): string {
  const net = (ipv4ToInt(ip) & ipv4ToInt(mask)) >>> 0
  return intToIpv4(net)
}

export function sameSubnet(
  ipA: string,
  maskA: string,
  ipB: string,
  maskB: string,
): boolean {
  if (maskA !== maskB) return false
  return networkOf(ipA, maskA) === networkOf(ipB, maskB)
}

/** Wildcard match: 0 bits must match, 1 bits are ignored. */
export function matchesWildcard(ip: string, base: string, wildcard: string): boolean {
  const ipInt = ipv4ToInt(ip)
  const baseInt = ipv4ToInt(base)
  const wcInt = ipv4ToInt(wildcard)
  const careMask = ~wcInt >>> 0
  return (ipInt & careMask) >>> 0 === (baseInt & careMask) >>> 0
}

export function ipInCidr(ip: string, network: string, prefix: number): boolean {
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0
  return (ipv4ToInt(ip) & mask) >>> 0 === (ipv4ToInt(network) & mask) >>> 0
}

export function isValidIpv6(value: string): boolean {
  try {
    parseIpv6(value)
    return true
  } catch {
    return false
  }
}

export function normalizeIpv6(value: string): string {
  return formatIpv6(parseIpv6(value))
}

export function isIpv6LinkLocal(value: string): boolean {
  try {
    return isLinkLocal(parseIpv6(value))
  } catch {
    return false
  }
}

export function parseIpv6Prefix(
  value: string,
): { address: string; prefix: number } | null {
  const trimmed = value.trim()
  if (!trimmed.includes('/')) return null
  try {
    const cidr = parseCidr(trimmed)
    return { address: formatIpv6(cidr.address), prefix: cidr.prefix }
  } catch {
    return null
  }
}

export function ipv6NetworkOf(addr: string, prefix: number): string {
  return formatIpv6(networkAddress({ address: parseIpv6(addr), prefix }).address)
}

export function computeEui64Address(
  prefixStr: string,
  prefixLen: number,
  mac: string,
): string {
  const net = networkAddress({ address: parseIpv6(prefixStr), prefix: prefixLen }).address
  const upper64 = (net >> 64n) << 64n
  return formatIpv6(upper64 | eui64FromMac(mac))
}

export function sameIpv6Subnet(
  addrA: string,
  prefixA: number,
  addrB: string,
  prefixB: number,
): boolean {
  if (prefixA !== prefixB) return false
  return ipv6NetworkOf(addrA, prefixA) === ipv6NetworkOf(addrB, prefixB)
}

export function ipv6InCidr(addr: string, network: string, prefix: number): boolean {
  return containsAddress({ address: parseIpv6(network), prefix }, parseIpv6(addr))
}

export function effectiveLinkLocal(iface: InterfaceConfig): string | null {
  const addrs = iface.ipv6Addresses ?? []
  if (!iface.ipv6Enabled && addrs.length === 0) return null
  const explicit = addrs.find((a) => a.kind === 'link-local')
  if (explicit) return explicit.address
  return iface.mac ? linkLocalFromMac(iface.mac) : null
}

export function parseVlanList(spec: string): number[] | null {
  const result = new Set<number>()
  for (const part of spec.split(',')) {
    const trimmed = part.trim()
    if (trimmed.length === 0) return null
    if (trimmed.includes('-')) {
      const parts = trimmed.split('-')
      if (parts.length !== 2) return null
      const startRaw = parts[0]!
      const endRaw = parts[1]!
      if (!/^\d+$/.test(startRaw) || !/^\d+$/.test(endRaw)) return null
      const start = Number(startRaw)
      const end = Number(endRaw)
      if (
        !Number.isInteger(start) ||
        !Number.isInteger(end) ||
        start < 1 ||
        end > 4094 ||
        start > end
      ) {
        return null
      }
      for (let v = start; v <= end; v += 1) result.add(v)
    } else {
      if (!/^\d+$/.test(trimmed)) return null
      const id = Number(trimmed)
      if (!Number.isInteger(id) || id < 1 || id > 4094) return null
      result.add(id)
    }
  }
  return [...result].sort((a, b) => a - b)
}

export function formatVlanList(vlans: readonly number[]): string {
  const sorted = [...new Set(vlans)].sort((a, b) => a - b)
  if (sorted.length === 0) return 'none'
  const ranges: string[] = []
  let start = sorted[0]!
  let prev = start
  for (let i = 1; i < sorted.length; i += 1) {
    const cur = sorted[i]!
    if (cur === prev + 1) {
      prev = cur
    } else {
      ranges.push(start === prev ? `${start}` : `${start}-${prev}`)
      start = cur
      prev = cur
    }
  }
  ranges.push(start === prev ? `${start}` : `${start}-${prev}`)
  return ranges.join(',')
}
