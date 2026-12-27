import {
  effectiveLinkLocal,
  ipv6InCidr,
  ipv6NetworkOf,
  isIpv6LinkLocal,
  isValidIpv4,
  maskToPrefix,
  matchesWildcard,
  networkOf,
  sameSubnet,
} from '../ios-names.ts'
import { ownGet } from '../own.ts'
import type {
  DerivedLinkStatus,
  DerivedOspfNeighbor,
  DerivedRoute,
  DeviceState,
  InterfaceConfig,
  NetworkState,
} from '../types.ts'
import { isInterfacePhysUp, ospfv3RouterIdOf, routerIdOf } from './helpers.ts'

interface OspfEdge {
  readonly a: string
  readonly b: string
  readonly nextHopForB: string
  readonly nextHopForA: string
  readonly ifaceA: string
  readonly ifaceB: string
  readonly costFromA: number
  readonly costFromB: number
}

interface AdvertisedPrefix {
  readonly network: string
  readonly prefix: number
  readonly cost: number
}

function installOspfRoute(table: DerivedRoute[], candidate: DerivedRoute): void {
  const blockedByLowerAd = table.some(
    (r) =>
      r.network === candidate.network &&
      r.prefix === candidate.prefix &&
      (r.ad < 110 || (r.ad === 110 && r.code !== 'O')),
  )
  if (blockedByLowerAd) return

  const existingOspfIdx = table.findIndex(
    (r) =>
      r.network === candidate.network && r.prefix === candidate.prefix && r.code === 'O',
  )
  if (existingOspfIdx !== -1) {
    if (candidate.metric < table[existingOspfIdx]!.metric) {
      table[existingOspfIdx] = candidate
    }
    return
  }

  table.push(candidate)
}

function runOspfDijkstra(
  sourceId: string,
  advertised: readonly AdvertisedPrefix[],
  edges: readonly OspfEdge[],
  routes: Record<string, DerivedRoute[]>,
): void {
  if (advertised.length === 0) return

  const bestDist = new Map<string, number>([[sourceId, 0]])
  const bestParent = new Map<string, { nextHopIp: string; outIf: string }>()
  const settled = new Set<string>()

  while (settled.size < bestDist.size) {
    let curId: string | null = null
    let curMetric = Infinity
    for (const [id, d] of bestDist) {
      if (!settled.has(id) && d < curMetric) {
        curMetric = d
        curId = id
      }
    }
    if (curId === null) break
    settled.add(curId)

    if (curId !== sourceId) {
      const parent = bestParent.get(curId)!
      const table = routes[curId]!
      for (const adv of advertised) {
        installOspfRoute(table, {
          code: 'O',
          network: adv.network,
          prefix: adv.prefix,
          ad: 110,
          metric: curMetric + adv.cost,
          nextHop: parent.nextHopIp,
          outInterface: parent.outIf,
        })
      }
    }

    for (const edge of edges) {
      let nextId: string | null = null
      let nextHopIp: string | null = null
      let outIf: string | null = null
      let edgeCost = 1

      if (edge.a === curId && !settled.has(edge.b)) {
        nextId = edge.b
        nextHopIp = edge.nextHopForB
        outIf = edge.ifaceB
        edgeCost = edge.costFromB
      } else if (edge.b === curId && !settled.has(edge.a)) {
        nextId = edge.a
        nextHopIp = edge.nextHopForA
        outIf = edge.ifaceA
        edgeCost = edge.costFromA
      }

      if (nextId === null || nextHopIp === null || outIf === null) continue
      const candidateDist = curMetric + edgeCost
      const prevDist = bestDist.get(nextId)
      if (prevDist === undefined || candidateDist < prevDist) {
        bestDist.set(nextId, candidateDist)
        bestParent.set(nextId, { nextHopIp, outIf })
      }
    }
  }
}

function ospfAreaForInterface(
  device: DeviceState,
  iface: InterfaceConfig,
): number | null {
  if (!device.ospf) return null
  if (iface.ospfArea !== undefined) return iface.ospfArea
  if (!iface.ip) return null
  for (const stmt of device.ospf.networks) {
    if (matchesWildcard(iface.ip, stmt.network, stmt.wildcard)) {
      return stmt.area
    }
  }
  return null
}

