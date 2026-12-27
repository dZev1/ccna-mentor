export const IPV6_BITS = 128
export const IPV6_MAX = (1n << 128n) - 1n

export interface Ipv6Cidr {
  readonly address: bigint
  readonly prefix: number
}

export class Ipv6Error extends Error {
  constructor(message: string) {
    super(message)
    this.name = new.target.name
  }
}

export function assertPrefix(prefix: number): void {
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > IPV6_BITS) {
    throw new Ipv6Error(
      `invalid IPv6 prefix ${String(prefix)}: expected an integer from 0 to 128`,
    )
  }
}

export function assertAddress(value: bigint): void {
  if (value < 0n || value > IPV6_MAX) {
    throw new Ipv6Error(`${value} is not a valid 128 bit address`)
  }
}

export function parseIpv6(text: string): bigint {
  const trimmed = text.trim()

  if (trimmed === '') {
    throw new Ipv6Error('invalid IPv6 address "": value is empty')
  }

  if (!trimmed.includes(':')) {
    throw new Ipv6Error(`invalid IPv6 address "${text}": expected at least one colon`)
  }

  if (trimmed.includes(':::')) {
    throw new Ipv6Error(`invalid IPv6 address "${text}": ":::" is not valid`)
  }

  if (trimmed.indexOf('::') !== trimmed.lastIndexOf('::')) {
    throw new Ipv6Error(`invalid IPv6 address "${text}": "::" may appear only once`)
  }

  const working = expandEmbeddedIpv4(trimmed, text)

  const doubleAt = working.indexOf('::')
  const hasCompression = doubleAt !== -1

  const headText = hasCompression ? working.slice(0, doubleAt) : working
  const tailText = hasCompression ? working.slice(doubleAt + 2) : ''

  const head = headText === '' ? [] : headText.split(':')
  const tail = tailText === '' ? [] : tailText.split(':')

  for (const group of [...head, ...tail]) {
    if (group === '') {
      throw new Ipv6Error(`invalid IPv6 address "${text}": empty group`)
    }
    if (!/^[0-9a-fA-F]{1,4}$/.test(group)) {
      throw new Ipv6Error(
        `invalid IPv6 address "${text}": group "${group}" is not 1 to 4 hex digits`,
      )
    }
  }

  const provided = head.length + tail.length

  if (hasCompression) {
    if (provided >= 8) {
      throw new Ipv6Error(
        `invalid IPv6 address "${text}": "::" must replace at least one zero group`,
      )
    }
  } else if (provided !== 8) {
    throw new Ipv6Error(
      `invalid IPv6 address "${text}": expected 8 groups, found ${provided}`,
    )
  }

  const groups = hasCompression
    ? [...head, ...new Array<string>(8 - provided).fill('0'), ...tail]
    : [...head]

  let value = 0n
  for (const group of groups) {
    value = (value << 16n) | BigInt(Number.parseInt(group, 16))
  }

  assertAddress(value)
  return value
}

function expandEmbeddedIpv4(text: string, original: string): string {
  const lastColon = text.lastIndexOf(':')
  const token = text.slice(lastColon + 1)

  if (!token.includes('.')) return text

  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(token)) {
    throw new Ipv6Error(`invalid embedded IPv4 in "${original}": "${token}" is malformed`)
  }

  const octets = token.split('.').map(Number)

  for (const octet of octets) {
    if (!Number.isInteger(octet) || octet < 0 || octet > 255) {
      throw new Ipv6Error(
        `invalid embedded IPv4 in "${original}": octet "${octet}" out of range`,
      )
    }
  }

  const [a = 0, b = 0, c = 0, d = 0] = octets
  const high = ((a << 8) | b).toString(16).padStart(4, '0')
  const low = ((c << 8) | d).toString(16).padStart(4, '0')

  return `${text.slice(0, lastColon + 1)}${high}:${low}`
}

