import { formatAclAddr } from './acl-format.ts'
import {
  effectiveLinkLocal,
  formatVlanList,
  ipv6NetworkOf,
  shortInterfaceName,
} from './ios-names.ts'
import type { DerivedNetwork, DeviceState, NetworkState } from './types.ts'

export function renderRunningConfig(device: DeviceState): string[] {
  const out: string[] = [
    'Building configuration...',
    '',
    'Current configuration:',
    '!',
    `hostname ${device.hostname}`,
    '!',
  ]

  if (device.enableSecret) out.push(`enable secret 5 $1$ccna$${device.enableSecret}`)
  if (device.servicePasswordEncryption) out.push('service password-encryption')
  if (device.domainName) out.push(`ip domain-name ${device.domainName}`)
  if (device.ipv6UnicastRouting) out.push('ipv6 unicast-routing')
  if (device.rsaKeyBits) out.push(`! crypto key rsa modulus ${device.rsaKeyBits}`)

  for (const username of Object.keys(device.users).sort()) {
    const user = device.users[username]!
    out.push(`username ${username} secret 5 $1$ccna$${user.secret}`)
  }

  for (const excl of device.dhcpExcluded) {
    out.push(
      excl.end
        ? `ip dhcp excluded-address ${excl.start} ${excl.end}`
        : `ip dhcp excluded-address ${excl.start}`,
    )
  }

  for (const poolName of Object.keys(device.dhcpPools).sort()) {
    const pool = device.dhcpPools[poolName]!
    out.push('!')
    out.push(`ip dhcp pool ${pool.name}`)
    if (pool.network && pool.mask) out.push(` network ${pool.network} ${pool.mask}`)
    if (pool.defaultRouter) out.push(` default-router ${pool.defaultRouter}`)
    if (pool.dnsServer) out.push(` dns-server ${pool.dnsServer}`)
  }

  if (device.stp) {
    out.push('!')
    out.push(`spanning-tree mode ${device.stp.mode}`)
    for (const vlan of Object.keys(device.stp.priorities)
      .map(Number)
      .sort((a, b) => a - b)) {
      out.push(`spanning-tree vlan ${vlan} priority ${device.stp.priorities[vlan]}`)
    }
  }

  for (const id of Object.keys(device.vlans)
    .map(Number)
    .sort((a, b) => a - b)) {
    if (id === 1) continue
    const vlan = device.vlans[id]!
    out.push('!')
    out.push(`vlan ${vlan.id}`)
    out.push(` name ${vlan.name}`)
  }

  for (const ifName of Object.keys(device.interfaces).sort()) {
    const iface = device.interfaces[ifName]!
    out.push('!')
    out.push(`interface ${iface.name}`)
    if (iface.description) out.push(` description ${iface.description}`)
    if (iface.encapsulationDot1q !== undefined) {
      out.push(` encapsulation dot1Q ${iface.encapsulationDot1q}`)
    }
    if (iface.ip && iface.mask) {
      out.push(` ip address ${iface.ip} ${iface.mask}`)
    } else if (device.role === 'router' && !iface.name.includes('.')) {
      out.push(' no ip address')
    }
    if (iface.mtu !== 1500) out.push(` ip mtu ${iface.mtu}`)
    if (iface.helperAddress) out.push(` ip helper-address ${iface.helperAddress}`)
    if (iface.natDirection) out.push(` ip nat ${iface.natDirection}`)
    if (iface.accessGroupIn) out.push(` ip access-group ${iface.accessGroupIn} in`)
    if (iface.accessGroupOut) out.push(` ip access-group ${iface.accessGroupOut} out`)
    if (device.role === 'switch' && !iface.name.startsWith('Vlan')) {
      if (iface.switchportMode === 'trunk') {
        out.push(' switchport mode trunk')
        if (iface.trunkNativeVlan !== undefined && iface.trunkNativeVlan !== 1) {
          out.push(` switchport trunk native vlan ${iface.trunkNativeVlan}`)
        }
        if (iface.trunkAllowedVlans !== undefined) {
          out.push(
            ` switchport trunk allowed vlan ${formatVlanList(iface.trunkAllowedVlans)}`,
          )
        }
      } else {
        if (iface.accessVlan !== undefined && iface.accessVlan !== 1) {
          out.push(` switchport access vlan ${iface.accessVlan}`)
          out.push(' switchport mode access')
        } else if (iface.portSecurity?.enabled) {
          out.push(' switchport mode access')
        }
      }
      if (iface.portSecurity?.enabled) {
        out.push(' switchport port-security')
        if (iface.portSecurity.maximum !== 1) {
          out.push(` switchport port-security maximum ${iface.portSecurity.maximum}`)
        }
        if (iface.portSecurity.violation !== 'shutdown') {
          out.push(` switchport port-security violation ${iface.portSecurity.violation}`)
        }
        if (iface.portSecurity.sticky) {
          out.push(' switchport port-security mac-address sticky')
        }
      }
      if (iface.spanningTreePortfast) out.push(' spanning-tree portfast')
      if (iface.spanningTreeBpduGuard) out.push(' spanning-tree bpduguard enable')
      if (iface.channelGroup) {
        out.push(
          ` channel-group ${iface.channelGroup.id} mode ${iface.channelGroup.mode}`,
        )
      }
    }
    if (iface.ospfNetworkType && iface.ospfNetworkType !== 'broadcast') {
      out.push(` ip ospf network ${iface.ospfNetworkType}`)
    }
    if (iface.ospfHelloInterval !== undefined && iface.ospfHelloInterval !== 10) {
      out.push(` ip ospf hello-interval ${iface.ospfHelloInterval}`)
    }
    if (iface.ospfDeadInterval !== undefined && iface.ospfDeadInterval !== 40) {
      out.push(` ip ospf dead-interval ${iface.ospfDeadInterval}`)
    }
    if (iface.ospfCost !== undefined) out.push(` ip ospf cost ${iface.ospfCost}`)
    if (iface.ospfPriority !== undefined && iface.ospfPriority !== 1) {
      out.push(` ip ospf priority ${iface.ospfPriority}`)
    }
    if (iface.ospfArea !== undefined && device.ospf) {
      out.push(` ip ospf ${device.ospf.processId} area ${iface.ospfArea}`)
    }
    if (iface.ipv6Enabled) out.push(' ipv6 enable')
    for (const addr of iface.ipv6Addresses ?? []) {
      if (addr.kind === 'global') {
        const displayAddr = addr.eui64
          ? ipv6NetworkOf(addr.address, addr.prefix)
          : addr.address
        out.push(
          ` ipv6 address ${displayAddr}/${addr.prefix}${addr.eui64 ? ' eui-64' : ''}`,
        )
      } else {
        out.push(` ipv6 address ${addr.address} link-local`)
      }
    }
    if (iface.ospfv3NetworkType && iface.ospfv3NetworkType !== 'broadcast') {
      out.push(` ipv6 ospf network ${iface.ospfv3NetworkType}`)
    }
    if (iface.ospfv3HelloInterval !== undefined && iface.ospfv3HelloInterval !== 10) {
      out.push(` ipv6 ospf hello-interval ${iface.ospfv3HelloInterval}`)
    }
    if (iface.ospfv3DeadInterval !== undefined && iface.ospfv3DeadInterval !== 40) {
      out.push(` ipv6 ospf dead-interval ${iface.ospfv3DeadInterval}`)
    }
    if (iface.ospfv3Cost !== undefined) out.push(` ipv6 ospf cost ${iface.ospfv3Cost}`)
    if (iface.ospfv3Priority !== undefined && iface.ospfv3Priority !== 1) {
      out.push(` ipv6 ospf priority ${iface.ospfv3Priority}`)
    }
    if (iface.ospfv3) {
      out.push(` ipv6 ospf ${iface.ospfv3.processId} area ${iface.ospfv3.area}`)
    }
    if (!iface.adminUp) out.push(' shutdown')
  }

  if (device.ospf) {
    out.push('!')
    out.push(`router ospf ${device.ospf.processId}`)
    if (device.ospf.routerId) out.push(` router-id ${device.ospf.routerId}`)
    if (device.ospf.referenceBandwidth !== 100) {
      out.push(` auto-cost reference-bandwidth ${device.ospf.referenceBandwidth}`)
    }
    for (const pi of device.ospf.passiveInterfaces) {
      out.push(` passive-interface ${pi}`)
    }
    for (const net of device.ospf.networks) {
      out.push(` network ${net.network} ${net.wildcard} area ${net.area}`)
    }
  }

  if (device.ospfv3) {
    out.push('!')
    out.push(`ipv6 router ospf ${device.ospfv3.processId}`)
    if (device.ospfv3.routerId) out.push(` router-id ${device.ospfv3.routerId}`)
    if (device.ospfv3.referenceBandwidth !== 100) {
      out.push(` auto-cost reference-bandwidth ${device.ospfv3.referenceBandwidth}`)
    }
    for (const pi of device.ospfv3.passiveInterfaces) {
      out.push(` passive-interface ${pi}`)
    }
  }

  if (device.natOverload) {
    out.push('!')
    out.push(
      `ip nat inside source list ${device.natOverload.acl} interface ${device.natOverload.outInterface} overload`,
    )
  }

  if (device.staticRoutes.length > 0) {
    out.push('!')
    for (const r of device.staticRoutes) {
      const ad = r.ad !== 1 ? ` ${r.ad}` : ''
      out.push(`ip route ${r.network} ${r.mask} ${r.nextHop}${ad}`)
    }
  }

  if (device.ipv6StaticRoutes.length > 0) {
    out.push('!')
    for (const r of device.ipv6StaticRoutes) {
      const parts = [`ipv6 route ${r.prefix}/${r.prefixLength}`]
      if (r.outInterface) parts.push(r.outInterface)
      if (r.nextHop) parts.push(r.nextHop)
      if (r.ad !== 1) parts.push(String(r.ad))
      out.push(parts.join(' '))
    }
  }

  for (const aclId of Object.keys(device.acls).sort()) {
    const acl = device.acls[aclId]!
    out.push('!')
    out.push(`ip access-list ${acl.kind} ${acl.id}`)
    for (const e of acl.entries) {
      const src = formatAclAddr(e.src, e.srcWildcard)
      if (acl.kind === 'standard') {
        out.push(` ${e.action} ${src}`)
      } else {
        const dst = formatAclAddr(e.dst ?? '0.0.0.0', e.dstWildcard ?? '255.255.255.255')
        const port = e.dstPort !== undefined ? ` eq ${e.dstPort}` : ''
        out.push(` ${e.action} ${e.protocol} ${src} ${dst}${port}`)
      }
    }
  }

  if (device.bannerMotd) {
    out.push('!')
    out.push(`banner motd ^C${device.bannerMotd}^C`)
  }

  for (const lineKey of Object.keys(device.lines).sort()) {
    const line = device.lines[lineKey]!
    out.push('!')
    out.push(`line ${line.name}`)
    if (line.loginLocal) out.push(' login local')
    if (line.password) out.push(` password ${line.password}`)
    if (line.transportInput.join(' ') !== 'all') {
      out.push(` transport input ${line.transportInput.join(' ')}`)
    }
  }

  out.push('!')
  out.push('end')
  return out
}

