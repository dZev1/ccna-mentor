import {
  ipv6NetworkOf,
  isIpv6LinkLocal,
  isValidIpv4,
  isValidIpv6,
  isValidSubnetMask,
  normalizeInterfaceName,
  normalizeIpv6,
  parseIpv6Prefix,
} from '../ios-names.ts'
import { isSafeRecordKey, ownDelete, ownGet, ownHas, ownSet } from '../own.ts'
import { createInterface, macForInterface } from '../state.ts'
import type { DeviceState } from '../types.ts'
import { parseStandardAclEntry } from './config-acl.ts'
import { invalidAt, matchKeyword } from './shared.ts'

export function runGlobalConfig(
  device: DeviceState,
  tokens: string[],
  raw: string,
): string[] {
  const negated = tokens[0]!.toLowerCase() === 'no'
  const args = negated ? tokens.slice(1) : tokens
  const offset = negated ? 1 : 0
  if (args.length === 0) return ['% Incomplete command.']

  const candidates = [
    'hostname',
    'interface',
    'ip',
    'ipv6',
    'router',
    'vlan',
    'spanning-tree',
    'access-list',
    'enable',
    'username',
    'service',
    'crypto',
    'banner',
    'line',
  ]
  const matched = matchKeyword(args[0]!, candidates)
  if (matched.kind === 'ambiguous') return [`% Ambiguous command: "${raw}"`]
  if (matched.kind === 'none') return invalidAt(raw, offset)

  switch (matched.value) {
    case 'hostname': {
      if (negated) {
        device.hostname = device.role === 'switch' ? 'Switch' : 'Router'
        return []
      }
      if (!args[1]) return ['% Incomplete command.']
      device.hostname = args[1]
      return []
    }
    case 'enable': {
      if (args.length < 2) return ['% Incomplete command.']
      if (matchKeyword(args[1]!, ['secret']).kind !== 'ok')
        return invalidAt(raw, offset + 1)
      if (negated) {
        device.enableSecret = undefined
        return []
      }
      if (!args[2]) return ['% Incomplete command.']
      device.enableSecret = args.slice(2).join(' ')
      return []
    }
    case 'service': {
      if (args.length < 2) return ['% Incomplete command.']
      if (matchKeyword(args[1]!, ['password-encryption']).kind !== 'ok') {
        return invalidAt(raw, offset + 1)
      }
      device.servicePasswordEncryption = !negated
      return []
    }
    case 'username': {
      const uname = args[1]
      if (!uname) return ['% Incomplete command.']
      if (!isSafeRecordKey(uname)) return invalidAt(raw, offset + 1)
      if (negated) {
        ownDelete(device.users, uname)
        return []
      }
      if (args.length < 4) return ['% Incomplete command.']
      const cred = matchKeyword(args[2]!, ['secret', 'password'])
      if (cred.kind !== 'ok') return invalidAt(raw, offset + 2)
      ownSet(device.users, uname, { secret: args.slice(3).join(' ') })
      return []
    }
    case 'banner': {
      if (args.length < 2) return ['% Incomplete command.']
      if (matchKeyword(args[1]!, ['motd']).kind !== 'ok')
        return invalidAt(raw, offset + 1)
      if (negated) {
        device.bannerMotd = undefined
        return []
      }
      const rest = args.slice(2).join(' ')
      if (!rest) return ['% Incomplete command.']
      const delim = rest[0]!
      const endIdx = rest.indexOf(delim, 1)
      device.bannerMotd = endIdx > 0 ? rest.slice(1, endIdx) : rest
      return []
    }
    case 'crypto': {
      // crypto key generate rsa [modulus <bits>]
      if (args.length < 4) return ['% Incomplete command.']
      if (
        matchKeyword(args[1]!, ['key']).kind !== 'ok' ||
        matchKeyword(args[2]!, ['generate']).kind !== 'ok' ||
        matchKeyword(args[3]!, ['rsa']).kind !== 'ok'
      ) {
        return invalidAt(raw, offset + 1)
      }
      if (!device.domainName) {
        return ['% Please define a domain-name first.']
      }
      let bits = 1024
      const modIdx = args.findIndex((a) => a.toLowerCase().startsWith('mod'))
      if (modIdx !== -1 && args[modIdx + 1]) {
        const parsed = Number(args[modIdx + 1])
        if (!Number.isInteger(parsed) || parsed < 512)
          return invalidAt(raw, offset + modIdx + 1)
        bits = parsed
      }
      device.rsaKeyBits = bits
      return [`[OK - ${bits} bit RSA keys generated]`]
    }
    case 'interface': {
      if (args.length < 2) return ['% Incomplete command.']
      const rawName = args.slice(1).join('')
      const canonical = normalizeInterfaceName(rawName)
      if (!canonical) return invalidAt(raw, offset + 1)
      if (negated) {
        if (
          canonical.startsWith('Loopback') ||
          canonical.startsWith('Vlan') ||
          canonical.includes('.')
        ) {
          ownDelete(device.interfaces, canonical)
          return []
        }
        return ['% Physical interfaces cannot be deleted']
      }
      if (!ownHas(device.interfaces, canonical)) {
        // Allow creating Loopbacks, SVIs, Subinterfaces, Port-channels dynamically
        if (
          canonical.startsWith('Loopback') ||
          canonical.startsWith('Vlan') ||
          canonical.startsWith('Port-channel') ||
          canonical.includes('.')
        ) {
          ownSet(
            device.interfaces,
            canonical,
            createInterface(
              canonical,
              device.role,
              macForInterface(device.id, canonical),
            ),
          )
        } else {
          return [`% Interface ${canonical} does not exist on ${device.hostname}`]
        }
      }
      device.cliMode = canonical.includes('.') ? 'subif-config' : 'if-config'
      device.cliContext = canonical
      return []
    }
    case 'vlan': {
      const id = Number(args[1])
      if (!Number.isInteger(id) || id < 1 || id > 4094) return invalidAt(raw, offset + 1)
      if (negated) {
        if (id === 1) return ['% Default VLAN 1 may not be deleted.']
        delete device.vlans[id]
        return []
      }
      if (!device.vlans[id]) {
        device.vlans[id] = { id, name: `VLAN${String(id).padStart(4, '0')}` }
      }
      device.cliMode = 'vlan-config'
      device.cliContext = String(id)
      return []
    }
    case 'spanning-tree': {
      if (!device.stp) return ['% Spanning-tree is only available on switches']
      if (args.length < 3) return ['% Incomplete command.']
      const sub = matchKeyword(args[1]!, ['mode', 'vlan'])
      if (sub.kind !== 'ok') return invalidAt(raw, offset + 1)
      if (sub.value === 'mode') {
        const mode = matchKeyword(args[2]!, ['pvst', 'rapid-pvst'])
        if (mode.kind !== 'ok') return invalidAt(raw, offset + 2)
        device.stp.mode = mode.value as 'pvst' | 'rapid-pvst'
        return []
      }
      // spanning-tree vlan <id> priority <n> | root primary|secondary
      const vlanId = Number(args[2])
      if (!Number.isInteger(vlanId) || vlanId < 1 || vlanId > 4094) {
        return invalidAt(raw, offset + 2)
      }
      if (negated) {
        delete device.stp.priorities[vlanId]
        return []
      }
      if (args.length < 5) return ['% Incomplete command.']
      const action = matchKeyword(args[3]!, ['priority', 'root'])
      if (action.kind !== 'ok') return invalidAt(raw, offset + 3)
      if (action.value === 'priority') {
        const prio = Number(args[4])
        if (!Number.isInteger(prio) || prio < 0 || prio > 61440 || prio % 4096 !== 0) {
          return ['% Bridge Priority must be in increments of 4096 (0..61440).']
        }
        device.stp.priorities[vlanId] = prio
        return []
      }
      const rootKind = matchKeyword(args[4]!, ['primary', 'secondary'])
      if (rootKind.kind !== 'ok') return invalidAt(raw, offset + 4)
      device.stp.priorities[vlanId] = rootKind.value === 'primary' ? 24576 : 28672
      return []
    }
    case 'router': {
      if (args.length < 3) return ['% Incomplete command.']
      if (matchKeyword(args[1]!, ['ospf']).kind !== 'ok')
        return invalidAt(raw, offset + 1)
      const pid = Number(args[2])
      if (!Number.isInteger(pid) || pid < 1 || pid > 65535)
        return invalidAt(raw, offset + 2)
      if (negated) {
        device.ospf = undefined
        return []
      }
      if (!device.ospf || device.ospf.processId !== pid) {
        device.ospf = {
          processId: pid,
          referenceBandwidth: 100,
          passiveInterfaces: [],
          networks: [],
        }
      }
      device.cliMode = 'router-ospf'
      device.cliContext = String(pid)
      return []
    }
    case 'access-list': {
      // Standard numbered ACL: access-list <1-99> permit|deny <src> [wc]
      const aclNum = Number(args[1])
      if (!Number.isInteger(aclNum) || aclNum < 1 || aclNum > 99) {
        return invalidAt(raw, offset + 1)
      }
      const aclId = String(aclNum)
      if (negated) {
        ownDelete(device.acls, aclId)
        return []
      }
      const existing = ownGet(device.acls, aclId)
      if (existing && existing.kind !== 'standard') {
        return [`% ACL "${aclId}" already exists as ${existing.kind}`]
      }
      const entry = parseStandardAclEntry(args.slice(2))
      if (!entry) return invalidAt(raw, offset + 2)
      const acl = existing ?? { id: aclId, kind: 'standard' as const, entries: [] }
      if (!existing) ownSet(device.acls, aclId, acl)
      acl.entries.push(entry)
      return []
    }
    case 'line': {
      if (args.length < 3) return ['% Incomplete command.']
      const lineType = matchKeyword(args[1]!, ['console', 'vty'])
      if (lineType.kind !== 'ok') return invalidAt(raw, offset + 1)
      const startLine = Number(args[2])
      if (!Number.isInteger(startLine) || startLine < 0) {
        return invalidAt(raw, offset + 2)
      }
      let key: string
      if (lineType.value === 'console') {
        if (startLine !== 0 || args.length > 3) return invalidAt(raw, offset + 2)
        key = 'console 0'
      } else {
        if (args.length > 4) return invalidAt(raw, offset + 4)
        const endLine = args[3] !== undefined ? Number(args[3]) : startLine
        if (!Number.isInteger(endLine) || endLine < startLine) {
          return invalidAt(raw, offset + 3)
        }
        key = `vty ${startLine} ${endLine}`
      }
      if (!isSafeRecordKey(key)) return invalidAt(raw, offset + 2)
      if (!ownHas(device.lines, key)) {
        ownSet(device.lines, key, {
          name: key,
          loginLocal: false,
          transportInput: ['all'],
        })
      }
      device.cliMode = 'line-config'
      device.cliContext = key
      return []
    }
    case 'ip':
      return runGlobalIpConfig(device, args.slice(1), negated, raw, offset + 1)
    case 'ipv6':
      return runGlobalIpv6Config(device, args.slice(1), negated, raw, offset + 1)
    default:
      return invalidAt(raw, offset)
  }
}

