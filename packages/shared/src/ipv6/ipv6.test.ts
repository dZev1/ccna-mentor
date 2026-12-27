import { describe, expect, it } from 'vitest'
import {
  GUA_CIDR,
  Ipv6Error,
  addressClassName,
  containsAddress,
  eui64FromMac,
  formatIpv6,
  interfaceId,
  isGlobalUnicast,
  isLinkLocal,
  isMulticast,
  isUniqueLocal,
  isEui64Iid,
  linkLocalFromMac,
  macFromEui64,
  maskFromPrefix,
  networkAddress,
  parseCidr,
  parseIpv6,
  parseMac,
  splitInto64s,
  totalAddresses,
  type Ipv6Cidr,
} from './index.ts'

const v6 = (text: string): string => formatIpv6(parseIpv6(text))

describe('IPv6 parsing and formatting', () => {
  it('round trips full forms', () => {
    const cases: readonly [string, string][] = [
      ['2001:0db8:0000:0000:0000:0000:0000:0001', '2001:db8::1'],
      ['2001:db8:0:0:0:0:0:1', '2001:db8::1'],
      ['fe80:0:0:0:0:0:0:1', 'fe80::1'],
      ['2001:0db8:0000:0000:0000:0000:0000:0000', '2001:db8::'],
      ['0000:0000:0000:0000:0000:0000:0000:0001', '::1'],
    ]

    for (const [input, expected] of cases) {
      expect(v6(input), input).toBe(expected)
    }
  })

  it('compresses the longest zero run per RFC 5952', () => {
    expect(v6('2001:0db8:0000:0000:0001:0000:0000:0001')).toBe('2001:db8::1:0:0:1')
    expect(v6('0:0:0:0:0:0:0:0')).toBe('::')
    expect(v6('fe80:0:0:0:0:0:0:0')).toBe('fe80::')
  })

  it('does not compress a single zero group', () => {
    expect(v6('1:0:2:3:4:5:6:7')).toBe('1:0:2:3:4:5:6:7')
  })

  it('accepts an embedded IPv4 suffix', () => {
    expect(v6('::ffff:192.168.1.1')).toBe('::ffff:c0a8:101')
    expect(parseIpv6('::ffff:192.168.1.1')).toBe(parseIpv6('::ffff:c0a8:101'))
  })

  it('parses the all zero address', () => {
    expect(parseIpv6('::')).toBe(0n)
    expect(v6('::')).toBe('::')
  })

  it('rejects malformed input', () => {
    for (const bad of [
      '2001:db8::1::2',
      ':::',
      '12345::1',
      'gggg::1',
      '1:2:3:4:5:6:7',
      '1:2:3:4:5:6:7:8:9',
      '1.2.3.4',
      '',
    ]) {
      expect(() => parseIpv6(bad), bad).toThrow(Ipv6Error)
    }
  })

  it('parses a CIDR and normalizes the network', () => {
    const parsed = parseCidr('2001:db8:1234:5678::9/64')
    expect(parsed.prefix).toBe(64)
    expect(formatIpv6(parsed.address)).toBe('2001:db8:1234:5678::9')
    expect(formatIpv6(networkAddress(parsed).address)).toBe('2001:db8:1234:5678::')
  })

  it('rejects out of range IPv6 prefixes', () => {
    expect(() => parseCidr('::/129')).toThrow(Ipv6Error)
    expect(() => maskFromPrefix(129)).toThrow(Ipv6Error)
    expect(() => maskFromPrefix(-1)).toThrow(Ipv6Error)
  })

  it('counts addresses with BigInt', () => {
    expect(totalAddresses({ address: 0n, prefix: 0 })).toBe(1n << 128n)
    expect(totalAddresses({ address: 0n, prefix: 64 })).toBe(1n << 64n)
    expect(totalAddresses({ address: 0n, prefix: 128 })).toBe(1n)
  })
})

describe('IPv6 classification', () => {
  it('identifies link local fe80::/10', () => {
    expect(isLinkLocal(parseIpv6('fe80::1'))).toBe(true)
    expect(isLinkLocal(parseIpv6('febf:ffff:ffff:ffff:ffff:ffff:ffff:ffff'))).toBe(true)
    expect(isLinkLocal(parseIpv6('fec0::1'))).toBe(false)
    expect(isLinkLocal(parseIpv6('fe7f:ffff::1'))).toBe(false)
  })

  it('identifies global unicast 2000::/3', () => {
    expect(isGlobalUnicast(parseIpv6('2001:db8::1'))).toBe(true)
    expect(isGlobalUnicast(parseIpv6('3fff::1'))).toBe(true)
    expect(isGlobalUnicast(parseIpv6('1fff::1'))).toBe(false)
    expect(isGlobalUnicast(parseIpv6('4000::1'))).toBe(false)
    expect(GUA_CIDR.prefix).toBe(3)
  })

  it('identifies unique local fc00::/7 and multicast ff00::/8', () => {
    expect(isUniqueLocal(parseIpv6('fd00::1'))).toBe(true)
    expect(isUniqueLocal(parseIpv6('fc00::1'))).toBe(true)
    expect(isUniqueLocal(parseIpv6('fe00::1'))).toBe(false)
    expect(isMulticast(parseIpv6('ff02::1'))).toBe(true)
    expect(isMulticast(parseIpv6('ff00::1'))).toBe(true)
  })

  it('describes the address class', () => {
    expect(addressClassName(parseIpv6('fe80::1'))).toContain('link local')
    expect(addressClassName(parseIpv6('2001:db8::1'))).toContain('global unicast')
    expect(addressClassName(0n)).toBe('unspecified')
  })
})

