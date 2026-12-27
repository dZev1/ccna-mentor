import { intToIpv4, ipv4ToInt, maskToPrefix, networkOf } from '../ios-names.ts'
import { ownGet } from '../own.ts'
import type {
  DerivedDhcpLease,
  DerivedLinkStatus,
  DerivedRoute,
  DeviceState,
  DhcpPoolConfig,
  NetworkState,
} from '../types.ts'
import { findDeviceByIp, findPcGateway, hasRouteTo } from './helpers.ts'

function findMatchingPool(
  server: DeviceState,
  lanNet: string,
  lanMask: string,
): DhcpPoolConfig | undefined {
  return Object.values(server.dhcpPools).find(
    (p) =>
      p.network &&
      p.mask &&
      networkOf(p.network, p.mask) === lanNet &&
      p.mask === lanMask,
  )
}

export function computeDhcpLeases(
  network: NetworkState,
  links: Record<string, DerivedLinkStatus>,
  routes: Record<string, DerivedRoute[]>,
): Record<string, DerivedDhcpLease> {
  const leases: Record<string, DerivedDhcpLease> = {}
  const leasedByServerSubnet = new Map<string, Set<number>>()

  for (const pc of Object.values(network.devices)) {
    if (pc.role !== 'pc' || !pc.pc) continue
    if (pc.pc.mode === 'static') {
      leases[pc.id] = {
        ok: Boolean(pc.pc.ip && pc.pc.mask),
        ip: pc.pc.ip ?? '0.0.0.0',
        mask: pc.pc.mask ?? '0.0.0.0',
        gateway: pc.pc.gateway,
        dns: pc.pc.dns,
      }
      continue
    }

    const gatewayInfo = findPcGateway(network, links, pc.id)
    if (!gatewayInfo) {
      leases[pc.id] = {
        ok: false,
        ip: '169.254.10.20',
        mask: '255.255.0.0',
        reason: 'no connection to router/gateway on the LAN',
      }
      continue
    }

    const { router, routerIface } = gatewayInfo
    if (!routerIface.ip || !routerIface.mask) {
      leases[pc.id] = {
        ok: false,
        ip: '169.254.10.20',
        mask: '255.255.0.0',
        reason: 'router gateway interface has no IP address',
      }
      continue
    }

    const lanNet = networkOf(routerIface.ip, routerIface.mask)
    const lanMask = routerIface.mask

    // Check matching local DHCP pool on gateway router first, then relay via ip helper-address
    let server: DeviceState | null = null
    let pool: DhcpPoolConfig | undefined = findMatchingPool(router, lanNet, lanMask)

    if (pool) {
      server = router
    } else if (routerIface.helperAddress) {
      const targetIp = routerIface.helperAddress
      const candidate = findDeviceByIp(network, targetIp)
      if (
        candidate &&
        hasRouteTo(ownGet(routes, router.id) ?? [], targetIp) &&
        hasRouteTo(ownGet(routes, candidate.id) ?? [], routerIface.ip)
      ) {
        server = candidate
        pool = findMatchingPool(candidate, lanNet, lanMask)
      } else {
        leases[pc.id] = {
          ok: false,
          ip: '169.254.10.20',
          mask: '255.255.0.0',
          reason: `ip helper-address ${targetIp} unreachable or no DHCP server`,
        }
        continue
      }
    } else if (Object.keys(router.dhcpPools).length > 0) {
      server = router
    }

    if (!server) {
      leases[pc.id] = {
        ok: false,
        ip: '169.254.10.20',
        mask: '255.255.0.0',
        reason: 'no local DHCP pool or ip helper-address configured',
      }
      continue
    }

    if (!pool || !pool.network || !pool.mask) {
      leases[pc.id] = {
        ok: false,
        ip: '169.254.10.20',
        mask: '255.255.0.0',
        reason: `no DHCP pool on ${server.hostname} matches network ${lanNet}/${maskToPrefix(lanMask)}`,
      }
      continue
    }

    const leaseKey = `${server.id}:${lanNet}:${lanMask}`
    let usedIps = leasedByServerSubnet.get(leaseKey)
    if (!usedIps) {
      usedIps = new Set<number>()
      leasedByServerSubnet.set(leaseKey, usedIps)
    }

    const allocatedIp = pickFreeDhcpIp(server, lanNet, lanMask, routerIface.ip, usedIps)
    if (!allocatedIp) {
      leases[pc.id] = {
        ok: false,
        ip: '169.254.10.20',
        mask: '255.255.0.0',
        reason: `pool "${pool.name}" is exhausted (all IPs excluded)`,
      }
      continue
    }

    usedIps.add(ipv4ToInt(allocatedIp))
    leases[pc.id] = {
      ok: true,
      ip: allocatedIp,
      mask: lanMask,
      gateway: pool.defaultRouter ?? routerIface.ip,
      dns: pool.dnsServer,
      serverDeviceId: server.id,
      poolName: pool.name,
    }
  }

  return leases
}

function pickFreeDhcpIp(
  server: DeviceState,
  lanNet: string,
  lanMask: string,
  routerIp: string,
  usedIps: ReadonlySet<number>,
): string | null {
  const prefix = maskToPrefix(lanMask)
  const size = 2 ** (32 - prefix)
  const base = ipv4ToInt(lanNet)
  const routerInt = ipv4ToInt(routerIp)

  const isExcluded = (ipInt: number): boolean => {
    if (ipInt === routerInt || usedIps.has(ipInt)) return true
    for (const ex of server.dhcpExcluded) {
      const start = ipv4ToInt(ex.start)
      const end = ex.end ? ipv4ToInt(ex.end) : start
      if (ipInt >= start && ipInt <= end) return true
    }
    return false
  }

  for (let offset = 1; offset < size - 1; offset += 1) {
    const candidate = (base + offset) >>> 0
    if (!isExcluded(candidate)) return intToIpv4(candidate)
  }
  return null
}