function runGlobalIpv6Config(
  device: DeviceState,
  args: string[],
  negated: boolean,
  raw: string,
  offset: number,
): string[] {
  if (args.length === 0) return ['% Incomplete command.']
  const sub = matchKeyword(args[0]!, ['unicast-routing', 'route', 'router'])
  if (sub.kind === 'ambiguous') return [`% Ambiguous command: "${raw}"`]
  if (sub.kind === 'none') return invalidAt(raw, offset)

  switch (sub.value) {
    case 'unicast-routing': {
      device.ipv6UnicastRouting = !negated
      return []
    }
    case 'router': {
      if (args.length < 3) return ['% Incomplete command.']
      if (matchKeyword(args[1]!, ['ospf']).kind !== 'ok')
        return invalidAt(raw, offset + 1)
      const pid = Number(args[2])
      if (!Number.isInteger(pid) || pid < 1 || pid > 65535)
        return invalidAt(raw, offset + 2)
      if (negated) {
        device.ospfv3 = undefined
        return []
      }
      if (!device.ospfv3 || device.ospfv3.processId !== pid) {
        device.ospfv3 = {
          processId: pid,
          referenceBandwidth: 100,
          passiveInterfaces: [],
        }
      }
      device.cliMode = 'router-ospfv3'
      device.cliContext = String(pid)
      return []
    }
    case 'route': {
      if (args.length < 3) return ['% Incomplete command.']
      const parsedPrefix = parseIpv6Prefix(args[1]!)
      if (!parsedPrefix) return invalidAt(raw, offset + 1)
      const prefixNet = ipv6NetworkOf(parsedPrefix.address, parsedPrefix.prefix)

      let outInterface: string | undefined
      let nextHop: string | undefined
      let idx = 2
      const maybeIf = normalizeInterfaceName(args[idx] ?? '')
      if (maybeIf) {
        outInterface = maybeIf
        idx += 1
      }
      if (args[idx] && isValidIpv6(args[idx]!)) {
        nextHop = normalizeIpv6(args[idx]!)
        idx += 1
      }
      if (!outInterface && !nextHop) {
        return invalidAt(raw, offset + 2)
      }
      if (nextHop && isIpv6LinkLocal(nextHop) && !outInterface) {
        return ['% Interface required for link-local next-hop']
      }

      let ad = 1
      if (args[idx] !== undefined) {
        ad = Number(args[idx])
        if (!Number.isInteger(ad) || ad < 1 || ad > 255) {
          return invalidAt(raw, offset + idx)
        }
        idx += 1
      }
      if (args[idx] !== undefined) {
        return invalidAt(raw, offset + idx)
      }

      if (negated) {
        device.ipv6StaticRoutes = device.ipv6StaticRoutes.filter(
          (r) =>
            !(
              r.prefix === prefixNet &&
              r.prefixLength === parsedPrefix.prefix &&
              r.outInterface === outInterface &&
              r.nextHop === nextHop
            ),
        )
        return []
      }
      const exists = device.ipv6StaticRoutes.some(
        (r) =>
          r.prefix === prefixNet &&
          r.prefixLength === parsedPrefix.prefix &&
          r.outInterface === outInterface &&
          r.nextHop === nextHop &&
          r.ad === ad,
      )
      if (!exists) {
        device.ipv6StaticRoutes.push({
          prefix: prefixNet,
          prefixLength: parsedPrefix.prefix,
          ...(outInterface ? { outInterface } : {}),
          ...(nextHop ? { nextHop } : {}),
          ad,
        })
      }
      return []
    }
    default:
      return invalidAt(raw, offset)
  }
}

