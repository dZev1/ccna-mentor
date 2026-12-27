import { effectiveLinkLocal, ipInCidr, ipv4ToInt, ipv6InCidr } from '../ios-names.ts'
import { ownGet, ownHas } from '../own.ts'
import type {
  DerivedLinkStatus,
  DerivedRoute,
  DeviceState,
  InterfaceConfig,
  NetworkState,
  TopologyLink,
} from '../types.ts'

function highestIpv4RouterId(device: DeviceState): string | null {
  let bestLoop = -1
  let bestLoopIp: string | null = null
  let bestPhys = -1
  let bestPhysIp: string | null = null
  for (const iface of Object.values(device.interfaces)) {
    if (!iface.ip || !iface.adminUp) continue
    const num = ipv4ToInt(iface.ip)
    if (iface.name.startsWith('Loopback')) {
      if (num > bestLoop) {
        bestLoop = num
        bestLoopIp = iface.ip
      }
    } else if (num > bestPhys) {
      bestPhys = num
      bestPhysIp = iface.ip
    }
  }
  return bestLoopIp ?? bestPhysIp
}

export function routerIdOf(device: DeviceState): string {
  return device.ospf?.routerId ?? highestIpv4RouterId(device) ?? '0.0.0.1'
}

export function ospfv3RouterIdOf(device: DeviceState): string | null {
  return device.ospfv3?.routerId ?? highestIpv4RouterId(device)
}

export function isInterfacePhysUp(
  network: NetworkState,
  links: Record<string, DerivedLinkStatus>,
  device: DeviceState,
  iface: InterfaceConfig,
): boolean {
  const isVirtual =
    iface.name.startsWith('Loopback') ||
    iface.name.startsWith('Vlan') ||
    iface.name.includes('.')
  const parentName = iface.name.includes('.') ? iface.name.split('.')[0]! : iface.name
  const peer = peerOf(network, device.id, parentName)
  const linkUp = peer === null || (ownGet(links, peer.link.id)?.up ?? false)
  return isVirtual
    ? iface.name.includes('.')
      ? (ownGet(device.interfaces, parentName)?.adminUp ?? false) && linkUp
      : true
    : linkUp
}

export function evaluateLink(
  network: NetworkState,
  link: TopologyLink,
): DerivedLinkStatus {
  const devA = ownGet(network.devices, link.a.device)
  const devB = ownGet(network.devices, link.b.device)
  const ifA = devA ? ownGet(devA.interfaces, link.a.iface) : undefined
  const ifB = devB ? ownGet(devB.interfaces, link.b.iface) : undefined
  const issues: string[] = []

  if (!devA || !devB || !ifA || !ifB) {
    return { linkId: link.id, up: false, issues: ['interface not found'] }
  }
  if (!ifA.adminUp) issues.push(`${devA.hostname} ${ifA.name} is shutdown`)
  if (!ifB.adminUp) issues.push(`${devB.hostname} ${ifB.name} is shutdown`)

  if (devA.role === 'switch' && devB.role === 'switch') {
    const modeA = ifA.switchportMode ?? 'access'
    const modeB = ifB.switchportMode ?? 'access'
    if (modeA !== modeB) {
      issues.push(`switchport mode mismatch (${modeA} vs ${modeB})`)
    } else if (modeA === 'trunk') {
      const natA = ifA.trunkNativeVlan ?? 1
      const natB = ifB.trunkNativeVlan ?? 1
      if (natA !== natB) {
        issues.push(`native VLAN mismatch (${natA} vs ${natB})`)
      }
    }
  }

  if (devA.role === 'router' && devB.role === 'router' && ifA.ip && ifB.ip) {
    if (ifA.ip === ifB.ip) {
      issues.push(`duplicate IP ${ifA.ip} on link`)
    }
  }

  const up = ifA.adminUp && ifB.adminUp
  return { linkId: link.id, up, issues }
}

export function peerOf(
  network: NetworkState,
  deviceId: string,
  ifaceName: string,
): { link: TopologyLink; peerDevice: DeviceState; peerIface: InterfaceConfig } | null {
  for (const link of network.links) {
    if (link.a.device === deviceId && link.a.iface === ifaceName) {
      const peerDevice = ownGet(network.devices, link.b.device)
      const peerIface = peerDevice
        ? ownGet(peerDevice.interfaces, link.b.iface)
        : undefined
      if (peerDevice && peerIface) return { link, peerDevice, peerIface }
    }
    if (link.b.device === deviceId && link.b.iface === ifaceName) {
      const peerDevice = ownGet(network.devices, link.a.device)
      const peerIface = peerDevice
        ? ownGet(peerDevice.interfaces, link.a.iface)
        : undefined
      if (peerDevice && peerIface) return { link, peerDevice, peerIface }
    }
  }
  return null
}

export function findDeviceByIp(network: NetworkState, ip: string): DeviceState | null {
  for (const dev of Object.values(network.devices)) {
    for (const iface of Object.values(dev.interfaces)) {
      if (iface.adminUp && iface.ip === ip) return dev
    }
  }
  return null
}

export function hasRouteTo(
  deviceRoutes: readonly DerivedRoute[],
  dstIp: string,
): boolean {
  return longestPrefixRoute(deviceRoutes, dstIp) !== null
}

