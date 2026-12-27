import type { Difficulty } from '../../content/schema.ts'
import { formatIpv4, ipv4FromOctets, wildcardFromPrefix } from '../../ipv4/index.ts'
import type { Rng } from '../../rng/index.ts'
import type { RawShowScenario } from '../types.ts'
import { takeThreeDistinct } from './shared.ts'

type AceAction = 'permit' | 'deny'
type AceProtocol = 'tcp' | 'udp' | 'icmp' | 'ip'

type AceAddr =
  | { readonly kind: 'any' }
  | { readonly kind: 'host'; readonly ip: number }
  | { readonly kind: 'masked'; readonly net: number; readonly wildcard: number }

interface Ace {
  readonly seq: number
  readonly action: AceAction
  readonly protocol: AceProtocol
  readonly src: AceAddr
  readonly dst: AceAddr
  readonly dstPort: number | null
}

interface TestPacket {
  readonly protocol: 'tcp' | 'udp' | 'icmp'
  readonly srcIp: number
  readonly dstIp: number
  readonly dstPort: number | null
}

interface AclEvaluation {
  readonly action: AceAction
  readonly matchedAce: Ace | null
  readonly matchedIndex: number | null
}

const ROUTER_NAMES = ['R1', 'R2', 'R-EDGE', 'R-BRANCH', 'R-FW'] as const
const ACL_NAMES = [
  'BRANCH-IN',
  'DMZ-OUT',
  'EDGE-FILTER',
  'CORP-USERS-IN',
  'SERVERS-IN',
] as const

function matchesAddr(ip: number, addr: AceAddr): boolean {
  switch (addr.kind) {
    case 'any':
      return true
    case 'host':
      return ip >>> 0 === addr.ip >>> 0
    case 'masked':
      return ((ip ^ addr.net) & (~addr.wildcard >>> 0)) >>> 0 === 0
  }
}

function matchesProtocol(
  packetProto: TestPacket['protocol'],
  ruleProto: AceProtocol,
): boolean {
  if (ruleProto === 'ip') return true
  return packetProto === ruleProto
}

function evaluateAcl(aces: readonly Ace[], packet: TestPacket): AclEvaluation {
  for (let i = 0; i < aces.length; i += 1) {
    const ace = aces[i]
    if (ace === undefined) continue
    if (!matchesProtocol(packet.protocol, ace.protocol)) continue
    if (!matchesAddr(packet.srcIp, ace.src)) continue
    if (!matchesAddr(packet.dstIp, ace.dst)) continue
    if (ace.dstPort !== null && packet.dstPort !== ace.dstPort) continue
    return { action: ace.action, matchedAce: ace, matchedIndex: i }
  }
  return { action: 'deny', matchedAce: null, matchedIndex: null }
}

function formatAddr(addr: AceAddr): string {
  switch (addr.kind) {
    case 'any':
      return 'any'
    case 'host':
      return `host ${formatIpv4(addr.ip)}`
    case 'masked':
      return `${formatIpv4(addr.net)} ${formatIpv4(addr.wildcard)}`
  }
}

function portKeyword(port: number): string {
  if (port === 80) return 'www'
  if (port === 23) return 'telnet'
  if (port === 53) return 'domain'
  return String(port)
}

function formatAceLine(ace: Ace): string {
  const base = `    ${ace.seq} ${ace.action} ${ace.protocol} ${formatAddr(ace.src)} ${formatAddr(ace.dst)}`
  if (ace.dstPort === null) return base
  return `${base} eq ${portKeyword(ace.dstPort)}`
}

function outcomeLabel(action: AceAction, seq: number | null): string {
  if (seq === null) {
    return 'Denegado por el deny ip any any implícito al final'
  }
  return action === 'permit'
    ? `Permitido por la secuencia ${seq}`
    : `Denegado por la secuencia ${seq}`
}

