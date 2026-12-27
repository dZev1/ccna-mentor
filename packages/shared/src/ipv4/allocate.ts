import type { Rng } from '../rng/index.ts'
import { formatCidr, type Ipv4Cidr } from './address.ts'
import { AllocationError } from './errors.ts'
import {
  broadcastAddress,
  cidrSize,
  hostRange,
  networkAddress,
  prefixForHosts,
  totalAddresses,
  usableAddresses,
  type HostCountOptions,
} from './subnet.ts'

export interface HostRequirement {
  readonly id: string
  readonly hosts: number
}

export interface Allocation {
  readonly id: string
  readonly hosts: number
  readonly cidr: Ipv4Cidr
  readonly network: number
  readonly broadcast: number
  readonly firstUsable: number
  readonly lastUsable: number
  readonly usable: number
  readonly total: number
  readonly wasted: number
}

export interface VlsmResult {
  readonly allocations: readonly Allocation[]
  /** Free space left in the parent. Usually one block, but it can be fragmented. */
  readonly remaining: readonly Ipv4Cidr[]
  readonly parent: Ipv4Cidr
  readonly requiredTotal: number
  readonly availableTotal: number
  readonly freeTotal: number
}

interface Span {
  start: number
  end: number
}

function coalesce(spans: Span[]): Span[] {
  if (spans.length < 2) return spans
  const sorted = [...spans].sort((a, b) => a.start - b.start)
  const merged: Span[] = []

  for (const span of sorted) {
    const last = merged[merged.length - 1]
    if (last !== undefined && span.start <= last.end) {
      last.end = Math.max(last.end, span.end)
    } else {
      merged.push({ ...span })
    }
  }

  return merged
}

export function vlsm(
  parent: Ipv4Cidr,
  requirements: readonly HostRequirement[],
  options: HostCountOptions = {},
): VlsmResult {
  if (requirements.length === 0) {
    return {
      allocations: [],
      remaining: [parent],
      parent,
      requiredTotal: 0,
      availableTotal: totalAddresses(parent),
      freeTotal: totalAddresses(parent),
    }
  }

  const ids = new Set<string>()
  for (const requirement of requirements) {
    if (ids.has(requirement.id)) {
      throw new AllocationError(`duplicate requirement id "${requirement.id}"`)
    }
    ids.add(requirement.id)
  }

  const ordered = [...requirements].sort((a, b) => {
    if (b.hosts !== a.hosts) return b.hosts - a.hosts
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
  })

  const parentNetwork = networkAddress(parent)
  const parentBroadcast = broadcastAddress(parent)

  let free: Span[] = [{ start: parentNetwork.address, end: parentBroadcast.address + 1 }]

  const allocations: Allocation[] = []
  let requiredTotal = 0

  for (const requirement of ordered) {
    const prefix = prefixForHosts(requirement.hosts, options)
    const size = cidrSize(prefix)

    const index = free.findIndex((span) => span.end - span.start >= size)

    if (index === -1) {
      throw new AllocationError(
        `cannot fit "${requirement.id}" needing ${requirement.hosts} hosts (/${prefix}) into ` +
          `${formatCidr(parentNetwork)}: no contiguous free block of ${size} addresses is left. ` +
          `Already allocated ${allocations.length} requirement(s) using ${requiredTotal} addresses ` +
          `of ${totalAddresses(parentNetwork)} available.`,
      )
    }

    const span = free[index]
    if (span === undefined) {
      throw new AllocationError('internal error: free span lookup failed')
    }

    const start = span.start
    const cidr: Ipv4Cidr = { address: start, prefix }
    const range = hostRange(cidr, options)
    const usable = usableAddresses(cidr, options)
    const total = totalAddresses(cidr)

    allocations.push({
      id: requirement.id,
      hosts: requirement.hosts,
      cidr,
      network: start,
      broadcast: start + size - 1,
      firstUsable: range.first,
      lastUsable: range.last,
      usable,
      total,
      wasted: usable - requirement.hosts,
    })

    requiredTotal += total

    const rest: Span[] = [{ start: start + size, end: span.end }]
    free = coalesce(
      [...free.filter((_, i) => i !== index), ...rest].filter((s) => s.start < s.end),
    )
  }

  const remaining: Ipv4Cidr[] = []
  for (const span of free) {
    if (span.end <= span.start) continue
    remaining.push(...rangeToCidrs(span.start, span.end - 1))
  }

  const freeTotal = free.reduce((acc, span) => acc + (span.end - span.start), 0)

  return {
    allocations,
    remaining,
    parent: parentNetwork,
    requiredTotal,
    availableTotal: totalAddresses(parentNetwork),
    freeTotal,
  }
}

