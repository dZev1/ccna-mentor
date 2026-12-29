use std::collections::{BTreeMap, HashSet};

use crate::engine::helpers::{is_interface_phys_up, ospfv3_router_id_of, router_id_of};
use crate::ios_names::{
    effective_link_local, ipv6_in_cidr, ipv6_network_of, is_ipv6_link_local, is_valid_ipv4,
    mask_to_prefix, matches_wildcard, network_of, same_subnet,
};
use crate::types::{
    DerivedLinkStatus, DerivedOspfNeighbor, DerivedRoute, DeviceRole, DeviceState, InterfaceConfig,
    Ipv6AddressEntry, NetworkState, OspfNeighborState, OspfNetworkType, RouteCode,
};

struct OspfEdge {
    a: String,
    b: String,
    next_hop_for_b: String,
    next_hop_for_a: String,
    iface_a: String,
    iface_b: String,
    cost_from_a: u32,
    cost_from_b: u32,
}

struct AdvertisedPrefix {
    network: String,
    prefix: u8,
    cost: u32,
}

struct ParentHop {
    next_hop_ip: String,
    out_if: String,
}

fn install_ospf_route(table: &mut Vec<DerivedRoute>, candidate: DerivedRoute) {
    let blocked_by_lower_ad = table.iter().any(|r| {
        r.network == candidate.network
            && r.prefix == candidate.prefix
            && (r.ad < 110 || (r.ad == 110 && r.code != RouteCode::O))
    });
    if blocked_by_lower_ad {
        return;
    }

    if let Some(existing) = table.iter_mut().find(|r| {
        r.network == candidate.network && r.prefix == candidate.prefix && r.code == RouteCode::O
    }) {
        if candidate.metric < existing.metric {
            *existing = candidate;
        }
        return;
    }

    table.push(candidate);
}

fn run_ospf_dijkstra(
    source_id: &str,
    advertised: &[AdvertisedPrefix],
    edges: &[OspfEdge],
    routes: &mut BTreeMap<String, Vec<DerivedRoute>>,
) {
    if advertised.is_empty() {
        return;
    }

    let mut best_dist: BTreeMap<String, u32> = BTreeMap::new();
    best_dist.insert(source_id.to_string(), 0);
    let mut best_parent: BTreeMap<String, ParentHop> = BTreeMap::new();
    let mut settled: HashSet<String> = HashSet::new();

    while settled.len() < best_dist.len() {
        let mut cur_id: Option<String> = None;
        let mut cur_metric = u32::MAX;
        for (id, &d) in &best_dist {
            if !settled.contains(id) && d < cur_metric {
                cur_metric = d;
                cur_id = Some(id.clone());
            }
        }
        let Some(cur_id) = cur_id else {
            break;
        };
        settled.insert(cur_id.clone());

        if cur_id != source_id {
            if let (Some(parent), Some(table)) = (best_parent.get(&cur_id), routes.get_mut(&cur_id))
            {
                for adv in advertised {
                    install_ospf_route(
                        table,
                        DerivedRoute {
                            code: RouteCode::O,
                            network: adv.network.clone(),
                            prefix: adv.prefix,
                            ad: 110,
                            metric: cur_metric.saturating_add(adv.cost),
                            next_hop: Some(parent.next_hop_ip.clone()),
                            out_interface: parent.out_if.clone(),
                        },
                    );
                }
            }
        }

        for edge in edges {
            let candidate_step = if edge.a == cur_id && !settled.contains(&edge.b) {
                Some((
                    edge.b.as_str(),
                    edge.next_hop_for_b.as_str(),
                    edge.iface_b.as_str(),
                    edge.cost_from_b,
                ))
            } else if edge.b == cur_id && !settled.contains(&edge.a) {
                Some((
                    edge.a.as_str(),
                    edge.next_hop_for_a.as_str(),
                    edge.iface_a.as_str(),
                    edge.cost_from_a,
                ))
            } else {
                None
            };

            let Some((next_id, next_hop_ip, out_if, edge_cost)) = candidate_step else {
                continue;
            };
            let candidate_dist = cur_metric.saturating_add(edge_cost);
            let is_better = best_dist
                .get(next_id)
                .is_none_or(|&prev| candidate_dist < prev);
            if is_better {
                best_dist.insert(next_id.to_string(), candidate_dist);
                best_parent.insert(
                    next_id.to_string(),
                    ParentHop {
                        next_hop_ip: next_hop_ip.to_string(),
                        out_if: out_if.to_string(),
                    },
                );
            }
        }
    }
}

