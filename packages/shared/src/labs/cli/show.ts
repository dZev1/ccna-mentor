import { recomputeTopology } from '../engine.ts'
import {
  renderAccessLists,
  renderDhcpPools,
  renderEtherChannelSummary,
  renderInterfacesTrunk,
  renderIpInterfaceBrief,
  renderIpRoute,
  renderIpv6InterfaceBrief,
  renderIpv6Protocols,
  renderIpv6Route,
  renderNatTranslations,
  renderOspfInterface,
  renderOspfNeighbors,
  renderOspfv3Interface,
  renderOspfv3Neighbors,
  renderPortSecurity,
  renderRunningConfig,
  renderSpanningTree,
  renderVlanBrief,
} from '../render.ts'
import type { DeviceState, NetworkState } from '../types.ts'
import { invalidAt, matchKeyword } from './shared.ts'
import { SHOW_TREE } from './trees.ts'

export function runShowCommand(
  network: NetworkState,
  device: DeviceState,
  args: string[],
  raw: string,
  isPrivileged: boolean,
): string[] {
  if (args.length === 0) return ['% Incomplete command.']
  const candidates = SHOW_TREE.map((h) => h.kw)
  const first = matchKeyword(args[0]!, candidates)
  if (first.kind === 'ambiguous') return [`% Ambiguous command: "${raw}"`]
  if (first.kind === 'none') return invalidAt(raw, 1)

  const derived = recomputeTopology(network)

  switch (first.value) {
    case 'running-config':
      if (!isPrivileged)
        return ['% Invalid input detected at privileged level (use enable first).']
      return renderRunningConfig(device)
    case 'startup-config':
      if (!isPrivileged)
        return ['% Invalid input detected at privileged level (use enable first).']
      return device.savedConfig
        ? device.savedConfig.split('\n')
        : ['startup-config is not present']
    case 'version':
      return [
        `Cisco IOS Software, CCNA Mentor Virtual ${device.role === 'switch' ? 'Switch' : 'Router'}`,
        `${device.hostname} uptime is 1 hour, 12 minutes`,
        `Configuration register is 0x2102`,
      ]
    case 'vlan': {
      if (args[1] && matchKeyword(args[1], ['brief']).kind !== 'ok') {
        return invalidAt(raw, 2)
      }
      return renderVlanBrief(device)
    }
    case 'interfaces': {
      if (args[1]) {
        const sub = matchKeyword(args[1], ['trunk', 'status'])
        if (sub.kind === 'ok' && sub.value === 'trunk')
          return renderInterfacesTrunk(device)
        if (sub.kind === 'ok' && sub.value === 'status') {
          return renderIpInterfaceBrief(device, network, derived)
        }
        return invalidAt(raw, 2)
      }
      return renderIpInterfaceBrief(device, network, derived)
    }
    case 'etherchannel': {
      if (args[1] && matchKeyword(args[1], ['summary']).kind !== 'ok') {
        return invalidAt(raw, 2)
      }
      return renderEtherChannelSummary(device, derived)
    }
    case 'spanning-tree':
      return renderSpanningTree(device, derived)
    case 'access-lists':
      return renderAccessLists(device)
    case 'port-security':
      return renderPortSecurity(device)
    case 'ip': {
      if (args.length < 2) return ['% Incomplete command.']
      const ipSub = matchKeyword(args[1]!, [
        'interface',
        'route',
        'ospf',
        'protocols',
        'access-lists',
        'dhcp',
        'nat',
        'ssh',
      ])
      if (ipSub.kind === 'ambiguous') return [`% Ambiguous command: "${raw}"`]
      if (ipSub.kind === 'none') return invalidAt(raw, 2)
      switch (ipSub.value) {
        case 'interface': {
          if (args[2] && matchKeyword(args[2], ['brief']).kind !== 'ok') {
            return invalidAt(raw, 3)
          }
          return renderIpInterfaceBrief(device, network, derived)
        }
        case 'route':
          return renderIpRoute(device, derived)
        case 'ospf': {
          if (!args[2]) return renderOspfNeighbors(device, derived)
          const ospfSub = matchKeyword(args[2], ['neighbor', 'interface'])
          if (ospfSub.kind === 'ambiguous') return [`% Ambiguous command: "${raw}"`]
          if (ospfSub.kind === 'none') return invalidAt(raw, 3)
          return ospfSub.value === 'neighbor'
            ? renderOspfNeighbors(device, derived)
            : renderOspfInterface(device)
        }
        case 'protocols': {
          if (!device.ospf) return ['(no dynamic routing protocols configured)']
          return [
            `Routing Protocol is "ospf ${device.ospf.processId}"`,
            `  Router ID ${device.ospf.routerId ?? '(auto)'}`,
            `  Reference bandwidth unit is ${device.ospf.referenceBandwidth} mbps`,
            `  Passive Interface(s): ${device.ospf.passiveInterfaces.join(', ') || 'none'}`,
            '  Routing for Networks:',
            ...device.ospf.networks.map(
              (n) => `    ${n.network} ${n.wildcard} area ${n.area}`,
            ),
          ]
        }
        case 'access-lists':
          return renderAccessLists(device)
        case 'dhcp':
          return renderDhcpPools(device)
        case 'nat':
          return renderNatTranslations(network)
        case 'ssh':
          return [
            `SSH ${device.rsaKeyBits && device.domainName ? 'Enabled - version 2.0' : 'Disabled (set ip domain-name and crypto key generate rsa)'}`,
          ]
        default:
          return invalidAt(raw, 2)
      }
    }
    case 'ipv6': {
      if (args.length < 2) return ['% Incomplete command.']
      const ipv6Sub = matchKeyword(args[1]!, ['interface', 'route', 'ospf', 'protocols'])
      if (ipv6Sub.kind === 'ambiguous') return [`% Ambiguous command: "${raw}"`]
      if (ipv6Sub.kind === 'none') return invalidAt(raw, 2)
      switch (ipv6Sub.value) {
        case 'interface': {
          if (args[2] && matchKeyword(args[2], ['brief']).kind !== 'ok') {
            return invalidAt(raw, 3)
          }
          return renderIpv6InterfaceBrief(device, network, derived)
        }
        case 'route':
          return renderIpv6Route(device, derived)
        case 'ospf': {
          if (!args[2]) return renderOspfv3Neighbors(device, derived)
          const ospfSub = matchKeyword(args[2], ['neighbor', 'interface'])
          if (ospfSub.kind === 'ambiguous') return [`% Ambiguous command: "${raw}"`]
          if (ospfSub.kind === 'none') return invalidAt(raw, 3)
          return ospfSub.value === 'neighbor'
            ? renderOspfv3Neighbors(device, derived)
            : renderOspfv3Interface(device)
        }
        case 'protocols':
          return renderIpv6Protocols(device)
        default:
          return invalidAt(raw, 2)
      }
    }
    default:
      return invalidAt(raw, 1)
  }
}
