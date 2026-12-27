import {
  computeEui64Address,
  isIpv6LinkLocal,
  isValidIpv4,
  isValidIpv6,
  isValidSubnetMask,
  normalizeIpv6,
  parseIpv6Prefix,
  parseVlanList,
} from '../ios-names.ts'
import { isSafeRecordKey, ownGet, ownHas, ownSet } from '../own.ts'
import { createInterface, macForInterface } from '../state.ts'
import type {
  DeviceState,
  EtherChannelMode,
  Ipv6AddressEntry,
  OspfNetworkType,
  PortSecurityViolation,
} from '../types.ts'
import { invalidAt, matchKeyword } from './shared.ts'

export function runInterfaceConfig(
  device: DeviceState,
  tokens: string[],
  raw: string,
): string[] {
  const iface = device.cliContext
    ? ownGet(device.interfaces, device.cliContext)
    : undefined
  if (!iface) {
    device.cliMode = 'global-config'
    return ['% No active interface context']
  }

  const negated = tokens[0]!.toLowerCase() === 'no'
  const args = negated ? tokens.slice(1) : tokens
  const offset = negated ? 1 : 0
  if (args.length === 0) return ['% Incomplete command.']

  const candidates = [
    'ip',
    'ipv6',
    'shutdown',
    'description',
    'encapsulation',
    'switchport',
    'spanning-tree',
    'channel-group',
  ]
  const matched = matchKeyword(args[0]!, candidates)
  if (matched.kind === 'ambiguous') return [`% Ambiguous command: "${raw}"`]
  if (matched.kind === 'none') return invalidAt(raw, offset)

  switch (matched.value) {
    case 'shutdown':
      iface.adminUp = negated
      return []
    case 'description':
      iface.description = negated ? undefined : args.slice(1).join(' ')
      return []
    case 'encapsulation': {
      if (args.length < 3) return ['% Incomplete command.']
      if (matchKeyword(args[1]!, ['dot1q']).kind !== 'ok')
        return invalidAt(raw, offset + 1)
      const vlan = Number(args[2])
      if (!Number.isInteger(vlan) || vlan < 1 || vlan > 4094)
        return invalidAt(raw, offset + 2)
      iface.encapsulationDot1q = negated ? undefined : vlan
      return []
    }
    case 'switchport':
      return runSwitchportConfig(device, iface, args.slice(1), negated, raw, offset + 1)
    case 'spanning-tree': {
      if (args.length < 2) return ['% Incomplete command.']
      const st = matchKeyword(args[1]!, ['portfast', 'bpduguard'])
      if (st.kind !== 'ok') return invalidAt(raw, offset + 1)
      if (st.value === 'portfast') {
        iface.spanningTreePortfast = !negated
        return []
      }
      if (args[2] && matchKeyword(args[2], ['enable', 'disable']).kind !== 'ok') {
        return invalidAt(raw, offset + 2)
      }
      const disable = args[2]?.toLowerCase().startsWith('dis') ?? false
      iface.spanningTreeBpduGuard = !negated && !disable
      return []
    }
    case 'channel-group': {
      if (negated) {
        iface.channelGroup = undefined
        return []
      }
      if (args.length < 4) return ['% Incomplete command.']
      const id = Number(args[1])
      if (!Number.isInteger(id) || id < 1 || id > 48) return invalidAt(raw, offset + 1)
      if (matchKeyword(args[2]!, ['mode']).kind !== 'ok')
        return invalidAt(raw, offset + 2)
      const mode = matchKeyword(args[3]!, [
        'active',
        'passive',
        'desirable',
        'auto',
        'on',
      ])
      if (mode.kind !== 'ok') return invalidAt(raw, offset + 3)
      iface.channelGroup = { id, mode: mode.value as EtherChannelMode }
      const poName = `Port-channel${id}`
      if (!ownHas(device.interfaces, poName)) {
        ownSet(device.interfaces, poName, createInterface(poName, device.role))
      }
      return []
    }
    case 'ip': {
      if (args.length < 2) return ['% Incomplete command.']
      const ipSub = matchKeyword(args[1]!, [
        'address',
        'mtu',
        'helper-address',
        'nat',
        'access-group',
        'ospf',
      ])
      if (ipSub.kind === 'ambiguous') return [`% Ambiguous command: "${raw}"`]
      if (ipSub.kind === 'none') return invalidAt(raw, offset + 1)
      switch (ipSub.value) {
        case 'address': {
          if (negated) {
            iface.ip = undefined
            iface.mask = undefined
            return []
          }
          if (args.length < 4) return ['% Incomplete command.']
          if (!isValidIpv4(args[2]!)) return invalidAt(raw, offset + 2)
          if (!isValidSubnetMask(args[3]!)) return invalidAt(raw, offset + 3)
          iface.ip = args[2]!
          iface.mask = args[3]!
          return []
        }
        case 'mtu': {
          if (negated) {
            iface.mtu = 1500
            return []
          }
          const mtu = Number(args[2])
          if (!Number.isInteger(mtu) || mtu < 68 || mtu > 9216)
            return invalidAt(raw, offset + 2)
          iface.mtu = mtu
          return []
        }
        case 'helper-address': {
          if (negated) {
            iface.helperAddress = undefined
            return []
          }
          if (!args[2] || !isValidIpv4(args[2])) return invalidAt(raw, offset + 2)
          iface.helperAddress = args[2]
          return []
        }
        case 'nat': {
          if (negated) {
            iface.natDirection = undefined
            return []
          }
          if (!args[2]) return ['% Incomplete command.']
          const dir = matchKeyword(args[2], ['inside', 'outside'])
          if (dir.kind !== 'ok') return invalidAt(raw, offset + 2)
          iface.natDirection = dir.value as 'inside' | 'outside'
          return []
        }
        case 'access-group': {
          if (args.length < 4) return ['% Incomplete command.']
          const aclId = args[2]!
          if (!isSafeRecordKey(aclId)) return invalidAt(raw, offset + 2)
          const dir = matchKeyword(args[3]!, ['in', 'out'])
          if (dir.kind !== 'ok') return invalidAt(raw, offset + 3)
          if (dir.value === 'in') iface.accessGroupIn = negated ? undefined : aclId
          else iface.accessGroupOut = negated ? undefined : aclId
          return []
        }
        case 'ospf': {
          if (args.length < 3) return ['% Incomplete command.']
          // ip ospf <pid> area <area>
          if (/^\d+$/.test(args[2]!)) {
            if (args.length < 5 || matchKeyword(args[3]!, ['area']).kind !== 'ok') {
              return invalidAt(raw, offset + 3)
            }
            const area = Number(args[4])
            if (!Number.isInteger(area) || area < 0) return invalidAt(raw, offset + 4)
            iface.ospfArea = negated ? undefined : area
            return []
          }
          const ospfSub = matchKeyword(args[2]!, [
            'network',
            'hello-interval',
            'dead-interval',
            'cost',
            'priority',
          ])
          if (ospfSub.kind !== 'ok') return invalidAt(raw, offset + 2)
          if (ospfSub.value === 'network') {
            if (negated) {
              iface.ospfNetworkType = 'broadcast'
              return []
            }
            const nt = matchKeyword(args[3] ?? '', [
              'broadcast',
              'point-to-point',
              'non-broadcast',
            ])
            if (nt.kind !== 'ok') return invalidAt(raw, offset + 3)
            iface.ospfNetworkType = nt.value as OspfNetworkType
            return []
          }
          const val = Number(args[3])
          if (ospfSub.value === 'hello-interval') {
            if (negated) {
              iface.ospfHelloInterval = 10
              iface.ospfDeadInterval = 40
              return []
            }
            if (!Number.isInteger(val) || val < 1 || val > 65535)
              return invalidAt(raw, offset + 3)
            iface.ospfHelloInterval = val
            iface.ospfDeadInterval = val * 4
            return []
          }
          if (ospfSub.value === 'dead-interval') {
            if (negated) {
              iface.ospfDeadInterval = (iface.ospfHelloInterval ?? 10) * 4
              return []
            }
            if (!Number.isInteger(val) || val < 1 || val > 65535)
              return invalidAt(raw, offset + 3)
            iface.ospfDeadInterval = val
            return []
          }
          if (ospfSub.value === 'cost') {
            if (negated) {
              iface.ospfCost = undefined
              return []
            }
            if (!Number.isInteger(val) || val < 1 || val > 65535)
              return invalidAt(raw, offset + 3)
            iface.ospfCost = val
            return []
          }
          if (ospfSub.value === 'priority') {
            if (negated) {
              iface.ospfPriority = 1
              return []
            }
            if (!Number.isInteger(val) || val < 0 || val > 255)
              return invalidAt(raw, offset + 3)
            iface.ospfPriority = val
            return []
          }
          return invalidAt(raw, offset + 2)
        }
        default:
          return invalidAt(raw, offset + 1)
      }
    }
    case 'ipv6':
      return runInterfaceIpv6Config(
        device,
        iface,
        args.slice(1),
        negated,
        raw,
        offset + 1,
      )
    default:
      return invalidAt(raw, offset)
  }
}

