import { ipv4FromOctets, type Ipv4Cidr } from './address.ts'
import { networkAddress } from './subnet.ts'

export type AddressClass = 'A' | 'B' | 'C' | 'D' | 'E' | 'unspecified'

export interface RangeBlock {
  readonly name: string
  readonly cidr: string
  readonly description: string
}

function contains(cidr: Ipv4Cidr, address: number): boolean {
  const mask = toMask(cidr.prefix)
  return (address & mask) >>> 0 === networkAddress(cidr).address
}

function toMask(prefix: number): number {
  if (prefix === 0) return 0
  return (0xffffffff << (32 - prefix)) >>> 0
}

export const RFC1918: readonly RangeBlock[] = [
  {
    name: 'private',
    cidr: '10.0.0.0/8',
    description: 'RFC 1918, 16 777 216 addresses, class A',
  },
  {
    name: 'private',
    cidr: '172.16.0.0/12',
    description: 'RFC 1918, 1 048 576 addresses, class B',
  },
  {
    name: 'private',
    cidr: '192.168.0.0/16',
    description: 'RFC 1918, 65 536 addresses, class B',
  },
]

export function classifyAddress(address: number): AddressClass {
  const first = (address >>> 24) & 255

  if (address === 0) return 'unspecified'
  if (first < 127) return 'A'
  if (first < 192) return 'B'
  if (first < 224) return 'C'
  if (first < 240) return 'D'
  return 'E'
}

export function isRfc1918(address: number): boolean {
  return RFC1918.some((block) => contains(parseBlock(block.cidr), address))
}

export function isLoopback(address: number): boolean {
  return contains({ address: ipv4FromOctets(127, 0, 0, 0), prefix: 8 }, address)
}

export function isLinkLocalIpv4(address: number): boolean {
  return contains({ address: ipv4FromOctets(169, 254, 0, 0), prefix: 16 }, address)
}

export function isMulticast(address: number): boolean {
  return contains({ address: ipv4FromOctets(224, 0, 0, 0), prefix: 4 }, address)
}

export function isUnspecified(address: number): boolean {
  return address === 0
}

export function isBroadcast(address: number): boolean {
  return address === 0xffffffff
}

function parseBlock(cidr: string): Ipv4Cidr {
  const [address, prefix] = cidr.split('/')
  const parts = (address ?? '').split('.').map(Number)
  const octets = parts.length === 4 ? parts : [0, 0, 0, 0]
  return {
    address: ipv4FromOctets(
      octets[0] ?? 0,
      octets[1] ?? 0,
      octets[2] ?? 0,
      octets[3] ?? 0,
    ),
    prefix: Number(prefix ?? 32),
  }
}
