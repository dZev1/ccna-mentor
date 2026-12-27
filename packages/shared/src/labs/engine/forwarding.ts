import {
  effectiveLinkLocal,
  isIpv6LinkLocal,
  isValidIpv6,
  maskToPrefix,
  matchesWildcard,
  normalizeIpv6,
  sameIpv6Subnet,
  sameSubnet,
} from '../ios-names.ts'
import { ownGet, ownHas } from '../own.ts'
import type {
  AclConfig,
  DerivedLinkStatus,
  DerivedNetwork,
  DeviceState,
  InterfaceConfig,
  NetworkState,
} from '../types.ts'
import {
  findPcGateway,
  isInterfacePhysUp,
  longestIpv6PrefixRoute,
  longestPrefixRoute,
  peerOf,
  trunkAllowsVlan,
} from './helpers.ts'
import { recomputeTopology } from './index.ts'

function evaluateAcl(
  acl: AclConfig,
  packet: {
    srcIp: string
    dstIp: string
    protocol: 'icmp' | 'tcp' | 'udp'
    dstPort?: number
  },
): boolean {
  for (const entry of acl.entries) {
    if (acl.kind === 'standard') {
      if (matchesWildcard(packet.srcIp, entry.src, entry.srcWildcard)) {
        entry.hits += 1
        return entry.action === 'permit'
      }
    } else {
      const protoMatch = entry.protocol === 'ip' || entry.protocol === packet.protocol
      const srcMatch = matchesWildcard(packet.srcIp, entry.src, entry.srcWildcard)
      const dstMatch = matchesWildcard(
        packet.dstIp,
        entry.dst ?? '0.0.0.0',
        entry.dstWildcard ?? '255.255.255.255',
      )
      const portMatch = entry.dstPort === undefined || entry.dstPort === packet.dstPort
      if (protoMatch && srcMatch && dstMatch && portMatch) {
        entry.hits += 1
        return entry.action === 'permit'
      }
    }
  }
  return false // implicit deny
}

export interface PacketTraceResult {
  readonly reachable: boolean
  readonly hops: string[]
  readonly reason?: string
  readonly natTranslated?: boolean
}

function canReachL2Pc(
  network: NetworkState,
  links: Record<string, DerivedLinkStatus>,
  fromPcId: string,
  toPcId: string,
): boolean {
  const fromPc = network.devices[fromPcId]
  const toPc = network.devices[toPcId]
  if (!fromPc || !toPc) return false
  const fromIf = Object.values(fromPc.interfaces)[0]
  const toIf = Object.values(toPc.interfaces)[0]
  if (!fromIf || !toIf) return false

  const startHop = peerOf(network, fromPcId, fromIf.name)
  const endHop = peerOf(network, toPcId, toIf.name)
  if (
    !startHop ||
    !endHop ||
    !ownGet(links, startHop.link.id)?.up ||
    !ownGet(links, endHop.link.id)?.up
  ) {
    return false
  }
  if (startHop.peerDevice.role !== 'switch' || endHop.peerDevice.role !== 'switch') {
    return false
  }
  const vlan = startHop.peerIface.accessVlan ?? 1
  if ((endHop.peerIface.accessVlan ?? 1) !== vlan) return false
  if (!ownHas(startHop.peerDevice.vlans, vlan)) return false
  if (startHop.peerDevice.id === endHop.peerDevice.id) return true

  const visited = new Set<string>([startHop.peerDevice.id])
  const queue: string[] = [startHop.peerDevice.id]

  while (queue.length > 0) {
    const swId = queue.shift()!
    const sw = ownGet(network.devices, swId)
    if (!sw || !ownHas(sw.vlans, vlan)) continue
    for (const iface of Object.values(sw.interfaces)) {
      if (iface.name.startsWith('Vlan') || iface.name.startsWith('Loopback')) continue
      const peer = peerOf(network, swId, iface.name)
      if (!peer || !ownGet(links, peer.link.id)?.up) continue
      if (peer.peerDevice.role !== 'switch' || visited.has(peer.peerDevice.id)) continue
      const modeA = iface.switchportMode ?? 'access'
      const modeB = peer.peerIface.switchportMode ?? 'access'
      const passes =
        modeA === 'trunk' && modeB === 'trunk'
          ? (iface.trunkNativeVlan ?? 1) === (peer.peerIface.trunkNativeVlan ?? 1) &&
            trunkAllowsVlan(iface, vlan) &&
            trunkAllowsVlan(peer.peerIface, vlan)
          : modeA === 'access' &&
            modeB === 'access' &&
            (iface.accessVlan ?? 1) === vlan &&
            (peer.peerIface.accessVlan ?? 1) === vlan
      if (!passes) continue
      if (peer.peerDevice.id === endHop.peerDevice.id) return true
      visited.add(peer.peerDevice.id)
      queue.push(peer.peerDevice.id)
    }
  }
  return false
}