export function generateAccessListsScenario(
  rng: Rng,
  difficulty: Difficulty,
): RawShowScenario {
  const hostname = rng.pick(ROUTER_NAMES)
  const aclName = rng.pick(ACL_NAMES)

  const srcB = rng.int(10, 90)
  const srcC = rng.int(1, 200)
  const dstB = rng.int(16, 31)
  const dstC = rng.int(10, 200)

  const srvHostOctet = rng.int(10, 30)
  const srvIp = ipv4FromOctets(172, dstB, dstC, srvHostOctet)
  const dnsIp = ipv4FromOctets(172, dstB, dstC, srvHostOctet + 20)
  const otherDstIp = ipv4FromOctets(172, dstB, dstC, srvHostOctet + 40)

  const tightPrefix =
    difficulty <= 2 ? 24 : difficulty === 3 ? 26 : rng.pick([26, 27, 28] as const)
  const tightSize = 2 ** (32 - tightPrefix)
  const tightBlockStart = rng.pick([0, tightSize] as const)
  const tightWildcard = wildcardFromPrefix(tightPrefix)

  const blockedPort = rng.pick([22, 23] as const)
  const allowedWebPort = rng.pick([80, 443] as const)
  const otherWebPort = allowedWebPort === 80 ? 443 : 80

  const aces: Ace[] = [
    {
      seq: 10,
      action: 'deny',
      protocol: 'tcp',
      src: {
        kind: 'masked',
        net: ipv4FromOctets(10, srcB, srcC, tightBlockStart),
        wildcard: tightWildcard,
      },
      dst: { kind: 'host', ip: srvIp },
      dstPort: blockedPort,
    },
    {
      seq: 20,
      action: 'permit',
      protocol: 'tcp',
      src: {
        kind: 'masked',
        net: ipv4FromOctets(10, srcB, srcC, 0),
        wildcard: wildcardFromPrefix(24),
      },
      dst: {
        kind: 'masked',
        net: ipv4FromOctets(172, dstB, dstC, 0),
        wildcard: wildcardFromPrefix(24),
      },
      dstPort: allowedWebPort,
    },
    {
      seq: 30,
      action: 'permit',
      protocol: 'udp',
      src: {
        kind: 'masked',
        net: ipv4FromOctets(10, srcB, srcC, 0),
        wildcard: wildcardFromPrefix(24),
      },
      dst: { kind: 'host', ip: dnsIp },
      dstPort: 53,
    },
    {
      seq: 40,
      action: difficulty >= 3 ? 'permit' : 'deny',
      protocol: difficulty >= 3 ? 'tcp' : 'ip',
      src: {
        kind: 'masked',
        net: ipv4FromOctets(10, srcB, srcC, 0),
        wildcard: wildcardFromPrefix(24),
      },
      dst: { kind: 'any' },
      dstPort: difficulty >= 3 ? blockedPort : null,
    },
  ]

  const includeCatchAllPermit = difficulty <= 2 && rng.bool(0.5)
  if (includeCatchAllPermit) {
    aces.push({
      seq: 50,
      action: 'permit',
      protocol: 'icmp',
      src: { kind: 'any' },
      dst: { kind: 'any' },
      dstPort: null,
    })
  }

  const hostInTight = ipv4FromOctets(
    10,
    srcB,
    srcC,
    tightBlockStart + rng.int(1, tightSize - 1),
  )
  const hostOutsideTight =
    tightPrefix === 24
      ? ipv4FromOctets(10, srcB, (srcC + 1) % 250, rng.int(10, 200))
      : ipv4FromOctets(
          10,
          srcB,
          srcC,
          (tightBlockStart === 0 ? tightSize : 0) + rng.int(1, tightSize - 1),
        )

  const packetChoices: readonly TestPacket[] = [
    { protocol: 'tcp', srcIp: hostInTight, dstIp: srvIp, dstPort: blockedPort },
    { protocol: 'tcp', srcIp: hostInTight, dstIp: otherDstIp, dstPort: allowedWebPort },
    { protocol: 'udp', srcIp: hostInTight, dstIp: dnsIp, dstPort: 53 },
    { protocol: 'tcp', srcIp: hostInTight, dstIp: dnsIp, dstPort: 53 },
    { protocol: 'tcp', srcIp: hostOutsideTight, dstIp: srvIp, dstPort: blockedPort },
    { protocol: 'tcp', srcIp: hostInTight, dstIp: otherDstIp, dstPort: otherWebPort },
  ]

  const packet = rng.pick(packetChoices)
  const evaluation = evaluateAcl(aces, packet)

  const lines: string[] = [
    `Extended IP access list ${aclName}`,
    ...aces.map(formatAceLine),
  ]

  const correctAnswer = outcomeLabel(
    evaluation.action,
    evaluation.matchedAce?.seq ?? null,
  )

  const distractorPool: string[] = [
    outcomeLabel('deny', null),
    ...aces.map((a) => outcomeLabel(a.action, a.seq)),
    ...aces.map((a) => outcomeLabel(a.action === 'permit' ? 'deny' : 'permit', a.seq)),
  ]
  const distractors = takeThreeDistinct(correctAnswer, distractorPool, 'access-lists')

  const portSuffix = packet.dstPort !== null ? `:${packet.dstPort}` : ''
  const context = `Paquete entrante: ${packet.protocol.toUpperCase()} ${formatIpv4(packet.srcIp)} -> ${formatIpv4(packet.dstIp)}${portSuffix}`

  const highlightLine =
    evaluation.matchedIndex !== null ? evaluation.matchedIndex + 2 : lines.length

  const explanation =
    evaluation.matchedAce === null
      ? `El paquete (${context.replace('Paquete entrante: ', '')}) se evalúa de arriba abajo sin coincidir con ninguna ACE explícita (por protocolo, dirección/wildcard o puerto), por lo que se aplica el \`deny ip any any\` implícito al final de ${aclName}.`
      : `Las ACLs se evalúan de arriba abajo y se detienen en la primera coincidencia. El paquete coincide con la secuencia ${evaluation.matchedAce.seq} (${evaluation.matchedAce.action} ${evaluation.matchedAce.protocol} ${formatAddr(evaluation.matchedAce.src)} ${formatAddr(evaluation.matchedAce.dst)}${evaluation.matchedAce.dstPort !== null ? ` eq ${portKeyword(evaluation.matchedAce.dstPort)}` : ''}).`

  return {
    domainId: '5.0',
    devicePrompt: `${hostname}#`,
    command: 'show access-lists',
    output: lines,
    context,
    question: `Al evaluar este paquete contra la ACL ${aclName}, ¿qué decisión toma ${hostname}?`,
    correctAnswer,
    distractors,
    explanation,
    highlightLines: [highlightLine],
  }
}