function runGlobalIpConfig(
  device: DeviceState,
  args: string[],
  negated: boolean,
  raw: string,
  offset: number,
): string[] {
  if (args.length === 0) return ['% Incomplete command.']
  const sub = matchKeyword(args[0]!, [
    'route',
    'domain-name',
    'dhcp',
    'nat',
    'access-list',
  ])
  if (sub.kind === 'ambiguous') return [`% Ambiguous command: "${raw}"`]
  if (sub.kind === 'none') return invalidAt(raw, offset)

  switch (sub.value) {
    case 'domain-name': {
      if (negated) {
        device.domainName = undefined
        return []
      }
      if (!args[1]) return ['% Incomplete command.']
      device.domainName = args[1]
      return []
    }
    case 'route': {
      if (args.length < 4) return ['% Incomplete command.']
      const net = args[1]!
      const mask = args[2]!
      const nhRaw = args[3]!
      if (!isValidIpv4(net)) return invalidAt(raw, offset + 1)
      if (!isValidSubnetMask(mask)) return invalidAt(raw, offset + 2)
      const nextHop = isValidIpv4(nhRaw) ? nhRaw : normalizeInterfaceName(nhRaw)
      if (!nextHop) return invalidAt(raw, offset + 3)
      const ad = args[4] !== undefined ? Number(args[4]) : 1
      if (!Number.isInteger(ad) || ad < 1 || ad > 255) return invalidAt(raw, offset + 4)

      if (negated) {
        device.staticRoutes = device.staticRoutes.filter(
          (r) => !(r.network === net && r.mask === mask && r.nextHop === nextHop),
        )
        return []
      }
      const exists = device.staticRoutes.some(
        (r) =>
          r.network === net && r.mask === mask && r.nextHop === nextHop && r.ad === ad,
      )
      if (!exists) device.staticRoutes.push({ network: net, mask, nextHop, ad })
      return []
    }
    case 'dhcp': {
      if (args.length < 3) return ['% Incomplete command.']
      const dhcpSub = matchKeyword(args[1]!, ['pool', 'excluded-address'])
      if (dhcpSub.kind !== 'ok') return invalidAt(raw, offset + 1)
      if (dhcpSub.value === 'excluded-address') {
        const start = args[2]!
        const end = args[3]
        if (!isValidIpv4(start)) return invalidAt(raw, offset + 2)
        if (end && !isValidIpv4(end)) return invalidAt(raw, offset + 3)
        if (negated) {
          device.dhcpExcluded = device.dhcpExcluded.filter(
            (e) => !(e.start === start && (end === undefined || e.end === end)),
          )
          return []
        }
        const exists = device.dhcpExcluded.some((e) => e.start === start && e.end === end)
        if (!exists) device.dhcpExcluded.push({ start, end })
        return []
      }
      const poolName = args[2]!
      if (!isSafeRecordKey(poolName)) return invalidAt(raw, offset + 2)
      if (negated) {
        ownDelete(device.dhcpPools, poolName)
        return []
      }
      if (!ownHas(device.dhcpPools, poolName)) {
        ownSet(device.dhcpPools, poolName, { name: poolName })
      }
      device.cliMode = 'dhcp-config'
      device.cliContext = poolName
      return []
    }
    case 'nat': {
      // ip nat inside source list <acl> interface <if> overload
      if (negated) {
        device.natOverload = undefined
        return []
      }
      if (args.length < 8) return ['% Incomplete command.']
      const listIdx = args.findIndex((a) => a.toLowerCase() === 'list')
      const ifIdx = args.findIndex((a) => a.toLowerCase().startsWith('int'))
      const hasOverload = args.some((a) => a.toLowerCase().startsWith('over'))
      if (listIdx === -1 || ifIdx === -1 || !hasOverload) {
        return invalidAt(raw, offset + 1)
      }
      const acl = args[listIdx + 1]
      const outIf = normalizeInterfaceName(args[ifIdx + 1] ?? '')
      if (!acl || !isSafeRecordKey(acl)) return invalidAt(raw, offset + listIdx + 1)
      if (!outIf) return invalidAt(raw, offset + ifIdx + 1)
      device.natOverload = { acl, outInterface: outIf }
      return []
    }
    case 'access-list': {
      if (args.length < 3) return ['% Incomplete command.']
      const kind = matchKeyword(args[1]!, ['standard', 'extended'])
      if (kind.kind !== 'ok') return invalidAt(raw, offset + 1)
      const name = args[2]!
      if (!isSafeRecordKey(name)) return invalidAt(raw, offset + 2)
      if (negated) {
        ownDelete(device.acls, name)
        return []
      }
      const existing = ownGet(device.acls, name)
      if (existing) {
        if (existing.kind !== kind.value) {
          return [`% ACL "${name}" already exists as ${existing.kind}`]
        }
      } else {
        ownSet(device.acls, name, {
          id: name,
          kind: kind.value as 'standard' | 'extended',
          entries: [],
        })
      }
      device.cliMode = kind.value === 'standard' ? 'std-nacl' : 'ext-nacl'
      device.cliContext = name
      return []
    }
    default:
      return invalidAt(raw, offset)
  }
}

