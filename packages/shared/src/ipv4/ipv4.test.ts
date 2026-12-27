import { describe, expect, it } from 'vitest'
import {
  AllocationError,
  InvalidAddressError,
  InvalidHostCountError,
  NonContiguousMaskError,
  broadcastAddress,
  containsCidr,
  formatCidr,
  formatIpv4,
  hostRange,
  isContiguousMask,
  longestPrefixMatch,
  maskFromPrefix,
  networkAddress,
  parseCidr,
  parseHex,
  parseIpv4,
  prefixForHosts,
  subnetIncrement,
  prefixFromMask,
  prefixFromWildcard,
  rangeToCidrs,
  splitIntoEqual,
  summarize,
  toBinary,
  toHex,
  toNibbleBinary,
  totalAddresses,
  usableAddresses,
  vlsm,
  wildcardFromPrefix,
  type Ipv4Cidr,
} from './index.ts'

const cidr = (text: string): Ipv4Cidr => parseCidr(text)
const ip = (text: string): string => formatIpv4(parseIpv4(text))

describe('parsing', () => {
  it('round trips every octet boundary', () => {
    for (const text of [
      '0.0.0.0',
      '0.0.0.1',
      '0.0.1.0',
      '1.0.0.0',
      '127.0.0.1',
      '128.0.0.1',
      '191.255.255.255',
      '192.168.1.1',
      '223.255.255.255',
      '224.0.0.0',
      '239.255.255.255',
      '240.0.0.0',
      '254.255.255.255',
      '255.255.255.254',
      '255.255.255.255',
    ]) {
      expect(ip(text)).toBe(text)
    }
  })

  it('rejects malformed input instead of guessing', () => {
    for (const bad of [
      '10.0.0',
      '10.0.0.0.1',
      '10.0.0.256',
      '10.0.0.-1',
      '10.0.0.a',
      '',
      '10..0.1',
    ]) {
      expect(() => parseIpv4(bad), bad).toThrow(InvalidAddressError)
    }
  })

  it('rejects leading zeros because they are ambiguous with octal', () => {
    expect(() => parseIpv4('192.168.001.1')).toThrow(InvalidAddressError)
    expect(() => parseIpv4('010.0.0.1')).toThrow(InvalidAddressError)
    expect(ip('0.0.0.0')).toBe('0.0.0.0')
  })

  it('parses a bare address as a host route', () => {
    expect(cidr('10.1.2.3')).toEqual({ address: parseIpv4('10.1.2.3'), prefix: 32 })
  })

  it('does not normalize the address when parsing a CIDR', () => {
    expect(cidr('10.0.1.5/24').address).toBe(parseIpv4('10.0.1.5'))
    expect(formatCidr(networkAddress(cidr('10.0.1.5/24')))).toBe('10.0.1.0/24')
  })

  it('rejects out of range prefixes', () => {
    expect(() => parseCidr('10.0.0.0/33')).toThrow()
    expect(() => parseCidr('10.0.0.0/-1')).toThrow()
    expect(() => parseCidr('10.0.0.0/x')).toThrow()
  })

  it('converts to hex and binary', () => {
    expect(toHex(parseIpv4('192.168.1.1'))).toBe('C0A80101')
    expect(parseHex('c0a80101')).toBe(parseIpv4('192.168.1.1'))
    expect(toBinary(parseIpv4('255.255.255.255'))).toBe(
      '11111111.11111111.11111111.11111111',
    )
    expect(toBinary(0)).toBe('00000000.00000000.00000000.00000000')
    expect(toNibbleBinary(parseIpv4('172.16.0.0'))).toBe(
      '1010 1100.0001 0000.0000 0000.0000 0000',
    )
  })
})