export function renderIpInterfaceBrief(
  device: DeviceState,
  network: NetworkState,
  derived: DerivedNetwork,
): string[] {
  const out: string[] = [
    'Interface                  IP-Address      OK? Method Status                Protocol',
  ]
  for (const ifName of Object.keys(device.interfaces).sort()) {
    const iface = device.interfaces[ifName]!
    const ip = iface.ip ?? 'unassigned'
    const method = iface.ip ? 'manual' : 'unset '
    const parentName = iface.name.includes('.') ? iface.name.split('.')[0]! : iface.name
    const link = network.links.find(
      (l) =>
        (l.a.device === device.id && l.a.iface === parentName) ||
        (l.b.device === device.id && l.b.iface === parentName),
    )
    const linkUp = link ? (derived.links[link.id]?.up ?? false) : iface.adminUp
    const status = !iface.adminUp
      ? 'administratively down'
      : linkUp
        ? 'up                   '
        : 'down                 '
    const proto = iface.adminUp && linkUp ? 'up' : 'down'
    out.push(`${iface.name.padEnd(26)} ${ip.padEnd(15)} YES ${method} ${status} ${proto}`)
  }
  return out
}

export function renderIpRoute(device: DeviceState, derived: DerivedNetwork): string[] {
  const routes = derived.routes[device.id] ?? []
  const out: string[] = [
    'Codes: C - connected, S - static, O - OSPF, * - candidate default',
    '',
  ]
  if (routes.length === 0) {
    out.push('Gateway of last resort is not set')
    return out
  }
  const def = routes.find((r) => r.network === '0.0.0.0' && r.prefix === 0)
  out.push(
    def
      ? `Gateway of last resort is ${def.nextHop ?? def.outInterface} to network 0.0.0.0`
      : 'Gateway of last resort is not set',
  )
  out.push('')
  for (const r of [...routes].sort((a, b) => a.network.localeCompare(b.network))) {
    const tag = r.network === '0.0.0.0' && r.prefix === 0 ? `${r.code}*` : `${r.code} `
    if (r.code === 'C') {
      out.push(
        `${tag}   ${r.network}/${r.prefix} is directly connected, ${r.outInterface}`,
      )
    } else {
      out.push(
        `${tag}   ${r.network}/${r.prefix} [${r.ad}/${r.metric}] via ${r.nextHop ?? r.outInterface}, ${r.outInterface}`,
      )
    }
  }
  return out
}