export function runVlanConfig(
  device: DeviceState,
  tokens: string[],
  raw: string,
): string[] {
  const id = Number(device.cliContext)
  const vlan =
    Number.isInteger(id) && ownHas(device.vlans, id) ? device.vlans[id] : undefined
  if (!vlan) {
    device.cliMode = 'global-config'
    return []
  }
  const negated = tokens[0]!.toLowerCase() === 'no'
  const args = negated ? tokens.slice(1) : tokens
  const offset = negated ? 1 : 0
  if (args.length === 0) return ['% Incomplete command.']
  if (matchKeyword(args[0]!, ['name']).kind !== 'ok') return invalidAt(raw, offset)
  if (negated) {
    vlan.name = `VLAN${String(id).padStart(4, '0')}`
    return []
  }
  if (!args[1]) return ['% Incomplete command.']
  vlan.name = args.slice(1).join('_')
  return []
}

export function runLineConfig(
  device: DeviceState,
  tokens: string[],
  raw: string,
): string[] {
  const line = device.cliContext ? ownGet(device.lines, device.cliContext) : undefined
  if (!line) {
    device.cliMode = 'global-config'
    return []
  }
  const negated = tokens[0]!.toLowerCase() === 'no'
  const args = negated ? tokens.slice(1) : tokens
  const offset = negated ? 1 : 0
  if (args.length === 0) return ['% Incomplete command.']

  const matched = matchKeyword(args[0]!, ['login', 'password', 'transport'])
  if (matched.kind !== 'ok') return invalidAt(raw, offset)
  if (matched.value === 'login') {
    if (negated) {
      line.loginLocal = false
      return []
    }
    if (args[1] && matchKeyword(args[1], ['local']).kind !== 'ok') {
      return invalidAt(raw, offset + 1)
    }
    line.loginLocal = true
    return []
  }
  if (matched.value === 'password') {
    line.password = negated ? undefined : args.slice(1).join(' ')
    return []
  }
  // transport input ssh|telnet|all|none
  if (args.length < 3 || matchKeyword(args[1]!, ['input']).kind !== 'ok') {
    return invalidAt(raw, offset + 1)
  }
  if (negated) {
    line.transportInput = ['all']
    return []
  }
  const protos: string[] = []
  for (const tok of args.slice(2)) {
    const p = matchKeyword(tok, ['ssh', 'telnet', 'all', 'none'])
    if (p.kind !== 'ok') return invalidAt(raw, offset + 2)
    protos.push(p.value)
  }
  line.transportInput = protos
  return []
}