function validatePcIpv4Gateway(
  pc: DeviceState,
  ip: string,
  mask: string,
  gateway: string | undefined,
  gw: { router: DeviceState; routerIface: InterfaceConfig },
  isDestination: boolean,
): string | null {
  const prefix = maskToPrefix(mask)
  if (!gateway) {
    return isDestination
      ? `${pc.hostname} has no default gateway configured`
      : 'PC has no default gateway configured'
  }
  if (
    !gw.routerIface.ip ||
    !gw.routerIface.mask ||
    !sameSubnet(ip, mask, gw.routerIface.ip, gw.routerIface.mask)
  ) {
    return isDestination
      ? `gateway ${gw.routerIface.ip ?? '?'} is outside ${pc.hostname} subnet (${ip}/${prefix})`
      : `gateway ${gw.routerIface.ip ?? '?'} is outside host subnet (${ip}/${prefix})`
  }
  if (gateway !== gw.routerIface.ip) {
    return isDestination
      ? `${pc.hostname} default gateway (${gateway}) does not match ${gw.routerIface.ip}`
      : `default gateway ${gateway} does not match ${gw.routerIface.ip}`
  }
  return null
}

function validatePcIpv6Gateway(
  pc: DeviceState,
  srcIp: string,
  srcPrefix: number,
  gw: { router: DeviceState; routerIface: InterfaceConfig },
  isDestination: boolean,
): string | null {
  if (!pc.pc?.ipv6Gateway) {
    return isDestination
      ? `${pc.hostname} has no IPv6 default gateway configured`
      : 'PC has no IPv6 default gateway configured'
  }
  const pcGw = normalizeIpv6(pc.pc.ipv6Gateway)
  const gwLl = effectiveLinkLocal(gw.routerIface)
  if (!gwLl) {
    return `gateway interface ${gw.routerIface.name} on ${gw.router.hostname} does not have IPv6 enabled`
  }
  const gwGlobals = (gw.routerIface.ipv6Addresses ?? []).filter(
    (a) => a.kind === 'global',
  )
  if (isIpv6LinkLocal(pcGw)) {
    if (pcGw !== gwLl) {
      return isDestination
        ? `${pc.hostname} IPv6 default gateway (${pcGw}) does not match link-local ${gwLl}`
        : `IPv6 default gateway ${pcGw} does not match link-local ${gwLl}`
    }
    if (
      gwGlobals.length > 0 &&
      !gwGlobals.some((g) => sameIpv6Subnet(srcIp, srcPrefix, g.address, g.prefix))
    ) {
      return `global prefix on ${gw.routerIface.name} does not match ${srcIp}/${srcPrefix}`
    }
    return null
  }
  const subnetMatch = gwGlobals.find((g) =>
    sameIpv6Subnet(srcIp, srcPrefix, g.address, g.prefix),
  )
  if (!subnetMatch) {
    return isDestination
      ? `gateway ${pcGw} is outside ${pc.hostname} subnet (${srcIp}/${srcPrefix})`
      : `gateway ${pcGw} is outside host subnet (${srcIp}/${srcPrefix})`
  }
  if (subnetMatch.address !== pcGw) {
    return isDestination
      ? `${pc.hostname} IPv6 default gateway (${pcGw}) does not match ${subnetMatch.address}`
      : `IPv6 default gateway ${pcGw} does not match ${subnetMatch.address}`
  }
  return null
}