fn ospf_area_for_interface(device: &DeviceState, iface: &InterfaceConfig) -> Option<u32> {
    let ospf = device.ospf.as_ref()?;
    if let Some(area) = iface.ospf_area {
        return Some(area);
    }
    let ip = iface.ip.as_deref()?;
    if ip.is_empty() {
        return None;
    }
    for stmt in &ospf.networks {
        if matches_wildcard(ip, &stmt.network, &stmt.wildcard) {
            return Some(stmt.area);
        }
    }
    None
}

fn resolve_out_interface(
    network: &NetworkState,
    links: &BTreeMap<String, DerivedLinkStatus>,
    device: &DeviceState,
    next_hop: &str,
) -> Option<String> {
    if let Some(direct) = device.interfaces.get(next_hop) {
        return (direct.admin_up && is_interface_phys_up(network, links, device, direct))
            .then(|| next_hop.to_string());
    }
    for iface in device.interfaces.values() {
        let (Some(ip), Some(mask)) = (iface.ip.as_deref(), iface.mask.as_deref()) else {
            continue;
        };
        if !iface.admin_up || ip.is_empty() || mask.is_empty() {
            continue;
        }
        if !is_interface_phys_up(network, links, device, iface) {
            continue;
        }
        if same_subnet(ip, mask, next_hop, mask) {
            return Some(iface.name.clone());
        }
    }
    None
}