export function computeOspfAndRoutes(
  network: NetworkState,
  links: Record<string, DerivedLinkStatus>,
): {
  ospfNeighbors: Record<string, DerivedOspfNeighbor[]>
  routes: Record<string, DerivedRoute[]>
} {
  const ospfNeighbors: Record<string, DerivedOspfNeighbor[]> = {}
  const routes: Record<string, DerivedRoute[]> = {}

  for (const device of Object.values(network.devices)) {
    ospfNeighbors[device.id] = []
    routes[device.id] = []
    if (device.role === 'pc') continue

    // Connected routes
    for (const iface of Object.values(device.interfaces)) {
      if (!iface.adminUp || !iface.ip || !iface.mask) continue
      if (!isInterfacePhysUp(network, links, device, iface)) continue

      routes[device.id]!.push({
        code: 'C',
        network: networkOf(iface.ip, iface.mask),
        prefix: maskToPrefix(iface.mask),
        ad: 0,
        metric: 0,
        outInterface: iface.name,
      })
    }

    // Static routes
    for (const st of device.staticRoutes) {
      const prefix = maskToPrefix(st.mask)
      const outIf = resolveOutInterface(network, links, device, st.nextHop)
      if (outIf === null) continue
      const nextHop = isValidIpv4(st.nextHop) ? st.nextHop : undefined
      routes[device.id]!.push({
        code: 'S',
        network: networkOf(st.network, st.mask),
        prefix,
        ad: st.ad,
        metric: 0,
        ...(nextHop !== undefined ? { nextHop } : {}),
        outInterface: outIf,
      })
    }
  }

  // OSPF adjacency check per link
  const fullLinks: OspfEdge[] = []

  for (const link of network.links) {
    if (!ownGet(links, link.id)?.up) continue
    const devA = ownGet(network.devices, link.a.device)
    const devB = ownGet(network.devices, link.b.device)
    if (!devA || !devB || !devA.ospf || !devB.ospf) continue
    const ifA = ownGet(devA.interfaces, link.a.iface)
    const ifB = ownGet(devB.interfaces, link.b.iface)
    if (!ifA || !ifB || !ifA.ip || !ifA.mask || !ifB.ip || !ifB.mask) continue
    if (ifA.ip === ifB.ip) continue
    if (!sameSubnet(ifA.ip, ifA.mask, ifB.ip, ifB.mask)) continue

    const areaA = ospfAreaForInterface(devA, ifA)
    const areaB = ospfAreaForInterface(devB, ifB)
    if (areaA === null || areaB === null) continue

    const passiveA = devA.ospf.passiveInterfaces.includes(ifA.name)
    const passiveB = devB.ospf.passiveInterfaces.includes(ifB.name)
    if (passiveA || passiveB) continue

    const ridA = routerIdOf(devA)
    const ridB = routerIdOf(devB)
    if (ridA === ridB) continue

    const helloA = ifA.ospfHelloInterval ?? 10
    const helloB = ifB.ospfHelloInterval ?? 10
    const deadA = ifA.ospfDeadInterval ?? helloA * 4
    const deadB = ifB.ospfDeadInterval ?? helloB * 4
    const netA = ifA.ospfNetworkType ?? 'broadcast'
    const netB = ifB.ospfNetworkType ?? 'broadcast'

    if (areaA !== areaB) continue
    if (helloA !== helloB || deadA !== deadB) continue
    if (netA !== netB) continue

    if (ifA.mtu !== ifB.mtu) {
      ospfNeighbors[devA.id]!.push({
        neighborDeviceId: devB.id,
        neighborRouterId: ridB,
        neighborIp: ifB.ip,
        localInterface: ifA.name,
        area: areaA,
        state: 'EXSTART',
        priority: ifB.ospfPriority ?? 1,
        reason: `MTU mismatch (${ifA.mtu} vs ${ifB.mtu})`,
      })
      ospfNeighbors[devB.id]!.push({
        neighborDeviceId: devA.id,
        neighborRouterId: ridA,
        neighborIp: ifA.ip,
        localInterface: ifB.name,
        area: areaB,
        state: 'EXSTART',
        priority: ifA.ospfPriority ?? 1,
        reason: `MTU mismatch (${ifB.mtu} vs ${ifA.mtu})`,
      })
      continue
    }

    ospfNeighbors[devA.id]!.push({
      neighborDeviceId: devB.id,
      neighborRouterId: ridB,
      neighborIp: ifB.ip,
      localInterface: ifA.name,
      area: areaA,
      state: 'FULL',
      priority: ifB.ospfPriority ?? 1,
    })
    ospfNeighbors[devB.id]!.push({
      neighborDeviceId: devA.id,
      neighborRouterId: ridA,
      neighborIp: ifA.ip,
      localInterface: ifB.name,
      area: areaB,
      state: 'FULL',
      priority: ifA.ospfPriority ?? 1,
    })
    fullLinks.push({
      a: devA.id,
      b: devB.id,
      nextHopForB: ifA.ip,
      nextHopForA: ifB.ip,
      ifaceA: ifA.name,
      ifaceB: ifB.name,
      costFromA: ifA.ospfCost ?? 1,
      costFromB: ifB.ospfCost ?? 1,
    })
  }

  // Propagate OSPF routes via Dijkstra over FULL adjacencies
  for (const source of Object.values(network.devices)) {
    if (!source.ospf) continue
    const advertised: AdvertisedPrefix[] = []
    for (const iface of Object.values(source.interfaces)) {
      if (!iface.adminUp || !iface.ip || !iface.mask) continue
      if (!isInterfacePhysUp(network, links, source, iface)) continue
      const area = ospfAreaForInterface(source, iface)
      if (area === null) continue
      advertised.push({
        network: networkOf(iface.ip, iface.mask),
        prefix: maskToPrefix(iface.mask),
        cost: iface.ospfCost ?? 1,
      })
    }
    runOspfDijkstra(source.id, advertised, fullLinks, routes)
  }

  return { ospfNeighbors, routes }
}