export function renderOspfNeighbors(
  device: DeviceState,
  derived: DerivedNetwork,
): string[] {
  if (!device.ospf) return ['% OSPF is not enabled on this router']
  const neighbors = derived.ospfNeighbors[device.id] ?? []
  const out: string[] = [
    'Neighbor ID     Pri   State           Dead Time   Address         Interface',
  ]
  for (const n of neighbors) {
    const state = n.state === 'FULL' ? 'FULL/DR' : n.state
    out.push(
      `${n.neighborRouterId.padEnd(15)} ${String(n.priority).padEnd(5)} ${state.padEnd(15)} 00:00:35    ${n.neighborIp.padEnd(15)} ${n.localInterface}`,
    )
    if (n.reason) out.push(`  ! ${n.reason}`)
  }
  if (neighbors.length === 0) {
    out.push('(no OSPF neighbors formed)')
  }
  return out
}

export function renderOspfInterface(device: DeviceState): string[] {
  if (!device.ospf) return ['% OSPF is not enabled']
  const out: string[] = []
  for (const iface of Object.values(device.interfaces).sort((a, b) =>
    a.name.localeCompare(b.name),
  )) {
    if (!iface.ip || !iface.mask) continue
    const passive = device.ospf.passiveInterfaces.includes(iface.name)
    const hello = iface.ospfHelloInterval ?? 10
    const dead = iface.ospfDeadInterval ?? hello * 4
    const netType = (iface.ospfNetworkType ?? 'broadcast').toUpperCase()
    out.push(
      `${iface.name} is ${iface.adminUp ? 'up, line protocol is up' : 'administratively down'}`,
    )
    out.push(
      `  Internet Address ${iface.ip}, Mask ${iface.mask}, Area ${iface.ospfArea ?? 'matched by network'}`,
    )
    out.push(
      `  Process ID ${device.ospf.processId}, Network Type ${netType}, Cost: ${iface.ospfCost ?? 1}, MTU: ${iface.mtu}`,
    )
    out.push(`  Timer intervals configured, Hello ${hello}, Dead ${dead}`)
    if (passive) out.push('  No Hellos (Passive interface)')
  }
  return out
}

