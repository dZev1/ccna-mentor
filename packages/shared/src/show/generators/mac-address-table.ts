import type { Difficulty } from '../../content/schema.ts'
import type { Rng } from '../../rng/index.ts'
import type { RawShowScenario } from '../types.ts'
import { takeThreeDistinct } from './shared.ts'

interface MacEntry {
  readonly vlan: number
  readonly mac: string
  readonly type: 'DYNAMIC' | 'STATIC'
  readonly port: string
}

interface IncomingFrame {
  readonly vlan: number
  readonly srcMac: string
  readonly dstMac: string
  readonly inPort: string
}

type MacDecision =
  | { readonly kind: 'unicast'; readonly outPort: string; readonly matchedIndex: number }
  | { readonly kind: 'filter'; readonly inPort: string; readonly matchedIndex: number }
  | { readonly kind: 'broadcast'; readonly vlan: number; readonly inPort: string }
  | { readonly kind: 'flood'; readonly vlan: number; readonly inPort: string }

const SWITCH_NAMES = ['SW1', 'SW2', 'SW-ACC1', 'SW-DIST1', 'SW-LAB'] as const
const PORTS = ['Gi0/1', 'Gi0/2', 'Gi0/3', 'Gi0/4', 'Fa0/5', 'Fa0/6', 'Po1'] as const
const BROADCAST_MAC = 'ffff.ffff.ffff'

function makeMac(rng: Rng, prefix: string): string {
  const h = (n: number) => n.toString(16).padStart(2, '0')
  return `${prefix}.${h(rng.int(0x10, 0xef))}${h(rng.int(0x10, 0xef))}.${h(rng.int(0x10, 0xef))}${h(rng.int(0x01, 0xfe))}`
}

function solveMacDecision(
  entries: readonly MacEntry[],
  frame: IncomingFrame,
): MacDecision {
  if (frame.dstMac === BROADCAST_MAC) {
    return { kind: 'broadcast', vlan: frame.vlan, inPort: frame.inPort }
  }

  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i]
    if (entry === undefined) continue
    if (entry.vlan === frame.vlan && entry.mac === frame.dstMac) {
      if (entry.port === frame.inPort) {
        return { kind: 'filter', inPort: frame.inPort, matchedIndex: i }
      }
      return { kind: 'unicast', outPort: entry.port, matchedIndex: i }
    }
  }

  return { kind: 'flood', vlan: frame.vlan, inPort: frame.inPort }
}

function formatMacEntry(entry: MacEntry): string {
  return (
    `${String(entry.vlan).padStart(4, ' ')}    ` +
    `${entry.mac.padEnd(18, ' ')}` +
    `${entry.type.padEnd(12, ' ')}` +
    `${entry.port}`
  )
}