pub fn compute_ospf_and_routes(
    network: &NetworkState,
    links: &BTreeMap<String, DerivedLinkStatus>,
) -> (
    BTreeMap<String, Vec<DerivedOspfNeighbor>>,
    BTreeMap<String, Vec<DerivedRoute>>,
) {
    let mut ospf_neighbors: BTreeMap<String, Vec<DerivedOspfNeighbor>> = BTreeMap::new();
    let mut routes: BTreeMap<String, Vec<DerivedRoute>> = BTreeMap::new();

    for device in network.devices.values() {
        ospf_neighbors.insert(device.id.clone(), Vec::new());
        let dev_routes = routes.entry(device.id.clone()).or_default();
        if device.role == DeviceRole::Pc {
            continue;
        }

        // Connected routes
        for iface in device.interfaces.values() {
            let (Some(ip), Some(mask)) = (iface.ip.as_deref(), iface.mask.as_deref()) else {
                continue;
            };
            if !iface.admin_up || ip.is_empty() || mask.is_empty() {
                continue;
            }
            if !is_interface_phys_up(network, links, device, iface) {
                continue;
            }
            let (Ok(net), Ok(prefix)) = (network_of(ip, mask), mask_to_prefix(mask)) else {
                continue;
            };
            dev_routes.push(DerivedRoute {
                code: RouteCode::C,
                network: net,
                prefix,
                ad: 0,
                metric: 0,
                next_hop: None,
                out_interface: iface.name.clone(),
            });
        }

        // Static routes
        for st in &device.static_routes {
            let (Ok(net), Ok(prefix)) =
                (network_of(&st.network, &st.mask), mask_to_prefix(&st.mask))
            else {
                continue;
            };
            let Some(out_if) = resolve_out_interface(network, links, device, &st.next_hop) else {
                continue;
            };
            let next_hop = is_valid_ipv4(&st.next_hop).then(|| st.next_hop.clone());
            dev_routes.push(DerivedRoute {
                code: RouteCode::S,
                network: net,
                prefix,
                ad: st.ad,
                metric: 0,
                next_hop,
                out_interface: out_if,
            });
        }
    }

    // OSPF adjacency check per link
    let mut full_links = Vec::new();

    for link in &network.links {
        if !links.get(&link.id).is_some_and(|l| l.up) {
            continue;
        }
        let (Some(dev_a), Some(dev_b)) = (
            network.devices.get(&link.a.device),
            network.devices.get(&link.b.device),
        ) else {
            continue;
        };
        let (Some(ospf_a), Some(ospf_b)) = (&dev_a.ospf, &dev_b.ospf) else {
            continue;
        };
        let (Some(if_a), Some(if_b)) = (
            dev_a.interfaces.get(&link.a.iface),
            dev_b.interfaces.get(&link.b.iface),
        ) else {
            continue;
        };
        let (Some(ip_a), Some(mask_a), Some(ip_b), Some(mask_b)) = (
            if_a.ip.as_deref(),
            if_a.mask.as_deref(),
            if_b.ip.as_deref(),
            if_b.mask.as_deref(),
        ) else {
            continue;
        };
        if ip_a.is_empty() || mask_a.is_empty() || ip_b.is_empty() || mask_b.is_empty() {
            continue;
        }
        if ip_a == ip_b || !same_subnet(ip_a, mask_a, ip_b, mask_b) {
            continue;
        }

        let (Some(area_a), Some(area_b)) = (
            ospf_area_for_interface(dev_a, if_a),
            ospf_area_for_interface(dev_b, if_b),
        ) else {
            continue;
        };

        if ospf_a.passive_interfaces.contains(&if_a.name)
            || ospf_b.passive_interfaces.contains(&if_b.name)
        {
            continue;
        }

        let rid_a = router_id_of(dev_a);
        let rid_b = router_id_of(dev_b);
        if rid_a == rid_b {
            continue;
        }

        let hello_a = if_a.ospf_hello_interval.unwrap_or(10);
        let hello_b = if_b.ospf_hello_interval.unwrap_or(10);
        let dead_a = if_a.ospf_dead_interval.unwrap_or(hello_a * 4);
        let dead_b = if_b.ospf_dead_interval.unwrap_or(hello_b * 4);
        let net_a = if_a.ospf_network_type.unwrap_or(OspfNetworkType::Broadcast);
        let net_b = if_b.ospf_network_type.unwrap_or(OspfNetworkType::Broadcast);

        if area_a != area_b || hello_a != hello_b || dead_a != dead_b || net_a != net_b {
            continue;
        }

        if if_a.mtu != if_b.mtu {
            ospf_neighbors
                .entry(dev_a.id.clone())
                .or_default()
                .push(DerivedOspfNeighbor {
                    neighbor_device_id: dev_b.id.clone(),
                    neighbor_router_id: rid_b.clone(),
                    neighbor_ip: ip_b.to_string(),
                    local_interface: if_a.name.clone(),
                    area: area_a,
                    state: OspfNeighborState::Exstart,
                    priority: if_b.ospf_priority.unwrap_or(1),
                    reason: Some(format!("MTU mismatch ({} vs {})", if_a.mtu, if_b.mtu)),
                });
            ospf_neighbors
                .entry(dev_b.id.clone())
                .or_default()
                .push(DerivedOspfNeighbor {
                    neighbor_device_id: dev_a.id.clone(),
                    neighbor_router_id: rid_a,
                    neighbor_ip: ip_a.to_string(),
                    local_interface: if_b.name.clone(),
                    area: area_b,
                    state: OspfNeighborState::Exstart,
                    priority: if_a.ospf_priority.unwrap_or(1),
                    reason: Some(format!("MTU mismatch ({} vs {})", if_b.mtu, if_a.mtu)),
                });
            continue;
        }

        ospf_neighbors
            .entry(dev_a.id.clone())
            .or_default()
            .push(DerivedOspfNeighbor {
                neighbor_device_id: dev_b.id.clone(),
                neighbor_router_id: rid_b,
                neighbor_ip: ip_b.to_string(),
                local_interface: if_a.name.clone(),
                area: area_a,
                state: OspfNeighborState::Full,
                priority: if_b.ospf_priority.unwrap_or(1),
                reason: None,
            });
        ospf_neighbors
            .entry(dev_b.id.clone())
            .or_default()
            .push(DerivedOspfNeighbor {
                neighbor_device_id: dev_a.id.clone(),
                neighbor_router_id: rid_a,
                neighbor_ip: ip_a.to_string(),
                local_interface: if_b.name.clone(),
                area: area_b,
                state: OspfNeighborState::Full,
                priority: if_a.ospf_priority.unwrap_or(1),
                reason: None,
            });

        full_links.push(OspfEdge {
            a: dev_a.id.clone(),
            b: dev_b.id.clone(),
            next_hop_for_b: ip_a.to_string(),
            next_hop_for_a: ip_b.to_string(),
            iface_a: if_a.name.clone(),
            iface_b: if_b.name.clone(),
            cost_from_a: if_a.ospf_cost.unwrap_or(1),
            cost_from_b: if_b.ospf_cost.unwrap_or(1),
        });
    }

    // Propagate OSPF routes via Dijkstra over FULL adjacencies
    for source in network.devices.values() {
        if source.ospf.is_none() {
            continue;
        }
        let mut advertised = Vec::new();
        for iface in source.interfaces.values() {
            let (Some(ip), Some(mask)) = (iface.ip.as_deref(), iface.mask.as_deref()) else {
                continue;
            };
            if !iface.admin_up || ip.is_empty() || mask.is_empty() {
                continue;
            }
            if !is_interface_phys_up(network, links, source, iface) {
                continue;
            }
            if ospf_area_for_interface(source, iface).is_none() {
                continue;
            }
            let (Ok(net), Ok(prefix)) = (network_of(ip, mask), mask_to_prefix(mask)) else {
                continue;
            };
            advertised.push(AdvertisedPrefix {
                network: net,
                prefix,
                cost: iface.ospf_cost.unwrap_or(1),
            });
        }
        run_ospf_dijkstra(&source.id, &advertised, &full_links, &mut routes);
    }

    (ospf_neighbors, routes)
}

