import { createRng } from '../rng/index.ts'
import {
  formatIpv4,
  maskFromPrefix,
  networkAddress,
  type Ipv4Cidr,
} from '../ipv4/index.ts'
import type { Difficulty } from '../content/schema.ts'
import type {
  GenerationOptions,
  SubnetExercise,
  SubnetInput,
  SubnetExerciseType,
  VlsmRequirement,
} from './types.ts'

interface Pools {
  readonly prefixes: readonly number[]
  readonly counts: readonly number[]
}

function poolsFor(difficulty: Difficulty): Pools {
  if (difficulty <= 2) {
    return { prefixes: [24, 25, 26], counts: [2, 4, 8] }
  }
  if (difficulty === 3) {
    return { prefixes: [22, 23, 27, 28, 29], counts: [4, 8, 16] }
  }
  return { prefixes: [18, 19, 20, 21, 29, 30, 31, 32], counts: [8, 16, 32] }
}

function makeNetwork(rng: ReturnType<typeof createRng>, prefix: number): Ipv4Cidr {
  const families: readonly { readonly classA: number; readonly classB: number }[] = [
    { classA: 10, classB: 0 },
    { classA: 172, classB: 16 },
    { classA: 192, classB: 168 },
  ]
  const family = rng.pick(families)

  const octet2 = family.classA === 10 ? rng.int(0, 256) : rng.int(0, 256)
  const octet3 = rng.int(0, 256)
  const raw =
    ((family.classA << 24) | (family.classB << 16) | (octet2 << 8) | octet3) >>> 0
  return networkAddress({ address: raw, prefix })
}

function randomMac(rng: ReturnType<typeof createRng>): string {
  const octets = [
    rng.int(0, 256),
    rng.int(0, 256),
    rng.int(0, 256),
    rng.int(0, 256),
    rng.int(0, 256),
    rng.int(0, 256),
  ]
  octets[0] = octets[0] ?? 1
  return octets.map((octet) => octet.toString(16).padStart(2, '0')).join(':')
}

function randomCidrInput(
  rng: ReturnType<typeof createRng>,
  difficulty: Difficulty,
): Extract<SubnetInput, { readonly kind: 'cidr' }> {
  const prefixes = poolsFor(difficulty).prefixes.filter((prefix) => prefix <= 30)
  const prefix = rng.pick(prefixes)
  const network = makeNetwork(rng, prefix)
  const size = 2 ** (32 - prefix)
  const offset = rng.int(1, Math.max(2, size - 1))
  const host = (network.address + offset) >>> 0
  return { kind: 'cidr', cidr: `${formatIpv4(host)}/${prefix}` }
}

function randomSplitInput(
  rng: ReturnType<typeof createRng>,
  difficulty: Difficulty,
): Extract<SubnetInput, { readonly kind: 'split' }> {
  const pool = poolsFor(difficulty)
  const parentPrefix =
    difficulty <= 2 ? 24 : difficulty === 3 ? rng.pick([22, 24]) : rng.pick([20, 22])
  const count = rng.pick(pool.counts.filter((c) => parentPrefix + Math.log2(c) <= 30))
  const parent = makeNetwork(rng, parentPrefix)
  return {
    kind: 'split',
    parent: `${formatIpv4(parent.address)}/${parentPrefix}`,
    count,
    index: rng.int(0, count),
  }
}

function randomRoutesInput(
  rng: ReturnType<typeof createRng>,
  difficulty: Difficulty,
): Extract<SubnetInput, { readonly kind: 'routes' }> {
  const summaryPrefix =
    difficulty <= 2 ? 24 : difficulty === 3 ? rng.pick([22, 21]) : rng.pick([18, 19])
  const summary = makeNetwork(rng, summaryPrefix)
  const splits =
    difficulty <= 2
      ? rng.pick([2, 4])
      : difficulty >= 4
        ? rng.pick([2, 4, 8])
        : rng.pick([2, 4])
  const childPrefix = summaryPrefix + Math.log2(splits)
  const childSize = 1 << (32 - childPrefix)
  const blocks = Array.from({ length: splits }, (_, i) => {
    const address = (summary.address + i * childSize) >>> 0
    return `${formatIpv4(address)}/${childPrefix}`
  })
  return { kind: 'routes', routes: blocks }
}

function ipv6PrefixFor(difficulty: Difficulty): string {
  if (difficulty <= 2) return '2001:db8::/48'
  if (difficulty === 3) return '2001:db8:1::/48'
  return '2001:db8:1234:5678::/56'
}

function vlsmInput(
  rng: ReturnType<typeof createRng>,
  difficulty: Difficulty,
): SubnetInput {
  const blockPrefix =
    difficulty <= 2
      ? rng.pick([24, 25])
      : difficulty === 3
        ? rng.pick([22, 23])
        : rng.pick([20, 21])
  const block = makeNetwork(rng, blockPrefix)
  const blockCidr = formatIpv4(block.address)

  const count = rng.int(2, 4)
  const labels = ['LAN A', 'LAN B', 'LAN C', 'LAN D']
  const sizes = [4, 8, 16, 32, 64, 128, 256]
  const totalBudget = 1 << (32 - blockPrefix)
  const requirements: VlsmRequirement[] = []
  let used = 0

  for (let i = 0; i < count && i < labels.length; i += 1) {
    const remainingBudget = totalBudget - used
    const candidates = sizes.filter((size) => size <= remainingBudget)
    if (candidates.length === 0) break
    const size = rng.pick(candidates)
    requirements.push({ label: labels[i] ?? `LAN ${i + 1}`, hosts: size - 2 })
    used += size
  }

  if (requirements.length === 0) {
    requirements.push({ label: 'LAN A', hosts: 4 })
  }

  let target = 0
  let mostHosts = -1
  requirements.forEach((req, index) => {
    if (req.hosts > mostHosts) {
      mostHosts = req.hosts
      target = index
    }
  })

  return {
    kind: 'vlsm',
    block: `${blockCidr}/${blockPrefix}`,
    requirements,
    target,
  }
}