export function simulatePacket(
  network: NetworkState,
  fromDeviceId: string,
  dstIp: string,
  options: { protocol?: 'icmp' | 'tcp' | 'udp'; dstPort?: number } = {},
): PacketTraceResult {
  const derived = recomputeTopology(network)
  if (dstIp.includes(':')) {
    if (!isValidIpv6(dstIp)) {
      return { reachable: false, hops: [], reason: 'invalid IPv6 address' }
    }
    return simulateIpv6Packet(network, derived, fromDeviceId, normalizeIpv6(dstIp))
  }
  const protocol = options.protocol ?? 'icmp'
  const fromDev = ownGet(network.devices, fromDeviceId)
  if (!fromDev)
    return { reachable: false, hops: [], reason: 'source device does not exist' }

  let srcIp: string
  let currentRouter: DeviceState
  let ingressIface: InterfaceConfig | null = null
  const hops: string[] = []

  if (fromDev.role === 'pc') {
    const lease = ownGet(derived.dhcpLeases, fromDev.id)
    if (!lease || !lease.ok) {
      return {
        reachable: false,
        hops: [],
        reason: lease?.reason ?? 'PC has no IP address configured',
      }
    }
    srcIp = lease.ip

    // Same-subnet L2 PC-to-PC reachability (works even without a router)
    const dstPc = Object.values(network.devices).find(
      (d) =>
        d.role === 'pc' &&
        d.id !== fromDev.id &&
        ownGet(derived.dhcpLeases, d.id)?.ok &&
        ownGet(derived.dhcpLeases, d.id)?.ip === dstIp,
    )
    if (
      dstPc &&
      sameSubnet(srcIp, lease.mask, dstIp, ownGet(derived.dhcpLeases, dstPc.id)!.mask)
    ) {
      if (canReachL2Pc(network, derived.links, fromDev.id, dstPc.id)) {
        return { reachable: true, hops: [dstIp] }
      }
      return {
        reachable: false,
        hops: [],
        reason:
          'no Layer 2 connectivity between hosts (check VLANs / trunk / native VLAN)',
      }
    }

    if (!lease.gateway) {
      return {
        reachable: false,
        hops: [],
        reason: 'PC has no default gateway configured',
      }
    }
    const gw = findPcGateway(network, derived.links, fromDev.id)
    if (!gw) {
      return { reachable: false, hops: [], reason: 'no L2 link to gateway' }
    }
    const gwError = validatePcIpv4Gateway(
      fromDev,
      srcIp,
      lease.mask,
      lease.gateway,
      gw,
      false,
    )
    if (gwError !== null) {
      return { reachable: false, hops: [], reason: gwError }
    }

    currentRouter = gw.router
    ingressIface = gw.routerIface
  } else {
    const initRoute = longestPrefixRoute(ownGet(derived.routes, fromDev.id) ?? [], dstIp)
    const routeOutIf = initRoute
      ? ownGet(fromDev.interfaces, initRoute.outInterface)
      : undefined
    const routeOutIp =
      routeOutIf?.adminUp &&
      routeOutIf.ip &&
      isInterfacePhysUp(network, derived.links, fromDev, routeOutIf)
        ? routeOutIf.ip
        : undefined
    const firstPhysUp = Object.values(fromDev.interfaces).find(
      (i) => i.adminUp && i.ip && isInterfacePhysUp(network, derived.links, fromDev, i),
    )
    const firstAdminUp = Object.values(fromDev.interfaces).find((i) => i.adminUp && i.ip)
    const chosenIp = routeOutIp ?? firstPhysUp?.ip ?? firstAdminUp?.ip
    if (!chosenIp) {
      return { reachable: false, hops: [], reason: 'no active IP interface' }
    }
    srcIp = chosenIp
    currentRouter = fromDev
  }

  let effectiveSrcIp = srcIp
  let natTranslated = false
  const visitedRouters = new Set<string>()

  for (let ttl = 0; ttl < 16; ttl += 1) {
    if (visitedRouters.has(currentRouter.id)) {
      return { reachable: false, hops, reason: 'routing loop detected' }
    }
    visitedRouters.add(currentRouter.id)

    // Check inbound ACL on ingress interface
    if (ingressIface?.accessGroupIn) {
      const acl = ownGet(currentRouter.acls, ingressIface.accessGroupIn)
      if (
        acl &&
        !evaluateAcl(acl, {
          srcIp: effectiveSrcIp,
          dstIp,
          protocol,
          dstPort: options.dstPort,
        })
      ) {
        return {
          reachable: false,
          hops,
          reason: `blocked by ACL ${acl.id} (in) on ${currentRouter.hostname} ${ingressIface.name}`,
        }
      }
    }

    // Is destination an IP on currentRouter?
    const localMatch = Object.values(currentRouter.interfaces).find(
      (i) => i.adminUp && i.ip === dstIp,
    )
    if (localMatch) {
      hops.push(dstIp)
      // Verify return path to effectiveSrcIp (unless we started on this router)
      if (currentRouter.id !== fromDev.id) {
        const returnRoute = longestPrefixRoute(
          ownGet(derived.routes, currentRouter.id) ?? [],
          effectiveSrcIp,
        )
        if (!returnRoute) {
          return {
            reachable: false,
            hops,
            reason: `${currentRouter.hostname} has no return route to ${effectiveSrcIp}`,
          }
        }
      }
      return { reachable: true, hops, natTranslated }
    }

    // Lookup route on currentRouter
    const route = longestPrefixRoute(
      ownGet(derived.routes, currentRouter.id) ?? [],
      dstIp,
    )
    if (!route) {
      return {
        reachable: false,
        hops,
        reason: `${currentRouter.hostname} has no route to ${dstIp}`,
      }
    }

    const outIface = ownGet(currentRouter.interfaces, route.outInterface)
    if (!outIface || !outIface.adminUp) {
      return {
        reachable: false,
        hops,
        reason: `outbound interface ${route.outInterface} is down on ${currentRouter.hostname}`,
      }
    }

    // Check outbound ACL
    if (outIface.accessGroupOut) {
      const acl = ownGet(currentRouter.acls, outIface.accessGroupOut)
      if (
        acl &&
        !evaluateAcl(acl, {
          srcIp: effectiveSrcIp,
          dstIp,
          protocol,
          dstPort: options.dstPort,
        })
      ) {
        return {
          reachable: false,
          hops,
          reason: `blocked by ACL ${acl.id} (out) on ${currentRouter.hostname} ${outIface.name}`,
        }
      }
    }

    // Check NAT overload translation (inside -> outside)
    if (
      currentRouter.natOverload &&
      ingressIface?.natDirection === 'inside' &&
      outIface.natDirection === 'outside' &&
      currentRouter.natOverload.outInterface === outIface.name &&
      outIface.ip
    ) {
      const natAcl = ownGet(currentRouter.acls, currentRouter.natOverload.acl)
      if (
        natAcl &&
        evaluateAcl(natAcl, {
          srcIp: effectiveSrcIp,
          dstIp,
          protocol,
          dstPort: options.dstPort,
        })
      ) {
        const port = 1024 + (network.natTranslations.length % 50000)
        network.natTranslations.push({
          protocol,
          insideLocal: `${effectiveSrcIp}:${port}`,
          insideGlobal: `${outIface.ip}:${port}`,
          outsideLocal: dstIp,
          outsideGlobal: dstIp,
        })
        effectiveSrcIp = outIface.ip
        natTranslated = true
      }
    }

    // If connected route, check if destination is a PC on this LAN/VLAN
    if (route.code === 'C') {
      const dstPc = Object.values(network.devices).find(
        (d) =>
          d.role === 'pc' &&
          ownGet(derived.dhcpLeases, d.id)?.ok &&
          ownGet(derived.dhcpLeases, d.id)?.ip === dstIp,
      )
      if (dstPc) {
        const dstGw = findPcGateway(network, derived.links, dstPc.id)
        if (
          dstGw &&
          dstGw.router.id === currentRouter.id &&
          dstGw.routerIface.name === outIface.name
        ) {
          if (currentRouter.id !== fromDev.id) {
            const returnRoute = longestPrefixRoute(
              ownGet(derived.routes, currentRouter.id) ?? [],
              effectiveSrcIp,
            )
            if (!returnRoute) {
              return {
                reachable: false,
                hops,
                reason: `${currentRouter.hostname} has no return route to ${effectiveSrcIp}`,
              }
            }
          }
          const dstLease = ownGet(derived.dhcpLeases, dstPc.id)!
          if (
            currentRouter.id !== fromDev.id ||
            !sameSubnet(effectiveSrcIp, dstLease.mask, dstLease.ip, dstLease.mask)
          ) {
            const dstGwError = validatePcIpv4Gateway(
              dstPc,
              dstLease.ip,
              dstLease.mask,
              dstLease.gateway,
              dstGw,
              true,
            )
            if (dstGwError !== null) {
              return { reachable: false, hops, reason: dstGwError }
            }
          }
          hops.push(dstIp)
          return { reachable: true, hops, natTranslated }
        }
      }
    }

    // Forward to next-hop router
    const targetHopIp = route.nextHop ?? dstIp
    const parentOutName = outIface.name.includes('.')
      ? outIface.name.split('.')[0]!
      : outIface.name
    const peer = peerOf(network, currentRouter.id, parentOutName)
    if (!peer || !ownGet(derived.links, peer.link.id)?.up) {
      return {
        reachable: false,
        hops,
        reason: `link down on ${currentRouter.hostname} ${parentOutName}`,
      }
    }
    if (peer.peerDevice.role !== 'router') {
      return {
        reachable: false,
        hops,
        reason: `destination ${dstIp} unreachable from ${currentRouter.hostname}`,
      }
    }
    if (peer.peerIface.ip !== targetHopIp && route.nextHop !== undefined) {
      return {
        reachable: false,
        hops,
        reason: `next-hop ${targetHopIp} did not respond to ARP on ${currentRouter.hostname} ${outIface.name}`,
      }
    }
    if (outIface.ip && peer.peerIface.ip === outIface.ip) {
      return {
        reachable: false,
        hops,
        reason: `duplicate IP ${outIface.ip} between ${currentRouter.hostname} and ${peer.peerDevice.hostname}`,
      }
    }

    hops.push(peer.peerIface.ip ?? peer.peerDevice.hostname)
    currentRouter = peer.peerDevice
    ingressIface = peer.peerIface
  }

  return { reachable: false, hops, reason: 'TTL exceeded' }
}