export function formatIpv6(value: bigint): string {
  assertAddress(value)

  const groups: number[] = []
  for (let shift = 112n; shift >= 0n; shift -= 16n) {
    groups.push(Number((value >> shift) & 0xffffn))
  }

  let bestStart = -1
  let bestLength = 0
  let currentStart = -1
  let currentLength = 0

  for (let i = 0; i < groups.length; i += 1) {
    if (groups[i] === 0) {
      if (currentStart === -1) currentStart = i
      currentLength += 1
      if (currentLength > bestLength) {
        bestLength = currentLength
        bestStart = currentStart
      }
    } else {
      currentStart = -1
      currentLength = 0
    }
  }

  if (bestLength < 2) return groups.map((g) => g.toString(16)).join(':')

  const head = groups.slice(0, bestStart).map((g) => g.toString(16))
  const tail = groups.slice(bestStart + bestLength).map((g) => g.toString(16))

  return `${head.join(':')}::${tail.join(':')}`
}

export function parseCidr(text: string): Ipv6Cidr {
  const trimmed = text.trim()
  const slash = trimmed.indexOf('/')

  if (slash === -1) {
    return { address: parseIpv6(trimmed), prefix: IPV6_BITS }
  }

  const address = parseIpv6(trimmed.slice(0, slash))
  const prefixText = trimmed.slice(slash + 1)

  if (!/^\d{1,3}$/.test(prefixText)) {
    throw new Ipv6Error(`invalid IPv6 prefix "${prefixText}"`)
  }

  const prefix = Number(prefixText)
  assertPrefix(prefix)

  return { address, prefix }
}

export function formatCidr(cidr: Ipv6Cidr): string {
  assertPrefix(cidr.prefix)
  return `${formatIpv6(cidr.address)}/${cidr.prefix}`
}

export function maskFromPrefix(prefix: number): bigint {
  assertPrefix(prefix)
  if (prefix === 0) return 0n
  return ((1n << BigInt(prefix)) - 1n) << BigInt(IPV6_BITS - prefix)
}

export function networkAddress(cidr: Ipv6Cidr): Ipv6Cidr {
  return { address: cidr.address & maskFromPrefix(cidr.prefix), prefix: cidr.prefix }
}

export function totalAddresses(cidr: Ipv6Cidr): bigint {
  return 1n << BigInt(IPV6_BITS - cidr.prefix)
}

export function containsAddress(container: Ipv6Cidr, address: bigint): boolean {
  const mask = maskFromPrefix(container.prefix)
  return (address & mask) === (container.address & mask)
}

export function subnetAtIndex(cidr: Ipv6Cidr, index: number): Ipv6Cidr {
  if (cidr.prefix > 64) {
    throw new Ipv6Error(
      `cannot split ${formatCidr(cidr)}: a /64 is smaller than the given prefix`,
    )
  }

  const count = 1n << BigInt(64 - cidr.prefix)
  if (!Number.isInteger(index) || index < 0 || BigInt(index) >= count) {
    throw new Ipv6Error(`index ${index} is out of range for ${formatCidr(cidr)}`)
  }

  return {
    address: networkAddress(cidr).address + BigInt(index) * (1n << 64n),
    prefix: 64,
  }
}

export function splitInto64s(cidr: Ipv6Cidr): Ipv6Cidr[] {
  const base = networkAddress(cidr)

  if (base.prefix > 64) {
    throw new Ipv6Error(
      `cannot split ${formatCidr(base)} into /64 blocks: a /64 is smaller than the given prefix`,
    )
  }

  if (base.prefix === 64) return [{ address: base.address, prefix: 64 }]

  const count = Number(1n << BigInt(64 - base.prefix))
  if (!Number.isSafeInteger(count)) {
    throw new Ipv6Error(
      `cannot split ${formatCidr(base)}: block count is too large to enumerate`,
    )
  }

  const stride = 1n << 64n
  const result: Ipv6Cidr[] = []

  for (let i = 0; i < count; i += 1) {
    result.push({ address: base.address + BigInt(i) * stride, prefix: 64 })
  }

  return result
}