describe('masks', () => {
  it('maps every prefix to its mask and back', () => {
    for (let prefix = 0; prefix <= 32; prefix += 1) {
      expect(prefixFromMask(maskFromPrefix(prefix))).toBe(prefix)
    }
  })

  it('handles the /0 and /32 extremes', () => {
    expect(maskFromPrefix(0)).toBe(0)
    expect(formatIpv4(maskFromPrefix(0))).toBe('0.0.0.0')
    expect(maskFromPrefix(32)).toBe(0xffffffff)
    expect(formatIpv4(maskFromPrefix(32))).toBe('255.255.255.255')
  })

  it('rejects non contiguous masks', () => {
    expect(isContiguousMask(parseIpv4('255.255.255.0'))).toBe(true)
    expect(isContiguousMask(parseIpv4('255.0.255.0'))).toBe(false)
    expect(isContiguousMask(parseIpv4('0.255.255.255'))).toBe(false)
    expect(() => prefixFromMask(parseIpv4('255.255.0.255'))).toThrow(
      NonContiguousMaskError,
    )
  })

  it('inverts masks into wildcard masks', () => {
    expect(formatIpv4(wildcardFromPrefix(24))).toBe('0.0.0.255')
    expect(formatIpv4(wildcardFromPrefix(25))).toBe('0.0.0.127')
    expect(formatIpv4(wildcardFromPrefix(30))).toBe('0.0.0.3')
    expect(formatIpv4(wildcardFromPrefix(32))).toBe('0.0.0.0')
    expect(formatIpv4(wildcardFromPrefix(0))).toBe('255.255.255.255')
  })

  it('maps every wildcard back to its prefix', () => {
    for (let prefix = 0; prefix <= 32; prefix += 1) {
      expect(prefixFromWildcard(wildcardFromPrefix(prefix))).toBe(prefix)
    }
  })

  it('treats 0.0.0.0 wildcard as a single host', () => {
    expect(prefixFromWildcard(0)).toBe(32)
  })
})

describe('network, broadcast and host counts', () => {
  it('computes the basics of a /24', () => {
    const net = cidr('192.168.10.77/24')

    expect(formatIpv4(networkAddress(net).address)).toBe('192.168.10.0')
    expect(formatIpv4(broadcastAddress(net).address)).toBe('192.168.10.255')
    expect(totalAddresses(net)).toBe(256)
    expect(usableAddresses(net)).toBe(254)
  })

  it('normalizes a non network address', () => {
    const net = cidr('10.0.1.5/16')
    expect(formatCidr(networkAddress(net))).toBe('10.0.0.0/16')
    expect(formatCidr(broadcastAddress(net))).toBe('10.0.255.255/16')
  })

  it('handles the /32 host route', () => {
    const host = cidr('10.1.1.1/32')

    expect(totalAddresses(host)).toBe(1)
    expect(usableAddresses(host)).toBe(1)
    expect(formatIpv4(networkAddress(host).address)).toBe('10.1.1.1')
    expect(formatIpv4(broadcastAddress(host).address)).toBe('10.1.1.1')

    const range = hostRange(host)
    expect(range.first).toBe(parseIpv4('10.1.1.1'))
    expect(range.last).toBe(parseIpv4('10.1.1.1'))
    expect(range.count).toBe(1)
  })

  it('handles the /31 point to point link per RFC 3021', () => {
    const p2p = cidr('10.1.1.0/31')

    expect(totalAddresses(p2p)).toBe(2)
    expect(usableAddresses(p2p)).toBe(2)
    expect(usableAddresses(p2p, { rfc3021: false })).toBe(0)

    const range = hostRange(p2p)
    expect(formatIpv4(range.first)).toBe('10.1.1.0')
    expect(formatIpv4(range.last)).toBe('10.1.1.1')
    expect(range.count).toBe(2)
  })

  it('handles the /0 default route without overflowing', () => {
    const all = cidr('0.0.0.0/0')

    expect(totalAddresses(all)).toBe(4294967296)
    expect(usableAddresses(all)).toBe(4294967294)
    expect(formatIpv4(networkAddress(all).address)).toBe('0.0.0.0')
    expect(formatIpv4(broadcastAddress(all).address)).toBe('255.255.255.255')
    expect(maskFromPrefix(0)).toBe(0)
  })

  it('never reports a usable range that leaks the broadcast', () => {
    for (let prefix = 0; prefix <= 32; prefix += 1) {
      const net = cidr(`10.0.0.0/${prefix}`)
      const range = hostRange(net)
      const broadcast = broadcastAddress(net).address

      if (prefix > 30) {
        expect(range.first).toBeLessThanOrEqual(range.last)
      } else {
        expect(range.first).toBe(networkAddress(net).address + 1)
        expect(range.last).toBe(broadcast - 1)
        expect(range.count).toBe(usableAddresses(net))
      }
    }
  })

  it('finds the smallest prefix that fits a host requirement', () => {
    expect(prefixForHosts(1)).toBe(32)
    expect(prefixForHosts(2)).toBe(31)
    expect(prefixForHosts(3)).toBe(29)
    expect(prefixForHosts(4)).toBe(29)
    expect(prefixForHosts(5)).toBe(29)
    expect(prefixForHosts(6)).toBe(29)
    expect(prefixForHosts(9)).toBe(28)
    expect(prefixForHosts(14)).toBe(28)
    expect(prefixForHosts(15)).toBe(27)
    expect(prefixForHosts(25)).toBe(27)
    expect(prefixForHosts(26)).toBe(27)
    expect(prefixForHosts(30)).toBe(27)
    expect(prefixForHosts(31)).toBe(26)
    expect(prefixForHosts(254)).toBe(24)
    expect(prefixForHosts(255)).toBe(23)
    expect(prefixForHosts(4294967294)).toBe(0)
  })

  it('uses the classic rule when RFC 3021 is disabled', () => {
    expect(prefixForHosts(2, { rfc3021: false })).toBe(30)
    expect(prefixForHosts(4, { rfc3021: false })).toBe(29)
  })

  it('rejects impossible host requirements', () => {
    expect(() => prefixForHosts(0)).toThrow(InvalidHostCountError)
    expect(() => prefixForHosts(-5)).toThrow(InvalidHostCountError)
    expect(() => prefixForHosts(1.5)).toThrow(InvalidHostCountError)
    expect(() => prefixForHosts(4294967295)).toThrow(AllocationError)
  })
})