export function longestPrefixRoute(
  deviceRoutes: readonly DerivedRoute[],
  dstIp: string,
): DerivedRoute | null {
  let best: DerivedRoute | null = null
  for (const route of deviceRoutes) {
    if (!ipInCidr(dstIp, route.network, route.prefix)) continue
    if (
      best === null ||
      route.prefix > best.prefix ||
      (route.prefix === best.prefix && route.ad < best.ad)
    ) {
      best = route
    }
  }
  return best
}

export function longestIpv6PrefixRoute(
  deviceRoutes: readonly DerivedRoute[],
  dstIp: string,
): DerivedRoute | null {
  let best: DerivedRoute | null = null
  for (const route of deviceRoutes) {
    if (!ipv6InCidr(dstIp, route.network, route.prefix)) continue
    if (
      best === null ||
      route.prefix > best.prefix ||
      (route.prefix === best.prefix && route.ad < best.ad)
    ) {
      best = route
    }
  }
  return best
}

function hasFamilyAddress(iface: InterfaceConfig, family: 'ipv4' | 'ipv6'): boolean {
  if (family === 'ipv6') return effectiveLinkLocal(iface) !== null
  return Boolean(iface.ip && iface.mask)
}

export function findPcGateway(
  network: NetworkState,
  links: Record<string, DerivedLinkStatus>,
  pcId: string,
  family: 'ipv4' | 'ipv6' = 'ipv4',
): { router: DeviceState; routerIface: InterfaceConfig; vlan: number } | null {
  const pc = ownGet(network.devices, pcId)
  if (!pc) return null
  const pcIf = Object.values(pc.interfaces)[0]
  if (!pcIf) return null
  const firstHop = peerOf(network, pcId, pcIf.name)
  if (!firstHop || !ownGet(links, firstHop.link.id)?.up) return null

  if (firstHop.peerDevice.role === 'router') {
    return { router: firstHop.peerDevice, routerIface: firstHop.peerIface, vlan: 1 }
  }

  // Traverse switches honoring VLAN access/trunk rules
  if (firstHop.peerDevice.role === 'switch') {
    const vlan = firstHop.peerIface.accessVlan ?? 1
    if (!ownHas(firstHop.peerDevice.vlans, vlan)) return null
    return bfsRouterForVlan(network, links, firstHop.peerDevice.id, vlan, family)
  }

  return null
}

export function trunkAllowsVlan(iface: InterfaceConfig, vlan: number): boolean {
  if ((iface.switchportMode ?? 'access') !== 'trunk') return false
  if (iface.trunkAllowedVlans === undefined) return true
  return iface.trunkAllowedVlans.includes(vlan)
}

function bfsRouterForVlan(
  network: NetworkState,
  links: Record<string, DerivedLinkStatus>,
  startSwitchId: string,
  vlan: number,
  family: 'ipv4' | 'ipv6' = 'ipv4',
): { router: DeviceState; routerIface: InterfaceConfig; vlan: number } | null {
  const visited = new Set<string>([startSwitchId])
  const queue: string[] = [startSwitchId]

  while (queue.length > 0) {
    const swId = queue.shift()!
    const sw = ownGet(network.devices, swId)
    if (!sw || !ownHas(sw.vlans, vlan)) continue

    for (const iface of Object.values(sw.interfaces)) {
      if (iface.name.startsWith('Vlan') || iface.name.startsWith('Loopback')) continue
      const peer = peerOf(network, swId, iface.name)
      if (!peer || !ownGet(links, peer.link.id)?.up) continue

      const mode = iface.switchportMode ?? 'access'
      const carriesVlan =
        (mode === 'access' && (iface.accessVlan ?? 1) === vlan) ||
        (mode === 'trunk' && trunkAllowsVlan(iface, vlan))
      if (!carriesVlan) continue

      if (peer.peerDevice.role === 'router') {
        if (mode === 'trunk') {
          // Look for matching dot1q subinterface on router
          const subif = Object.values(peer.peerDevice.interfaces).find(
            (ri) =>
              ri.name.startsWith(`${peer.peerIface.name}.`) &&
              ri.encapsulationDot1q === vlan &&
              ri.adminUp &&
              hasFamilyAddress(ri, family),
          )
          if (subif) return { router: peer.peerDevice, routerIface: subif, vlan }
          // Native VLAN can land on main router interface if native matches
          if (
            (iface.trunkNativeVlan ?? 1) === vlan &&
            hasFamilyAddress(peer.peerIface, family)
          ) {
            return { router: peer.peerDevice, routerIface: peer.peerIface, vlan }
          }
        } else if (hasFamilyAddress(peer.peerIface, family)) {
          return { router: peer.peerDevice, routerIface: peer.peerIface, vlan }
        }
      } else if (peer.peerDevice.role === 'switch' && !visited.has(peer.peerDevice.id)) {
        const peerMode = peer.peerIface.switchportMode ?? 'access'
        if (mode === 'trunk' && peerMode === 'trunk') {
          const natA = iface.trunkNativeVlan ?? 1
          const natB = peer.peerIface.trunkNativeVlan ?? 1
          if (natA !== natB) continue
          if (!trunkAllowsVlan(peer.peerIface, vlan)) continue
          visited.add(peer.peerDevice.id)
          queue.push(peer.peerDevice.id)
        } else if (mode === 'access' && peerMode === 'access') {
          if ((peer.peerIface.accessVlan ?? 1) === vlan) {
            visited.add(peer.peerDevice.id)
            queue.push(peer.peerDevice.id)
          }
        }
      }
    }
  }

  return null
}
