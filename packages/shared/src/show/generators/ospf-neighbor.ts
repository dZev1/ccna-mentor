import type { Difficulty } from '../../content/schema.ts'
import type { Rng } from '../../rng/index.ts'
import type { RawShowScenario } from '../types.ts'
import { takeThreeDistinct } from './shared.ts'

type OspfState =
  | 'FULL/DR'
  | 'FULL/BDR'
  | 'FULL/DROTHER'
  | '2WAY/DROTHER'
  | 'FULL/-'
  | 'EXSTART/-'
  | 'INIT/-'

interface OspfNeighborRow {
  readonly neighborId: string
  readonly pri: number
  readonly state: OspfState
  readonly deadTime: string
  readonly address: string
  readonly iface: string
}

const ROUTER_NAMES = ['R1', 'R2', 'R3', 'R-CORE1', 'R-DIST2', 'R-WAN'] as const

function formatNeighborRow(row: OspfNeighborRow): string {
  return (
    `${row.neighborId.padEnd(16, ' ')}` +
    `${String(row.pri).padStart(3, ' ')}   ` +
    `${row.state.padEnd(16, ' ')}` +
    `${row.deadTime.padEnd(12, ' ')}` +
    `${row.address.padEnd(16, ' ')}` +
    `${row.iface}`
  )
}

function deadTimer(rng: Rng): string {
  const sec = rng.int(30, 40)
  return `00:00:${String(sec).padStart(2, '0')}`
}