describe('equal splits', () => {
  it('splits a /24 into 256 /32s', () => {
    const parts = splitIntoEqual(cidr('192.168.1.0/24'), 256)

    expect(parts).toHaveLength(256)
    expect(formatCidr(parts[0] as Ipv4Cidr)).toBe('192.168.1.0/32')
    expect(formatCidr(parts[255] as Ipv4Cidr)).toBe('192.168.1.255/32')
  })

  it('splits evenly and tiles the parent exactly', () => {
    const parent = cidr('10.0.0.0/16')
    const parts = splitIntoEqual(parent, 8)

    expect(parts).toHaveLength(8)
    for (const part of parts) {
      expect(totalAddresses(part)).toBe(8192)
      expect(containsCidr(parent, part)).toBe(true)
    }
    expect(formatCidr(parts[0] as Ipv4Cidr)).toBe('10.0.0.0/19')
    expect(formatCidr(parts[7] as Ipv4Cidr)).toBe('10.0.224.0/19')
  })

  it('honors a non network parent address', () => {
    const parts = splitIntoEqual(cidr('10.0.5.9/22'), 4)
    expect(formatCidr(parts[0] as Ipv4Cidr)).toBe('10.0.4.0/24')
  })

  it('rejects counts that are not powers of two', () => {
    expect(() => subnetIncrement(3)).toThrow()
    expect(() => subnetIncrement(6)).toThrow()
    expect(() => subnetIncrement(0)).toThrow()
    expect(subnetIncrement(8)).toBe(3)
  })

  it('rejects a split that does not fit the parent', () => {
    expect(() => splitIntoEqual(cidr('10.0.0.0/24'), 512)).toThrow()
    expect(() => splitIntoEqual(cidr('10.0.0.0/30'), 8)).toThrow()
    expect(splitIntoEqual(cidr('10.0.0.0/30'), 4)).toHaveLength(4)
  })
})