function ifaceHasIpv6(iface: InterfaceConfig, addr: string): boolean {
  if ((iface.ipv6Addresses ?? []).some((a) => a.address === addr)) return true
  return effectiveLinkLocal(iface) === addr
}

function simulateIpv6Packet(
  network: NetworkState,
  derived: DerivedNetwork,
  fromDeviceId: string,
  dstIp: string,
): PacketTraceResult {
  const fromDev = ownGet(network.devices, fromDeviceId)
  if (!fromDev)
    return { reachable: false, hops: [], reason: 'source device does not exist' }

  let srcIp: string
  let currentRouter: DeviceState
  const hops: string[] = []

  if (fromDev.role === 'pc') {
    if (!fromDev.pc?.ipv6 || fromDev.pc.ipv6Prefix === undefined) {
      return { reachable: false, hops: [], reason: 'PC has no IPv6 address configured' }
    }
    srcIp = normalizeIpv6(fromDev.pc.ipv6)
    const srcPrefix = fromDev.pc.ipv6Prefix

    const dstPc = Object.values(network.devices).find(
      (d) =>
        d.role === 'pc' &&
        d.id !== fromDev.id &&
        d.pc?.ipv6 !== undefined &&
        d.pc.ipv6Prefix !== undefined &&
        normalizeIpv6(d.pc.ipv6) === dstIp,
    )
    if (dstPc && sameIpv6Subnet(srcIp, srcPrefix, dstIp, dstPc.pc!.ipv6Prefix!)) {
      if (canReachL2Pc(network, derived.links, fromDev.id, dstPc.id)) {
        return { reachable: true, hops: [dstIp] }
      }
      return {
        reachable: false,
        hops: [],
        reason:
          'no Layer 2 connectivity between hosts (check VLANs / trunk / native VLAN)',
      }
    }

    const gw = findPcGateway(network, derived.links, fromDev.id, 'ipv6')
    if (!gw) {
      if (!fromDev.pc.ipv6Gateway) {
        return {
          reachable: false,
          hops: [],
          reason: 'PC has no IPv6 default gateway configured',
        }
      }
      return { reachable: false, hops: [], reason: 'no L2 link to IPv6 gateway' }
    }
    const gwError = validatePcIpv6Gateway(fromDev, srcIp, srcPrefix, gw, false)
    if (gwError !== null) {
      return { reachable: false, hops: [], reason: gwError }
    }

    currentRouter = gw.router
  } else {
    let picked: string | null = null
    const initRoute = longestIpv6PrefixRoute(
      ownGet(derived.ipv6Routes, fromDev.id) ?? [],
      dstIp,
    )
    const routeOutIf = initRoute
      ? ownGet(fromDev.interfaces, initRoute.outInterface)
      : undefined
    if (
      routeOutIf?.adminUp &&
      isInterfacePhysUp(network, derived.links, fromDev, routeOutIf)
    ) {
      picked =
        (routeOutIf.ipv6Addresses ?? []).find((a) => a.kind === 'global')?.address ?? null
    }
    if (!picked) {
      for (const iface of Object.values(fromDev.interfaces)) {
        if (
          !iface.adminUp ||
          !isInterfacePhysUp(network, derived.links, fromDev, iface)
        ) {
          continue
        }
        const g = (iface.ipv6Addresses ?? []).find((a) => a.kind === 'global')
        if (g) {
          picked = g.address
          break
        }
      }
    }
    if (!picked) {
      for (const iface of Object.values(fromDev.interfaces)) {
        if (!iface.adminUp) continue
        const g = (iface.ipv6Addresses ?? []).find((a) => a.kind === 'global')
        if (g) {
          picked = g.address
          break
        }
      }
    }
    if (!picked) {
      for (const iface of Object.values(fromDev.interfaces)) {
        if (!iface.adminUp) continue
        const ll = effectiveLinkLocal(iface)
        if (ll) {
          picked = ll
          break
        }
      }
    }
    if (!picked) {
      return { reachable: false, hops: [], reason: 'no active IPv6 interface' }
    }
    srcIp = picked
    currentRouter = fromDev
  }

  const visitedRouters = new Set<string>()

  for (let ttl = 0; ttl < 16; ttl += 1) {
    if (visitedRouters.has(currentRouter.id)) {
      return { reachable: false, hops, reason: 'IPv6 routing loop detected' }
    }
    visitedRouters.add(currentRouter.id)

    const localMatch = Object.values(currentRouter.interfaces).find((i) => {
      if (!i.adminUp) return false
      if (ttl > 0 && isIpv6LinkLocal(dstIp)) return false
      return ifaceHasIpv6(i, dstIp)
    })
    if (localMatch) {
      hops.push(dstIp)
      if (currentRouter.id !== fromDev.id && !isIpv6LinkLocal(srcIp)) {
        const returnRoute = longestIpv6PrefixRoute(
          ownGet(derived.ipv6Routes, currentRouter.id) ?? [],
          srcIp,
        )
        if (!returnRoute) {
          return {
            reachable: false,
            hops,
            reason: `${currentRouter.hostname} has no return route to ${srcIp}`,
          }
        }
        if (returnRoute.code !== 'C' && !currentRouter.ipv6UnicastRouting) {
          return {
            reachable: false,
            hops,
            reason: `${currentRouter.hostname} does not have ipv6 unicast-routing enabled`,
          }
        }
      }
      return { reachable: true, hops }
    }

    const route = longestIpv6PrefixRoute(
      ownGet(derived.ipv6Routes, currentRouter.id) ?? [],
      dstIp,
    )
    if (!route) {
      return {
        reachable: false,
        hops,
        reason: `${currentRouter.hostname} has no IPv6 route to ${dstIp}`,
      }
    }

    if (
      (currentRouter.id !== fromDev.id || route.code !== 'C') &&
      !currentRouter.ipv6UnicastRouting
    ) {
      return {
        reachable: false,
        hops,
        reason: `${currentRouter.hostname} does not have ipv6 unicast-routing enabled`,
      }
    }

    const outIface = ownGet(currentRouter.interfaces, route.outInterface)
    if (!outIface || !outIface.adminUp) {
      return {
        reachable: false,
        hops,
        reason: `outbound interface ${route.outInterface} is down on ${currentRouter.hostname}`,
      }
    }

    if (route.code === 'C') {
      const dstPc = Object.values(network.devices).find(
        (d) =>
          d.role === 'pc' &&
          d.pc?.ipv6 !== undefined &&
          normalizeIpv6(d.pc.ipv6) === dstIp,
      )
      if (dstPc) {
        const dstGw = findPcGateway(network, derived.links, dstPc.id, 'ipv6')
        if (
          dstGw &&
          dstGw.router.id === currentRouter.id &&
          dstGw.routerIface.name === outIface.name
        ) {
          if (currentRouter.id !== fromDev.id && !isIpv6LinkLocal(srcIp)) {
            const returnRoute = longestIpv6PrefixRoute(
              ownGet(derived.ipv6Routes, currentRouter.id) ?? [],
              srcIp,
            )
            if (!returnRoute) {
              return {
                reachable: false,
                hops,
                reason: `${currentRouter.hostname} has no return route to ${srcIp}`,
              }
            }
            if (returnRoute.code !== 'C' && !currentRouter.ipv6UnicastRouting) {
              return {
                reachable: false,
                hops,
                reason: `${currentRouter.hostname} does not have ipv6 unicast-routing enabled`,
              }
            }
          }
          const dstPrefix = dstPc.pc!.ipv6Prefix
          if (
            dstPrefix !== undefined &&
            (currentRouter.id !== fromDev.id ||
              !sameIpv6Subnet(srcIp, dstPrefix, dstIp, dstPrefix))
          ) {
            const dstGwError = validatePcIpv6Gateway(dstPc, dstIp, dstPrefix, dstGw, true)
            if (dstGwError !== null) {
              return { reachable: false, hops, reason: dstGwError }
            }
          }
          hops.push(dstIp)
          return { reachable: true, hops }
        }
      }
    }

    const parentOutName = outIface.name.includes('.')
      ? outIface.name.split('.')[0]!
      : outIface.name
    const peer = peerOf(network, currentRouter.id, parentOutName)
    if (!peer || !ownGet(derived.links, peer.link.id)?.up) {
      return {
        reachable: false,
        hops,
        reason: `link down on ${currentRouter.hostname} ${parentOutName}`,
      }
    }
    if (peer.peerDevice.role !== 'router') {
      return {
        reachable: false,
        hops,
        reason: `destination ${dstIp} unreachable from ${currentRouter.hostname}`,
      }
    }

    const peerLl = effectiveLinkLocal(peer.peerIface)
    if (!peerLl) {
      return {
        reachable: false,
        hops,
        reason: `${peer.peerDevice.hostname} ${peer.peerIface.name} does not have IPv6 enabled`,
      }
    }

    if (route.nextHop !== undefined && !ifaceHasIpv6(peer.peerIface, route.nextHop)) {
      return {
        reachable: false,
        hops,
        reason: `next-hop ${route.nextHop} did not respond to NDP on ${currentRouter.hostname} ${outIface.name}`,
      }
    }

    hops.push(route.nextHop ?? peerLl)
    currentRouter = peer.peerDevice
  }

  return { reachable: false, hops, reason: 'Hop Limit exceeded' }
}
