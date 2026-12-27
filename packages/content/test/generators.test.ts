import { describe, expect, it } from 'vitest'
import { createRng } from '@ccna/shared'
import type { Difficulty, GenerateContext } from '@ccna/shared'
import {
  subnetNetworkGenerator,
  longestPrefixMatchGenerator,
} from '../src/generators/subnetting.ts'
import {
  aclEvaluationGenerator,
  portSecurityGenerator,
  vlanHoppingGenerator,
} from '../src/generators/security.ts'
import { dhcpDoraGenerator, patOverloadGenerator } from '../src/generators/services.ts'
import {
  protocolPortGenerator,
  protocolTransportGenerator,
} from '../src/generators/protocol-port.ts'
import {
  etherchannelHashGenerator,
  etherchannelProtocolGenerator,
  macLearningGenerator,
} from '../src/generators/etherchannel.ts'
import { jsonParseGenerator } from '../src/generators/automation.ts'
import { privateRangeCountGenerator } from '../src/generators/private-range.ts'
import { randomPrivateCidr } from '../src/generators/addressing.ts'

function generate(difficulty: Difficulty, seed: string) {
  return subnetNetworkGenerator.generate({
    rng: createRng(seed),
    difficulty,
    topicId: 'd1-ipv4',
    domainId: 'd1',
  })
}

function hostFromStem(stem: string): string {
  const match = /Host (\d+\.\d+\.\d+\.\d+)/.exec(stem)
  if (match === null) throw new Error(`no host in stem: ${stem}`)
  return match[1] ?? ''
}

function correctText(question: {
  readonly options: readonly { readonly id: string; readonly text: string }[]
  readonly correct: readonly string[]
}): string {
  const id = question.correct[0]
  const option = question.options.find((item) => item.id === id)
  if (option === undefined) throw new Error(`no option for id ${String(id)}`)
  return option.text
}

describe('subnetNetworkGenerator', () => {
  it('el host del enunciado nunca es ya la dirección de red', () => {
    for (let i = 0; i < 40; i += 1) {
      const question = generate(((i % 3) + 2) as Difficulty, `host-${i}`)
      const answer = correctText(question)
      expect(hostFromStem(question.stem)).not.toBe(answer)
    }
  })

  it('básico (/16) y avanzado (/24) producen bloques distintos', () => {
    const basic = new Set<string>()
    const advanced = new Set<string>()
    for (let i = 0; i < 40; i += 1) {
      basic.add(correctText(generate(2, `basic-${i}`)))
      advanced.add(correctText(generate(4, `advanced-${i}`)))
    }

    for (const address of basic) expect(address).toMatch(/^(10|172|192)\./)
    for (const address of advanced) expect(address).toMatch(/^(10|172|192)\./)
    expect(basic.size).toBeGreaterThan(1)
    expect(advanced.size).toBeGreaterThan(1)
  })
})

describe('privateRangeCountGenerator', () => {
  it('las opciones son cantidades, no direcciones IP', () => {
    for (let i = 0; i < 40; i += 1) {
      const question = privateRangeCountGenerator.generate({
        rng: createRng(`size-${i}`),
        difficulty: 3,
        topicId: 'd1-ipv4',
        domainId: 'd1',
      })

      expect(question.options).toHaveLength(4)
      for (const option of question.options) {
        expect(option.text).not.toContain('/')
        expect(option.text).not.toContain('.')
        expect(Number(option.text.replace(/,/g, ''))).toBeGreaterThan(0)
      }

      const cidr = /does (\S+) contain/.exec(question.stem)?.[1]
      expect(cidr).toBeDefined()
      const prefix = Number(cidr?.split('/')[1])
      expect(correctText(question).replace(/,/g, '')).toBe(String(2 ** (32 - prefix)))
    }
  })
})

describe('stems con tabla', () => {
  const cases = [
    { name: 'gen-acl-evaluation', generator: aclEvaluationGenerator },
    { name: 'gen-routing-lp-match', generator: longestPrefixMatchGenerator },
    { name: 'gen-json-parse', generator: jsonParseGenerator },
  ] as const

  it('usan saltos de linea reales, no la secuencia literal \\n', () => {
    for (const { name, generator } of cases) {
      for (let i = 0; i < 20; i += 1) {
        const question = generator.generate({
          rng: createRng(`${name}-${i}`),
          difficulty: 3,
          topicId: 'd5-acls',
          domainId: '5.0',
        })
        expect(question.stem, `${name} seed ${i}`).toContain('\n')
        expect(question.stem, `${name} seed ${i}`).not.toContain('\\n')
      }
    }
  })
})