describe('VLSM', () => {
  it('allocates largest first and never overlaps', () => {
    const result = vlsm(cidr('192.168.1.0/24'), [
      { id: 'a', hosts: 60 },
      { id: 'b', hosts: 30 },
      { id: 'c', hosts: 20 },
    ])

    expect(result.allocations.map((a) => a.id)).toEqual(['a', 'b', 'c'])
    expect(formatCidr(result.allocations[0]?.cidr as Ipv4Cidr)).toBe('192.168.1.0/26')
    expect(formatCidr(result.allocations[1]?.cidr as Ipv4Cidr)).toBe('192.168.1.64/27')
    expect(formatCidr(result.allocations[2]?.cidr as Ipv4Cidr)).toBe('192.168.1.96/27')

    for (const a of result.allocations) {
      expect(a.usable).toBeGreaterThanOrEqual(a.hosts)
    }
  })

  it('handles a classic four subnet VLSM exercise', () => {
    const result = vlsm(cidr('192.168.10.0/24'), [
      { id: 'sales', hosts: 100 },
      { id: 'hr', hosts: 50 },
      { id: 'guests', hosts: 25 },
      { id: 'wan', hosts: 2 },
    ])

    expect(formatCidr(result.allocations[0]?.cidr as Ipv4Cidr)).toBe('192.168.10.0/25')
    expect(formatCidr(result.allocations[1]?.cidr as Ipv4Cidr)).toBe('192.168.10.128/26')
    expect(formatCidr(result.allocations[2]?.cidr as Ipv4Cidr)).toBe('192.168.10.192/27')
    expect(formatCidr(result.allocations[3]?.cidr as Ipv4Cidr)).toBe('192.168.10.224/31')

    const wan = result.allocations[3]
    expect(wan?.firstUsable).toBe(parseIpv4('192.168.10.224'))
    expect(wan?.lastUsable).toBe(parseIpv4('192.168.10.225'))

    expect(result.freeTotal).toBe(30)
    expect(result.remaining.length).toBeGreaterThan(0)
    expect(result.remaining.reduce((sum, r) => sum + totalAddresses(r), 0)).toBe(30)
  })

  it('sorts by hosts and breaks ties by id for determinism', () => {
    const result = vlsm(cidr('10.0.0.0/22'), [
      { id: 'zeta', hosts: 10 },
      { id: 'alpha', hosts: 10 },
      { id: 'mid', hosts: 100 },
    ])

    expect(result.allocations.map((a) => a.id)).toEqual(['mid', 'alpha', 'zeta'])
  })

  it('fails clearly when a requirement does not fit', () => {
    expect(() =>
      vlsm(cidr('10.0.0.0/28'), [
        { id: 'small', hosts: 10 },
        { id: 'huge', hosts: 200 },
      ]),
    ).toThrow(AllocationError)

    expect(() =>
      vlsm(cidr('10.0.0.0/28'), [
        { id: 'small', hosts: 10 },
        { id: 'huge', hosts: 200 },
      ]),
    ).toThrow(/huge/)
  })

  it('fails when the aggregate need exceeds the parent even if each fits alone', () => {
    expect(() =>
      vlsm(cidr('10.0.0.0/28'), [
        { id: 'a', hosts: 10 },
        { id: 'b', hosts: 10 },
      ]),
    ).toThrow(AllocationError)
  })

  it('fails on a duplicated requirement id', () => {
    expect(() =>
      vlsm(cidr('10.0.0.0/24'), [
        { id: 'a', hosts: 10 },
        { id: 'a', hosts: 20 },
      ]),
    ).toThrow(/duplicate/)
  })

  it('returns the parent untouched when there are no requirements', () => {
    const result = vlsm(cidr('10.0.0.0/24'), [])
    expect(result.allocations).toHaveLength(0)
    expect(result.remaining.map((r) => formatCidr(r))).toEqual(['10.0.0.0/24'])
  })

  it('produces a deterministic result for the same input', () => {
    const requirements = [
      { id: 'a', hosts: 90 },
      { id: 'b', hosts: 45 },
      { id: 'c', hosts: 12 },
      { id: 'd', hosts: 4 },
    ]

    const first = vlsm(cidr('172.16.0.0/20'), requirements)
    const second = vlsm(cidr('172.16.0.0/20'), requirements)

    expect(first.allocations.map((a) => formatCidr(a.cidr))).toEqual(
      second.allocations.map((a) => formatCidr(a.cidr)),
    )
  })
})

