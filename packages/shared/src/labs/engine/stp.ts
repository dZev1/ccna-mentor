import { ownGet, ownHas } from '../own.ts'
import { peerOf, trunkAllowsVlan } from './helpers.ts'
import type {
  DerivedEtherChannel,
  DerivedLinkStatus,
  DerivedStpSummary,
  DeviceState,
  InterfaceConfig,
  NetworkState,
} from '../types.ts'

function etherChannelCompatible(
  a: NonNullable<InterfaceConfig['channelGroup']>,
  b: NonNullable<InterfaceConfig['channelGroup']>,
): { ok: boolean; protocol: 'LACP' | 'PAgP' | 'On'; reason?: string } {
  const isLacp = (m: string) => m === 'active' || m === 'passive'
  const isPagp = (m: string) => m === 'desirable' || m === 'auto'

  if (a.mode === 'on' && b.mode === 'on') return { ok: true, protocol: 'On' }
  if (a.mode === 'on' || b.mode === 'on') {
    return {
      ok: false,
      protocol: 'On',
      reason: 'mode "on" does not negotiate with LACP/PAgP on the remote end',
    }
  }
  if (isLacp(a.mode) && isLacp(b.mode)) {
    if (a.mode === 'passive' && b.mode === 'passive') {
      return {
        ok: false,
        protocol: 'LACP',
        reason: 'both sides are passive (at least one must be active)',
      }
    }
    return { ok: true, protocol: 'LACP' }
  }
  if (isPagp(a.mode) && isPagp(b.mode)) {
    if (a.mode === 'auto' && b.mode === 'auto') {
      return {
        ok: false,
        protocol: 'PAgP',
        reason: 'both sides are auto (at least one must be desirable)',
      }
    }
    return { ok: true, protocol: 'PAgP' }
  }
  return {
    ok: false,
    protocol: isLacp(a.mode) ? 'LACP' : 'PAgP',
    reason: `incompatible protocol (${a.mode} vs ${b.mode})`,
  }
}

export function computeEtherChannels(
  network: NetworkState,
  links: Record<string, DerivedLinkStatus>,
): Record<string, DerivedEtherChannel[]> {
  const result: Record<string, DerivedEtherChannel[]> = {}
  for (const device of Object.values(network.devices)) {
    if (device.role !== 'switch') continue
    const groups = new Map<number, InterfaceConfig[]>()
    for (const iface of Object.values(device.interfaces)) {
      if (iface.channelGroup) {
        const list = groups.get(iface.channelGroup.id) ?? []
        list.push(iface)
        groups.set(iface.channelGroup.id, list)
      }
    }
    const channels: DerivedEtherChannel[] = []
    for (const [groupId, ifaces] of [...groups.entries()].sort((a, b) => a[0] - b[0])) {
      let protocol: 'LACP' | 'PAgP' | 'On' = 'LACP'
      let reason: string | undefined
      const members: { iface: string; flag: 'P' | 'I' | 'D' }[] = []

      for (const iface of ifaces) {
        const cg = iface.channelGroup!
        if (cg.mode === 'on') protocol = 'On'
        else if (cg.mode === 'desirable' || cg.mode === 'auto') protocol = 'PAgP'
        else protocol = 'LACP'

        const peer = peerOf(network, device.id, iface.name)
        if (!peer || !links[peer.link.id]?.up) {
          members.push({ iface: iface.name, flag: 'D' })
          continue
        }
        if (!peer.peerIface.channelGroup) {
          members.push({ iface: iface.name, flag: 'I' })
          reason = `${peer.peerDevice.hostname} ${peer.peerIface.name} has no channel-group configured`
          continue
        }
        const compat = etherChannelCompatible(cg, peer.peerIface.channelGroup)
        protocol = compat.protocol
        if (compat.ok) {
          members.push({ iface: iface.name, flag: 'P' })
        } else {
          members.push({ iface: iface.name, flag: 'I' })
          reason = compat.reason
        }
      }
      const up = members.some((m) => m.flag === 'P')
      channels.push({ groupId, protocol, up, members, reason })
    }
    result[device.id] = channels
  }
  return result
}

