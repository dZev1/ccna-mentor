import { ipv4 } from '@ccna/shared'
import type { GenerateContext, QuestionGenerator } from '@ccna/shared'
import { buildOptions } from '@ccna/shared'
import { randomPrivateCidr } from './addressing.ts'

const OPTION_COUNT = 4

export const subnetNetworkGenerator: QuestionGenerator = {
  id: 'gen-subnet-network',
  type: 'single',
  minDifficulty: 2,
  maxDifficulty: 4,
  generate(ctx: GenerateContext) {
    const prefix = ctx.difficulty * 4 + 8
    const hostBits = 32 - prefix
    const size = 2 ** hostBits
    const { network } = randomPrivateCidr(ctx, prefix)
    const host = (network + ctx.rng.int(1, Math.max(2, size - 1))) >>> 0
    const nwText = ipv4.formatIpv4(network)
    const broadcast = (network + size - 1) >>> 0
    const built = buildOptions({
      rng: ctx.rng,
      correct: [nwText],
      wrong: [
        ipv4.formatIpv4(broadcast),
        ipv4.formatIpv4(host),
        ipv4.formatIpv4((broadcast + 1) >>> 0),
        ipv4.formatIpv4((network - 1) >>> 0),
      ],
      optionCount: OPTION_COUNT,
    })
    return {
      generatorId: 'gen-subnet-network',
      topicId: ctx.topicId,
      type: 'single',
      stem: `Host ${ipv4.formatIpv4(host)} uses prefix /${prefix}. What is the network address of its subnet?`,
      options: built.options,
      correct: built.correct,
      explanation: `The block is 2^${hostBits} addresses with the first ${32 - hostBits} bits fixed; the network is ${nwText}/${prefix}.`,
      difficulty: ctx.difficulty,
      tags: ['subnet', 'network-address', 'ipv4'],
    }
  },
}

export const subnetBroadcastGenerator: QuestionGenerator = {
  id: 'gen-subnet-broadcast',
  type: 'single',
  minDifficulty: 2,
  maxDifficulty: 4,
  generate(ctx: GenerateContext) {
    const prefix = ctx.difficulty * 4 + 8
    const { cidr } = randomPrivateCidr(ctx, prefix)
    const parsed = ipv4.parseCidr(cidr)
    const broadcast = ipv4.broadcastAddress(parsed).address
    const nw = ipv4.networkAddress(parsed).address
    const built = buildOptions({
      rng: ctx.rng,
      correct: [ipv4.formatIpv4(broadcast)],
      wrong: [
        ipv4.formatIpv4(nw),
        ipv4.formatIpv4((broadcast + 1) >>> 0),
        ipv4.formatIpv4((nw - 1) >>> 0),
        ipv4.formatIpv4((broadcast + ipv4.cidrSize(prefix)) >>> 0),
      ],
      optionCount: OPTION_COUNT,
    })
    return {
      generatorId: 'gen-subnet-broadcast',
      topicId: ctx.topicId,
      type: 'single',
      stem: `What is the directed broadcast address of ${cidr}?`,
      options: built.options,
      correct: built.correct,
      explanation: `The broadcast is the last address of the block, one below the next network: ${ipv4.formatIpv4(broadcast)}.`,
      difficulty: ctx.difficulty,
      tags: ['subnet', 'broadcast', 'ipv4'],
    }
  },
}

export const subnetHostCountGenerator: QuestionGenerator = {
  id: 'gen-subnet-host-count',
  type: 'single',
  minDifficulty: 2,
  maxDifficulty: 3,
  generate(ctx: GenerateContext) {
    const prefix =
      ctx.difficulty === 2
        ? ctx.rng.pick([22, 23, 24, 25])
        : ctx.rng.pick([26, 27, 28, 29])
    const hostBits = 32 - prefix
    const { cidr } = randomPrivateCidr(ctx, prefix)
    const parsed = ipv4.parseCidr(cidr)
    const usable = ipv4.usableAddresses(parsed)
    const total = ipv4.totalAddresses(parsed)
    const built = buildOptions({
      rng: ctx.rng,
      correct: [String(usable)],
      wrong: [String(total), String(usable - 1), String(total + 1), String(usable * 2)],
      optionCount: OPTION_COUNT,
    })
    return {
      generatorId: 'gen-subnet-host-count',
      topicId: ctx.topicId,
      type: 'single',
      stem: `How many usable host addresses does ${cidr} provide?`,
      options: built.options,
      correct: built.correct,
      explanation: `Subnet ${cidr} has ${total} addresses total; removing network and broadcast leaves ${usable} usable hosts (2^${hostBits} - 2).`,
      difficulty: ctx.difficulty,
      tags: ['subnet', 'host-count', 'ipv4'],
    }
  },
}