export function runDhcpPoolConfig(
  device: DeviceState,
  tokens: string[],
  raw: string,
): string[] {
  const pool = device.cliContext ? ownGet(device.dhcpPools, device.cliContext) : undefined
  if (!pool) {
    device.cliMode = 'global-config'
    return []
  }
  const negated = tokens[0]!.toLowerCase() === 'no'
  const args = negated ? tokens.slice(1) : tokens
  const offset = negated ? 1 : 0
  if (args.length === 0) return ['% Incomplete command.']

  const matched = matchKeyword(args[0]!, ['network', 'default-router', 'dns-server'])
  if (matched.kind !== 'ok') return invalidAt(raw, offset)

  if (matched.value === 'network') {
    if (negated) {
      pool.network = undefined
      pool.mask = undefined
      return []
    }
    if (args.length < 3) return ['% Incomplete command.']
    if (!isValidIpv4(args[1]!)) return invalidAt(raw, offset + 1)
    if (!isValidSubnetMask(args[2]!)) return invalidAt(raw, offset + 2)
    pool.network = args[1]!
    pool.mask = args[2]!
    return []
  }
  if (matched.value === 'default-router') {
    if (negated) {
      pool.defaultRouter = undefined
      return []
    }
    if (!args[1] || !isValidIpv4(args[1])) return invalidAt(raw, offset + 1)
    pool.defaultRouter = args[1]
    return []
  }
  if (negated) {
    pool.dnsServer = undefined
    return []
  }
  if (!args[1] || !isValidIpv4(args[1])) return invalidAt(raw, offset + 1)
  pool.dnsServer = args[1]
  return []
}
