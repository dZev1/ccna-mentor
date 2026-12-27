import type { DerivedLinkStatus, DerivedNetwork, NetworkState } from '../types.ts'
import { computeDhcpLeases } from './dhcp.ts'
import { evaluateLink } from './helpers.ts'
import { computeOspfAndRoutes, computeOspfv3AndIpv6Routes } from './ospf.ts'
import { computeEtherChannels, computeStp } from './stp.ts'

export {
  longestIpv6PrefixRoute,
  longestPrefixRoute,
  ospfv3RouterIdOf,
} from './helpers.ts'
export { simulatePacket, type PacketTraceResult } from './forwarding.ts'

export function recomputeTopology(network: NetworkState): DerivedNetwork {
  const links: Record<string, DerivedLinkStatus> = {}
  for (const link of network.links) {
    links[link.id] = evaluateLink(network, link)
  }
  const etherChannels = computeEtherChannels(network, links)
  const stp = computeStp(network, links, etherChannels)
  const { ospfNeighbors, routes } = computeOspfAndRoutes(network, links)
  const { ospfv3Neighbors, ipv6Routes } = computeOspfv3AndIpv6Routes(network, links)
  const dhcpLeases = computeDhcpLeases(network, links, routes)

  return {
    links,
    ospfNeighbors,
    routes,
    ospfv3Neighbors,
    ipv6Routes,
    etherChannels,
    stp,
    dhcpLeases,
  }
}
