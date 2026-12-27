import {
  broadcastAddress,
  formatCidr as formatCidrV4,
  formatIpv4,
  formatMask,
  formatWildcard,
  hostRange,
  type Ipv4Cidr,
  networkAddress,
  parseCidr as parseCidrV4,
  parseMask,
  prefixFromMask,
  splitIntoEqual,
  summarize,
  usableAddresses,
  vlsm,
  type HostRequirement,
} from '../ipv4/index.ts'
import {
  formatCidr as formatCidrV6,
  formatIpv6,
  networkAddress as networkAddressV6,
  parseCidr as parseCidrV6,
  subnetAtIndex,
} from '../ipv6/index.ts'
import { eui64FromMac, linkLocalFromMac } from '../ipv6/eui64.ts'
import type { SolveResult, CidrInput, SubnetExerciseType, SubnetInput } from './types.ts'

function cidrAnswer(input: CidrInput): Ipv4Cidr {
  return parseCidrV4(input.cidr)
}

function parseRequirements(
  requirements: readonly { readonly label: string; readonly hosts: number }[],
): HostRequirement[] {
  return requirements.map((req, index) => ({
    id: req.label || `lan${index + 1}`,
    hosts: req.hosts,
  }))
}

export function solve(type: SubnetExerciseType, input: SubnetInput): SolveResult {
  const cidr = input as Extract<SubnetInput, { readonly kind: 'cidr' }>
  const mask = input as Extract<SubnetInput, { readonly kind: 'mask' }>
  const prefix = input as Extract<SubnetInput, { readonly kind: 'prefix' }>
  const split = input as Extract<SubnetInput, { readonly kind: 'split' }>
  const parts = input as Extract<SubnetInput, { readonly kind: 'vlsm' }>
  const routes = input as Extract<SubnetInput, { readonly kind: 'routes' }>
  const ipv6Split = input as Extract<SubnetInput, { readonly kind: 'ipv6-split' }>
  const eui64 = input as Extract<SubnetInput, { readonly kind: 'ipv6-eui64' }>
  const linkLocal = input as Extract<SubnetInput, { readonly kind: 'ipv6-link-local' }>

  switch (type) {
    case 'network-address':
      return {
        answer: formatIpv4(networkAddress(cidrAnswer(cidr)).address),
        explanation: 'Red = dirección AND máscara. Los bits de host se ponen en 0.',
      }

    case 'broadcast-address':
      return {
        answer: formatIpv4(broadcastAddress(cidrAnswer(cidr)).address),
        explanation: 'Broadcast = dirección OR ~máscara. Todos los bits de host en 1.',
      }

    case 'first-usable': {
      const range = hostRange(cidrAnswer(cidr))
      const hostBits = 32 - cidrAnswer(cidr).prefix
      const note =
        hostBits === 0
          ? ' /32 es una dirección única: es la propia dirección.'
          : hostBits === 1
            ? ' /31 usa RFC 3021: las dos direcciones son utilisables, no se descarta red ni broadcast.'
            : ' Se descarta la dirección de red.'
      return {
        answer: formatIpv4(range.first),
        explanation: `La primera dirección utilisable es red + 1.${note}`,
      }
    }

    case 'last-usable': {
      const range = hostRange(cidrAnswer(cidr))
      const hostBits = 32 - cidrAnswer(cidr).prefix
      const note =
        hostBits === 0
          ? ' /32 es una dirección única: es la propia dirección.'
          : hostBits === 1
            ? ' /31 usa RFC 3021: las dos direcciones son utilisables.'
            : ' Se descarta la dirección de broadcast.'
      return {
        answer: formatIpv4(range.last),
        explanation: `La última dirección utilisable es broadcast − 1.${note}`,
      }
    }

    case 'host-count': {
      const target = cidrAnswer(cidr)
      const count = usableAddresses(target)
      const hostBits = 32 - target.prefix
      const note =
        hostBits === 0
          ? ' /32 cuenta una única dirección.'
          : hostBits === 1
            ? ' /31 usa RFC 3021: los dos hosts se cuentan.'
            : ` 2^${hostBits} − 2 tras descontar red y broadcast.`
      return {
        answer: String(count),
        explanation: `Hosts utilisables = ${count}.${note}`,
      }
    }

    case 'prefix-from-mask': {
      const prefixFromMaskValue = prefixFromMask(parseMask(mask.mask))
      return {
        answer: `/${prefixFromMaskValue}`,
        explanation: `Contás los 1 de la máscara en binario: la máscara ${mask.mask} tiene ${prefixFromMaskValue} bits de red consecutivos.`,
      }
    }

    case 'mask-from-prefix': {
      return {
        answer: formatMask(prefix.prefix),
        explanation: `/n deja n bits en 1 y el resto en 0, agrupados en octetos.`,
      }
    }

    case 'wildcard-from-prefix': {
      return {
        answer: formatWildcard(prefix.prefix),
        explanation: 'Wildcard = ~máscara. Es la inversión bit a bit de la subnet mask.',
      }
    }

    case 'split-equal': {
      const blocks = splitIntoEqual(parseCidrV4(split.parent), split.count)
      const block = blocks[split.index]
      if (block === undefined) {
        throw new Error(
          `split-equal: index ${split.index} is out of range for ${split.count} subnets`,
        )
      }
      return {
        answer: formatCidrV4(block),
        explanation: `Se prestan ${Math.log2(split.count)} bits sobre ${split.parent}: nace el prefijo /${block.prefix} y cada subred avanza el mismo bloque de direcciones.`,
      }
    }

    case 'vlsm': {
      const targetReq = parts.requirements[parts.target]
      if (targetReq === undefined) {
        throw new Error(`vlsm: target ${parts.target} is out of range`)
      }
      const targetId = targetReq.label || `lan${parts.target + 1}`
      const result = vlsm(parseCidrV4(parts.block), parseRequirements(parts.requirements))
      const allocation = result.allocations.find((a) => a.id === targetId)
      if (allocation === undefined) {
        throw new Error(`vlsm: target ${parts.target} is out of range`)
      }
      return {
        answer: formatCidrV4(allocation.cidr),
        explanation: `Largest-first: ${allocation.hosts} hosts necesitan /${allocation.cidr.prefix} (2^${
          32 - allocation.cidr.prefix
        } = ${allocation.total} direcciones), y la primera subred candidata de tamaño adecuado se asigna a "${allocation.id}".`,
      }
    }

    case 'summarize': {
      const summarized = summarize(routes.routes.map(parseCidrV4))
      if (summarized.length !== 1) {
        throw new Error(
          `summarize: ${routes.routes.join(', ')} no se puede resumir en una sola ruta`,
        )
      }
      return {
        answer: formatCidrV4(summarized[0] ?? { address: 0, prefix: 0 }),
        explanation:
          'Se busca el prefijo común más largo: mismo sufijo de red y el resto de los bits en 0.',
      }
    }

    case 'ipv6-split-64': {
      const block6 = subnetAtIndex(parseCidrV6(ipv6Split.cidr), ipv6Split.index)
      return {
        answer: formatCidrV6(block6),
        explanation: `Un /64 por subred: cada una avanza 2^64 direcciones sobre el prefijo ${ipv6Split.cidr}.`,
      }
    }

    case 'ipv6-eui64': {
      const target = parseCidrV6(eui64.prefix)
      const network = networkAddressV6(target).address
      const iid = eui64FromMac(eui64.mac)
      const address = (network | iid) & ((1n << 128n) - 1n)
      return {
        answer: formatIpv6(address),
        explanation: `EUI-64: se inserta 0xff 0xfe en la mitad de la MAC ${eui64.mac} y se invierte el bit U/L del primer octeto.`,
      }
    }

    case 'ipv6-link-local': {
      return {
        answer: linkLocalFromMac(linkLocal.mac),
        explanation: `El IID viene del EUI-64 de la MAC ${linkLocal.mac}; link-local usa el prefijo fe80::/10.`,
      }
    }
  }
}