function runInterfaceIpv6Config(
  device: DeviceState,
  iface: DeviceState['interfaces'][string],
  args: string[],
  negated: boolean,
  raw: string,
  offset: number,
): string[] {
  if (args.length === 0) return ['% Incomplete command.']
  const sub = matchKeyword(args[0]!, ['enable', 'address', 'mtu', 'ospf'])
  if (sub.kind === 'ambiguous') return [`% Ambiguous command: "${raw}"`]
  if (sub.kind === 'none') return invalidAt(raw, offset)

  switch (sub.value) {
    case 'enable': {
      iface.ipv6Enabled = negated ? undefined : true
      return []
    }
    case 'address': {
      if (negated) {
        if (!args[1]) {
          iface.ipv6Addresses = undefined
          return []
        }
        const addrs = iface.ipv6Addresses ?? []
        if (args[2] && matchKeyword(args[2], ['link-local']).kind === 'ok') {
          if (!isValidIpv6(args[1])) return invalidAt(raw, offset + 1)
          const norm = normalizeIpv6(args[1])
          iface.ipv6Addresses = addrs.filter(
            (a) => !(a.kind === 'link-local' && a.address === norm),
          )
          return []
        }
        const parsed = parseIpv6Prefix(args[1])
        if (!parsed) return invalidAt(raw, offset + 1)
        const isEui64 =
          args[2] !== undefined && matchKeyword(args[2], ['eui-64']).kind === 'ok'
        const targetAddr = isEui64
          ? computeEui64Address(
              parsed.address,
              parsed.prefix,
              iface.mac ?? macForInterface(device.id, iface.name),
            )
          : parsed.address
        iface.ipv6Addresses = addrs.filter(
          (a) =>
            !(
              a.kind === 'global' &&
              a.address === targetAddr &&
              a.prefix === parsed.prefix
            ),
        )
        return []
      }

      if (!args[1]) return ['% Incomplete command.']
      const addrs = [...(iface.ipv6Addresses ?? [])]

      if (args[2] && matchKeyword(args[2], ['link-local']).kind === 'ok') {
        if (!isValidIpv6(args[1])) return invalidAt(raw, offset + 1)
        if (!isIpv6LinkLocal(args[1])) {
          return ['% Invalid link-local address (must be in FE80::/10)']
        }
        const ll = normalizeIpv6(args[1])
        const filtered: Ipv6AddressEntry[] = addrs.filter((a) => a.kind !== 'link-local')
        filtered.push({ kind: 'link-local', address: ll })
        iface.ipv6Addresses = filtered
        return []
      }

      const parsed = parseIpv6Prefix(args[1])
      if (!parsed) return invalidAt(raw, offset + 1)

      if (args[2] !== undefined) {
        if (matchKeyword(args[2], ['eui-64']).kind !== 'ok')
          return invalidAt(raw, offset + 2)
        if (parsed.prefix !== 64) {
          return ['% EUI-64 requires a /64 prefix']
        }
        const mac = iface.mac ?? macForInterface(device.id, iface.name)
        const computed = computeEui64Address(parsed.address, parsed.prefix, mac)
        const filtered: Ipv6AddressEntry[] = addrs.filter(
          (a) =>
            !(
              a.kind === 'global' &&
              a.address === computed &&
              a.prefix === parsed.prefix
            ),
        )
        filtered.push({
          kind: 'global',
          address: computed,
          prefix: parsed.prefix,
          eui64: true,
        })
        iface.ipv6Addresses = filtered
        return []
      }

      const exists = addrs.some(
        (a) =>
          a.kind === 'global' &&
          a.address === parsed.address &&
          a.prefix === parsed.prefix,
      )
      if (!exists) {
        addrs.push({ kind: 'global', address: parsed.address, prefix: parsed.prefix })
      }
      iface.ipv6Addresses = addrs
      return []
    }
    case 'mtu': {
      if (negated) {
        iface.mtu = 1500
        return []
      }
      const mtu = Number(args[1])
      if (!Number.isInteger(mtu) || mtu < 1280 || mtu > 9216)
        return invalidAt(raw, offset + 1)
      iface.mtu = mtu
      return []
    }
    case 'ospf': {
      if (args.length < 2) return ['% Incomplete command.']
      if (/^\d+$/.test(args[1]!)) {
        const pid = Number(args[1])
        if (!Number.isInteger(pid) || pid < 1 || pid > 65535)
          return invalidAt(raw, offset + 1)
        if (args.length < 4 || matchKeyword(args[2]!, ['area']).kind !== 'ok') {
          return invalidAt(raw, offset + 2)
        }
        const area = Number(args[3])
        if (!Number.isInteger(area) || area < 0) return invalidAt(raw, offset + 3)
        iface.ospfv3 = negated ? undefined : { processId: pid, area }
        return []
      }
      const ospfSub = matchKeyword(args[1]!, [
        'network',
        'hello-interval',
        'dead-interval',
        'cost',
        'priority',
      ])
      if (ospfSub.kind !== 'ok') return invalidAt(raw, offset + 1)
      if (ospfSub.value === 'network') {
        if (negated) {
          iface.ospfv3NetworkType = 'broadcast'
          return []
        }
        const nt = matchKeyword(args[2] ?? '', [
          'broadcast',
          'point-to-point',
          'non-broadcast',
        ])
        if (nt.kind !== 'ok') return invalidAt(raw, offset + 2)
        iface.ospfv3NetworkType = nt.value as OspfNetworkType
        return []
      }
      const val = Number(args[2])
      if (ospfSub.value === 'hello-interval') {
        if (negated) {
          iface.ospfv3HelloInterval = 10
          iface.ospfv3DeadInterval = 40
          return []
        }
        if (!Number.isInteger(val) || val < 1 || val > 65535)
          return invalidAt(raw, offset + 2)
        iface.ospfv3HelloInterval = val
        iface.ospfv3DeadInterval = val * 4
        return []
      }
      if (ospfSub.value === 'dead-interval') {
        if (negated) {
          iface.ospfv3DeadInterval = (iface.ospfv3HelloInterval ?? 10) * 4
          return []
        }
        if (!Number.isInteger(val) || val < 1 || val > 65535)
          return invalidAt(raw, offset + 2)
        iface.ospfv3DeadInterval = val
        return []
      }
      if (ospfSub.value === 'cost') {
        if (negated) {
          iface.ospfv3Cost = undefined
          return []
        }
        if (!Number.isInteger(val) || val < 1 || val > 65535)
          return invalidAt(raw, offset + 2)
        iface.ospfv3Cost = val
        return []
      }
      if (ospfSub.value === 'priority') {
        if (negated) {
          iface.ospfv3Priority = 1
          return []
        }
        if (!Number.isInteger(val) || val < 0 || val > 255)
          return invalidAt(raw, offset + 2)
        iface.ospfv3Priority = val
        return []
      }
      return invalidAt(raw, offset + 1)
    }
    default:
      return invalidAt(raw, offset)
  }
}

