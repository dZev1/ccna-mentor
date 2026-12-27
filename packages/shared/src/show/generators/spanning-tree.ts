import type { Difficulty } from '../../content/schema.ts'
import type { Rng } from '../../rng/index.ts'
import type { RawShowScenario } from '../types.ts'
import { takeThreeDistinct } from './shared.ts'

type StpRole = 'Root' | 'Desg' | 'Altn' | 'Back'
type StpState = 'FWD' | 'BLK' | 'LRN'

interface StpPort {
  readonly name: string
  readonly fullName: string
  readonly role: StpRole
  readonly state: StpState
  readonly cost: number
  readonly prioNbr: string
  readonly type: string
}

const SWITCH_NAMES = ['SW1', 'SW2', 'SW3', 'SW-DIST1', 'SW-ACC2', 'SW-CORE'] as const
const VLANS = [1, 10, 20, 30, 40, 50, 99, 100] as const
const BASE_PRIORITIES = [
  4096, 8192, 12288, 16384, 20480, 24576, 28672, 32768, 36864,
] as const

const PORT_CANDIDATES: readonly {
  readonly name: string
  readonly fullName: string
  readonly cost: number
  readonly type: string
}[] = [
  { name: 'Gi0/1', fullName: 'GigabitEthernet0/1', cost: 4, type: 'P2p' },
  { name: 'Gi0/2', fullName: 'GigabitEthernet0/2', cost: 4, type: 'P2p' },
  { name: 'Gi0/3', fullName: 'GigabitEthernet0/3', cost: 4, type: 'P2p' },
  { name: 'Gi0/4', fullName: 'GigabitEthernet0/4', cost: 4, type: 'P2p Edge' },
  { name: 'Fa0/1', fullName: 'FastEthernet0/1', cost: 19, type: 'P2p' },
  { name: 'Fa0/2', fullName: 'FastEthernet0/2', cost: 19, type: 'P2p Edge' },
]

function randomMac(rng: Rng, prefixByte: number): string {
  const hex = (n: number) => n.toString(16).padStart(2, '0')
  const a = prefixByte
  const b = rng.int(0x10, 0xef)
  const c = rng.int(0x10, 0xef)
  const d = rng.int(0x10, 0xef)
  const e = rng.int(0x10, 0xef)
  const f = rng.int(0x01, 0xfe)
  return `${hex(a)}${hex(b)}.${hex(c)}${hex(d)}.${hex(e)}${hex(f)}`
}

function roleStateLabel(role: StpRole, state: StpState): string {
  const roleNames: Record<StpRole, string> = {
    Root: 'Root',
    Desg: 'Designated',
    Altn: 'Alternate',
    Back: 'Backup',
  }
  const stateNames: Record<StpState, string> = {
    FWD: 'Forwarding',
    BLK: 'Blocking',
    LRN: 'Learning',
  }
  return `${roleNames[role]} / ${stateNames[state]} (${role} ${state})`
}

