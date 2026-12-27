import type { GenerateContext, QuestionGenerator } from '@ccna/shared'
import { createStaticCaseGenerator } from './static-case.ts'

export const patOverloadGenerator = createStaticCaseGenerator({
  id: 'gen-nat-pat',
  minDifficulty: 2,
  maxDifficulty: 3,
  tags: ['nat', 'pat', 'overload', 'd4'],
  cases: (ctx) => {
    const sessions = ctx.rng.int(50, 500)
    const poolSize = ctx.rng.int(2, 8)
    return [
      {
        stem: `A router performs PAT (overload) with a single public IPv4 address. Can ${sessions} inside hosts reach the Internet at the same time?`,
        correct:
          'Yes - many inside hosts share the public address using different source ports',
        wrong: [
          'No - each inside host needs its own public address',
          'Only with a dedicated interface per host',
          'Only for DNS traffic; other hosts are blocked',
        ],
        explanation:
          'PAT multiplexes many inside hosts onto one public address by rewriting the source port, so hundreds of hosts can share a single address (up to roughly 65,536 concurrent flows).',
      },
      {
        stem: 'With PAT, every flow from inside hosts must stay uniquely identifiable. Which value does the router rewrite to make that possible?',
        correct: 'The source port',
        wrong: ['The destination port', 'The source IP address only', 'The IP TTL'],
        explanation:
          'Because the source IP is shared, PAT changes the source port for each flow so the return traffic can be mapped back to the right inside host.',
      },
      {
        stem: 'A single public IPv4 address is translated with PAT. Roughly how many simultaneous flows can it carry?',
        correct: 'About 65,536, limited by the source port range',
        wrong: [
          'About 256, limited by the number of subnets',
          'Exactly 1, the address itself',
          'About 24, limited by the IPv4 header',
        ],
        explanation:
          'The source port field holds 16 bits, so one public address supports on the order of 65,536 distinct port numbers and therefore that many concurrent translations.',
      },
      {
        stem: `An edge router has a dynamic NAT pool of ${poolSize} public addresses configured with overload, while ${poolSize * 4} inside hosts must reach the Internet. How does the router handle all ${poolSize * 4} hosts?`,
        correct:
          'Once the pool addresses are in use, the router reuses them with PAT (overload) using different source ports',
        wrong: [
          'The remaining hosts are denied Internet access',
          'The router doubles the pool addresses with PAT',
          'The hosts are translated with NAPT on the destination port',
        ],
        explanation: `Without overload, dynamic NAT can only translate ${poolSize} hosts at a time and drops new flows when the pool is exhausted. Configuring the pool with overload enables PAT, reusing pool addresses with distinct source ports.`,
      },
      {
        stem: 'An inside host at 192.168.1.10:51000 reaches a server and appears as 203.0.113.5:40001. Which address is the inside global address?',
        correct: '203.0.113.5',
        wrong: [
          '192.168.1.10',
          'The address of the server being reached',
          'The router inside interface address',
        ],
        explanation:
          'The inside global address is how the inside host is seen by the outside world, which is the translated public address 203.0.113.5. 192.168.1.10 is the inside local address.',
      },
      {
        stem: 'A packet leaving the inside network keeps the destination IP of the remote server unchanged. Which statement is true about that destination address?',
        correct:
          'It remains unchanged because source NAT (PAT) only rewrites the source IP and port',
        wrong: [
          'It is always translated to the public pool address',
          'It is replaced by the inside global address',
          'It is translated only when the port changes',
        ],
        explanation:
          'Source NAT rewrites the source address (and port, for PAT) while the destination address of the remote server stays as it is.',
      },
    ]
  },
})

interface OrderedCase {
  readonly stem: string
  readonly items: readonly string[]
  readonly explanation: string
}