function generateInput(
  type: SubnetExerciseType,
  rng: ReturnType<typeof createRng>,
  difficulty: Difficulty,
): SubnetInput {
  switch (type) {
    case 'network-address':
    case 'broadcast-address':
    case 'first-usable':
    case 'last-usable':
    case 'host-count':
      return randomCidrInput(rng, difficulty)
    case 'prefix-from-mask':
      return {
        kind: 'mask',
        mask: formatIpv4(maskFromPrefix(rng.pick(poolsFor(difficulty).prefixes))),
      }
    case 'mask-from-prefix':
    case 'wildcard-from-prefix':
      return { kind: 'prefix', prefix: rng.pick(poolsFor(difficulty).prefixes) }
    case 'split-equal':
      return randomSplitInput(rng, difficulty)
    case 'vlsm':
      return vlsmInput(rng, difficulty)
    case 'summarize':
      return randomRoutesInput(rng, difficulty)
    case 'ipv6-split-64':
      return {
        kind: 'ipv6-split',
        cidr: ipv6PrefixFor(difficulty),
        index: rng.int(0, 64),
      }
    case 'ipv6-eui64':
      return {
        kind: 'ipv6-eui64',
        mac: randomMac(rng),
        prefix: ipv6PrefixFor(difficulty),
      }
    case 'ipv6-link-local':
      return {
        kind: 'ipv6-link-local',
        mac: randomMac(rng),
      }
  }
}

export function renderPrompt(type: SubnetExerciseType, input: SubnetInput): string {
  const cidr = input as Extract<SubnetInput, { readonly kind: 'cidr' }>
  const mask = input as Extract<SubnetInput, { readonly kind: 'mask' }>
  const prefix = input as Extract<SubnetInput, { readonly kind: 'prefix' }>
  const split = input as Extract<SubnetInput, { readonly kind: 'split' }>
  const vlsm = input as Extract<SubnetInput, { readonly kind: 'vlsm' }>
  const routes = input as Extract<SubnetInput, { readonly kind: 'routes' }>
  const ipv6Split = input as Extract<SubnetInput, { readonly kind: 'ipv6-split' }>
  const eui64 = input as Extract<SubnetInput, { readonly kind: 'ipv6-eui64' }>
  const linkLocal = input as Extract<SubnetInput, { readonly kind: 'ipv6-link-local' }>

  switch (type) {
    case 'network-address':
      return `Dada la dirección ${cidr.cidr}, indica la dirección de red.`
    case 'broadcast-address':
      return `Dada la dirección ${cidr.cidr}, indica la dirección de broadcast.`
    case 'first-usable':
      return `Dada la dirección ${cidr.cidr}, indica la primera dirección utilisable.`
    case 'last-usable':
      return `Dada la dirección ${cidr.cidr}, indica la última dirección utilisable.`
    case 'host-count':
      return `¿Cuántos hosts utilisables soporta el bloque ${cidr.cidr}?`
    case 'prefix-from-mask':
      return `La máscara de subred es ${mask.mask}. ¿Cuál es la longitud de prefijo (slash)?`
    case 'mask-from-prefix':
      return `¿Cuál es la máscara de subred para el prefijo /${prefix.prefix}?`
    case 'wildcard-from-prefix':
      return `¿Cuál es la wildcard mask para el prefijo /${prefix.prefix}?`
    case 'split-equal':
      return `La red ${split.parent} se divide en ${split.count} subredes iguales. Indica la subred ${split.index + 1}.`
    case 'vlsm': {
      const table = vlsm.requirements
        .map((req) => `${req.label}: ${req.hosts} hosts`)
        .join('; ')
      const targetLabel = vlsm.requirements[vlsm.target]?.label
      return `Sobre la red ${vlsm.block} se asignan subredes con VLSM (largest-first): ${table}. ¿Qué subred recibe ${targetLabel}?`
    }
    case 'summarize':
      return `Estas rutas se resumen en una sola: ${routes.routes.join(', ')}. Indica la ruta resumida.`
    case 'ipv6-split-64':
      return `El prefijo ${ipv6Split.cidr} se divide en subredes /64. Indica la subred /64 número ${ipv6Split.index + 1}.`
    case 'ipv6-eui64':
      return `Usando EUI-64 sobre la MAC ${eui64.mac} y el prefijo ${eui64.prefix}, indica la dirección IPv6 resultante.`
    case 'ipv6-link-local':
      return `Usando EUI-64 sobre la MAC ${linkLocal.mac}, indica su dirección link-local (fe80::/10).`
  }
}

export function generateExercise(options: GenerationOptions): SubnetExercise {
  const rng = createRng(`${options.seed}:${options.type}:${options.difficulty}`)
  const input = generateInput(options.type, rng, options.difficulty)

  return {
    type: options.type,
    difficulty: options.difficulty,
    seed: options.seed,
    input,
    prompt: renderPrompt(options.type, input),
  }
}