export function generateSpanningTreeScenario(
  rng: Rng,
  difficulty: Difficulty,
): RawShowScenario {
  const hostname = rng.pick(SWITCH_NAMES)
  const vlan = rng.pick(VLANS)
  const protocol = rng.pick(['rstp', 'ieee'] as const)
  const isLocalRoot = rng.bool(difficulty <= 2 ? 0.3 : 0.25)

  const rootBaseIndex = rng.int(1, BASE_PRIORITIES.length - 2)
  const rootBase = BASE_PRIORITIES[rootBaseIndex] ?? 24576
  const bridgeBase = isLocalRoot
    ? rootBase
    : rng.bool(0.75)
      ? (BASE_PRIORITIES[rng.int(rootBaseIndex + 1, BASE_PRIORITIES.length)] ?? 32768)
      : rootBase

  const rootMac = randomMac(rng, 0x00)
  const bridgeMac = isLocalRoot ? rootMac : randomMac(rng, 0x0a)

  const rootEffective = rootBase + vlan
  const bridgeEffective = bridgeBase + vlan

  const chosenPorts = rng.sample(PORT_CANDIDATES, 4)
  const ports: StpPort[] = chosenPorts.map((p, idx) => {
    let role: StpRole = 'Desg'
    let state: StpState = 'FWD'
    if (!isLocalRoot) {
      if (idx === 0) {
        role = 'Root'
        state = 'FWD'
      } else if (idx === 1) {
        role = 'Altn'
        state = 'BLK'
      }
    }
    return {
      name: p.name,
      fullName: p.fullName,
      role,
      state,
      cost: p.cost,
      prioNbr: `128.${idx + 1}`,
      type: p.type,
    }
  })

  const shuffledPorts = rng.shuffle(ports)
  const rootPort = shuffledPorts.find((p) => p.role === 'Root') ?? null
  const blockedPort = shuffledPorts.find((p) => p.role === 'Altn') ?? null
  const rootCost = rootPort !== null ? rootPort.cost * rng.int(1, 3) : 0

  const vlanHeader = `VLAN${String(vlan).padStart(4, '0')}`
  const lines: string[] = [
    vlanHeader,
    `  Spanning tree enabled protocol ${protocol}`,
    `  Root ID    Priority    ${rootEffective}`,
    `             Address     ${rootMac}`,
  ]
  const rootPriorityLine = 3
  let rootStatusLine: number

  if (isLocalRoot) {
    lines.push('             This bridge is the root')
    rootStatusLine = lines.length
    lines.push('             Hello Time   2 sec  Max Age 20 sec  Forward Delay 15 sec')
  } else {
    const portNum = rootPort !== null ? (rootPort.prioNbr.split('.')[1] ?? '1') : '1'
    lines.push(`             Cost        ${rootCost}`)
    lines.push(
      `             Port        ${portNum} (${rootPort?.fullName ?? 'GigabitEthernet0/1'})`,
    )
    rootStatusLine = lines.length
    lines.push('             Hello Time   2 sec  Max Age 20 sec  Forward Delay 15 sec')
  }

  lines.push('')
  const bridgePriorityLine = lines.length + 1
  lines.push(
    `  Bridge ID  Priority    ${bridgeEffective}  (priority ${bridgeBase} sys-id-ext ${vlan})`,
  )
  lines.push(`             Address     ${bridgeMac}`)
  lines.push('             Hello Time   2 sec  Max Age 20 sec  Forward Delay 15 sec')
  lines.push('             Aging Time  300 sec')
  lines.push('')
  lines.push('Interface           Role Sts Cost      Prio.Nbr Type')
  lines.push(
    '------------------- ---- --- --------- -------- --------------------------------',
  )

  const portLineMap = new Map<string, number>()
  for (const port of shuffledPorts) {
    const line =
      `${port.name.padEnd(20, ' ')}` +
      `${port.role.padEnd(5, ' ')}` +
      `${port.state.padEnd(4, ' ')}` +
      `${String(port.cost).padEnd(10, ' ')}` +
      `${port.prioNbr.padEnd(9, ' ')}` +
      `${port.type}`
    lines.push(line)
    portLineMap.set(port.name, lines.length)
  }

  type Variant =
    'root-detection' | 'root-port' | 'blocked-port' | 'base-priority' | 'port-role-state'

  const allowedVariants: Variant[] = isLocalRoot
    ? difficulty >= 3
      ? ['root-detection', 'base-priority', 'port-role-state']
      : ['root-detection', 'base-priority']
    : difficulty <= 2
      ? ['root-detection', 'root-port', 'blocked-port', 'port-role-state']
      : ['root-port', 'blocked-port', 'base-priority', 'port-role-state']

  const variant = rng.pick(allowedVariants)

  if (variant === 'root-detection') {
    const correctAnswer = isLocalRoot
      ? `Sí, ${hostname} es el Root Bridge de la VLAN ${vlan}`
      : `No, el Root Bridge tiene la MAC ${rootMac} (alcanzado por ${rootPort?.name ?? 'Gi0/1'})`
    const otherMac = randomMac(rng, 0x0c)
    const distractors = takeThreeDistinct(
      correctAnswer,
      [
        `Sí, ${hostname} es el Root Bridge de la VLAN ${vlan}`,
        `No, el Root Bridge tiene la MAC ${bridgeMac} (este switch es secundario)`,
        `No, el Root Bridge tiene la MAC ${otherMac} con prioridad ${bridgeEffective + 4096}`,
        `No se ha elegido Root Bridge porque STP está deshabilitado en la VLAN ${vlan}`,
      ],
      'spanning-tree',
    )
    return {
      domainId: '2.0',
      devicePrompt: `${hostname}#`,
      command: `show spanning-tree vlan ${vlan}`,
      output: lines,
      context: null,
      question: `¿Es ${hostname} el Root Bridge para la VLAN ${vlan}?`,
      correctAnswer,
      distractors,
      explanation: isLocalRoot
        ? `La línea "This bridge is the root" (y la igualdad entre Root ID y Bridge ID: ${rootEffective} / ${rootMac}) confirma que ${hostname} es el Root Bridge de la VLAN ${vlan}.`
        : `El Root ID (${rootEffective} / ${rootMac}) difiere del Bridge ID local (${bridgeEffective} / ${bridgeMac}), y el switch alcanza al Root por ${rootPort?.fullName ?? 'su Root Port'} con coste ${rootCost}.`,
      highlightLines: [rootPriorityLine, rootStatusLine],
    }
  }

  if (variant === 'root-port' && rootPort !== null) {
    const correctAnswer = rootPort.name
    const distractors = takeThreeDistinct(
      correctAnswer,
      shuffledPorts.map((p) => p.name),
      'spanning-tree',
    )
    const portLine = portLineMap.get(rootPort.name) ?? rootStatusLine
    return {
      domainId: '2.0',
      devicePrompt: `${hostname}#`,
      command: `show spanning-tree vlan ${vlan}`,
      output: lines,
      context: null,
      question: `¿Qué interfaz de ${hostname} funciona como Root Port en la VLAN ${vlan}?`,
      correctAnswer,
      distractors,
      explanation: `${rootPort.name} aparece con rol Root y estado FWD (coste total al Root: ${rootCost}), siendo el camino de menor coste hacia el Root Bridge.`,
      highlightLines: [rootStatusLine, portLine],
    }
  }

  if (variant === 'blocked-port' && blockedPort !== null) {
    const correctAnswer = blockedPort.name
    const distractors = takeThreeDistinct(
      correctAnswer,
      shuffledPorts.map((p) => p.name),
      'spanning-tree',
    )
    const portLine = portLineMap.get(blockedPort.name) ?? lines.length
    return {
      domainId: '2.0',
      devicePrompt: `${hostname}#`,
      command: `show spanning-tree vlan ${vlan}`,
      output: lines,
      context: null,
      question: `¿Qué interfaz está bloqueada por STP para evitar bucles en la VLAN ${vlan}?`,
      correctAnswer,
      distractors,
      explanation: `${blockedPort.name} tiene rol Altn (Alternate) y estado BLK (Blocking), descartando tráfico de datos en la VLAN ${vlan} para romper el bucle de capa 2.`,
      highlightLines: [portLine],
    }
  }

  if (variant === 'base-priority') {
    const askRoot = !isLocalRoot && rng.bool(0.65)
    const targetEffective = askRoot ? rootEffective : bridgeEffective
    const targetBase = askRoot ? rootBase : bridgeBase
    const subject = askRoot ? 'del Root Bridge' : `local de ${hostname}`
    const correctAnswer = String(targetBase)
    const distractors = takeThreeDistinct(
      correctAnswer,
      [
        String(targetEffective),
        String(targetBase + 4096),
        String(Math.max(0, targetBase - 4096)),
        String(targetBase === 32768 ? 24576 : 32768),
        String(vlan),
      ],
      'spanning-tree',
    )
    return {
      domainId: '2.0',
      devicePrompt: `${hostname}#`,
      command: `show spanning-tree vlan ${vlan}`,
      output: lines,
      context: null,
      question: `¿Cuál es la prioridad base configurada (sin Extended System ID) ${subject} para la VLAN ${vlan}?`,
      correctAnswer,
      distractors,
      explanation: `En PVST+/Rapid-PVST+, la prioridad mostrada (${targetEffective}) es la suma de la prioridad base (múltiplo de 4096) más el sys-id-ext (VLAN ${vlan}): ${targetEffective} - ${vlan} = ${targetBase}.`,
      highlightLines: [askRoot ? rootPriorityLine : bridgePriorityLine],
    }
  }

  const firstPort = shuffledPorts[0]
  if (firstPort === undefined) {
    throw new Error('spanning-tree generator requires at least one port')
  }
  const targetPort =
    blockedPort !== null && rng.bool(0.5)
      ? blockedPort
      : rootPort !== null && rng.bool(0.5)
        ? rootPort
        : firstPort
  const correctAnswer = roleStateLabel(targetPort.role, targetPort.state)
  const distractors = takeThreeDistinct(
    correctAnswer,
    [
      roleStateLabel('Root', 'FWD'),
      roleStateLabel('Desg', 'FWD'),
      roleStateLabel('Altn', 'BLK'),
      roleStateLabel('Back', 'BLK'),
      roleStateLabel('Desg', 'BLK'),
    ],
    'spanning-tree',
  )
  const portLine = portLineMap.get(targetPort.name) ?? lines.length

  return {
    domainId: '2.0',
    devicePrompt: `${hostname}#`,
    command: `show spanning-tree vlan ${vlan}`,
    output: lines,
    context: null,
    question: `¿Qué rol y estado STP tiene la interfaz ${targetPort.name} en la VLAN ${vlan}?`,
    correctAnswer,
    distractors,
    explanation: `En la tabla de interfaces de VLAN ${vlan}, ${targetPort.name} figura como ${targetPort.role} ${targetPort.state} (${correctAnswer}).`,
    highlightLines: [portLine],
  }
}