export function renderVlanBrief(device: DeviceState): string[] {
  const out: string[] = [
    'VLAN Name                             Status    Ports',
    '---- -------------------------------- --------- -------------------------------',
  ]
  for (const id of Object.keys(device.vlans)
    .map(Number)
    .sort((a, b) => a - b)) {
    const vlan = device.vlans[id]!
    const ports = Object.values(device.interfaces)
      .filter(
        (i) =>
          !i.name.startsWith('Vlan') &&
          !i.name.startsWith('Port-channel') &&
          (i.switchportMode ?? 'access') === 'access' &&
          (i.accessVlan ?? 1) === id,
      )
      .map((i) => shortInterfaceName(i.name))
      .sort()
      .join(', ')
    out.push(`${String(vlan.id).padEnd(4)} ${vlan.name.padEnd(32)} active    ${ports}`)
  }
  return out
}

export function renderInterfacesTrunk(device: DeviceState): string[] {
  const trunks = Object.values(device.interfaces)
    .filter((i) => i.switchportMode === 'trunk')
    .sort((a, b) => a.name.localeCompare(b.name))
  if (trunks.length === 0) return ['(no trunk interfaces configured)']
  const out: string[] = [
    'Port        Mode         Encapsulation  Status        Native vlan',
  ]
  for (const t of trunks) {
    out.push(
      `${shortInterfaceName(t.name).padEnd(11)} on           802.1q         ${t.adminUp ? 'trunking     ' : 'down         '} ${t.trunkNativeVlan ?? 1}`,
    )
  }
  out.push('')
  out.push('Port        Vlans allowed on trunk')
  for (const t of trunks) {
    const allowed =
      t.trunkAllowedVlans !== undefined ? formatVlanList(t.trunkAllowedVlans) : '1-4094'
    out.push(`${shortInterfaceName(t.name).padEnd(11)} ${allowed}`)
  }
  return out
}