function runSwitchportConfig(
  device: DeviceState,
  iface: DeviceState['interfaces'][string],
  args: string[],
  negated: boolean,
  raw: string,
  offset: number,
): string[] {
  if (device.role !== 'switch') return ['% Switchport commands only apply to switches']
  if (args.length === 0) return ['% Incomplete command.']

  const sub = matchKeyword(args[0]!, ['mode', 'access', 'trunk', 'port-security'])
  if (sub.kind === 'ambiguous') return [`% Ambiguous command: "${raw}"`]
  if (sub.kind === 'none') return invalidAt(raw, offset)

  switch (sub.value) {
    case 'mode': {
      if (negated) {
        iface.switchportMode = 'access'
        return []
      }
      if (!args[1]) return ['% Incomplete command.']
      const m = matchKeyword(args[1], ['access', 'trunk'])
      if (m.kind !== 'ok') return invalidAt(raw, offset + 1)
      iface.switchportMode = m.value as 'access' | 'trunk'
      return []
    }
    case 'access': {
      if (args.length < 3 || matchKeyword(args[1]!, ['vlan']).kind !== 'ok') {
        return invalidAt(raw, offset + 1)
      }
      const vlanId = Number(args[2])
      if (!Number.isInteger(vlanId) || vlanId < 1 || vlanId > 4094) {
        return invalidAt(raw, offset + 2)
      }
      if (negated) {
        iface.accessVlan = 1
        return []
      }
      if (!device.vlans[vlanId]) {
        device.vlans[vlanId] = {
          id: vlanId,
          name: `VLAN${String(vlanId).padStart(4, '0')}`,
        }
      }
      iface.accessVlan = vlanId
      return []
    }
    case 'trunk': {
      if (args.length < 3) return ['% Incomplete command.']
      const trSub = matchKeyword(args[1]!, ['native', 'allowed', 'encapsulation'])
      if (trSub.kind !== 'ok') return invalidAt(raw, offset + 1)
      if (trSub.value === 'encapsulation') {
        // Accept `switchport trunk encapsulation dot1q` cleanly
        return []
      }
      if (trSub.value === 'native') {
        if (args.length < 4 || matchKeyword(args[2]!, ['vlan']).kind !== 'ok') {
          return invalidAt(raw, offset + 2)
        }
        const id = Number(args[3])
        if (!Number.isInteger(id) || id < 1 || id > 4094)
          return invalidAt(raw, offset + 3)
        iface.trunkNativeVlan = negated ? 1 : id
        return []
      }
      // allowed vlan <list | add <list> | remove <list>>
      if (args.length < 4 || matchKeyword(args[2]!, ['vlan']).kind !== 'ok') {
        return invalidAt(raw, offset + 2)
      }
      if (negated) {
        iface.trunkAllowedVlans = undefined
        return []
      }
      const op = args[3]!.toLowerCase()
      if (op === 'all') {
        iface.trunkAllowedVlans = undefined
        return []
      }
      if (op === 'add' || op === 'remove') {
        if (!args[4]) return ['% Incomplete command.']
        const list = parseVlanList(args[4])
        if (!list) return invalidAt(raw, offset + 4)
        if (op === 'add') {
          if (iface.trunkAllowedVlans === undefined) return []
          const current = new Set(iface.trunkAllowedVlans)
          for (const v of list) current.add(v)
          iface.trunkAllowedVlans = [...current].sort((a, b) => a - b)
          return []
        }
        const removeSet = new Set(list)
        if (iface.trunkAllowedVlans === undefined) {
          const remaining: number[] = []
          for (let v = 1; v <= 4094; v += 1) {
            if (!removeSet.has(v)) remaining.push(v)
          }
          iface.trunkAllowedVlans = remaining
          return []
        }
        iface.trunkAllowedVlans = iface.trunkAllowedVlans.filter((v) => !removeSet.has(v))
        return []
      }
      const parsed = parseVlanList(args[3]!)
      if (!parsed) return invalidAt(raw, offset + 3)
      iface.trunkAllowedVlans = parsed
      return []
    }
    case 'port-security': {
      const ps = iface.portSecurity ?? {
        enabled: false,
        maximum: 1,
        violation: 'shutdown' as PortSecurityViolation,
        sticky: false,
      }
      if (args.length === 1) {
        if (negated) {
          iface.portSecurity = undefined
        } else {
          ps.enabled = true
          iface.portSecurity = ps
        }
        return []
      }
      const psSub = matchKeyword(args[1]!, ['maximum', 'violation', 'mac-address'])
      if (psSub.kind !== 'ok') return invalidAt(raw, offset + 1)
      if (psSub.value === 'maximum') {
        if (negated) {
          ps.maximum = 1
          iface.portSecurity = ps
          return []
        }
        const max = Number(args[2])
        if (!Number.isInteger(max) || max < 1 || max > 132)
          return invalidAt(raw, offset + 2)
        ps.maximum = max
        iface.portSecurity = ps
        return []
      }
      if (psSub.value === 'violation') {
        if (negated) {
          ps.violation = 'shutdown'
          iface.portSecurity = ps
          return []
        }
        const v = matchKeyword(args[2] ?? '', ['shutdown', 'restrict', 'protect'])
        if (v.kind !== 'ok') return invalidAt(raw, offset + 2)
        ps.violation = v.value as PortSecurityViolation
        iface.portSecurity = ps
        return []
      }
      if (matchKeyword(args[2] ?? '', ['sticky']).kind !== 'ok') {
        return invalidAt(raw, offset + 2)
      }
      ps.sticky = !negated
      iface.portSecurity = ps
      return []
    }
    default:
      return invalidAt(raw, offset)
  }
}