export const subnetMaskGenerator: QuestionGenerator = {
  id: 'gen-subnet-mask-from-prefix',
  type: 'single',
  minDifficulty: 1,
  maxDifficulty: 3,
  generate(ctx: GenerateContext) {
    const prefix = ctx.rng.int(8, 31)
    const correct = ipv4.formatMask(prefix)
    const wrong = [prefix - 1, prefix + 1, prefix + 2, prefix - 2]
      .filter((p) => p >= 1 && p <= 32 && p !== prefix)
      .map((p) => ipv4.formatMask(p))
    const built = buildOptions({
      rng: ctx.rng,
      correct: [correct],
      wrong,
      optionCount: OPTION_COUNT,
    })
    return {
      generatorId: 'gen-subnet-mask-from-prefix',
      topicId: ctx.topicId,
      type: 'single',
      stem: `Which dotted-decimal subnet mask corresponds to a /${prefix} prefix?`,
      options: built.options,
      correct: built.correct,
      explanation: `A /${prefix} prefix has ${prefix} leading 1-bits, giving the mask ${correct}.`,
      difficulty: ctx.difficulty,
      tags: ['subnet', 'mask', 'ipv4'],
    }
  },
}

export const subnetWildcardGenerator: QuestionGenerator = {
  id: 'gen-subnet-wildcard',
  type: 'single',
  minDifficulty: 2,
  maxDifficulty: 4,
  generate(ctx: GenerateContext) {
    const prefix = ctx.rng.int(16, 30)
    const correct = ipv4.formatWildcard(prefix)
    const mask = ipv4.formatMask(prefix)
    const built = buildOptions({
      rng: ctx.rng,
      correct: [correct],
      wrong: [mask, ipv4.formatWildcard(prefix - 1), ipv4.formatWildcard(prefix + 1)],
      optionCount: OPTION_COUNT,
    })
    return {
      generatorId: 'gen-subnet-wildcard',
      topicId: ctx.topicId,
      type: 'single',
      stem: `What wildcard mask would an access list use to match hosts in the /${prefix} range?`,
      options: built.options,
      correct: built.correct,
      explanation: `The wildcard is the inverse of the mask: for /${prefix} it is ${correct} (the mask is ${mask}).`,
      difficulty: ctx.difficulty,
      tags: ['subnet', 'wildcard', 'acos', 'ipv4'],
    }
  },
}

const FLSM_PARENT_PREFIXES = [21, 22, 23, 24] as const
const FLSM_SPLITS = [2, 4, 8, 16] as const

export const flsmGenerator: QuestionGenerator = {
  id: 'gen-subnet-flsm',
  type: 'single',
  minDifficulty: 3,
  maxDifficulty: 4,
  generate(ctx: GenerateContext) {
    const parentPrefix = ctx.rng.pick(FLSM_PARENT_PREFIXES)
    const splits = ctx.rng.pick(FLSM_SPLITS)
    const childPrefix = parentPrefix + Math.log2(splits)
    if (childPrefix > 30)
      throw new Error(`splitting /${parentPrefix} in ${splits} needs /${childPrefix}`)

    const { cidr } = randomPrivateCidr(ctx, parentPrefix)
    const parsedParent = ipv4.parseCidr(cidr)
    const subnets = ipv4.splitIntoEqual(parsedParent, splits)
    const firstSubnet = subnets[0]
    if (firstSubnet === undefined) {
      throw new Error(`expected ${splits} subnets when splitting ${cidr}`)
    }
    const usable = ipv4.usableAddresses(firstSubnet)
    const total = ipv4.totalAddresses(firstSubnet)
    const correct = String(usable)
    const built = buildOptions({
      rng: ctx.rng,
      correct: [correct],
      wrong: [
        String(total),
        String(total * splits),
        String(ipv4.usableAddresses(parsedParent)),
        '254',
        '126',
        '64',
        '32',
      ],
      optionCount: OPTION_COUNT,
    })
    return {
      generatorId: 'gen-subnet-flsm',
      topicId: ctx.topicId,
      type: 'single',
      stem: `The block ${cidr} is split into ${splits} equal subnets (FLSM). How many usable host addresses does each subnet carry?`,
      options: built.options,
      correct: built.correct,
      explanation: `Splitting /${parentPrefix} into ${splits} equal subnets gives /${childPrefix} subnets; each has 2^${32 - childPrefix} - 2 = ${usable} usable hosts.`,
      difficulty: ctx.difficulty,
      tags: ['subnet', 'flsm', 'ipv4'],
    }
  },
}