describe('EUI-64', () => {
  it('builds the modified interface id from a MAC', () => {
    expect(eui64FromMac('00:11:22:33:44:55').toString(16).padStart(16, '0')).toBe(
      '021122fffe334455',
    )
  })

  it('flips the universal local bit of the first octet', () => {
    for (const mac of ['02:00:00:00:00:01', '00:11:22:33:44:55', 'de:ad:be:ef:00:01']) {
      const iid = eui64FromMac(mac)
      const macFirst = Number.parseInt(mac.slice(0, 2), 16)
      const iidFirst = Number((iid >> 56n) & 0xffn)

      expect(iidFirst).toBe(macFirst ^ 0b10)
    }
  })

  it('inverts the U/L bit, as RFC 4291 specifies', () => {
    for (const mac of ['00:00:00:00:00:01', '0a:1b:2c:3d:4e:5f', 'de:ad:be:ef:00:01']) {
      const iidFirst = Number((eui64FromMac(mac) >> 56n) & 0xffn)
      const macFirst = Number.parseInt(mac.slice(0, 2), 16)

      expect(iidFirst & 0b10).toBe((macFirst & 0b10) ^ 0b10)
    }
  })

  it('always places ff:fe in the middle of the identifier', () => {
    for (const mac of ['00:11:22:33:44:55', '0a:1b:2c:3d:4e:5f', 'de:ad:be:ef:00:01']) {
      const iid = eui64FromMac(mac)

      expect(Number((iid >> 32n) & 0xffn)).toBe(0xff)
      expect(Number((iid >> 24n) & 0xffn)).toBe(0xfe)
      expect(isEui64Iid(iid)).toBe(true)
      expect(iid).toBeLessThan(1n << 64n)
    }
  })

  it('inverts back to the original MAC', () => {
    for (const mac of ['00:11:22:33:44:55', '0a:1b:2c:3d:4e:5f', 'de:ad:be:ef:00:01']) {
      expect(macFromEui64(eui64FromMac(mac))).toBe(mac)
    }
  })

  it('derives the link local address from a MAC', () => {
    expect(linkLocalFromMac('00:11:22:33:44:55')).toBe('fe80::211:22ff:fe33:4455')
    expect(isLinkLocal(parseIpv6(linkLocalFromMac('00:11:22:33:44:55')))).toBe(true)
  })

  it('keeps the interface id inside the low 64 bits', () => {
    const iid = eui64FromMac('00:11:22:33:44:55')
    expect(interfaceId(iid)).toBe(iid)
    expect(iid).toBeLessThan(1n << 64n)
  })

  it('rejects a malformed MAC', () => {
    expect(() => parseMac('00:11:22:33:44')).toThrow(Ipv6Error)
    expect(() => parseMac('00:11:22:33:44:zz')).toThrow(Ipv6Error)
    expect(() => parseMac('0011.2233.4455')).toThrow(Ipv6Error)
  })

  it('rejects an IID that is not EUI-64 shaped', () => {
    expect(() => macFromEui64(1n)).toThrow(Ipv6Error)
    expect(isEui64Iid(1n)).toBe(false)
  })
})

describe('IPv6 /64 splitting', () => {
  it('splits a /48 into 65536 /64s', () => {
    const blocks = splitInto64s({ address: parseIpv6('2001:db8::'), prefix: 48 })

    expect(blocks).toHaveLength(65536)
    expect(formatIpv6(blocks[0]?.address as bigint)).toBe('2001:db8::')
    expect(formatIpv6(blocks[1]?.address as bigint)).toBe('2001:db8:0:1::')
    expect(blocks.every((b) => b.prefix === 64)).toBe(true)
  })

  it('splits a /60 into 16 /64s', () => {
    const blocks = splitInto64s({ address: parseIpv6('2001:db8::'), prefix: 60 })

    expect(blocks).toHaveLength(16)
    expect(formatIpv6(blocks[0]?.address as bigint)).toBe('2001:db8::')
    expect(formatIpv6(blocks[15]?.address as bigint)).toBe('2001:db8:0:f::')
  })

  it('returns the block itself when already a /64', () => {
    const blocks = splitInto64s({ address: parseIpv6('2001:db8:1:2::1'), prefix: 64 })
    expect(blocks).toHaveLength(1)
    expect(formatIpv6(blocks[0]?.address as bigint)).toBe('2001:db8:1:2::')
  })

  it('refuses to split a prefix longer than /64', () => {
    expect(() => splitInto64s({ address: parseIpv6('2001:db8::1'), prefix: 65 })).toThrow(
      Ipv6Error,
    )
  })

  it('does not enumerate an unbounded number of blocks', () => {
    expect(() => splitInto64s({ address: 0n, prefix: 0 })).toThrow(Ipv6Error)
  })
})

describe('IPv6 containment', () => {
  it('matches on the prefix length', () => {
    const container: Ipv6Cidr = { address: parseIpv6('2001:db8:1::'), prefix: 48 }

    expect(containsAddress(container, parseIpv6('2001:db8:1:2::3'))).toBe(true)
    expect(containsAddress(container, parseIpv6('2001:db8:2::3'))).toBe(false)
  })
})