export function renderEtherChannelSummary(
  device: DeviceState,
  derived: DerivedNetwork,
): string[] {
  const channels = derived.etherChannels[device.id] ?? []
  const out: string[] = [
    'Flags:  D - down        P - bundled in port-channel',
    '        I - stand-alone S - Layer2   U - in use',
    '',
    'Group  Port-channel  Protocol    Ports',
    '------+-------------+-----------+-----------------------------------------------',
  ]
  if (channels.length === 0) {
    out.push('(no EtherChannel groups configured)')
    return out
  }
  for (const ch of channels) {
    const po = `Po${ch.groupId}(${ch.up ? 'SU' : 'SD'})`
    const ports = ch.members
      .map((m) => `${shortInterfaceName(m.iface)}(${m.flag})`)
      .join(' ')
    out.push(
      `${String(ch.groupId).padEnd(6)} ${po.padEnd(13)} ${ch.protocol.padEnd(11)} ${ports}`,
    )
    if (ch.reason) out.push(`  ! ${ch.reason}`)
  }
  return out
}

export function renderSpanningTree(
  device: DeviceState,
  derived: DerivedNetwork,
): string[] {
  const summaries = derived.stp[device.id] ?? []
  if (summaries.length === 0) return ['% Spanning tree is only available on switches']
  const out: string[] = []
  for (const s of summaries) {
    out.push(`VLAN${String(s.vlan).padStart(4, '0')}`)
    out.push(`  Spanning tree enabled protocol ${device.stp?.mode ?? 'rapid-pvst'}`)
    out.push(
      `  Root ID    ${s.rootBridgeId}${s.isRoot ? ' (This bridge is the root)' : ''}`,
    )
    out.push(`  Bridge ID  Priority ${s.priority}  Address ${s.mac}`)
    out.push('')
    out.push('Interface        Role Sts Cost      Prio.Nbr Type')
    out.push(
      '---------------- ---- --- --------- -------- --------------------------------',
    )
    for (const p of s.ports) {
      out.push(
        `${shortInterfaceName(p.iface).padEnd(16)} ${p.role.padEnd(4)} ${p.state} ${String(p.cost).padEnd(9)} 128.1    P2p`,
      )
    }
    out.push('')
  }
  return out
}

export function renderAccessLists(device: DeviceState): string[] {
  const keys = Object.keys(device.acls).sort()
  if (keys.length === 0) return ['(no access lists configured)']
  const out: string[] = []
  for (const id of keys) {
    const acl = device.acls[id]!
    out.push(
      `${acl.kind === 'standard' ? 'Standard' : 'Extended'} IP access list ${acl.id}`,
    )
    acl.entries.forEach((e, idx) => {
      const seq = (idx + 1) * 10
      const src = formatAclAddr(e.src, e.srcWildcard)
      const matches = e.hits > 0 ? ` (${e.hits} matches)` : ''
      if (acl.kind === 'standard') {
        out.push(`    ${seq} ${e.action} ${src}${matches}`)
      } else {
        const dst = formatAclAddr(e.dst ?? '0.0.0.0', e.dstWildcard ?? '255.255.255.255')
        const port = e.dstPort !== undefined ? ` eq ${e.dstPort}` : ''
        out.push(`    ${seq} ${e.action} ${e.protocol} ${src} ${dst}${port}${matches}`)
      }
    })
  }
  return out
}