function resolveIpv6OutInterface(
  network: NetworkState,
  links: Record<string, DerivedLinkStatus>,
  device: DeviceState,
  nextHop?: string,
  outInterface?: string,
): string | null {
  if (nextHop && isIpv6LinkLocal(nextHop) && !outInterface) return null
  if (outInterface) {
    const iface = ownGet(device.interfaces, outInterface)
    return iface?.adminUp && isInterfacePhysUp(network, links, device, iface)
      ? outInterface
      : null
  }
  if (!nextHop) return null
  for (const iface of Object.values(device.interfaces)) {
    if (!iface.adminUp) continue
    if (!isInterfacePhysUp(network, links, device, iface)) continue
    for (const addr of iface.ipv6Addresses ?? []) {
      if (addr.kind === 'global' && ipv6InCidr(nextHop, addr.address, addr.prefix)) {
        return iface.name
      }
    }
  }
  return null
}

export function computeOspfv3AndIpv6Routes(
  network: NetworkState,
  links: Record<string, DerivedLinkStatus>,
): {
  ospfv3Neighbors: Record<string, DerivedOspfNeighbor[]>
  ipv6Routes: Record<string, DerivedRoute[]>
} {
  const ospfv3Neighbors: Record<string, DerivedOspfNeighbor[]> = {}
  const ipv6Routes: Record<string, DerivedRoute[]> = {}

  for (const device of Object.values(network.devices)) {
    ospfv3Neighbors[device.id] = []
    ipv6Routes[device.id] = []
    if (device.role === 'pc') continue

    for (const iface of Object.values(device.interfaces)) {
      if (!iface.adminUp) continue
      if (!isInterfacePhysUp(network, links, device, iface)) continue
      for (const addr of iface.ipv6Addresses ?? []) {
        if (addr.kind !== 'global') continue
        ipv6Routes[device.id]!.push({
          code: 'C',
          network: ipv6NetworkOf(addr.address, addr.prefix),
          prefix: addr.prefix,
          ad: 0,
          metric: 0,
          outInterface: iface.name,
        })
      }
    }

    for (const st of device.ipv6StaticRoutes) {
      const outIf = resolveIpv6OutInterface(
        network,
        links,
        device,
        st.nextHop,
        st.outInterface,
      )
      if (outIf === null) continue
      ipv6Routes[device.id]!.push({
        code: 'S',
        network: ipv6NetworkOf(st.prefix, st.prefixLength),
        prefix: st.prefixLength,
        ad: st.ad,
        metric: 0,
        ...(st.nextHop ? { nextHop: st.nextHop } : {}),
        outInterface: outIf,
      })
    }
  }

  const fullLinks: OspfEdge[] = []

  for (const link of network.links) {
    if (!ownGet(links, link.id)?.up) continue
    const devA = ownGet(network.devices, link.a.device)
    const devB = ownGet(network.devices, link.b.device)
    if (!devA || !devB || !devA.ipv6UnicastRouting || !devB.ipv6UnicastRouting) continue
    if (!devA.ospfv3 || !devB.ospfv3) continue
    const ifA = ownGet(devA.interfaces, link.a.iface)
    const ifB = ownGet(devB.interfaces, link.b.iface)
    if (!ifA || !ifB || !ifA.ospfv3 || !ifB.ospfv3) continue
    if (ifA.ospfv3.processId !== devA.ospfv3.processId) continue
    if (ifB.ospfv3.processId !== devB.ospfv3.processId) continue

    const llA = effectiveLinkLocal(ifA)
    const llB = effectiveLinkLocal(ifB)
    if (!llA || !llB || llA === llB) continue

    const ridA = ospfv3RouterIdOf(devA)
    const ridB = ospfv3RouterIdOf(devB)
    if (!ridA || !ridB || ridA === ridB) continue

    if (
      devA.ospfv3.passiveInterfaces.includes(ifA.name) ||
      devB.ospfv3.passiveInterfaces.includes(ifB.name)
    ) {
      continue
    }

    if (ifA.ospfv3.area !== ifB.ospfv3.area) continue

    const helloA = ifA.ospfv3HelloInterval ?? 10
    const helloB = ifB.ospfv3HelloInterval ?? 10
    const deadA = ifA.ospfv3DeadInterval ?? helloA * 4
    const deadB = ifB.ospfv3DeadInterval ?? helloB * 4
    if (helloA !== helloB || deadA !== deadB) continue

    const netA = ifA.ospfv3NetworkType ?? 'broadcast'
    const netB = ifB.ospfv3NetworkType ?? 'broadcast'
    if (netA !== netB) continue

    if (ifA.mtu !== ifB.mtu) {
      ospfv3Neighbors[devA.id]!.push({
        neighborDeviceId: devB.id,
        neighborRouterId: ridB,
        neighborIp: llB,
        localInterface: ifA.name,
        area: ifA.ospfv3.area,
        state: 'EXSTART',
        priority: ifB.ospfv3Priority ?? 1,
        reason: `MTU mismatch (${ifA.mtu} vs ${ifB.mtu})`,
      })
      ospfv3Neighbors[devB.id]!.push({
        neighborDeviceId: devA.id,
        neighborRouterId: ridA,
        neighborIp: llA,
        localInterface: ifB.name,
        area: ifB.ospfv3.area,
        state: 'EXSTART',
        priority: ifA.ospfv3Priority ?? 1,
        reason: `MTU mismatch (${ifB.mtu} vs ${ifA.mtu})`,
      })
      continue
    }

    ospfv3Neighbors[devA.id]!.push({
      neighborDeviceId: devB.id,
      neighborRouterId: ridB,
      neighborIp: llB,
      localInterface: ifA.name,
      area: ifA.ospfv3.area,
      state: 'FULL',
      priority: ifB.ospfv3Priority ?? 1,
    })
    ospfv3Neighbors[devB.id]!.push({
      neighborDeviceId: devA.id,
      neighborRouterId: ridA,
      neighborIp: llA,
      localInterface: ifB.name,
      area: ifB.ospfv3.area,
      state: 'FULL',
      priority: ifA.ospfv3Priority ?? 1,
    })
    fullLinks.push({
      a: devA.id,
      b: devB.id,
      nextHopForB: llA,
      nextHopForA: llB,
      ifaceA: ifA.name,
      ifaceB: ifB.name,
      costFromA: ifA.ospfv3Cost ?? 1,
      costFromB: ifB.ospfv3Cost ?? 1,
    })
  }

  for (const source of Object.values(network.devices)) {
    if (!source.ipv6UnicastRouting || !source.ospfv3) continue
    const advertised: AdvertisedPrefix[] = []
    for (const iface of Object.values(source.interfaces)) {
      if (!iface.adminUp || !iface.ospfv3) continue
      if (iface.ospfv3.processId !== source.ospfv3.processId) continue
      if (!isInterfacePhysUp(network, links, source, iface)) continue
      const cost = iface.ospfv3Cost ?? 1
      for (const addr of iface.ipv6Addresses ?? []) {
        if (addr.kind !== 'global') continue
        advertised.push({
          network: ipv6NetworkOf(addr.address, addr.prefix),
          prefix: addr.prefix,
          cost,
        })
      }
    }
    runOspfDijkstra(source.id, advertised, fullLinks, ipv6Routes)
  }

  return { ospfv3Neighbors, ipv6Routes }
}

function resolveOutInterface(
  network: NetworkState,
  links: Record<string, DerivedLinkStatus>,
  device: DeviceState,
  nextHop: string,
): string | null {
  const direct = ownGet(device.interfaces, nextHop)
  if (direct) {
    return direct.adminUp && isInterfacePhysUp(network, links, device, direct)
      ? nextHop
      : null
  }
  for (const iface of Object.values(device.interfaces)) {
    if (!iface.adminUp || !iface.ip || !iface.mask) continue
    if (!isInterfacePhysUp(network, links, device, iface)) continue
    if (sameSubnet(iface.ip, iface.mask, nextHop, iface.mask)) return iface.name
  }
  return null
}