describe('randomPrivateCidr', () => {
  const FAMILIES = [
    { base: 0x0a000000, size: 0x01000000 },
    { base: 0xac100000, size: 0x00100000 },
    { base: 0xc0a80000, size: 0x00010000 },
  ]

  function insideFamily(network: number): boolean {
    return FAMILIES.some((f) => network >= f.base && network < f.base + f.size)
  }

  it('siempre devuelve una red alineada dentro de las familias RFC1918', () => {
    for (let prefix = 8; prefix <= 30; prefix += 1) {
      for (let run = 0; run < 40; run += 1) {
        const ctx: GenerateContext = {
          rng: createRng(`cidr-${prefix}-${run}`),
          difficulty: 3,
          topicId: 't',
          domainId: '3.0',
        }
        const { cidr, network } = randomPrivateCidr(ctx, prefix)
        expect(insideFamily(network), `${cidr} is outside RFC1918`).toBe(true)
        expect(network % 2 ** (32 - prefix), `${cidr} is not aligned`).toBe(0)
        expect(cidr).toBe(`${networkToIp(network)}/${prefix}`)
      }
    }
  })

  it('falla con prefijos que no dejan direcciones utiles', () => {
    const ctx: GenerateContext = {
      rng: createRng('x'),
      difficulty: 3,
      topicId: 't',
      domainId: '3.0',
    }
    expect(() => randomPrivateCidr(ctx, 31)).toThrow()
    expect(() => randomPrivateCidr(ctx, 32)).toThrow()
    expect(() => randomPrivateCidr(ctx, 7)).toThrow()
  })
})

function networkToIp(value: number): string {
  return [24, 16, 8, 0].map((shift) => (value >>> shift) & 255).join('.')
}

describe('dhcpDoraGenerator', () => {
  it('mapea correct al orden cronológico real y no al orden mezclado', () => {
    const expectedSequences = [
      ['Discover', 'Offer', 'Request', 'Acknowledge'],
      ['SELECTING', 'BOUND', 'RENEWING', 'REBINDING'],
      [
        'The stub resolver queries its local DNS server',
        'The local DNS server queries a root server',
        'The root server refers to the TLD servers',
        'The authoritative server answers with the record',
      ],
      [
        'BOUND state with an active lease',
        'Unicast REQUEST at T1 (50% of lease) goes unanswered',
        'Broadcast REQUEST at T2 (87.5% of lease) in REBINDING',
        'ACK from a responding DHCP server',
      ],
      [
        'Discover',
        'Offers arrive from both servers',
        'Request (naming the chosen server)',
        'Acknowledge',
      ],
    ]

    const nonTrivialOrders = new Set<string>()
    for (let i = 0; i < 40; i += 1) {
      const q = dhcpDoraGenerator.generate({
        rng: createRng(`dora-${i}`),
        difficulty: 1,
        topicId: 'd4-dhcp-dns',
        domainId: '4.0',
      })
      const byId = new Map(q.options.map((o) => [o.id, o.text]))
      const resolved = q.correct.map((id) => byId.get(id))
      expect(expectedSequences).toContainEqual(resolved)
      nonTrivialOrders.add(q.correct.join(','))
    }
    expect(nonTrivialOrders.size).toBeGreaterThan(1)
  })
})

describe('protocolTransportGenerator', () => {
  const SERVICE_TRANSPORT: Readonly<Record<string, 'TCP' | 'UDP'>> = {
    SSH: 'TCP',
    Telnet: 'TCP',
    SMTP: 'TCP',
    HTTP: 'TCP',
    HTTPS: 'TCP',
    SMB: 'TCP',
    POP3: 'TCP',
    NFS: 'TCP',
    RDP: 'TCP',
    DNS: 'UDP',
    'DHCP server': 'UDP',
    'DHCP client': 'UDP',
    TFTP: 'UDP',
    NTP: 'UDP',
    SNMP: 'UDP',
    'SNMP trap': 'UDP',
  }

  it('includes 0 same-transport distractors across 200 seeds', () => {
    for (let i = 0; i < 200; i += 1) {
      const difficulty = ((i % 3) + 2) as Difficulty
      const q = protocolTransportGenerator.generate({
        rng: createRng(`transport-${i}`),
        difficulty,
        topicId: 'd1-tcp-udp',
        domainId: '1.0',
      })
      const targetTransport = q.stem.includes('over TCP') ? 'TCP' : 'UDP'
      const correctSet = new Set(q.correct)

      for (const option of q.options) {
        const transport = SERVICE_TRANSPORT[option.text]
        expect(transport, `unknown service ${option.text}`).toBeDefined()
        if (correctSet.has(option.id)) {
          expect(transport).toBe(targetTransport)
        } else {
          expect(transport, `seed ${i}: distractor ${option.text}`).not.toBe(
            targetTransport,
          )
        }
      }
    }
  })
})