export function generateOspfNeighborScenario(
  rng: Rng,
  difficulty: Difficulty,
): RawShowScenario {
  const hostname = rng.pick(ROUTER_NAMES)
  const ridPrefix = rng.pick(['10.255.0', '192.168.255', '172.31.255'] as const)
  const ridOctets = rng.sample([2, 3, 4, 5, 6, 7, 8, 9] as const, 6)
  const [o0, o1, o2, o3, o4] = ridOctets
  if (
    o0 === undefined ||
    o1 === undefined ||
    o2 === undefined ||
    o3 === undefined ||
    o4 === undefined
  ) {
    throw new Error('insufficient router IDs for ospf-neighbor scenario')
  }

  const lanSub = rng.int(10, 80)
  const p2pSub = rng.int(100, 180)
  const troubleSub = rng.int(190, 240)
  const broadcastIface = rng.pick(['GigabitEthernet0/0', 'GigabitEthernet0/1'] as const)
  const p2pIface = rng.pick(['Serial0/0/0', 'GigabitEthernet0/2'] as const)
  const troubleIface = p2pIface === 'Serial0/0/0' ? 'Serial0/0/1' : 'GigabitEthernet0/3'

  const drRow: OspfNeighborRow = {
    neighborId: `${ridPrefix}.${o0}`,
    pri: rng.pick([1, 10, 100] as const),
    state: 'FULL/DR',
    deadTime: deadTimer(rng),
    address: `10.${lanSub}.0.${o0}`,
    iface: broadcastIface,
  }

  const bdrRow: OspfNeighborRow = {
    neighborId: `${ridPrefix}.${o1}`,
    pri: rng.pick([1, 5] as const),
    state: 'FULL/BDR',
    deadTime: deadTimer(rng),
    address: `10.${lanSub}.0.${o1}`,
    iface: broadcastIface,
  }

  const drotherRow: OspfNeighborRow = {
    neighborId: `${ridPrefix}.${o2}`,
    pri: rng.pick([0, 1] as const),
    state: rng.bool(0.75) ? '2WAY/DROTHER' : 'FULL/DROTHER',
    deadTime: deadTimer(rng),
    address: `10.${lanSub}.0.${o2}`,
    iface: broadcastIface,
  }

  const p2pRow: OspfNeighborRow = {
    neighborId: `${ridPrefix}.${o3}`,
    pri: 0,
    state: 'FULL/-',
    deadTime: deadTimer(rng),
    address: `172.16.${p2pSub}.2`,
    iface: p2pIface,
  }

  const rows: OspfNeighborRow[] = [drRow, bdrRow, drotherRow, p2pRow]

  let troubleRow: OspfNeighborRow | null = null
  if (difficulty >= 3) {
    const troubleState: 'EXSTART/-' | 'INIT/-' =
      difficulty === 3 ? 'EXSTART/-' : rng.pick(['EXSTART/-', 'INIT/-'] as const)
    troubleRow = {
      neighborId: `${ridPrefix}.${o4}`,
      pri: 0,
      state: troubleState,
      deadTime: deadTimer(rng),
      address: `172.16.${troubleSub}.2`,
      iface: troubleIface,
    }
    rows.push(troubleRow)
  }

  const orderedRows = rng.shuffle(rows)
  const lines: string[] = [
    'Neighbor ID     Pri   State           Dead Time   Address         Interface',
  ]
  const lineByNeighborId = new Map<string, number>()
  for (const row of orderedRows) {
    lines.push(formatNeighborRow(row))
    lineByNeighborId.set(row.neighborId, lines.length)
  }

  type Variant = 'identify-dr' | 'two-way' | 'full-dash' | 'exstart' | 'init'
  const variants: Variant[] = ['identify-dr', 'full-dash']
  if (drotherRow.state === '2WAY/DROTHER') {
    variants.push('two-way')
  }
  if (troubleRow?.state === 'EXSTART/-') {
    variants.push('exstart')
    if (difficulty >= 4) variants.push('exstart')
  }
  if (troubleRow?.state === 'INIT/-') {
    variants.push('init')
    if (difficulty >= 4) variants.push('init')
  }

  const variant = rng.pick(variants)

  if (variant === 'identify-dr') {
    const correctAnswer = drRow.neighborId
    const distractors = takeThreeDistinct(
      correctAnswer,
      orderedRows.map((r) => r.neighborId),
      'ospf-neighbor',
    )
    return {
      domainId: '3.0',
      devicePrompt: `${hostname}#`,
      command: 'show ip ospf neighbor',
      output: lines,
      context: null,
      question: `¿Qué Neighbor ID actúa como Designated Router (DR) en el segmento ${broadcastIface}?`,
      correctAnswer,
      distractors,
      explanation: `En la columna State, el vecino ${drRow.neighborId} (IP ${drRow.address}) muestra FULL/DR en ${broadcastIface}, identificándolo como el DR del segmento.`,
      highlightLines: [lineByNeighborId.get(drRow.neighborId) ?? 2],
    }
  }

  if (variant === 'two-way') {
    const correctAnswer =
      'Comportamiento normal entre dos routers DROTHER en una red broadcast multiacceso'
    const distractors = takeThreeDistinct(
      correctAnswer,
      [
        'Fallo por discrepancia de MTU entre las dos interfaces OSPF',
        'Fallo de temporizadores Hello/Dead incompatibles entre ambos routers',
        'La adyacencia está caída porque falta la elección de DR en el segmento',
      ],
      'ospf-neighbor',
    )
    return {
      domainId: '3.0',
      devicePrompt: `${hostname}#`,
      command: 'show ip ospf neighbor',
      output: lines,
      context: null,
      question: `El vecino ${drotherRow.neighborId} aparece en estado 2WAY/DROTHER en ${drotherRow.iface}. ¿Qué indica este estado?`,
      correctAnswer,
      distractors,
      explanation: `En redes broadcast multiacceso, dos routers DROTHER permanecen normalmente en 2WAY entre sí y solo alcanzan estado FULL con el DR (${drRow.neighborId}) y el BDR (${bdrRow.neighborId}).`,
      highlightLines: [lineByNeighborId.get(drotherRow.neighborId) ?? 2],
    }
  }

  if (variant === 'full-dash') {
    const correctAnswer =
      'Es un enlace punto a punto (point-to-point), donde OSPF no elige DR ni BDR'
    const distractors = takeThreeDistinct(
      correctAnswer,
      [
        'El vecino tiene prioridad 0 y ha perdido la adyacencia con el DR',
        'La interfaz está en modo passive-interface y no intercambia LSAs',
        'Falta configurar el área OSPF en el vecino remoto',
      ],
      'ospf-neighbor',
    )
    return {
      domainId: '3.0',
      devicePrompt: `${hostname}#`,
      command: 'show ip ospf neighbor',
      output: lines,
      context: null,
      question: `El vecino ${p2pRow.neighborId} figura como FULL/- en ${p2pRow.iface}. ¿Por qué aparece un guion (-) en lugar de DR/BDR/DROTHER?`,
      correctAnswer,
      distractors,
      explanation: `El estado FULL/- indica adyacencia completa en una red tipo point-to-point (${p2pRow.iface}), donde no existe elección de DR/BDR y la columna de rol muestra "-".`,
      highlightLines: [lineByNeighborId.get(p2pRow.neighborId) ?? 2],
    }
  }

  if (variant === 'exstart' && troubleRow !== null) {
    const correctAnswer =
      'Discrepancia de MTU entre ambos extremos, que bloquea el intercambio DBD'
    const distractors = takeThreeDistinct(
      correctAnswer,
      [
        'Comportamiento normal en una red broadcast entre dos DROTHER',
        'Los temporizadores Hello y Dead no coinciden en ambos extremos',
        'El vecino pertenece a un número de área OSPF diferente',
      ],
      'ospf-neighbor',
    )
    return {
      domainId: '3.0',
      devicePrompt: `${hostname}#`,
      command: 'show ip ospf neighbor',
      output: lines,
      context: null,
      question: `El vecino ${troubleRow.neighborId} permanece atascado en estado EXSTART/- en ${troubleRow.iface}. ¿Cuál es la causa más habitual?`,
      correctAnswer,
      distractors,
      explanation: `Quedarse atascado en EXSTART suele deberse a un mismatch de MTU entre las interfaces (el intercambio de paquetes DBD falla al verificar la MTU). Si fallaran los timers o el área, el vecino ni siquiera llegaría a EXSTART.`,
      highlightLines: [lineByNeighborId.get(troubleRow.neighborId) ?? 2],
    }
  }

  const initTarget = troubleRow ?? p2pRow
  const correctAnswer =
    'Se reciben Hellos del vecino, pero este aún no incluye nuestro Router ID (comunicación unidireccional)'
  const distractors = takeThreeDistinct(
    correctAnswer,
    [
      'La base de datos LSDB está completamente sincronizada entre ambos routers',
      'Hay una discrepancia de MTU durante la fase de intercambio de paquetes DBD',
      'Ambos routers son DROTHER en un segmento Ethernet multiacceso',
    ],
    'ospf-neighbor',
  )
  return {
    domainId: '3.0',
    devicePrompt: `${hostname}#`,
    command: 'show ip ospf neighbor',
    output: lines,
    context: null,
    question: `El vecino ${initTarget.neighborId} figura en estado INIT/- en ${initTarget.iface}. ¿Qué significa este estado?`,
    correctAnswer,
    distractors,
    explanation: `En INIT, ${hostname} ha recibido paquetes Hello desde ${initTarget.neighborId}, pero no ha visto su propio Router ID listado como vecino en esos Hellos (típico de fallo unidireccional o ACL bloqueando los Hellos de retorno).`,
    highlightLines: [lineByNeighborId.get(initTarget.neighborId) ?? 2],
  }
}
