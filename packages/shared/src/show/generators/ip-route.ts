import type { Difficulty } from '../../content/schema.ts'
import {
  containsAddress,
  formatIpv4,
  ipv4FromOctets,
  networkAddress,
} from '../../ipv4/index.ts'
import type { Ipv4Cidr } from '../../ipv4/index.ts'
import type { Rng } from '../../rng/index.ts'
import type { RawShowScenario } from '../types.ts'

type RouteCode = 'C' | 'S' | 'S*' | 'O' | 'D' | 'R'

interface RouteEntry {
  readonly code: RouteCode
  readonly cidr: Ipv4Cidr
  readonly ad: number
  readonly metric: number
  readonly nextHop: string | null
  readonly iface: string
  readonly actionLabel: string
}

const ROUTER_NAMES = ['R1', 'R2', 'R3', 'R-EDGE', 'R-CORE', 'R-BRANCH'] as const

const INTERFACES = [
  'GigabitEthernet0/0',
  'GigabitEthernet0/1',
  'GigabitEthernet0/2',
  'GigabitEthernet0/3',
  'Serial0/0/0',
  'Serial0/0/1',
] as const

function makeActionLabel(nextHop: string | null, iface: string): string {
  if (nextHop === null) {
    return `Entregar directamente por ${iface} (red conectada)`
  }
  return `Reenviar vía ${nextHop} por ${iface}`
}

function formatRouteLine(entry: RouteEntry): string {
  const prefixText = `${formatIpv4(entry.cidr.address)}/${entry.cidr.prefix}`
  const codePad = entry.code.padEnd(4, ' ')
  if (entry.nextHop === null) {
    return `${codePad} ${prefixText} is directly connected, ${entry.iface}`
  }
  return `${codePad} ${prefixText} [${entry.ad}/${entry.metric}] via ${entry.nextHop}, ${entry.iface}`
}

function solveLongestPrefixMatch(
  routes: readonly RouteEntry[],
  destIp: number,
): RouteEntry | null {
  let winner: RouteEntry | null = null
  for (const route of routes) {
    if (!containsAddress(route.cidr, destIp)) continue
    if (
      winner === null ||
      route.cidr.prefix > winner.cidr.prefix ||
      (route.cidr.prefix === winner.cidr.prefix && route.ad < winner.ad)
    ) {
      winner = route
    }
  }
  return winner
}

function pickUniqueDistractors(
  correct: string,
  candidates: readonly string[],
  fallback: string,
): readonly [string, string, string] {
  const unique: string[] = []
  for (const item of candidates) {
    if (item === correct || unique.includes(item)) continue
    unique.push(item)
    if (unique.length === 3) break
  }
  if (unique.length < 3 && fallback !== correct && !unique.includes(fallback)) {
    unique.push(fallback)
  }
  const [d1, d2, d3] = unique
  if (d1 === undefined || d2 === undefined || d3 === undefined) {
    throw new Error('ip-route generator could not build 3 unique distractors')
  }
  return [d1, d2, d3]
}