const SUMMARY_PARENT_PREFIXES = [22, 23, 24] as const
const SUMMARY_BLOCKS = [2, 4] as const

export const summarizeGenerator: QuestionGenerator = {
  id: 'gen-routing-summarize',
  type: 'single',
  minDifficulty: 3,
  maxDifficulty: 5,
  generate(ctx: GenerateContext) {
    const parentPrefix = ctx.rng.pick(SUMMARY_PARENT_PREFIXES)
    const blocks = ctx.rng.pick(SUMMARY_BLOCKS)
    const { cidr } = randomPrivateCidr(ctx, parentPrefix)
    const children = ipv4.splitIntoEqual(ipv4.parseCidr(cidr), blocks)
    const summary = ipv4.summarize(children)[0]
    if (summary === undefined) throw new Error('expected a summary cidr')
    const half = children[1]
    const first = children[0]
    if (half === undefined || first === undefined) {
      throw new Error(`expected ${blocks} contiguous children`)
    }

    const size = ipv4.totalAddresses(summary)
    const correct = ipv4.formatCidr(summary)
    const wrong = [
      ipv4.formatCidr(half),
      ipv4.formatCidr(first),
      ipv4.formatCidr({
        address: (summary.address - size) >>> 0,
        prefix: summary.prefix,
      }),
      ipv4.formatCidr({
        address: (summary.address + size) >>> 0,
        prefix: summary.prefix,
      }),
    ]
    const built = buildOptions({
      rng: ctx.rng,
      correct: [correct],
      wrong,
      optionCount: OPTION_COUNT,
    })
    return {
      generatorId: 'gen-routing-summarize',
      topicId: ctx.topicId,
      type: 'single',
      stem: `Router R1 knows routes to ${children
        .map((child) => ipv4.formatCidr(child))
        .join(
          ', ',
        )} through the same next hop. Which summarised network should R1 advertise?`,
      options: built.options,
      correct: built.correct,
      explanation: `The ${blocks} blocks are contiguous and aligned inside ${correct}, so the most specific route that covers all of them is ${correct}.`,
      difficulty: ctx.difficulty,
      tags: ['routing', 'summarisation', 'ipv4'],
    }
  },
}

