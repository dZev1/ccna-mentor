import { formatAclAddr } from './acl-format.ts'
import { formatVlanList, ipv6NetworkOf, normalizeInterfaceName } from './ios-names.ts'
import type {
  DeviceState,
  InterfaceConfig,
  LabDeviceTemplate,
  NetSimLabSpec,
  NetworkState,
} from './types.ts'

function deviceHashByte(deviceId: string): string {
  return deviceId
    .split('')
    .reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) % 250, 11)
    .toString(16)
    .padStart(2, '0')
}

export function macForInterface(
  deviceId: string,
  ifaceIndexOrName: number | string,
): string {
  const devByte = deviceHashByte(deviceId)
  const ifByte =
    typeof ifaceIndexOrName === 'number'
      ? ((ifaceIndexOrName + 1) & 0xff).toString(16).padStart(2, '0')
      : (
          0x80 +
          (ifaceIndexOrName
            .split('')
            .reduce((acc, ch) => (acc * 33 + ch.charCodeAt(0)) % 120, 1) %
            120)
        )
          .toString(16)
          .padStart(2, '0')
  return `00:50:79:aa:${devByte}:${ifByte}`
}

export function createInterface(
  name: string,
  role: DeviceState['role'],
  mac?: string,
): InterfaceConfig {
  const isLoopback = name.startsWith('Loopback')
  const isSvi = name.startsWith('Vlan')
  const isPortChannel = name.startsWith('Port-channel')
  const isSubif = name.includes('.')
  const defaultUp =
    role === 'switch' || role === 'pc' || isLoopback || isPortChannel || isSubif
  return {
    name,
    adminUp: isSvi ? false : defaultUp,
    ...(mac ? { mac } : {}),
    mtu: 1500,
    ...(role === 'switch' && !isSvi && !isLoopback
      ? { switchportMode: 'access' as const, accessVlan: 1 }
      : {}),
  }
}

export function createDeviceFromTemplate(template: LabDeviceTemplate): DeviceState {
  const interfaces: Record<string, InterfaceConfig> = {}
  template.interfaces.forEach((rawName, idx) => {
    const name = normalizeInterfaceName(rawName) ?? rawName
    interfaces[name] = createInterface(
      name,
      template.role,
      macForInterface(template.id, idx),
    )
  })

  const macSuffix = deviceHashByte(template.id)

  const device: DeviceState = {
    id: template.id,
    role: template.role,
    hostname: template.hostname,
    x: template.x,
    y: template.y,
    servicePasswordEncryption: false,
    users: {},
    lines: {
      'console 0': { name: 'console 0', loginLocal: false, transportInput: ['all'] },
      'vty 0 4': { name: 'vty 0 4', loginLocal: false, transportInput: ['all'] },
    },
    interfaces,
    vlans: { 1: { id: 1, name: 'default' } },
    ...(template.role === 'switch'
      ? {
          stp: {
            mode: 'rapid-pvst' as const,
            priorities: {},
            mac: template.stpMac ?? `000c.29aa.00${macSuffix}`,
          },
        }
      : {}),
    staticRoutes: [],
    ipv6UnicastRouting: false,
    ipv6StaticRoutes: [],
    acls: {},
    dhcpExcluded: [],
    dhcpPools: {},
    ...(template.role === 'pc'
      ? {
          pc: {
            mode: template.pc?.mode ?? 'static',
            ip: template.pc?.ip,
            mask: template.pc?.mask,
            gateway: template.pc?.gateway,
            dns: template.pc?.dns,
            ipv6: template.pc?.ipv6,
            ipv6Prefix: template.pc?.ipv6Prefix,
            ipv6Gateway: template.pc?.ipv6Gateway,
            mac: template.pc?.mac ?? `00:50:79:66:68:${macSuffix}`,
          },
        }
      : {}),
    cliMode: 'user-exec',
  }

  return device
}

export function cloneNetwork(network: NetworkState): NetworkState {
  return structuredClone(network)
}

export function createEmptyNetwork(spec: NetSimLabSpec): NetworkState {
  const devices: Record<string, DeviceState> = {}
  for (const template of spec.devices) {
    devices[template.id] = createDeviceFromTemplate(template)
  }
  const links = spec.links.map((link) => ({
    id: link.id,
    a: {
      device: link.a.device,
      iface: normalizeInterfaceName(link.a.iface) ?? link.a.iface,
    },
    b: {
      device: link.b.device,
      iface: normalizeInterfaceName(link.b.iface) ?? link.b.iface,
    },
  }))
  return { devices, links, natTranslations: [] }
}

