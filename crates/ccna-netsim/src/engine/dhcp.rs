use std::collections::{BTreeMap, HashSet};

use crate::engine::helpers::{find_device_by_ip, find_pc_gateway, has_route_to, AddressFamily};
use crate::ios_names::{int_to_ipv4, ipv4_to_int, mask_to_prefix, network_of};
use crate::types::{
    DerivedDhcpLease, DerivedLinkStatus, DerivedRoute, DeviceRole, DeviceState, DhcpPoolConfig,
    NetworkState, PcMode,
};

fn find_matching_pool<'a>(
    server: &'a DeviceState,
    lan_net: &str,
    lan_mask: &str,
) -> Option<&'a DhcpPoolConfig> {
    server.dhcp_pools.values().find(|p| {
        let (Some(net), Some(mask)) = (p.network.as_deref(), p.mask.as_deref()) else {
            return false;
        };
        if net.is_empty() || mask.is_empty() {
            return false;
        }
        mask == lan_mask && network_of(net, mask).is_ok_and(|n| n == lan_net)
    })
}

fn apipa_failure(reason: impl Into<String>) -> DerivedDhcpLease {
    DerivedDhcpLease {
        ok: false,
        ip: "169.254.10.20".to_string(),
        mask: "255.255.0.0".to_string(),
        gateway: None,
        dns: None,
        server_device_id: None,
        pool_name: None,
        reason: Some(reason.into()),
    }
}