fn resolve_ipv6_out_interface(
    network: &NetworkState,
    links: &BTreeMap<String, DerivedLinkStatus>,
    device: &DeviceState,
    next_hop: Option<&str>,
    out_interface: Option<&str>,
) -> Option<String> {
    if next_hop.is_some_and(is_ipv6_link_local) && out_interface.is_none() {
        return None;
    }
    if let Some(out_if) = out_interface {
        let iface = device.interfaces.get(out_if)?;
        return (iface.admin_up && is_interface_phys_up(network, links, device, iface))
            .then(|| out_if.to_string());
    }
    let next_hop = next_hop?;
    for iface in device.interfaces.values() {
        if !iface.admin_up || !is_interface_phys_up(network, links, device, iface) {
            continue;
        }
        for addr in &iface.ipv6_addresses {
            if let Ipv6AddressEntry::Global {
                address, prefix, ..
            } = addr
            {
                if ipv6_in_cidr(next_hop, address, *prefix) {
                    return Some(iface.name.clone());
                }
            }
        }
    }
    None
}

pub fn compute_ospfv3_and_ipv6_routes(
    network: &NetworkState,
    links: &BTreeMap<String, DerivedLinkStatus>,
) -> (
    BTreeMap<String, Vec<DerivedOspfNeighbor>>,
    BTreeMap<String, Vec<DerivedRoute>>,
) {
    let mut ospfv3_neighbors: BTreeMap<String, Vec<DerivedOspfNeighbor>> = BTreeMap::new();
    let mut ipv6_routes: BTreeMap<String, Vec<DerivedRoute>> = BTreeMap::new();

    for device in network.devices.values() {
        ospfv3_neighbors.insert(device.id.clone(), Vec::new());
        let dev_routes = ipv6_routes.entry(device.id.clone()).or_default();
        if device.role == DeviceRole::Pc {
            continue;
        }

        for iface in device.interfaces.values() {
            if !iface.admin_up || !is_interface_phys_up(network, links, device, iface) {
                continue;
            }
            for addr in &iface.ipv6_addresses {
                if let Ipv6AddressEntry::Global {
                    address, prefix, ..
                } = addr
                {
                    let Ok(net) = ipv6_network_of(address, *prefix) else {
                        continue;
                    };
                    dev_routes.push(DerivedRoute {
                        code: RouteCode::C,
                        network: net,
                        prefix: *prefix,
                        ad: 0,
                        metric: 0,
                        next_hop: None,
                        out_interface: iface.name.clone(),
                    });
                }
            }
        }

        for st in &device.ipv6_static_routes {
            let Some(out_if) = resolve_ipv6_out_interface(
                network,
                links,
                device,
                st.next_hop.as_deref(),
                st.out_interface.as_deref(),
            ) else {
                continue;
            };
            let Ok(net) = ipv6_network_of(&st.prefix, st.prefix_length) else {
                continue;
            };
            dev_routes.push(DerivedRoute {
                code: RouteCode::S,
                network: net,
                prefix: st.prefix_length,
                ad: st.ad,
                metric: 0,
                next_hop: st.next_hop.clone(),
                out_interface: out_if,
            });
        }
    }

    let mut full_links = Vec::new();

    for link in &network.links {
        if !links.get(&link.id).is_some_and(|l| l.up) {
            continue;
        }
        let (Some(dev_a), Some(dev_b)) = (
            network.devices.get(&link.a.device),
            network.devices.get(&link.b.device),
        ) else {
            continue;
        };
        if !dev_a.ipv6_unicast_routing || !dev_b.ipv6_unicast_routing {
            continue;
        }
        let (Some(v3_a), Some(v3_b)) = (&dev_a.ospfv3, &dev_b.ospfv3) else {
            continue;
        };
        let (Some(if_a), Some(if_b)) = (
            dev_a.interfaces.get(&link.a.iface),
            dev_b.interfaces.get(&link.b.iface),
        ) else {
            continue;
        };
        let (Some(if_v3_a), Some(if_v3_b)) = (if_a.ospfv3, if_b.ospfv3) else {
            continue;
        };
        if if_v3_a.process_id != v3_a.process_id || if_v3_b.process_id != v3_b.process_id {
            continue;
        }

        let (Some(ll_a), Some(ll_b)) = (effective_link_local(if_a), effective_link_local(if_b))
        else {
            continue;
        };
        if ll_a == ll_b {
            continue;
        }

        let (Some(rid_a), Some(rid_b)) = (ospfv3_router_id_of(dev_a), ospfv3_router_id_of(dev_b))
        else {
            continue;
        };
        if rid_a == rid_b {
            continue;
        }

        if v3_a.passive_interfaces.contains(&if_a.name)
            || v3_b.passive_interfaces.contains(&if_b.name)
        {
            continue;
        }

        if if_v3_a.area != if_v3_b.area {
            continue;
        }

        let hello_a = if_a.ospfv3_hello_interval.unwrap_or(10);
        let hello_b = if_b.ospfv3_hello_interval.unwrap_or(10);
        let dead_a = if_a.ospfv3_dead_interval.unwrap_or(hello_a * 4);
        let dead_b = if_b.ospfv3_dead_interval.unwrap_or(hello_b * 4);
        if hello_a != hello_b || dead_a != dead_b {
            continue;
        }

        let net_a = if_a
            .ospfv3_network_type
            .unwrap_or(OspfNetworkType::Broadcast);
        let net_b = if_b
            .ospfv3_network_type
            .unwrap_or(OspfNetworkType::Broadcast);
        if net_a != net_b {
            continue;
        }

        if if_a.mtu != if_b.mtu {
            ospfv3_neighbors
                .entry(dev_a.id.clone())
                .or_default()
                .push(DerivedOspfNeighbor {
                    neighbor_device_id: dev_b.id.clone(),
                    neighbor_router_id: rid_b.clone(),
                    neighbor_ip: ll_b.clone(),
                    local_interface: if_a.name.clone(),
                    area: if_v3_a.area,
                    state: OspfNeighborState::Exstart,
                    priority: if_b.ospfv3_priority.unwrap_or(1),
                    reason: Some(format!("MTU mismatch ({} vs {})", if_a.mtu, if_b.mtu)),
                });
            ospfv3_neighbors
                .entry(dev_b.id.clone())
                .or_default()
                .push(DerivedOspfNeighbor {
                    neighbor_device_id: dev_a.id.clone(),
                    neighbor_router_id: rid_a,
                    neighbor_ip: ll_a,
                    local_interface: if_b.name.clone(),
                    area: if_v3_b.area,
                    state: OspfNeighborState::Exstart,
                    priority: if_a.ospfv3_priority.unwrap_or(1),
                    reason: Some(format!("MTU mismatch ({} vs {})", if_b.mtu, if_a.mtu)),
                });
            continue;
        }

        ospfv3_neighbors
            .entry(dev_a.id.clone())
            .or_default()
            .push(DerivedOspfNeighbor {
                neighbor_device_id: dev_b.id.clone(),
                neighbor_router_id: rid_b,
                neighbor_ip: ll_b.clone(),
                local_interface: if_a.name.clone(),
                area: if_v3_a.area,
                state: OspfNeighborState::Full,
                priority: if_b.ospfv3_priority.unwrap_or(1),
                reason: None,
            });
        ospfv3_neighbors
            .entry(dev_b.id.clone())
            .or_default()
            .push(DerivedOspfNeighbor {
                neighbor_device_id: dev_a.id.clone(),
                neighbor_router_id: rid_a,
                neighbor_ip: ll_a.clone(),
                local_interface: if_b.name.clone(),
                area: if_v3_b.area,
                state: OspfNeighborState::Full,
                priority: if_a.ospfv3_priority.unwrap_or(1),
                reason: None,
            });

        full_links.push(OspfEdge {
            a: dev_a.id.clone(),
            b: dev_b.id.clone(),
            next_hop_for_b: ll_a,
            next_hop_for_a: ll_b,
            iface_a: if_a.name.clone(),
            iface_b: if_b.name.clone(),
            cost_from_a: if_a.ospfv3_cost.unwrap_or(1),
            cost_from_b: if_b.ospfv3_cost.unwrap_or(1),
        });
    }

    for source in network.devices.values() {
        let Some(v3) = &source.ospfv3 else {
            continue;
        };
        if !source.ipv6_unicast_routing {
            continue;
        }
        let mut advertised = Vec::new();
        for iface in source.interfaces.values() {
            if !iface.admin_up {
                continue;
            }
            let Some(if_v3) = iface.ospfv3 else {
                continue;
            };
            if if_v3.process_id != v3.process_id {
                continue;
            }
            if !is_interface_phys_up(network, links, source, iface) {
                continue;
            }
            let cost = iface.ospfv3_cost.unwrap_or(1);
            for addr in &iface.ipv6_addresses {
                if let Ipv6AddressEntry::Global {
                    address, prefix, ..
                } = addr
                {
                    let Ok(net) = ipv6_network_of(address, *prefix) else {
                        continue;
                    };
                    advertised.push(AdvertisedPrefix {
                        network: net,
                        prefix: *prefix,
                        cost,
                    });
                }
            }
        }
        run_ospf_dijkstra(&source.id, &advertised, &full_links, &mut ipv6_routes);
    }

    (ospfv3_neighbors, ipv6_routes)
}