const DHCP_ORDERED_CASES: readonly OrderedCase[] = [
  {
    stem: 'Order the four DHCP messages a client exchanges to obtain a lease for the first time, from first to last.',
    items: ['Discover', 'Offer', 'Request', 'Acknowledge'],
    explanation:
      'D-O-R-A: the client broadcasts a Discover, a server replies with an Offer, the client broadcasts a Request accepting one offer, and the server confirms with an Acknowledge.',
  },
  {
    stem: 'A client on VLAN 20 has no local DHCP server, so its default gateway relays the exchange to a remote server. Order the four messages that cross that link, from first to last.',
    items: ['Discover', 'Offer', 'Request', 'Acknowledge'],
    explanation:
      'The relay forwards the same D-O-R-A sequence. It sets giaddr so the server returns the offer to the relay, then unicasts the Offer and Acknowledge back to the client.',
  },
  {
    stem: 'Order the four states a DHCP client moves through over the life of one lease, from first to last.',
    items: ['SELECTING', 'BOUND', 'RENEWING', 'REBINDING'],
    explanation:
      'The client starts in SELECTING, becomes BOUND when it accepts an offer, enters RENEWING at 50% of the lease (T1) to unicast the server, and falls back to REBINDING at 87.5% (T2) to broadcast to any server.',
  },
  {
    stem: 'Order the four steps of a recursive DNS lookup, from the moment a host resolves a name until it receives the answer.',
    items: [
      'The stub resolver queries its local DNS server',
      'The local DNS server queries a root server',
      'The root server refers to the TLD servers',
      'The authoritative server answers with the record',
    ],
    explanation:
      'The local DNS server walks the hierarchy for the client: root first, then the TLD servers, then the authoritative server that holds the record, and it caches the answer before replying to the stub.',
  },
  {
    stem: 'A client holds a 24-hour lease that fails to renew at T1 before succeeding at T2. Order the four steps from first to last.',
    items: [
      'BOUND state with an active lease',
      'Unicast REQUEST at T1 (50% of lease) goes unanswered',
      'Broadcast REQUEST at T2 (87.5% of lease) in REBINDING',
      'ACK from a responding DHCP server',
    ],
    explanation:
      'While BOUND, the client enters RENEWING at T1 (50% of the lease) and unicasts a REQUEST to its original server. If no ACK arrives before T2 (87.5%), it enters REBINDING and broadcasts a REQUEST so any DHCP server on the segment can reply with an ACK.',
  },
  {
    stem: 'Two DHCP servers share a segment. Order the four steps that occur when a client receives competing offers and completes a lease, from first to last.',
    items: [
      'Discover',
      'Offers arrive from both servers',
      'Request (naming the chosen server)',
      'Acknowledge',
    ],
    explanation:
      'Both servers answer the single Discover with an Offer. The client picks one offer and broadcasts a Request identifying the chosen server, which confirms the lease with an Acknowledge.',
  },
]

const ORDERED_IDS = ['a', 'b', 'c', 'd'] as const

export const dhcpDoraGenerator: QuestionGenerator = {
  id: 'gen-dhcp-dora',
  type: 'ordered',
  minDifficulty: 1,
  maxDifficulty: 2,
  generate(ctx: GenerateContext) {
    const entry = ctx.rng.pick(DHCP_ORDERED_CASES)
    if (entry.items.length !== ORDERED_IDS.length) {
      throw new Error(`ordered case needs ${ORDERED_IDS.length} items`)
    }
    const labels = ctx.rng.shuffle(entry.items)
    const options = labels.map((label, index) => ({
      id: ORDERED_IDS[index] ?? 'a',
      text: label,
    }))
    const idByLabel = new Map(options.map((option) => [option.text, option.id]))
    const correct = entry.items.map((label) => {
      const id = idByLabel.get(label)
      if (id === undefined) {
        throw new Error(`ordered case missing option id for "${label}"`)
      }
      return id
    })
    return {
      generatorId: 'gen-dhcp-dora',
      topicId: ctx.topicId,
      type: 'ordered',
      stem: entry.stem,
      options,
      correct,
      explanation: entry.explanation,
      difficulty: ctx.difficulty,
      tags: ['dhcp', 'dora', 'd4'],
    }
  },
}