describe('option count regressions', () => {
  it('longestPrefixMatchGenerator always returns 4 distinct options across 100 seeds', () => {
    for (let i = 0; i < 100; i += 1) {
      const q = longestPrefixMatchGenerator.generate({
        rng: createRng(`lpm-${i}`),
        difficulty: ((i % 3) + 3) as Difficulty,
        topicId: 'd3-static-routing',
        domainId: '3.0',
      })
      expect(q.options, `seed ${i}`).toHaveLength(4)
      expect(new Set(q.options.map((o) => o.text)).size).toBe(4)
    }
  })

  it('aclEvaluationGenerator always returns 4 distinct options across 100 seeds', () => {
    for (let i = 0; i < 100; i += 1) {
      const q = aclEvaluationGenerator.generate({
        rng: createRng(`acl-${i}`),
        difficulty: ((i % 3) + 3) as Difficulty,
        topicId: 'd5-acls',
        domainId: '5.0',
      })
      expect(q.options, `seed ${i}`).toHaveLength(4)
      expect(new Set(q.options.map((o) => o.text)).size).toBe(4)
    }
  })
})

describe('CCNA technical accuracy regressions', () => {
  it('patOverloadGenerator describes source-only NAT and overload-configured pools accurately', () => {
    const seen = new Map<string, string>()
    for (let i = 0; i < 80; i += 1) {
      const q = patOverloadGenerator.generate({
        rng: createRng(`pat-${i}`),
        difficulty: 2,
        topicId: 'd4-nat',
        domainId: '4.0',
      })
      seen.set(q.stem, correctText(q))
    }

    const destAnswer = seen.get(
      'A packet leaving the inside network keeps the destination IP of the remote server unchanged. Which statement is true about that destination address?',
    )
    expect(destAnswer).toBe(
      'It remains unchanged because source NAT (PAT) only rewrites the source IP and port',
    )

    const poolStem = [...seen.keys()].find((s) => s.includes('dynamic NAT pool'))
    expect(poolStem).toBeDefined()
    expect(poolStem).toContain('configured with overload')
  })

  it('protocolPortGenerator uses accurate grammar and DHCP client role', () => {
    for (let i = 0; i < 80; i += 1) {
      const q = protocolPortGenerator.generate({
        rng: createRng(`port-${i}`),
        difficulty: 2,
        topicId: 'd1-tcp-udp',
        domainId: '1.0',
      })
      expect(q.explanation).not.toContain('which is sends')
      if (q.stem.includes('DHCP client')) {
        expect(q.explanation).toContain('Discover and Request')
        expect(q.explanation).not.toContain('acks')
      }
    }
  })

  it('etherchannel and macLearning generators reflect accurate Cisco behavior', () => {
    const stems = new Set<string>()
    for (let i = 0; i < 80; i += 1) {
      const p = etherchannelProtocolGenerator.generate({
        rng: createRng(`ecp-${i}`),
        difficulty: 2,
        topicId: 'd2-etherchannel',
        domainId: '2.0',
      })
      stems.add(p.stem)
      expect(p.stem).not.toContain(
        'Both ends of a bundle are configured with channel-group mode on',
      )

      const h = etherchannelHashGenerator.generate({
        rng: createRng(`ech-${i}`),
        difficulty: 3,
        topicId: 'd2-etherchannel',
        domainId: '2.0',
      })
      if (h.stem.includes('default')) {
        expect(correctText(h)).toContain('src-mac')
        expect(correctText(h)).toContain('port-channel load-balance')
      }

      const m = macLearningGenerator.generate({
        rng: createRng(`mac-${i}`),
        difficulty: 2,
        topicId: 'd2-etherchannel',
        domainId: '2.0',
      })
      if (m.stem.includes('default aging time')) {
        expect(m.explanation).toContain('mac address-table aging-time')
        expect(m.explanation).not.toContain('mac address-table static')
      }
    }
    expect(
      [...stems].some((s) =>
        s.includes('One switch is configured with channel-group mode on'),
      ),
    ).toBe(true)
  })

  it('portSecurityGenerator and vlanHoppingGenerator teach accurate recovery, native VLAN, and double-tagging behavior', () => {
    for (let i = 0; i < 80; i += 1) {
      const ps = portSecurityGenerator.generate({
        rng: createRng(`ps-${i}`),
        difficulty: 2,
        topicId: 'd5-acls',
        domainId: '5.0',
      })
      if (ps.stem.includes('error-disabled state')) {
        expect(correctText(ps)).toContain('errdisable recovery interval')
        expect(ps.explanation).not.toContain('syslog')
      }

      const vh = vlanHoppingGenerator.generate({
        rng: createRng(`vh-${i}`),
        difficulty: 4,
        topicId: 'd5-acls',
        domainId: '5.0',
      })
      if (vh.stem.includes('use the same native VLAN')) {
        expect(correctText(vh)).toContain('leak')
        expect(vh.explanation).toContain('PVST+')
        expect(vh.explanation).toContain('CDP')
      }
      if (vh.stem.includes('security concern')) {
        expect(correctText(vh)).toContain('double-tagged frames')
        expect(correctText(vh)).toContain('outer native VLAN tag + inner target VLAN tag')
      }
    }
  })
})