/**
 * Emits a canonical, sorted list of semantic configuration statements for a
 * device. Used by the Boson-style semantic grader so abbreviations, command
 * order, and `show` history never cause false positives or false negatives.
 */
export function extractSemanticConfig(device: DeviceState): string[] {
  if (device.role === 'pc') return []
  const lines: string[] = []

  lines.push(`hostname ${device.hostname}`)
  if (device.enableSecret) lines.push(`enable secret ${device.enableSecret}`)
  if (device.servicePasswordEncryption) lines.push('service password-encryption')
  if (device.domainName) lines.push(`ip domain-name ${device.domainName}`)
  if (device.ipv6UnicastRouting) lines.push('ipv6 unicast-routing')
  if (device.rsaKeyBits) lines.push(`crypto key rsa ${device.rsaKeyBits}`)
  if (device.bannerMotd) lines.push(`banner motd ${device.bannerMotd}`)

  for (const username of Object.keys(device.users).sort()) {
    const user = device.users[username]!
    lines.push(`username ${username} secret ${user.secret}`)
  }

  for (const excl of device.dhcpExcluded) {
    lines.push(
      excl.end
        ? `ip dhcp excluded-address ${excl.start} ${excl.end}`
        : `ip dhcp excluded-address ${excl.start}`,
    )
  }

  for (const poolName of Object.keys(device.dhcpPools).sort()) {
    const pool = device.dhcpPools[poolName]!
    lines.push(`ip dhcp pool ${pool.name}`)
    if (pool.network && pool.mask) {
      lines.push(`ip dhcp pool ${pool.name} > network ${pool.network} ${pool.mask}`)
    }
    if (pool.defaultRouter) {
      lines.push(`ip dhcp pool ${pool.name} > default-router ${pool.defaultRouter}`)
    }
    if (pool.dnsServer) {
      lines.push(`ip dhcp pool ${pool.name} > dns-server ${pool.dnsServer}`)
    }
  }

  for (const id of Object.keys(device.vlans)
    .map(Number)
    .sort((a, b) => a - b)) {
    if (id === 1) continue
    const vlan = device.vlans[id]!
    lines.push(`vlan ${vlan.id}`)
    if (vlan.name !== `VLAN${String(vlan.id).padStart(4, '0')}`) {
      lines.push(`vlan ${vlan.id} > name ${vlan.name}`)
    }
  }

  if (device.stp) {
    if (device.stp.mode !== 'rapid-pvst') {
      lines.push(`spanning-tree mode ${device.stp.mode}`)
    }
    for (const vlan of Object.keys(device.stp.priorities)
      .map(Number)
      .sort((a, b) => a - b)) {
      lines.push(`spanning-tree vlan ${vlan} priority ${device.stp.priorities[vlan]}`)
    }
  }

  for (const ifName of Object.keys(device.interfaces).sort()) {
    const iface = device.interfaces[ifName]!
    const prefix = `interface ${iface.name} >`
    if (iface.description) lines.push(`${prefix} description ${iface.description}`)
    if (iface.encapsulationDot1q !== undefined) {
      lines.push(`${prefix} encapsulation dot1Q ${iface.encapsulationDot1q}`)
    }
    if (iface.ip && iface.mask) {
      lines.push(`${prefix} ip address ${iface.ip} ${iface.mask}`)
    }
    if (iface.mtu !== 1500) {
      lines.push(`${prefix} ip mtu ${iface.mtu}`)
    }
    if (iface.helperAddress) {
      lines.push(`${prefix} ip helper-address ${iface.helperAddress}`)
    }
    if (iface.natDirection) {
      lines.push(`${prefix} ip nat ${iface.natDirection}`)
    }
    if (iface.accessGroupIn) {
      lines.push(`${prefix} ip access-group ${iface.accessGroupIn} in`)
    }
    if (iface.accessGroupOut) {
      lines.push(`${prefix} ip access-group ${iface.accessGroupOut} out`)
    }
    if (device.role === 'switch' && !iface.name.startsWith('Vlan')) {
      if (iface.switchportMode === 'trunk') {
        lines.push(`${prefix} switchport mode trunk`)
        if (iface.trunkNativeVlan !== undefined && iface.trunkNativeVlan !== 1) {
          lines.push(`${prefix} switchport trunk native vlan ${iface.trunkNativeVlan}`)
        }
        if (iface.trunkAllowedVlans !== undefined) {
          lines.push(
            `${prefix} switchport trunk allowed vlan ${formatVlanList(iface.trunkAllowedVlans)}`,
          )
        }
      } else {
        if (iface.accessVlan !== undefined && iface.accessVlan !== 1) {
          lines.push(`${prefix} switchport mode access`)
          lines.push(`${prefix} switchport access vlan ${iface.accessVlan}`)
        } else if (iface.switchportMode === 'access' && iface.portSecurity?.enabled) {
          lines.push(`${prefix} switchport mode access`)
        }
      }
      if (iface.portSecurity?.enabled) {
        lines.push(`${prefix} switchport port-security`)
        if (iface.portSecurity.maximum !== 1) {
          lines.push(
            `${prefix} switchport port-security maximum ${iface.portSecurity.maximum}`,
          )
        }
        if (iface.portSecurity.violation !== 'shutdown') {
          lines.push(
            `${prefix} switchport port-security violation ${iface.portSecurity.violation}`,
          )
        }
        if (iface.portSecurity.sticky) {
          lines.push(`${prefix} switchport port-security mac-address sticky`)
        }
      }
      if (iface.spanningTreePortfast) {
        lines.push(`${prefix} spanning-tree portfast`)
      }
      if (iface.spanningTreeBpduGuard) {
        lines.push(`${prefix} spanning-tree bpduguard enable`)
      }
      if (iface.channelGroup) {
        lines.push(
          `${prefix} channel-group ${iface.channelGroup.id} mode ${iface.channelGroup.mode}`,
        )
      }
    }
    if (iface.ospfNetworkType && iface.ospfNetworkType !== 'broadcast') {
      lines.push(`${prefix} ip ospf network ${iface.ospfNetworkType}`)
    }
    if (iface.ospfHelloInterval !== undefined && iface.ospfHelloInterval !== 10) {
      lines.push(`${prefix} ip ospf hello-interval ${iface.ospfHelloInterval}`)
    }
    if (iface.ospfDeadInterval !== undefined && iface.ospfDeadInterval !== 40) {
      lines.push(`${prefix} ip ospf dead-interval ${iface.ospfDeadInterval}`)
    }
    if (iface.ospfCost !== undefined) {
      lines.push(`${prefix} ip ospf cost ${iface.ospfCost}`)
    }
    if (iface.ospfPriority !== undefined && iface.ospfPriority !== 1) {
      lines.push(`${prefix} ip ospf priority ${iface.ospfPriority}`)
    }
    if (iface.ospfArea !== undefined) {
      lines.push(`${prefix} ip ospf area ${iface.ospfArea}`)
    }
    if (iface.ipv6Enabled) {
      lines.push(`${prefix} ipv6 enable`)
    }
    const sortedIpv6 = [...(iface.ipv6Addresses ?? [])].sort((a, b) => {
      const ka =
        a.kind === 'global'
          ? `0:${a.address}/${a.prefix}:${a.eui64 ? 1 : 0}`
          : `1:${a.address}`
      const kb =
        b.kind === 'global'
          ? `0:${b.address}/${b.prefix}:${b.eui64 ? 1 : 0}`
          : `1:${b.address}`
      return ka.localeCompare(kb)
    })
    for (const addr of sortedIpv6) {
      if (addr.kind === 'global') {
        const displayAddr = addr.eui64
          ? ipv6NetworkOf(addr.address, addr.prefix)
          : addr.address
        lines.push(
          `${prefix} ipv6 address ${displayAddr}/${addr.prefix}${addr.eui64 ? ' eui-64' : ''}`,
        )
      } else {
        lines.push(`${prefix} ipv6 address ${addr.address} link-local`)
      }
    }
    if (iface.ospfv3NetworkType && iface.ospfv3NetworkType !== 'broadcast') {
      lines.push(`${prefix} ipv6 ospf network ${iface.ospfv3NetworkType}`)
    }
    if (iface.ospfv3HelloInterval !== undefined && iface.ospfv3HelloInterval !== 10) {
      lines.push(`${prefix} ipv6 ospf hello-interval ${iface.ospfv3HelloInterval}`)
    }
    if (iface.ospfv3DeadInterval !== undefined && iface.ospfv3DeadInterval !== 40) {
      lines.push(`${prefix} ipv6 ospf dead-interval ${iface.ospfv3DeadInterval}`)
    }
    if (iface.ospfv3Cost !== undefined) {
      lines.push(`${prefix} ipv6 ospf cost ${iface.ospfv3Cost}`)
    }
    if (iface.ospfv3Priority !== undefined && iface.ospfv3Priority !== 1) {
      lines.push(`${prefix} ipv6 ospf priority ${iface.ospfv3Priority}`)
    }
    if (iface.ospfv3 !== undefined) {
      lines.push(
        `${prefix} ipv6 ospf ${iface.ospfv3.processId} area ${iface.ospfv3.area}`,
      )
    }

    const defaultUp =
      device.role === 'switch' ||
      iface.name.startsWith('Loopback') ||
      iface.name.startsWith('Port-channel') ||
      iface.name.includes('.')
    const isSvi = iface.name.startsWith('Vlan')
    const expectedDefault = isSvi ? false : defaultUp
    if (iface.adminUp !== expectedDefault) {
      lines.push(iface.adminUp ? `${prefix} no shutdown` : `${prefix} shutdown`)
    }
  }

  if (device.ospf) {
    const p = `router ospf ${device.ospf.processId} >`
    if (device.ospf.routerId) lines.push(`${p} router-id ${device.ospf.routerId}`)
    if (device.ospf.referenceBandwidth !== 100) {
      lines.push(`${p} auto-cost reference-bandwidth ${device.ospf.referenceBandwidth}`)
    }
    for (const pi of [...device.ospf.passiveInterfaces].sort()) {
      lines.push(`${p} passive-interface ${pi}`)
    }
    for (const net of [...device.ospf.networks].sort((a, b) =>
      `${a.network}/${a.wildcard}/${a.area}`.localeCompare(
        `${b.network}/${b.wildcard}/${b.area}`,
      ),
    )) {
      lines.push(`${p} network ${net.network} ${net.wildcard} area ${net.area}`)
    }
  }

  if (device.ospfv3) {
    const p = `ipv6 router ospf ${device.ospfv3.processId} >`
    if (device.ospfv3.routerId) lines.push(`${p} router-id ${device.ospfv3.routerId}`)
    if (device.ospfv3.referenceBandwidth !== 100) {
      lines.push(`${p} auto-cost reference-bandwidth ${device.ospfv3.referenceBandwidth}`)
    }
    for (const pi of [...device.ospfv3.passiveInterfaces].sort()) {
      lines.push(`${p} passive-interface ${pi}`)
    }
  }

  for (const route of [...device.staticRoutes].sort((a, b) =>
    `${a.network}/${a.mask}/${a.nextHop}/${a.ad}`.localeCompare(
      `${b.network}/${b.mask}/${b.nextHop}/${b.ad}`,
    ),
  )) {
    const adSuffix = route.ad !== 1 ? ` ${route.ad}` : ''
    lines.push(`ip route ${route.network} ${route.mask} ${route.nextHop}${adSuffix}`)
  }

  for (const route of [...device.ipv6StaticRoutes].sort((a, b) =>
    `${a.prefix}/${a.prefixLength}/${a.outInterface ?? ''}/${a.nextHop ?? ''}/${a.ad}`.localeCompare(
      `${b.prefix}/${b.prefixLength}/${b.outInterface ?? ''}/${b.nextHop ?? ''}/${b.ad}`,
    ),
  )) {
    const parts = [`ipv6 route ${route.prefix}/${route.prefixLength}`]
    if (route.outInterface) parts.push(route.outInterface)
    if (route.nextHop) parts.push(route.nextHop)
    if (route.ad !== 1) parts.push(String(route.ad))
    lines.push(parts.join(' '))
  }

  if (device.natOverload) {
    lines.push(
      `ip nat inside source list ${device.natOverload.acl} interface ${device.natOverload.outInterface} overload`,
    )
  }

  for (const aclId of Object.keys(device.acls).sort()) {
    const acl = device.acls[aclId]!
    const header = `ip access-list ${acl.kind} ${acl.id} >`
    acl.entries.forEach((entry, idx) => {
      const srcStr = formatAclAddr(entry.src, entry.srcWildcard)
      if (acl.kind === 'standard') {
        lines.push(`${header} #${idx + 1} ${entry.action} ${srcStr}`)
      } else {
        const dstStr = formatAclAddr(
          entry.dst ?? '0.0.0.0',
          entry.dstWildcard ?? '255.255.255.255',
        )
        const portStr = entry.dstPort !== undefined ? ` eq ${entry.dstPort}` : ''
        lines.push(
          `${header} #${idx + 1} ${entry.action} ${entry.protocol} ${srcStr} ${dstStr}${portStr}`,
        )
      }
    })
  }

  for (const lineKey of Object.keys(device.lines).sort()) {
    const line = device.lines[lineKey]!
    const p = `line ${line.name} >`
    if (line.loginLocal) lines.push(`${p} login local`)
    if (line.password) lines.push(`${p} password ${line.password}`)
    if (line.transportInput.join(' ') !== 'all') {
      lines.push(`${p} transport input ${line.transportInput.join(' ')}`)
    }
  }

  return lines
}
