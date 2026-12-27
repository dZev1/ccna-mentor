import {
  IPV4_BITS,
  assertPrefix,
  assertUint32,
  formatIpv4,
  type Ipv4Cidr,
} from './address.ts'
import { AllocationError, InvalidHostCountError, Ipv4Error } from './errors.ts'
import { maskFromPrefix } from './mask.ts'

export const MAX_ADDRESSES = 2 ** IPV4_BITS

export interface HostCountOptions {
  /**
   * RFC 3021 point to point links. When true (the default) a /31 is treated as
   * having 2 usable addresses, which is what modern Cisco documentation and the
   * current CCNA exam expect. When false, /31 follows the classic 2^n - 2 rule
   * and reports 0 usable addresses.
   */
  readonly rfc3021?: boolean
}

export interface HostRange {
  readonly first: number
  readonly last: number
  readonly count: number
}

export function totalAddresses(cidr: Ipv4Cidr): number {
  assertPrefix(cidr.prefix)
  return 2 ** (IPV4_BITS - cidr.prefix)
}

export function usableAddresses(cidr: Ipv4Cidr, options: HostCountOptions = {}): number {
  const rfc3021 = options.rfc3021 ?? true
  const hostBits = IPV4_BITS - cidr.prefix

  if (hostBits === 0) return 1
  if (hostBits === 1) return rfc3021 ? 2 : 0
  return 2 ** hostBits - 2
}

export function networkAddress(cidr: Ipv4Cidr): Ipv4Cidr {
  assertPrefix(cidr.prefix)
  return {
    address: (cidr.address & maskFromPrefix(cidr.prefix)) >>> 0,
    prefix: cidr.prefix,
  }
}

export function broadcastAddress(cidr: Ipv4Cidr): Ipv4Cidr {
  assertPrefix(cidr.prefix)
  const mask = maskFromPrefix(cidr.prefix)
  return { address: (cidr.address | (~mask >>> 0)) >>> 0, prefix: cidr.prefix }
}

export function hostRange(cidr: Ipv4Cidr, options: HostCountOptions = {}): HostRange {
  const rfc3021 = options.rfc3021 ?? true
  const hostBits = IPV4_BITS - cidr.prefix

  if (hostBits === 0) {
    const single = cidr.address >>> 0
    return { first: single, last: single, count: 1 }
  }

  if (hostBits === 1) {
    const network = networkAddress(cidr).address
    const last = broadcastAddress(cidr).address
    return rfc3021
      ? { first: network, last, count: 2 }
      : { first: network + 1, last: last - 1, count: 0 }
  }

  const first = networkAddress(cidr).address + 1
  const last = broadcastAddress(cidr).address - 1
  return { first, last, count: last - first + 1 }
}

export function firstUsable(cidr: Ipv4Cidr, options: HostCountOptions = {}): number {
  return hostRange(cidr, options).first
}

export function lastUsable(cidr: Ipv4Cidr, options: HostCountOptions = {}): number {
  return hostRange(cidr, options).last
}

export function containsCidr(container: Ipv4Cidr, inner: Ipv4Cidr): boolean {
  if (container.prefix > inner.prefix) return false
  const containerNetwork = networkAddress(container).address
  const innerNetwork = networkAddress(inner).address
  const innerBroadcast = broadcastAddress(inner).address
  return (
    innerNetwork >= containerNetwork &&
    innerBroadcast <= broadcastAddress(container).address
  )
}

export function containsAddress(container: Ipv4Cidr, address: number): boolean {
  assertUint32(address, 'address')
  return (
    address >= networkAddress(container).address &&
    address <= broadcastAddress(container).address
  )
}

export function prefixForHosts(hosts: number, options: HostCountOptions = {}): number {
  if (!Number.isInteger(hosts) || hosts < 1) {
    throw new InvalidHostCountError(hosts)
  }

  const maxUsable = usableAddresses({ address: 0, prefix: 0 }, options)
  if (hosts > maxUsable) {
    throw new AllocationError(
      `${hosts} exceeds the ${maxUsable} addresses available in 0.0.0.0/0`,
    )
  }

  for (let prefix = IPV4_BITS; prefix >= 0; prefix -= 1) {
    if (usableAddresses({ address: 0, prefix }, options) >= hosts) {
      return prefix
    }
  }

  throw new Ipv4Error(`no prefix satisfies a requirement of ${hosts} hosts`)
}

export function subnetIncrement(count: number): number {
  if (!Number.isInteger(count) || count < 1) {
    throw new Ipv4Error(`invalid subnet count ${count}: expected an integer of 1 or more`)
  }
  if (count > MAX_ADDRESSES) {
    throw new Ipv4Error(
      `invalid subnet count ${count}: a 32 bit address space cannot hold it`,
    )
  }

  const hostBits = Math.log2(count)
  if (!Number.isInteger(hostBits)) {
    throw new Ipv4Error(`invalid subnet count ${count}: not a power of two`)
  }

  return hostBits
}

export function splitIntoEqual(parent: Ipv4Cidr, count: number): Ipv4Cidr[] {
  const increment = subnetIncrement(count)
  const prefix = parent.prefix + increment

  if (prefix > IPV4_BITS) {
    throw new Ipv4Error(
      `cannot split ${formatIpv4(parent.address)}/${parent.prefix} into ${count} subnets: ` +
        `it only holds ${2 ** (IPV4_BITS - parent.prefix)} addresses`,
    )
  }

  const size = 2 ** (IPV4_BITS - prefix)
  const start = networkAddress(parent).address
  const result: Ipv4Cidr[] = []

  for (let i = 0; i < count; i += 1) {
    result.push({ address: start + i * size, prefix })
  }

  return result
}

export function cidrSize(prefix: number): number {
  assertPrefix(prefix)
  return 2 ** (IPV4_BITS - prefix)
}