export function renderPortSecurity(device: DeviceState): string[] {
  const secured = Object.values(device.interfaces)
    .filter((i) => i.portSecurity?.enabled)
    .sort((a, b) => a.name.localeCompare(b.name))
  const out: string[] = [
    'Secure Port  MaxSecureAddr  CurrentAddr  SecurityViolation  Security Action',
    '               (Count)       (Count)          (Count)',
    '---------------------------------------------------------------------------',
  ]
  for (const iface of secured) {
    const ps = iface.portSecurity!
    out.push(
      `${shortInterfaceName(iface.name).padEnd(12)} ${String(ps.maximum).padStart(8)} ${String(0).padStart(13)} ${String(0).padStart(15)}       ${ps.violation}${ps.sticky ? ' (sticky)' : ''}`,
    )
  }
  if (secured.length === 0) out.push('(no port-security interfaces enabled)')
  return out
}

export function renderDhcpPools(device: DeviceState): string[] {
  const names = Object.keys(device.dhcpPools).sort()
  if (names.length === 0) return ['(no DHCP pools configured)']
  const out: string[] = []
  for (const name of names) {
    const pool = device.dhcpPools[name]!
    out.push(`Pool ${pool.name} :`)
    out.push(` Network         : ${pool.network ?? '(unset)'} ${pool.mask ?? ''}`)
    out.push(` Default-router  : ${pool.defaultRouter ?? '(unset)'}`)
    if (pool.dnsServer) out.push(` DNS server      : ${pool.dnsServer}`)
  }
  if (device.dhcpExcluded.length > 0) {
    out.push('')
    out.push('Excluded ranges:')
    for (const ex of device.dhcpExcluded) {
      out.push(`  ${ex.start}${ex.end ? ` - ${ex.end}` : ''}`)
    }
  }
  return out
}

export function renderNatTranslations(network: NetworkState): string[] {
  if (network.natTranslations.length === 0) {
    return ['(no active NAT translations)']
  }
  const out: string[] = [
    'Pro  Inside global         Inside local          Outside local         Outside global',
  ]
  for (const t of network.natTranslations.slice(-20)) {
    out.push(
      `${t.protocol.padEnd(4)} ${t.insideGlobal.padEnd(21)} ${t.insideLocal.padEnd(21)} ${t.outsideLocal.padEnd(21)} ${t.outsideGlobal}`,
    )
  }
  return out
}

export function renderIpv6InterfaceBrief(
  device: DeviceState,
  network: NetworkState,
  derived: DerivedNetwork,
): string[] {
  const out: string[] = []
  for (const ifName of Object.keys(device.interfaces).sort()) {
    const iface = device.interfaces[ifName]!
    const parentName = iface.name.includes('.') ? iface.name.split('.')[0]! : iface.name
    const link = network.links.find(
      (l) =>
        (l.a.device === device.id && l.a.iface === parentName) ||
        (l.b.device === device.id && l.b.iface === parentName),
    )
    const linkUp = link ? (derived.links[link.id]?.up ?? false) : iface.adminUp
    const status = !iface.adminUp ? 'administratively down' : linkUp ? 'up' : 'down'
    const proto = iface.adminUp && linkUp ? 'up' : 'down'
    out.push(`${iface.name.padEnd(26)} [${status}/${proto}]`)

    const ll = effectiveLinkLocal(iface)
    const globals = (iface.ipv6Addresses ?? []).filter((a) => a.kind === 'global')
    if (!ll && globals.length === 0) {
      out.push('    unassigned')
    } else {
      if (ll) out.push(`    ${ll}`)
      for (const g of globals) {
        out.push(`    ${g.address}/${g.prefix}`)
      }
    }
  }
  return out
}

export function renderIpv6Route(device: DeviceState, derived: DerivedNetwork): string[] {
  const routes = derived.ipv6Routes[device.id] ?? []
  const out: string[] = [
    `IPv6 Routing Table - default - ${routes.length} entries`,
    'Codes: C - Connected, L - Local, S - Static, U - Per-user Static route',
    '       O - OSPF, OI - OSPF intra, OE1 - OSPF ext 1, OE2 - OSPF ext 2',
  ]
  if (routes.length === 0) {
    out.push('(no IPv6 routes)')
    return out
  }
  for (const r of [...routes].sort((a, b) =>
    `${a.network}/${a.prefix}`.localeCompare(`${b.network}/${b.prefix}`),
  )) {
    if (r.code === 'C') {
      out.push(`${r.code}   ${r.network}/${r.prefix} [0/0]`)
      out.push(`     via ${r.outInterface}, directly connected`)
    } else {
      out.push(`${r.code}   ${r.network}/${r.prefix} [${r.ad}/${r.metric}]`)
      out.push(`     via ${r.nextHop ? `${r.nextHop}, ` : ''}${r.outInterface}`)
    }
  }
  return out
}