export function generateIpRouteScenario(
  rng: Rng,
  difficulty: Difficulty,
): RawShowScenario {
  const hostname = rng.pick(ROUTER_NAMES)
  const use172 = rng.bool(0.45)
  const firstOctet = use172 ? 172 : 10
  const secondOctet = use172 ? rng.int(16, 32) : rng.int(10, 220)
  const thirdOctet = rng.int(1, 240)
  const quarter = rng.pick([0, 64, 128, 192] as const)
  const otherQuarter = quarter === 0 ? 64 : 0
  const block28 = quarter + rng.pick([0, 16, 32, 48] as const)
  const siblingBlock28 = block28 === quarter ? quarter + 16 : quarter

  const ifaces = rng.sample(INTERFACES, 6)
  const [if0, if1, if2, if3, if4, if5] = ifaces
  if (
    if0 === undefined ||
    if1 === undefined ||
    if2 === undefined ||
    if3 === undefined ||
    if4 === undefined ||
    if5 === undefined
  ) {
    throw new Error('insufficient interfaces for ip-route scenario')
  }

  const transitBase = rng.int(1, 15)
  const nh = (index: number): string =>
    `192.168.${transitBase + index}.${rng.int(2, 250)}`

  const route16: RouteEntry = {
    code: difficulty >= 4 ? 'D' : 'O',
    cidr: networkAddress({
      address: ipv4FromOctets(firstOctet, secondOctet, 0, 0),
      prefix: 16,
    }),
    ad: difficulty >= 4 ? 90 : 110,
    metric: difficulty >= 4 ? 30720 : 20,
    nextHop: nh(0),
    iface: if0,
    actionLabel: '',
  }

  const route24: RouteEntry = {
    code: difficulty >= 4 ? 'S' : 'D',
    cidr: networkAddress({
      address: ipv4FromOctets(firstOctet, secondOctet, thirdOctet, 0),
      prefix: 24,
    }),
    ad: difficulty >= 4 ? 1 : 90,
    metric: difficulty >= 4 ? 0 : 28160,
    nextHop: nh(1),
    iface: if1,
    actionLabel: '',
  }

  const route26: RouteEntry = {
    code: difficulty >= 4 ? 'O' : rng.pick(['O', 'S'] as const),
    cidr: networkAddress({
      address: ipv4FromOctets(firstOctet, secondOctet, thirdOctet, quarter),
      prefix: 26,
    }),
    ad: 110,
    metric: rng.int(10, 65),
    nextHop: nh(2),
    iface: if2,
    actionLabel: '',
  }
  const route26Adjusted: RouteEntry =
    route26.code === 'S' ? { ...route26, ad: 1, metric: 0 } : route26

  const route28: RouteEntry = {
    code: difficulty >= 4 ? 'R' : 'O',
    cidr: networkAddress({
      address: ipv4FromOctets(firstOctet, secondOctet, thirdOctet, block28),
      prefix: 28,
    }),
    ad: difficulty >= 4 ? 120 : 110,
    metric: difficulty >= 4 ? 2 : 15,
    nextHop: nh(3),
    iface: if3,
    actionLabel: '',
  }

  const routeConnected: RouteEntry = {
    code: 'C',
    cidr: networkAddress({
      address: ipv4FromOctets(firstOctet, secondOctet, thirdOctet, otherQuarter),
      prefix: 26,
    }),
    ad: 0,
    metric: 0,
    nextHop: null,
    iface: if4,
    actionLabel: '',
  }

  const defaultRoute: RouteEntry = {
    code: 'S*',
    cidr: { address: 0, prefix: 0 },
    ad: 1,
    metric: 0,
    nextHop: nh(4),
    iface: if5,
    actionLabel: '',
  }

  const withLabel = (r: RouteEntry): RouteEntry => ({
    ...r,
    actionLabel: makeActionLabel(r.nextHop, r.iface),
  })

  const rawRoutes: RouteEntry[] = [withLabel(route16), withLabel(route24)]

  if (difficulty >= 2) {
    rawRoutes.push(withLabel(route26Adjusted))
  }
  if (difficulty >= 3) {
    rawRoutes.push(withLabel(route28))
  }
  if (difficulty >= 2 || rng.bool(0.5)) {
    rawRoutes.push(withLabel(routeConnected))
  }
  const includeDefault = difficulty <= 3 || rng.bool(0.75)
  if (includeDefault) {
    rawRoutes.push(withLabel(defaultRoute))
  }

  let destIp: number
  const targetMode = rng.int(0, 5)
  if (difficulty === 1) {
    if (targetMode === 0 && includeDefault) {
      destIp = ipv4FromOctets(203, 0, 113, rng.int(10, 200))
    } else if (targetMode <= 2) {
      destIp = ipv4FromOctets(firstOctet, secondOctet, thirdOctet, rng.int(1, 250))
    } else {
      const otherThird = (thirdOctet + rng.int(2, 10)) % 250
      destIp = ipv4FromOctets(firstOctet, secondOctet, otherThird, rng.int(1, 250))
    }
  } else if (difficulty === 2) {
    if (targetMode === 0) {
      destIp = ipv4FromOctets(
        firstOctet,
        secondOctet,
        thirdOctet,
        otherQuarter + rng.int(2, 60),
      )
    } else if (targetMode <= 2) {
      destIp = ipv4FromOctets(
        firstOctet,
        secondOctet,
        thirdOctet,
        quarter + rng.int(2, 60),
      )
    } else if (targetMode === 3) {
      const thirdIn24 = quarter === 0 ? 130 + rng.int(1, 50) : 1 + rng.int(1, 50)
      destIp = ipv4FromOctets(firstOctet, secondOctet, thirdOctet, thirdIn24)
    } else {
      destIp = ipv4FromOctets(198, 51, 100, rng.int(10, 200))
    }
  } else {
    if (targetMode === 0) {
      destIp = ipv4FromOctets(
        firstOctet,
        secondOctet,
        thirdOctet,
        block28 + rng.int(1, 14),
      )
    } else if (targetMode === 1) {
      destIp = ipv4FromOctets(
        firstOctet,
        secondOctet,
        thirdOctet,
        siblingBlock28 + rng.int(1, 14),
      )
    } else if (targetMode === 2) {
      const hostOutsideBoth26 =
        quarter === 0 || otherQuarter === 0 ? 128 + rng.int(1, 60) : rng.int(1, 60)
      destIp = ipv4FromOctets(firstOctet, secondOctet, thirdOctet, hostOutsideBoth26)
    } else if (targetMode === 3) {
      destIp = ipv4FromOctets(
        firstOctet,
        secondOctet,
        thirdOctet,
        otherQuarter + rng.int(2, 60),
      )
    } else {
      destIp = ipv4FromOctets(198, 51, 100, rng.int(5, 220))
    }
  }

  const orderedRoutes = rng.shuffle(rawRoutes)
  const winner = solveLongestPrefixMatch(orderedRoutes, destIp)

  const lines: string[] = [
    'Codes: L - local, C - connected, S - static, R - RIP, M - mobile, B - BGP',
    '       D - EIGRP, EX - EIGRP external, O - OSPF, IA - OSPF inter area',
    '       * - candidate default, U - per-user static route, o - ODR',
    '',
    includeDefault
      ? `Gateway of last resort is ${defaultRoute.nextHop ?? '0.0.0.0'} to network 0.0.0.0`
      : 'Gateway of last resort is not set',
    '',
  ]

  let winnerLine = 5
  for (const route of orderedRoutes) {
    lines.push(formatRouteLine(route))
    if (winner !== null && route === winner) {
      winnerLine = lines.length
    }
  }

  const dropLabel = 'Descartar el paquete (no hay ruta coincidente)'
  const correctAnswer = winner === null ? dropLabel : winner.actionLabel
  const distractorPool = orderedRoutes
    .filter((r) => r !== winner)
    .map((r) => r.actionLabel)

  const distractors = pickUniqueDistractors(correctAnswer, distractorPool, dropLabel)
  const destStr = formatIpv4(destIp)

  const matchingRoutes = orderedRoutes
    .filter((r) => containsAddress(r.cidr, destIp))
    .sort((a, b) => b.cidr.prefix - a.cidr.prefix)

  const explanation =
    winner === null
      ? `Ninguna ruta de la tabla contiene a ${destStr} y no existe Gateway of last resort (0.0.0.0/0), por lo que ${hostname} descarta el paquete.`
      : matchingRoutes.length > 1
        ? `Varias rutas coinciden con ${destStr} (${matchingRoutes.map((r) => `${formatIpv4(r.cidr.address)}/${r.cidr.prefix}`).join(', ')}). IOS aplica Longest Prefix Match antes que la distancia administrativa (AD), por lo que gana ${formatIpv4(winner.cidr.address)}/${winner.cidr.prefix} (${winner.code}, AD ${winner.ad}): ${winner.actionLabel}.`
        : `La ruta más específica que contiene a ${destStr} es ${formatIpv4(winner.cidr.address)}/${winner.cidr.prefix} (${winner.code}): ${winner.actionLabel}.`

  return {
    domainId: '3.0',
    devicePrompt: `${hostname}#`,
    command: 'show ip route',
    output: lines,
    context: `Paquete entrante con IP destino ${destStr}`,
    question: `¿Cómo reenviará ${hostname} un paquete destinado a ${destStr}?`,
    correctAnswer,
    distractors,
    explanation,
    highlightLines: [winnerLine],
  }
}