export function rangeToCidrs(start: number, endInclusive: number): Ipv4Cidr[] {
  if (endInclusive < start) return []

  const result: Ipv4Cidr[] = []
  const last = endInclusive >>> 0
  let current = start >>> 0

  while (current <= last) {
    let size = largestAlignedBlock(current)

    while (size > last - current + 1) {
      size /= 2
    }

    result.push({ address: current, prefix: 32 - Math.log2(size) })
    current += size
  }

  return result
}

function largestAlignedBlock(address: number): number {
  if (address === 0) return 2 ** 32

  const trailing = countTrailingZeros(address)
  const maxSize = 2 ** 32
  return Math.min(maxSize, 2 ** trailing)
}

function countTrailingZeros(value: number): number {
  if (value === 0) return 32
  let count = 0
  let v = value >>> 0
  while ((v & 1) === 0) {
    v >>>= 1
    count += 1
  }
  return count
}

export function summarize(cidrs: readonly Ipv4Cidr[]): Ipv4Cidr[] {
  if (cidrs.length === 0) return []

  const spans: Span[] = cidrs.map((cidr) => ({
    start: networkAddress(cidr).address,
    end: broadcastAddress(cidr).address + 1,
  }))

  const merged = coalesce(spans)
  const result: Ipv4Cidr[] = []

  for (const span of merged) {
    result.push(...rangeToCidrs(span.start, span.end - 1))
  }

  return result
}

export interface RouteEntry {
  readonly cidr: Ipv4Cidr
  readonly nextHop?: string
}

export function longestPrefixMatch(
  routes: readonly RouteEntry[],
  address: number,
): RouteEntry | undefined {
  let best: RouteEntry | undefined

  for (const route of routes) {
    const network = networkAddress(route.cidr)
    if (address < network.address || address > broadcastAddress(network).address) continue
    if (best === undefined || network.prefix > networkAddress(best.cidr).prefix) {
      best = route
    }
  }

  return best
}

export interface Rfc1918Family {
  readonly name: string
  readonly prefix: number
  readonly base: number
  readonly size: number
}

export const RFC1918_FAMILIES: readonly Rfc1918Family[] = [
  { name: '10.0.0.0/8', prefix: 8, base: 0x0a000000, size: 0x01000000 },
  { name: '172.16.0.0/12', prefix: 12, base: 0xac100000, size: 0x00100000 },
  { name: '192.168.0.0/16', prefix: 16, base: 0xc0a80000, size: 0x00010000 },
]

export interface PrivateCidr {
  readonly cidr: string
  readonly network: number
}

/**
 * Picks a random RFC 1918 network of `prefix` bits. The returned network is
 * aligned to `prefix`, so callers can carve fixed sub-blocks out of it without
 * risking an overlap.
 */
export function randomPrivateCidr(rng: Rng, prefix: number): PrivateCidr {
  if (prefix < 8 || prefix > 30) {
    throw new Error(`unsupported prefix ${prefix}`)
  }
  const blockSize = 2 ** (32 - prefix)
  const families = RFC1918_FAMILIES.filter((family) => family.prefix <= prefix)
  const family = rng.pick(families)
  const blocks = Math.floor(family.size / blockSize)
  const network = (family.base + rng.int(0, blocks) * blockSize) >>> 0
  const cidr = formatCidr({ address: network, prefix })
  return { cidr, network }
}