export function renderOspfv3Neighbors(
  device: DeviceState,
  derived: DerivedNetwork,
): string[] {
  if (!device.ospfv3) return ['% OSPFv3 is not enabled on this router']
  const neighbors = derived.ospfv3Neighbors[device.id] ?? []
  const out: string[] = [
    `OSPFv3 ${device.ospfv3.processId} address-family ipv6`,
    'Neighbor ID     Pri   State           Dead Time   Interface ID    Interface',
  ]
  for (const n of neighbors) {
    const state = n.state === 'FULL' ? 'FULL/DR' : n.state
    out.push(
      `${n.neighborRouterId.padEnd(15)} ${String(n.priority).padEnd(5)} ${state.padEnd(15)} 00:00:35    4               ${n.localInterface}`,
    )
    if (n.reason) out.push(`  ! ${n.reason} (${n.neighborIp})`)
  }
  if (neighbors.length === 0) {
    out.push('(no OSPFv3 neighbors formed)')
  }
  return out
}

export function renderOspfv3Interface(device: DeviceState): string[] {
  if (!device.ospfv3) return ['% OSPFv3 is not enabled']
  const out: string[] = []
  for (const iface of Object.values(device.interfaces).sort((a, b) =>
    a.name.localeCompare(b.name),
  )) {
    if (!iface.ospfv3) continue
    const ll = effectiveLinkLocal(iface)
    const passive = device.ospfv3.passiveInterfaces.includes(iface.name)
    const hello = iface.ospfv3HelloInterval ?? 10
    const dead = iface.ospfv3DeadInterval ?? hello * 4
    const netType = (iface.ospfv3NetworkType ?? 'broadcast').toUpperCase()
    out.push(
      `${iface.name} is ${iface.adminUp ? 'up, line protocol is up' : 'administratively down'}`,
    )
    out.push(`  Link Local Address ${ll ?? '(none)'}, Interface ID 4`)
    out.push(
      `  Area ${iface.ospfv3.area}, Process ID ${iface.ospfv3.processId}, Network Type ${netType}, Cost: ${iface.ospfv3Cost ?? 1}, MTU: ${iface.mtu}`,
    )
    out.push(`  Timer intervals configured, Hello ${hello}, Dead ${dead}`)
    if (passive) out.push('  No Hellos (Passive interface)')
  }
  if (out.length === 0) {
    out.push('(no interfaces enabled for OSPFv3)')
  }
  return out
}

export function renderIpv6Protocols(device: DeviceState): string[] {
  if (!device.ospfv3) {
    return ['(no dynamic IPv6 routing protocols configured)']
  }
  const hasIpv4 = Object.values(device.interfaces).some((i) => i.adminUp && Boolean(i.ip))
  const ridLabel =
    device.ospfv3.routerId ??
    (hasIpv4 ? '(auto from IPv4)' : '(none - configure router-id)')
  const ospfIfaces = Object.values(device.interfaces)
    .filter((i) => i.ospfv3?.processId === device.ospfv3!.processId)
    .sort((a, b) => a.name.localeCompare(b.name))
  return [
    `IPv6 Routing Protocol is "ospfv3 ${device.ospfv3.processId}"`,
    `  Router ID ${ridLabel}`,
    `  Reference bandwidth unit is ${device.ospfv3.referenceBandwidth} mbps`,
    `  IPv6 unicast-routing: ${device.ipv6UnicastRouting ? 'enabled' : 'disabled'}`,
    `  Passive Interface(s): ${device.ospfv3.passiveInterfaces.join(', ') || 'none'}`,
    '  Interfaces (Area):',
    ...(ospfIfaces.length > 0
      ? ospfIfaces.map((i) => `    ${i.name} (Area ${i.ospfv3!.area})`)
      : ['    none']),
  ]
}