export function generateMacAddressTableScenario(
  rng: Rng,
  difficulty: Difficulty,
): RawShowScenario {
  const hostname = rng.pick(SWITCH_NAMES)
  const vlans = rng.sample([10, 20, 30, 40, 50] as const, 3).sort((a, b) => a - b)
  const [vlanA, vlanB, vlanC] = vlans
  if (vlanA === undefined || vlanB === undefined || vlanC === undefined) {
    throw new Error('insufficient VLANs for mac-address-table scenario')
  }

  const selectedPorts = rng.sample(PORTS, 6)
  const [p0, p1, p2, p3, p4, p5] = selectedPorts
  if (
    p0 === undefined ||
    p1 === undefined ||
    p2 === undefined ||
    p3 === undefined ||
    p4 === undefined ||
    p5 === undefined
  ) {
    throw new Error('insufficient ports for mac-address-table scenario')
  }

  const macPrefix = rng.pick(['0050', '001b', 'aabb', '5000'] as const)
  const macs = new Set<string>()
  while (macs.size < 8) {
    macs.add(makeMac(rng, macPrefix))
  }
  const macList = [...macs]
  const [m0, m1, m2, m3, m4, m5, m6, m7] = macList
  if (
    m0 === undefined ||
    m1 === undefined ||
    m2 === undefined ||
    m3 === undefined ||
    m4 === undefined ||
    m5 === undefined ||
    m6 === undefined ||
    m7 === undefined
  ) {
    throw new Error('insufficient MAC addresses for mac-address-table scenario')
  }

  const entries: MacEntry[] = [
    { vlan: vlanA, mac: m0, type: 'DYNAMIC', port: p0 },
    { vlan: vlanA, mac: m1, type: 'DYNAMIC', port: p1 },
    { vlan: vlanB, mac: m2, type: 'DYNAMIC', port: p2 },
    { vlan: vlanB, mac: m3, type: difficulty >= 3 ? 'STATIC' : 'DYNAMIC', port: p3 },
    { vlan: vlanC, mac: m4, type: 'DYNAMIC', port: p4 },
  ]
  if (difficulty >= 2) {
    entries.push({ vlan: vlanC, mac: m5, type: 'DYNAMIC', port: p5 })
  }

  type CaseKind = 'unicast' | 'unknown-unicast' | 'broadcast' | 'same-port' | 'cross-vlan'
  const allowedCases: CaseKind[] =
    difficulty === 1
      ? ['unicast', 'unknown-unicast', 'broadcast']
      : difficulty === 2
        ? ['unicast', 'unknown-unicast', 'broadcast', 'same-port']
        : ['unicast', 'unknown-unicast', 'broadcast', 'same-port', 'cross-vlan']

  const chosenCase = rng.pick(allowedCases)

  let frame: IncomingFrame
  let crossVlanEntryIndex: number | null = null

  switch (chosenCase) {
    case 'unicast':
      frame = { vlan: vlanA, srcMac: m6, dstMac: m1, inPort: p0 }
      break
    case 'same-port':
      frame = { vlan: vlanA, srcMac: m6, dstMac: m0, inPort: p0 }
      break
    case 'broadcast':
      frame = { vlan: vlanB, srcMac: m6, dstMac: BROADCAST_MAC, inPort: p2 }
      break
    case 'cross-vlan':
      frame = { vlan: vlanA, srcMac: m6, dstMac: m2, inPort: p0 }
      crossVlanEntryIndex = 2
      break
    case 'unknown-unicast':
      frame = { vlan: vlanB, srcMac: m6, dstMac: m7, inPort: p2 }
      break
  }

  const decision = solveMacDecision(entries, frame)

  const lines: string[] = [
    '          Mac Address Table',
    '-------------------------------------------',
    '',
    'Vlan    Mac Address       Type        Ports',
    '----    -----------       --------    -----',
    ...entries.map(formatMacEntry),
    `Total Mac Addresses for this criterion: ${entries.length}`,
  ]

  const headerLine = 4
  const entryStartLine = 6

  const floodInVlan = `Inundar (flood) por todos los puertos de la VLAN ${frame.vlan} excepto ${frame.inPort}`
  const floodAllVlans = `Inundar (flood) por todos los puertos del switch en todas las VLANs excepto ${frame.inPort}`
  const filterLabel = `Filtrar (descartar) la trama: la MAC destino ya está en ${frame.inPort}`

  let correctAnswer: string
  let highlightLines: number[]
  let explanation: string

  switch (decision.kind) {
    case 'unicast':
      correctAnswer = `Reenviar en unicast únicamente por ${decision.outPort}`
      highlightLines = [entryStartLine + decision.matchedIndex]
      explanation = `La MAC destino ${frame.dstMac} está aprendida en la VLAN ${frame.vlan} por ${decision.outPort} (distinto de ${frame.inPort}), por lo que ${hostname} la reenvía en unicast solo por ${decision.outPort}.`
      break
    case 'filter':
      correctAnswer = filterLabel
      highlightLines = [entryStartLine + decision.matchedIndex]
      explanation = `La MAC destino ${frame.dstMac} en la VLAN ${frame.vlan} reside en el mismo puerto de entrada (${frame.inPort}). El switch filtra (descarta) la trama para no devolverla por el mismo segmento.`
      break
    case 'broadcast':
      correctAnswer = floodInVlan
      highlightLines = [headerLine]
      explanation = `La dirección destino ${BROADCAST_MAC} es broadcast de capa 2: ${hostname} inunda la trama por todos los puertos activos de la VLAN ${frame.vlan} excepto el puerto de entrada (${frame.inPort}).`
      break
    case 'flood':
      correctAnswer = floodInVlan
      highlightLines =
        crossVlanEntryIndex !== null
          ? [entryStartLine + crossVlanEntryIndex]
          : [headerLine]
      explanation =
        crossVlanEntryIndex !== null
          ? `Aunque ${frame.dstMac} aparece en la VLAN ${vlanB} (puerto ${p2}), las tablas MAC están aisladas por VLAN: en la VLAN ${frame.vlan} es desconocida (unknown unicast), así que ${hostname} inunda solo dentro de la VLAN ${frame.vlan} excepto ${frame.inPort}.`
          : `La MAC destino ${frame.dstMac} no existe en la tabla para la VLAN ${frame.vlan} (unknown unicast), por lo que ${hostname} inunda la trama por todos los puertos de la VLAN ${frame.vlan} excepto ${frame.inPort}.`
      break
  }

  const otherPorts = [p0, p1, p2, p3, p4].filter((p) => p !== frame.inPort)
  const distractorPool: string[] = [
    floodInVlan,
    floodAllVlans,
    filterLabel,
    ...otherPorts.map((p) => `Reenviar en unicast únicamente por ${p}`),
  ]
  const distractors = takeThreeDistinct(
    correctAnswer,
    distractorPool,
    'mac-address-table',
  )

  return {
    domainId: '2.0',
    devicePrompt: `${hostname}#`,
    command: 'show mac address-table',
    output: lines,
    context: `Trama entrante: VLAN ${frame.vlan} · Src MAC ${frame.srcMac} · Dst MAC ${frame.dstMac} · Puerto ${frame.inPort}`,
    question: `¿Cómo reenviará ${hostname} esta trama Ethernet?`,
    correctAnswer,
    distractors,
    explanation,
    highlightLines,
  }
}
