import type { Difficulty } from '../../content/schema.ts'
import type { Rng } from '../../rng/index.ts'
import type { RawShowScenario } from '../types.ts'
import { takeThreeDistinct } from './shared.ts'

interface TrunkPortData {
  readonly port: string
  readonly mode: 'on' | 'desirable' | 'auto'
  readonly encapsulation: '802.1q' | 'n-802.1q'
  readonly nativeVlan: number
  readonly allowAll: boolean
  readonly allowed: readonly number[]
  readonly active: readonly number[]
  readonly forwarding: readonly number[]
}

const SWITCH_NAMES = ['SW1', 'SW2', 'SW-DIST1', 'SW-CORE1', 'SW-ACC1'] as const
const TRUNK_PORTS = ['Gi0/1', 'Gi0/2', 'Gi0/24', 'Fa0/24', 'Po1'] as const
const VLAN_POOL = [10, 20, 30, 40, 50, 60, 70, 80, 99, 100] as const

function formatVlanList(vlans: readonly number[]): string {
  const sorted = [...vlans].sort((a, b) => a - b)
  if (sorted.length === 0) return 'none'
  return sorted.join(',')
}

export function generateInterfacesTrunkScenario(
  rng: Rng,
  difficulty: Difficulty,
): RawShowScenario {
  const hostname = rng.pick(SWITCH_NAMES)
  const portCount = difficulty <= 2 ? 2 : 3
  const selectedPorts = rng.sample(TRUNK_PORTS, portCount)
  const baseVlans = rng.sample(VLAN_POOL, 6).sort((a, b) => a - b)

  const trunks: TrunkPortData[] = selectedPorts.map((port, idx) => {
    const mode = idx === 0 ? 'on' : rng.pick(['on', 'desirable', 'auto'] as const)
    const encapsulation = mode === 'on' ? '802.1q' : 'n-802.1q'

    const portVlans = [1, ...baseVlans]
    const nativeVlan =
      difficulty === 1 && idx > 0
        ? 1
        : rng.pick([
            1,
            baseVlans[baseVlans.length - 1] ?? 99,
            baseVlans[0] ?? 10,
          ] as const)

    const nonNative = portVlans.filter((v) => v !== nativeVlan)
    const shuffledNonNative = rng.shuffle(nonNative)
    const disallowedVlan = shuffledNonNative[0]
    const inactiveVlan = shuffledNonNative[1]
    const blockedVlan = shuffledNonNative[2]

    const allowAll = idx > 0 && rng.bool(0.35)
    const allowed = allowAll
      ? portVlans
      : portVlans.filter((v) => v !== disallowedVlan).sort((a, b) => a - b)
    const active = allowed.filter((v) => v !== inactiveVlan).sort((a, b) => a - b)
    const forwarding = active.filter((v) => v !== blockedVlan).sort((a, b) => a - b)

    return {
      port,
      mode,
      encapsulation,
      nativeVlan,
      allowAll,
      allowed,
      active,
      forwarding,
    }
  })

  const lines: string[] = []
  const statusLineByPort = new Map<string, number>()
  const allowedLineByPort = new Map<string, number>()
  const activeLineByPort = new Map<string, number>()
  const forwardingLineByPort = new Map<string, number>()

  lines.push('Port        Mode             Encapsulation  Status        Native vlan')
  for (const t of trunks) {
    lines.push(
      `${t.port.padEnd(12, ' ')}${t.mode.padEnd(17, ' ')}${t.encapsulation.padEnd(15, ' ')}${'trunking'.padEnd(14, ' ')}${t.nativeVlan}`,
    )
    statusLineByPort.set(t.port, lines.length)
  }

  lines.push('')
  lines.push('Port        Vlans allowed on trunk')
  for (const t of trunks) {
    lines.push(
      `${t.port.padEnd(12, ' ')}${t.allowAll ? '1-4094' : formatVlanList(t.allowed)}`,
    )
    allowedLineByPort.set(t.port, lines.length)
  }

  lines.push('')
  lines.push('Port        Vlans allowed and active in management domain')
  for (const t of trunks) {
    lines.push(`${t.port.padEnd(12, ' ')}${formatVlanList(t.active)}`)
    activeLineByPort.set(t.port, lines.length)
  }

  lines.push('')
  lines.push('Port        Vlans in spanning tree forwarding state and not pruned')
  for (const t of trunks) {
    lines.push(`${t.port.padEnd(12, ' ')}${formatVlanList(t.forwarding)}`)
    forwardingLineByPort.set(t.port, lines.length)
  }

  const target = rng.pick(trunks)
  const blockedVlans = target.active.filter((v) => !target.forwarding.includes(v))
  const inactiveVlans = target.allowed.filter((v) => !target.active.includes(v))
  const disallowedVlans = [1, ...baseVlans].filter(
    (v) => !target.allowAll && !target.allowed.includes(v),
  )

  type Variant = 'native-vlan' | 'blocked-vlan' | 'effective-status' | 'inactive-vlan'
  const variants: Variant[] = ['native-vlan']
  if (blockedVlans.length > 0) variants.push('blocked-vlan')
  if (difficulty >= 2) variants.push('effective-status')
  if (difficulty >= 3 && inactiveVlans.length > 0) variants.push('inactive-vlan')

  const variant = rng.pick(variants)

  if (variant === 'native-vlan') {
    const correctAnswer = `VLAN ${target.nativeVlan}`
    const otherVlans = [1, ...baseVlans]
      .filter((v) => v !== target.nativeVlan)
      .map((v) => `VLAN ${v}`)
    const distractors = takeThreeDistinct(
      correctAnswer,
      rng.shuffle(otherVlans),
      'interfaces-trunk',
    )
    return {
      domainId: '2.0',
      devicePrompt: `${hostname}#`,
      command: 'show interfaces trunk',
      output: lines,
      context: `Trama Ethernet sin etiqueta 802.1Q entrante por ${target.port}`,
      question: `¿A qué VLAN asociará ${hostname} una trama sin etiqueta 802.1Q que entre por ${target.port}?`,
      correctAnswer,
      distractors,
      explanation: `En la primera sección de \`show interfaces trunk\`, el puerto ${target.port} tiene configurada la Native VLAN ${target.nativeVlan}. Las tramas sin etiqueta 802.1Q en un trunk pertenecen a la VLAN nativa.`,
      highlightLines: [statusLineByPort.get(target.port) ?? 2],
    }
  }

  if (variant === 'blocked-vlan' && blockedVlans[0] !== undefined) {
    const blocked = blockedVlans[0]
    const correctAnswer = `VLAN ${blocked}`
    const distractorCandidates = [
      ...target.forwarding.map((v) => `VLAN ${v}`),
      ...inactiveVlans.map((v) => `VLAN ${v}`),
      ...disallowedVlans.map((v) => `VLAN ${v}`),
    ]
    const distractors = takeThreeDistinct(
      correctAnswer,
      distractorCandidates,
      'interfaces-trunk',
    )
    return {
      domainId: '2.0',
      devicePrompt: `${hostname}#`,
      command: 'show interfaces trunk',
      output: lines,
      context: null,
      question: `En el trunk ${target.port}, ¿qué VLAN está permitida y activa pero NO está en estado STP forwarding?`,
      correctAnswer,
      distractors,
      explanation: `La VLAN ${blocked} aparece en "Vlans allowed and active in management domain" para ${target.port}, pero falta en "Vlans in spanning tree forwarding state and not pruned", lo que indica bloqueo STP o poda VTP.`,
      highlightLines: [
        activeLineByPort.get(target.port) ?? 1,
        forwardingLineByPort.get(target.port) ?? 1,
      ],
    }
  }

  if (variant === 'inactive-vlan' && inactiveVlans[0] !== undefined) {
    const inactive = inactiveVlans[0]
    const correctAnswer = `VLAN ${inactive}`
    const distractorCandidates = [
      ...target.forwarding.map((v) => `VLAN ${v}`),
      ...blockedVlans.map((v) => `VLAN ${v}`),
      ...disallowedVlans.map((v) => `VLAN ${v}`),
    ]
    const distractors = takeThreeDistinct(
      correctAnswer,
      distractorCandidates,
      'interfaces-trunk',
    )
    return {
      domainId: '2.0',
      devicePrompt: `${hostname}#`,
      command: 'show interfaces trunk',
      output: lines,
      context: null,
      question: `En el trunk ${target.port}, ¿qué VLAN está permitida en la lista del trunk pero NO está activa en el switch?`,
      correctAnswer,
      distractors,
      explanation: `La VLAN ${inactive} figura en "Vlans allowed on trunk" para ${target.port}, pero no aparece en "Vlans allowed and active in management domain" porque no está creada o activa en la base local de VLANs.`,
      highlightLines: [
        allowedLineByPort.get(target.port) ?? 1,
        activeLineByPort.get(target.port) ?? 1,
      ],
    }
  }

  const probeCandidates: number[] = []
  if (blockedVlans[0] !== undefined) probeCandidates.push(blockedVlans[0])
  if (inactiveVlans[0] !== undefined) probeCandidates.push(inactiveVlans[0])
  if (disallowedVlans[0] !== undefined) probeCandidates.push(disallowedVlans[0])
  if (target.forwarding[0] !== undefined) probeCandidates.push(target.forwarding[0])

  const probeVlan = rng.pick(probeCandidates)
  const inAllowed = target.allowAll || target.allowed.includes(probeVlan)
  const inActive = target.active.includes(probeVlan)
  const inForwarding = target.forwarding.includes(probeVlan)

  const statusForwarding =
    'Permitida, activa y reenviando tráfico normalmente (STP forwarding)'
  const statusBlocked =
    'Permitida y activa, pero bloqueada por STP o podada (no reenvía tráfico)'
  const statusInactive =
    'Permitida en el trunk, pero inexistente o inactiva en la base de VLANs'
  const statusDisallowed =
    'Filtrada: no está incluida en la lista de VLANs permitidas del trunk'

  const correctAnswer = !inAllowed
    ? statusDisallowed
    : !inActive
      ? statusInactive
      : !inForwarding
        ? statusBlocked
        : statusForwarding

  const distractors = takeThreeDistinct(
    correctAnswer,
    [statusForwarding, statusBlocked, statusInactive, statusDisallowed],
    'interfaces-trunk',
  )

  const explanation = !inAllowed
    ? `La VLAN ${probeVlan} no aparece en "Vlans allowed on trunk" en ${target.port}, por lo que el trunk filtra ese tráfico.`
    : !inActive
      ? `La VLAN ${probeVlan} está permitida en ${target.port}, pero no figura en "Vlans allowed and active in management domain" (no existe o está suspendida).`
      : !inForwarding
        ? `La VLAN ${probeVlan} está permitida y activa en ${target.port}, pero no figura en "Vlans in spanning tree forwarding state and not pruned", por lo que no reenvía tráfico.`
        : `La VLAN ${probeVlan} supera las tres listas en ${target.port} (allowed, active y STP forwarding), por lo que reenvía tráfico normalmente.`

  return {
    domainId: '2.0',
    devicePrompt: `${hostname}#`,
    command: 'show interfaces trunk',
    output: lines,
    context: `Evaluación de tráfico etiquetado VLAN ${probeVlan} en ${target.port}`,
    question: `¿Cuál es el estado efectivo de la VLAN ${probeVlan} en el puerto trunk ${target.port}?`,
    correctAnswer,
    distractors,
    explanation,
    highlightLines: [
      allowedLineByPort.get(target.port) ?? 1,
      activeLineByPort.get(target.port) ?? 1,
      forwardingLineByPort.get(target.port) ?? 1,
    ],
  }
}