pub fn compute_dhcp_leases(
    network: &NetworkState,
    links: &BTreeMap<String, DerivedLinkStatus>,
    routes: &BTreeMap<String, Vec<DerivedRoute>>,
) -> BTreeMap<String, DerivedDhcpLease> {
    let mut leases: BTreeMap<String, DerivedDhcpLease> = BTreeMap::new();
    let mut leased_by_server_subnet: BTreeMap<String, HashSet<u32>> = BTreeMap::new();

    for pc in network.devices.values() {
        if pc.role != DeviceRole::Pc {
            continue;
        }
        let Some(pc_cfg) = &pc.pc else {
            continue;
        };

        if pc_cfg.mode == PcMode::Static {
            let ok = pc_cfg.ip.as_deref().is_some_and(|s| !s.is_empty())
                && pc_cfg.mask.as_deref().is_some_and(|s| !s.is_empty());
            leases.insert(
                pc.id.clone(),
                DerivedDhcpLease {
                    ok,
                    ip: pc_cfg.ip.clone().unwrap_or_else(|| "0.0.0.0".to_string()),
                    mask: pc_cfg.mask.clone().unwrap_or_else(|| "0.0.0.0".to_string()),
                    gateway: pc_cfg.gateway.clone(),
                    dns: pc_cfg.dns.clone(),
                    server_device_id: None,
                    pool_name: None,
                    reason: None,
                },
            );
            continue;
        }

        let Some(gateway_info) = find_pc_gateway(network, links, &pc.id, AddressFamily::Ipv4)
        else {
            leases.insert(
                pc.id.clone(),
                apipa_failure("no connection to router/gateway on the LAN"),
            );
            continue;
        };

        let router = gateway_info.router;
        let router_iface = gateway_info.router_iface;
        let (Some(router_ip), Some(router_mask)) =
            (router_iface.ip.as_deref(), router_iface.mask.as_deref())
        else {
            leases.insert(
                pc.id.clone(),
                apipa_failure("router gateway interface has no IP address"),
            );
            continue;
        };
        if router_ip.is_empty() || router_mask.is_empty() {
            leases.insert(
                pc.id.clone(),
                apipa_failure("router gateway interface has no IP address"),
            );
            continue;
        }

        let Ok(lan_net) = network_of(router_ip, router_mask) else {
            leases.insert(
                pc.id.clone(),
                apipa_failure("router gateway interface has no IP address"),
            );
            continue;
        };
        let lan_mask = router_mask;

        // Check matching local DHCP pool on gateway router first, then relay via ip helper-address
        let mut server: Option<&DeviceState> = None;
        let mut pool = find_matching_pool(router, &lan_net, lan_mask);

        if pool.is_some() {
            server = Some(router);
        } else if let Some(target_ip) = router_iface.helper_address.as_deref() {
            if !target_ip.is_empty() {
                let candidate = find_device_by_ip(network, target_ip);
                let router_routes = routes.get(&router.id).map(Vec::as_slice).unwrap_or(&[]);
                let reachable = candidate.is_some_and(|cand| {
                    let cand_routes = routes.get(&cand.id).map(Vec::as_slice).unwrap_or(&[]);
                    has_route_to(router_routes, target_ip) && has_route_to(cand_routes, router_ip)
                });
                if let (Some(cand), true) = (candidate, reachable) {
                    server = Some(cand);
                    pool = find_matching_pool(cand, &lan_net, lan_mask);
                } else {
                    leases.insert(
                        pc.id.clone(),
                        apipa_failure(format!(
                            "ip helper-address {target_ip} unreachable or no DHCP server"
                        )),
                    );
                    continue;
                }
            }
        } else if !router.dhcp_pools.is_empty() {
            server = Some(router);
        }

        let Some(server) = server else {
            leases.insert(
                pc.id.clone(),
                apipa_failure("no local DHCP pool or ip helper-address configured"),
            );
            continue;
        };

        let Some(pool) = pool.filter(|p| {
            p.network.as_deref().is_some_and(|s| !s.is_empty())
                && p.mask.as_deref().is_some_and(|s| !s.is_empty())
        }) else {
            let prefix = mask_to_prefix(lan_mask).unwrap_or(0);
            leases.insert(
                pc.id.clone(),
                apipa_failure(format!(
                    "no DHCP pool on {} matches network {lan_net}/{prefix}",
                    server.hostname
                )),
            );
            continue;
        };

        let lease_key = format!("{}:{lan_net}:{lan_mask}", server.id);
        let used_ips = leased_by_server_subnet.entry(lease_key).or_default();

        let Some(allocated_ip) = pick_free_dhcp_ip(server, &lan_net, lan_mask, router_ip, used_ips)
        else {
            leases.insert(
                pc.id.clone(),
                apipa_failure(format!(
                    "pool \"{}\" is exhausted (all IPs excluded)",
                    pool.name
                )),
            );
            continue;
        };

        if let Ok(ip_int) = ipv4_to_int(&allocated_ip) {
            used_ips.insert(ip_int);
        }

        leases.insert(
            pc.id.clone(),
            DerivedDhcpLease {
                ok: true,
                ip: allocated_ip,
                mask: lan_mask.to_string(),
                gateway: pool
                    .default_router
                    .clone()
                    .or_else(|| Some(router_ip.to_string())),
                dns: pool.dns_server.clone(),
                server_device_id: Some(server.id.clone()),
                pool_name: Some(pool.name.clone()),
                reason: None,
            },
        );
    }

    leases
}

fn pick_free_dhcp_ip(
    server: &DeviceState,
    lan_net: &str,
    lan_mask: &str,
    router_ip: &str,
    used_ips: &HashSet<u32>,
) -> Option<String> {
    let prefix = mask_to_prefix(lan_mask).ok()?;
    let size = 1u64 << (32 - prefix);
    let base = ipv4_to_int(lan_net).ok()?;
    let router_int = ipv4_to_int(router_ip).ok()?;

    let excluded_ranges: Vec<(u32, u32)> = server
        .dhcp_excluded
        .iter()
        .filter_map(|ex| {
            let start = ipv4_to_int(&ex.start).ok()?;
            let end = match ex.end.as_deref() {
                Some(e) if !e.is_empty() => ipv4_to_int(e).ok()?,
                _ => start,
            };
            Some((start, end))
        })
        .collect();

    let is_excluded = |ip_int: u32| -> bool {
        if ip_int == router_int || used_ips.contains(&ip_int) {
            return true;
        }
        excluded_ranges
            .iter()
            .any(|&(start, end)| ip_int >= start && ip_int <= end)
    };

    for offset in 1..size.saturating_sub(1) {
        let candidate = base.wrapping_add(offset as u32);
        if !is_excluded(candidate) {
            return Some(int_to_ipv4(candidate));
        }
    }
    None
}
