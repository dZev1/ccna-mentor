import { isValidIpv4, isValidWildcard, normalizeInterfaceName } from '../ios-names.ts'
import type { DeviceState } from '../types.ts'
import { invalidAt, matchKeyword } from './shared.ts'

export function runRouterOspfConfig(
  device: DeviceState,
  tokens: string[],
  raw: string,
): string[] {
  const ospf = device.ospf
  if (!ospf) {
    device.cliMode = 'global-config'
    return ['% No active OSPF context']
  }

  const negated = tokens[0]!.toLowerCase() === 'no'
  const args = negated ? tokens.slice(1) : tokens
  const offset = negated ? 1 : 0
  if (args.length === 0) return ['% Incomplete command.']

  const matched = matchKeyword(args[0]!, [
    'network',
    'router-id',
    'passive-interface',
    'auto-cost',
  ])
  if (matched.kind === 'ambiguous') return [`% Ambiguous command: "${raw}"`]
  if (matched.kind === 'none') return invalidAt(raw, offset)

  switch (matched.value) {
    case 'router-id': {
      if (negated) {
        ospf.routerId = undefined
        return []
      }
      if (!args[1] || !isValidIpv4(args[1])) return invalidAt(raw, offset + 1)
      ospf.routerId = args[1]
      return []
    }
    case 'passive-interface': {
      if (!args[1]) return ['% Incomplete command.']
      const canonical = normalizeInterfaceName(args.slice(1).join(''))
      if (!canonical) return invalidAt(raw, offset + 1)
      if (negated) {
        ospf.passiveInterfaces = ospf.passiveInterfaces.filter((p) => p !== canonical)
      } else if (!ospf.passiveInterfaces.includes(canonical)) {
        ospf.passiveInterfaces.push(canonical)
      }
      return []
    }
    case 'auto-cost': {
      if (negated) {
        ospf.referenceBandwidth = 100
        return []
      }
      if (
        args.length < 3 ||
        matchKeyword(args[1]!, ['reference-bandwidth']).kind !== 'ok'
      ) {
        return invalidAt(raw, offset + 1)
      }
      const mbps = Number(args[2])
      if (!Number.isInteger(mbps) || mbps < 1 || mbps > 4294967) {
        return invalidAt(raw, offset + 2)
      }
      ospf.referenceBandwidth = mbps
      return []
    }
    case 'network': {
      if (args.length < 5) return ['% Incomplete command.']
      const net = args[1]!
      const wc = args[2]!
      if (!isValidIpv4(net)) return invalidAt(raw, offset + 1)
      if (!isValidWildcard(wc)) return invalidAt(raw, offset + 2)
      if (matchKeyword(args[3]!, ['area']).kind !== 'ok')
        return invalidAt(raw, offset + 3)
      const area = Number(args[4])
      if (!Number.isInteger(area) || area < 0) return invalidAt(raw, offset + 4)

      if (negated) {
        ospf.networks = ospf.networks.filter(
          (n) => !(n.network === net && n.wildcard === wc && n.area === area),
        )
        return []
      }
      const exists = ospf.networks.some(
        (n) => n.network === net && n.wildcard === wc && n.area === area,
      )
      if (!exists) ospf.networks.push({ network: net, wildcard: wc, area })
      return []
    }
    default:
      return invalidAt(raw, offset)
  }
}

export function runRouterOspfv3Config(
  device: DeviceState,
  tokens: string[],
  raw: string,
): string[] {
  const ospfv3 = device.ospfv3
  if (!ospfv3) {
    device.cliMode = 'global-config'
    return ['% No active OSPFv3 context']
  }

  const negated = tokens[0]!.toLowerCase() === 'no'
  const args = negated ? tokens.slice(1) : tokens
  const offset = negated ? 1 : 0
  if (args.length === 0) return ['% Incomplete command.']

  const matched = matchKeyword(args[0]!, ['router-id', 'passive-interface', 'auto-cost'])
  if (matched.kind === 'ambiguous') return [`% Ambiguous command: "${raw}"`]
  if (matched.kind === 'none') return invalidAt(raw, offset)

  switch (matched.value) {
    case 'router-id': {
      if (negated) {
        ospfv3.routerId = undefined
        return []
      }
      if (!args[1] || !isValidIpv4(args[1])) return invalidAt(raw, offset + 1)
      ospfv3.routerId = args[1]
      return []
    }
    case 'passive-interface': {
      if (!args[1]) return ['% Incomplete command.']
      const canonical = normalizeInterfaceName(args.slice(1).join(''))
      if (!canonical) return invalidAt(raw, offset + 1)
      if (negated) {
        ospfv3.passiveInterfaces = ospfv3.passiveInterfaces.filter((p) => p !== canonical)
      } else if (!ospfv3.passiveInterfaces.includes(canonical)) {
        ospfv3.passiveInterfaces.push(canonical)
      }
      return []
    }
    case 'auto-cost': {
      if (negated) {
        ospfv3.referenceBandwidth = 100
        return []
      }
      if (
        args.length < 3 ||
        matchKeyword(args[1]!, ['reference-bandwidth']).kind !== 'ok'
      ) {
        return invalidAt(raw, offset + 1)
      }
      const mbps = Number(args[2])
      if (!Number.isInteger(mbps) || mbps < 1 || mbps > 4294967) {
        return invalidAt(raw, offset + 2)
      }
      ospfv3.referenceBandwidth = mbps
      return []
    }
    default:
      return invalidAt(raw, offset)
  }
}