export function computeStp(
  network: NetworkState,
  links: Record<string, DerivedLinkStatus>,
  etherChannels?: Record<string, DerivedEtherChannel[]>,
): Record<string, DerivedStpSummary[]> {
  const switches = Object.values(network.devices).filter(
    (d) => d.role === 'switch' && d.stp,
  )
  const result: Record<string, DerivedStpSummary[]> = {}
  if (switches.length === 0) return result

  const channelsBySwitch = etherChannels ?? computeEtherChannels(network, links)

  const vlanIds = new Set<number>([1])
  for (const sw of switches) {
    for (const id of Object.keys(sw.vlans).map(Number)) vlanIds.add(id)
  }

  for (const sw of switches) result[sw.id] = []

  interface LogicalStpPort {
    readonly iface: string
    readonly peerDevice: DeviceState
    readonly peerPortName: string
    readonly cost: number
  }

  const bidOf = (sw: DeviceState, vlan: number) => {
    const prio = (sw.stp!.priorities[vlan] ?? 32768) + vlan
    return { prio, mac: sw.stp!.mac, text: `${prio}.${sw.stp!.mac}` }
  }

  const compareBid = (
    a: { prio: number; mac: string },
    b: { prio: number; mac: string },
  ): number => {
    if (a.prio !== b.prio) return a.prio - b.prio
    return a.mac.localeCompare(b.mac)
  }

  const buildLogicalPorts = (sw: DeviceState, vlan: number): LogicalStpPort[] => {
    const logical: LogicalStpPort[] = []
    const bundledIfaces = new Set<string>()
    const channels = ownGet(channelsBySwitch, sw.id) ?? []

    for (const ch of channels) {
      if (!ch.up) continue
      const activeMembers = ch.members.filter((m) => m.flag === 'P')
      if (activeMembers.length === 0) continue

      let bundlePeer: DeviceState | null = null
      let peerPortName: string | null = null
      for (const m of activeMembers) {
        const peer = peerOf(network, sw.id, m.iface)
        if (!peer || !ownGet(links, peer.link.id)?.up) continue
        if (peer.peerDevice.role !== 'switch') continue
        const iface = ownGet(sw.interfaces, m.iface)
        if (!iface) continue
        if (
          (iface.switchportMode ?? 'access') === 'trunk' &&
          (!trunkAllowsVlan(iface, vlan) || !trunkAllowsVlan(peer.peerIface, vlan))
        ) {
          continue
        }
        bundledIfaces.add(m.iface)
        if (!bundlePeer) {
          bundlePeer = peer.peerDevice
          const peerChannels = ownGet(channelsBySwitch, peer.peerDevice.id) ?? []
          const matchingPeerCh = peerChannels.find(
            (pc) =>
              pc.up &&
              pc.members.some(
                (pm) => pm.flag === 'P' && pm.iface === peer.peerIface.name,
              ),
          )
          peerPortName = matchingPeerCh
            ? `Port-channel${matchingPeerCh.groupId}`
            : peer.peerIface.name
        }
      }

      if (bundlePeer && peerPortName && ownHas(bundlePeer.vlans, vlan)) {
        const isGig = activeMembers.some((m) => m.iface.startsWith('Gigabit'))
        const cost = activeMembers.length >= 2 ? (isGig ? 3 : 12) : isGig ? 4 : 19
        logical.push({
          iface: `Port-channel${ch.groupId}`,
          peerDevice: bundlePeer,
          peerPortName,
          cost,
        })
      }
    }

    for (const iface of Object.values(sw.interfaces).sort((a, b) =>
      a.name.localeCompare(b.name),
    )) {
      if (
        iface.name.startsWith('Vlan') ||
        iface.name.startsWith('Loopback') ||
        iface.name.startsWith('Port-channel') ||
        bundledIfaces.has(iface.name)
      ) {
        continue
      }
      const peer = peerOf(network, sw.id, iface.name)
      if (!peer || !ownGet(links, peer.link.id)?.up) continue
      const cost = iface.name.startsWith('Gigabit') ? 4 : 19

      if (peer.peerDevice.role !== 'switch') {
        logical.push({
          iface: iface.name,
          peerDevice: peer.peerDevice,
          peerPortName: peer.peerIface.name,
          cost,
        })
        continue
      }
      if (!ownHas(peer.peerDevice.vlans, vlan)) continue
      if (
        (iface.switchportMode ?? 'access') === 'trunk' &&
        (!trunkAllowsVlan(iface, vlan) || !trunkAllowsVlan(peer.peerIface, vlan))
      ) {
        continue
      }

      const peerChannels = ownGet(channelsBySwitch, peer.peerDevice.id) ?? []
      const matchingPeerCh = peerChannels.find(
        (pc) =>
          pc.up &&
          pc.members.some((pm) => pm.flag === 'P' && pm.iface === peer.peerIface.name),
      )
      const peerPortName = matchingPeerCh
        ? `Port-channel${matchingPeerCh.groupId}`
        : peer.peerIface.name

      logical.push({
        iface: iface.name,
        peerDevice: peer.peerDevice,
        peerPortName,
        cost,
      })
    }

    return logical.sort((a, b) => a.iface.localeCompare(b.iface))
  }

  for (const vlan of [...vlanIds].sort((a, b) => a - b)) {
    const candidates = switches.filter((sw) => ownHas(sw.vlans, vlan))
    if (candidates.length === 0) continue

    const sorted = [...candidates].sort((a, b) =>
      compareBid(bidOf(a, vlan), bidOf(b, vlan)),
    )
    const root = sorted[0]!
    const rootBid = bidOf(root, vlan)

    const portsBySwitch = new Map<string, LogicalStpPort[]>()
    for (const sw of candidates) {
      portsBySwitch.set(sw.id, buildLogicalPorts(sw, vlan))
    }

    // Dijkstra from Root Bridge to compute shortest Root Path Cost and Root Port per switch
    interface BpduVector {
      readonly cost: number
      readonly senderBid: { readonly prio: number; readonly mac: string }
      readonly senderPort: string
      readonly localPort: string
    }

    const compareBpdu = (a: BpduVector, b: BpduVector): number => {
      if (a.cost !== b.cost) return a.cost - b.cost
      const bidCmp = compareBid(a.senderBid, b.senderBid)
      if (bidCmp !== 0) return bidCmp
      const spCmp = a.senderPort.localeCompare(b.senderPort)
      if (spCmp !== 0) return spCmp
      return a.localPort.localeCompare(b.localPort)
    }

    const rootCost = new Map<string, number>([[root.id, 0]])
    const bestRootBpdu = new Map<string, BpduVector>()
    const settled = new Set<string>()
    const candidateById = new Map(candidates.map((sw) => [sw.id, sw]))

    while (settled.size < rootCost.size) {
      let curId: string | null = null
      let curCost = Infinity
      for (const [id, c] of rootCost) {
        if (!settled.has(id) && c < curCost) {
          curCost = c
          curId = id
        }
      }
      if (curId === null) break
      settled.add(curId)

      const curSw = candidateById.get(curId)!
      const curBid = bidOf(curSw, vlan)

      for (const p of portsBySwitch.get(curId) ?? []) {
        if (p.peerDevice.role !== 'switch' || settled.has(p.peerDevice.id)) continue
        const peerPorts = portsBySwitch.get(p.peerDevice.id) ?? []
        const peerPort = peerPorts.find(
          (pp) => pp.peerDevice.id === curId && pp.iface === p.peerPortName,
        )
        if (!peerPort) continue

        const vec: BpduVector = {
          cost: curCost + peerPort.cost,
          senderBid: curBid,
          senderPort: p.iface,
          localPort: peerPort.iface,
        }
        const prev = bestRootBpdu.get(p.peerDevice.id)
        if (!prev || compareBpdu(vec, prev) < 0) {
          bestRootBpdu.set(p.peerDevice.id, vec)
          rootCost.set(p.peerDevice.id, vec.cost)
        }
      }
    }

    for (const sw of candidates) {
      const myBid = bidOf(sw, vlan)
      const isRoot = sw.id === root.id
      const myRootCost = rootCost.get(sw.id) ?? Infinity
      const myRootPort = bestRootBpdu.get(sw.id)?.localPort
      const ports: DerivedStpSummary['ports'] = []

      for (const p of portsBySwitch.get(sw.id) ?? []) {
        if (p.peerDevice.role !== 'switch') {
          ports.push({ iface: p.iface, role: 'Desg', state: 'FWD', cost: p.cost })
          continue
        }
        if (isRoot) {
          ports.push({ iface: p.iface, role: 'Desg', state: 'FWD', cost: p.cost })
          continue
        }
        if (p.iface === myRootPort) {
          ports.push({ iface: p.iface, role: 'Root', state: 'FWD', cost: p.cost })
          continue
        }

        const peerRootCost = rootCost.get(p.peerDevice.id) ?? Infinity
        const peerBid = bidOf(p.peerDevice, vlan)
        let iWin: boolean
        if (myRootCost !== peerRootCost) {
          iWin = myRootCost < peerRootCost
        } else {
          const bidCmp = compareBid(myBid, peerBid)
          iWin = bidCmp !== 0 ? bidCmp < 0 : p.iface.localeCompare(p.peerPortName) < 0
        }
        ports.push({
          iface: p.iface,
          role: iWin ? 'Desg' : 'Altn',
          state: iWin ? 'FWD' : 'BLK',
          cost: p.cost,
        })
      }

      result[sw.id]!.push({
        vlan,
        rootBridgeId: rootBid.text,
        rootDeviceId: root.id,
        isRoot,
        priority: myBid.prio,
        mac: myBid.mac,
        ports,
      })
    }
  }

  return result
}