describe('summarization', () => {
  it('converts a range into the minimal set of CIDRs', () => {
    const blocks = rangeToCidrs(parseIpv4('192.168.1.0'), parseIpv4('192.168.1.255'))

    expect(blocks.map((b) => formatCidr(b))).toEqual(['192.168.1.0/24'])
  })

  it('merges adjacent siblings', () => {
    const blocks = rangeToCidrs(parseIpv4('10.0.0.0'), parseIpv4('10.0.0.7'))
    expect(blocks.map((b) => formatCidr(b))).toEqual(['10.0.0.0/29'])
  })

  it('produces the minimal cover for a 6 address range', () => {
    const blocks = rangeToCidrs(parseIpv4('10.0.0.1'), parseIpv4('10.0.0.6'))

    expect(blocks.map((b) => formatCidr(b))).toEqual([
      '10.0.0.1/32',
      '10.0.0.2/31',
      '10.0.0.4/31',
      '10.0.0.6/32',
    ])
  })

  it('summarizes four contiguous /26s into one /24', () => {
    const routes = [
      cidr('10.1.1.0/26'),
      cidr('10.1.1.64/26'),
      cidr('10.1.1.128/26'),
      cidr('10.1.1.192/26'),
    ]

    expect(summarize(routes).map((r) => formatCidr(r))).toEqual(['10.1.1.0/24'])
  })

  it('does not invent a summary that would swallow unlisted space', () => {
    const routes = [cidr('10.1.1.0/26'), cidr('10.1.1.192/26')]
    const summary = summarize(routes)

    expect(summary.map((r) => formatCidr(r))).toEqual(['10.1.1.0/26', '10.1.1.192/26'])
  })

  it('leaves a lone route untouched', () => {
    expect(summarize([cidr('172.16.5.0/24')]).map((r) => formatCidr(r))).toEqual([
      '172.16.5.0/24',
    ])
  })

  it('handles an empty input', () => {
    expect(summarize([])).toEqual([])
  })

  it('does not blow up on a /0 range', () => {
    const blocks = rangeToCidrs(0, 4294967295)
    expect(blocks.map((b) => formatCidr(b))).toEqual(['0.0.0.0/0'])
  })
})

describe('longest prefix match', () => {
  const routes = [
    { cidr: cidr('0.0.0.0/0'), nextHop: 'default' },
    { cidr: cidr('10.0.0.0/8'), nextHop: 'corp' },
    { cidr: cidr('10.1.0.0/16'), nextHop: 'branch' },
    { cidr: cidr('10.1.2.0/24'), nextHop: 'floor' },
  ]

  it('picks the most specific match', () => {
    expect(longestPrefixMatch(routes, parseIpv4('10.1.2.5'))?.nextHop).toBe('floor')
    expect(longestPrefixMatch(routes, parseIpv4('10.1.3.5'))?.nextHop).toBe('branch')
    expect(longestPrefixMatch(routes, parseIpv4('10.9.3.5'))?.nextHop).toBe('corp')
    expect(longestPrefixMatch(routes, parseIpv4('8.8.8.8'))?.nextHop).toBe('default')
  })

  it('returns undefined when nothing matches', () => {
    expect(
      longestPrefixMatch([{ cidr: cidr('10.0.0.0/8') }], parseIpv4('8.8.8.8')),
    ).toBeUndefined()
  })

  it('does not depend on route order', () => {
    const reversed = [...routes].reverse()
    expect(longestPrefixMatch(reversed, parseIpv4('10.1.2.5'))?.nextHop).toBe('floor')
  })
})