const ROUTE_TABLES = [
  {
    routes: [
      { cidr: '0.0.0.0/0', hop: '10.0.0.1' },
      { cidr: '10.1.1.0/24', hop: '10.0.0.2' },
      { cidr: '10.1.1.128/25', hop: '10.0.0.3' },
    ],
    destination: '10.1.1.200',
    correct: '10.0.0.3',
    explanation:
      '10.1.1.200 matches 0.0.0.0/0, 10.1.1.0/24 and 10.1.1.128/25; the longest prefix is /25, so the next hop is 10.0.0.3.',
  },
  {
    routes: [
      { cidr: '0.0.0.0/0', hop: '10.0.0.254' },
      { cidr: '172.16.0.0/16', hop: '10.0.0.1' },
      { cidr: '172.16.8.0/21', hop: '10.0.0.2' },
    ],
    destination: '172.16.10.9',
    correct: '10.0.0.2',
    explanation:
      '172.16.10.9 is inside both 172.16.0.0/16 and 172.16.8.0/21; the /21 is longest, so the next hop is 10.0.0.2.',
  },
  {
    routes: [
      { cidr: '0.0.0.0/0', hop: '10.0.0.254' },
      { cidr: '192.168.0.0/16', hop: '10.0.0.1' },
    ],
    destination: '192.168.55.1',
    correct: '10.0.0.1',
    explanation:
      '192.168.55.1 is within 192.168.0.0/16, whose prefix is longer than the default route, so the next hop is 10.0.0.1.',
  },
  {
    routes: [
      { cidr: '0.0.0.0/0', hop: '10.0.0.1' },
      { cidr: '10.20.0.0/16', hop: '10.0.0.2' },
      { cidr: '10.20.30.0/24', hop: '10.0.0.3' },
      { cidr: '10.20.30.64/26', hop: '10.0.0.4' },
    ],
    destination: '10.20.30.100',
    correct: '10.0.0.4',
    explanation:
      '10.20.30.100 falls inside 10.20.30.64/26 (range .64-.127), which is more specific than /24, /16 and /0.',
  },
  {
    routes: [
      { cidr: '0.0.0.0/0', hop: '192.0.2.1' },
      { cidr: '172.20.0.0/14', hop: '192.0.2.2' },
      { cidr: '172.24.0.0/14', hop: '192.0.2.3' },
    ],
    destination: '172.22.5.10',
    correct: '192.0.2.2',
    explanation:
      '172.20.0.0/14 covers 172.20.0.0 through 172.23.255.255, so 172.22.5.10 matches /14 via 192.0.2.2.',
  },
  {
    routes: [
      { cidr: '0.0.0.0/0', hop: '10.9.9.1' },
      { cidr: '192.168.10.0/24', hop: '10.9.9.2' },
      { cidr: '192.168.10.128/25', hop: '10.9.9.3' },
    ],
    destination: '192.168.10.45',
    correct: '10.9.9.2',
    explanation:
      '192.168.10.45 is outside the .128/25 block (.128-.255), so the longest matching prefix is 192.168.10.0/24 via 10.9.9.2.',
  },
  {
    routes: [
      { cidr: '0.0.0.0/0', hop: '172.16.0.1' },
      { cidr: '10.0.0.0/8', hop: '172.16.0.2' },
      { cidr: '10.100.0.0/16', hop: '172.16.0.3' },
    ],
    destination: '192.168.1.50',
    correct: '172.16.0.1',
    explanation:
      '192.168.1.50 does not match 10.0.0.0/8 or 10.100.0.0/16, so it uses the default route 0.0.0.0/0 via 172.16.0.1.',
  },
  {
    routes: [
      { cidr: '10.5.5.0/24', hop: '10.0.1.1' },
      { cidr: '10.5.5.0/28', hop: '10.0.1.2' },
      { cidr: '10.5.5.12/30', hop: '10.0.1.3' },
    ],
    destination: '10.5.5.14',
    correct: '10.0.1.3',
    explanation:
      '10.5.5.14 falls inside 10.5.5.12/30 (.12 to .15), which is the longest prefix (/30 > /28 > /24).',
  },
]

export const longestPrefixMatchGenerator: QuestionGenerator = {
  id: 'gen-routing-lp-match',
  type: 'single',
  minDifficulty: 3,
  maxDifficulty: 5,
  generate(ctx: GenerateContext) {
    const table = ctx.rng.pick(ROUTE_TABLES)
    const hops = [...new Set(table.routes.map((r) => r.hop))]
    const hopPrefix = table.correct.split('.').slice(0, 3).join('.')
    const wrong = [
      ...hops.filter((h) => h !== table.correct),
      'Packet is dropped (no matching route)',
      `${hopPrefix}.10`,
      `${hopPrefix}.253`,
    ]
    const built = buildOptions({
      rng: ctx.rng,
      correct: [table.correct],
      wrong,
      optionCount: OPTION_COUNT,
    })
    return {
      generatorId: 'gen-routing-lp-match',
      topicId: ctx.topicId,
      type: 'single',
      stem: `R1 routes ${table.destination}. Which next hop wins, considering the routing table below?\n${table.routes
        .map((r) => `${r.cidr} -> ${r.hop}`)
        .join('\n')}`,
      options: built.options,
      correct: built.correct,
      explanation: table.explanation,
      difficulty: ctx.difficulty,
      tags: ['routing', 'longest-prefix', 'ipv4'],
    }
  },
}
