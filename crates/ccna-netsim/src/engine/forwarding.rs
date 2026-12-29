use std::collections::{BTreeMap, HashSet, VecDeque};

use serde::{Deserialize, Serialize};

use crate::engine::helpers::{
    find_pc_gateway, is_interface_phys_up, longest_ipv6_prefix_route, longest_prefix_route,
    peer_of, trunk_allows_vlan, AddressFamily, PcGatewayInfo,
};
use crate::engine::recompute_topology;
use crate::ios_names::{
    effective_link_local, is_ipv6_link_local, is_valid_ipv6, mask_to_prefix, matches_wildcard,
    normalize_ipv6, same_ipv6_subnet, same_subnet,
};
use crate::types::{
    AclAction, AclConfig, AclKind, AclProtocol, DerivedLinkStatus, DerivedNetwork, DeviceRole,
    DeviceState, InterfaceConfig, Ipv6AddressEntry, NatDirection, NatTranslation, NetworkState,
    PacketProtocol, RouteCode, SwitchportMode,
};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PacketTraceOptions {
    pub protocol: PacketProtocol,
    pub dst_port: Option<u16>,
}

impl Default for PacketTraceOptions {
    fn default() -> Self {
        Self {
            protocol: PacketProtocol::Icmp,
            dst_port: None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PacketTraceResult {
    pub reachable: bool,
    pub hops: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub nat_translated: Option<bool>,
}

fn protocol_matches(acl_proto: AclProtocol, pkt_proto: PacketProtocol) -> bool {
    match acl_proto {
        AclProtocol::Ip => true,
        AclProtocol::Icmp => pkt_proto == PacketProtocol::Icmp,
        AclProtocol::Tcp => pkt_proto == PacketProtocol::Tcp,
        AclProtocol::Udp => pkt_proto == PacketProtocol::Udp,
    }
}

fn evaluate_acl(
    acl: &mut AclConfig,
    src_ip: &str,
    dst_ip: &str,
    protocol: PacketProtocol,
    dst_port: Option<u16>,
) -> bool {
    for entry in &mut acl.entries {
        if acl.kind == AclKind::Standard {
            if matches_wildcard(src_ip, &entry.src, &entry.src_wildcard) {
                entry.hits += 1;
                return entry.action == AclAction::Permit;
            }
        } else {
            let proto_match = protocol_matches(entry.protocol, protocol);
            let src_match = matches_wildcard(src_ip, &entry.src, &entry.src_wildcard);
            let dst_match = matches_wildcard(
                dst_ip,
                entry.dst.as_deref().unwrap_or("0.0.0.0"),
                entry.dst_wildcard.as_deref().unwrap_or("255.255.255.255"),
            );
            let port_match = entry.dst_port.is_none() || entry.dst_port == dst_port;
            if proto_match && src_match && dst_match && port_match {
                entry.hits += 1;
                return entry.action == AclAction::Permit;
            }
        }
    }
    false // implicit deny
}

fn can_reach_l2_pc(
    network: &NetworkState,
    links: &BTreeMap<String, DerivedLinkStatus>,
    from_pc_id: &str,
    to_pc_id: &str,
) -> bool {
    let (Some(from_pc), Some(to_pc)) = (
        network.devices.get(from_pc_id),
        network.devices.get(to_pc_id),
    ) else {
        return false;
    };
    let (Some(from_if), Some(to_if)) = (
        from_pc.interfaces.values().next(),
        to_pc.interfaces.values().next(),
    ) else {
        return false;
    };

    let (Some(start_hop), Some(end_hop)) = (
        peer_of(network, from_pc_id, &from_if.name),
        peer_of(network, to_pc_id, &to_if.name),
    ) else {
        return false;
    };
    if !links.get(&start_hop.link.id).is_some_and(|l| l.up)
        || !links.get(&end_hop.link.id).is_some_and(|l| l.up)
    {
        return false;
    }
    if start_hop.peer_device.role != DeviceRole::Switch
        || end_hop.peer_device.role != DeviceRole::Switch
    {
        return false;
    }

    let vlan = start_hop.peer_iface.access_vlan.unwrap_or(1);
    if end_hop.peer_iface.access_vlan.unwrap_or(1) != vlan {
        return false;
    }
    if !start_hop.peer_device.vlans.contains_key(&vlan) {
        return false;
    }
    if start_hop.peer_device.id == end_hop.peer_device.id {
        return true;
    }

    let mut visited = HashSet::new();
    visited.insert(start_hop.peer_device.id.clone());
    let mut queue = VecDeque::new();
    queue.push_back(start_hop.peer_device.id.clone());

    while let Some(sw_id) = queue.pop_front() {
        let Some(sw) = network.devices.get(&sw_id) else {
            continue;
        };
        if !sw.vlans.contains_key(&vlan) {
            continue;
        }
        for iface in sw.interfaces.values() {
            if iface.name.starts_with("Vlan") || iface.name.starts_with("Loopback") {
                continue;
            }
            let Some(peer) = peer_of(network, &sw_id, &iface.name) else {
                continue;
            };
            if !links.get(&peer.link.id).is_some_and(|l| l.up) {
                continue;
            }
            if peer.peer_device.role != DeviceRole::Switch || visited.contains(&peer.peer_device.id)
            {
                continue;
            }
            let mode_a = iface.switchport_mode.unwrap_or(SwitchportMode::Access);
            let mode_b = peer
                .peer_iface
                .switchport_mode
                .unwrap_or(SwitchportMode::Access);
            let passes = if mode_a == SwitchportMode::Trunk && mode_b == SwitchportMode::Trunk {
                iface.trunk_native_vlan.unwrap_or(1)
                    == peer.peer_iface.trunk_native_vlan.unwrap_or(1)
                    && trunk_allows_vlan(iface, vlan)
                    && trunk_allows_vlan(peer.peer_iface, vlan)
            } else {
                mode_a == SwitchportMode::Access
                    && mode_b == SwitchportMode::Access
                    && iface.access_vlan.unwrap_or(1) == vlan
                    && peer.peer_iface.access_vlan.unwrap_or(1) == vlan
            };
            if !passes {
                continue;
            }
            if peer.peer_device.id == end_hop.peer_device.id {
                return true;
            }
            visited.insert(peer.peer_device.id.clone());
            queue.push_back(peer.peer_device.id.clone());
        }
    }

    false
}

fn validate_pc_ipv4_gateway(
    pc: &DeviceState,
    ip: &str,
    mask: &str,
    gateway: Option<&str>,
    gw: &PcGatewayInfo<'_>,
    is_destination: bool,
) -> Option<String> {
    let prefix = mask_to_prefix(mask).unwrap_or(0);
    let gateway = match gateway {
        Some(g) if !g.is_empty() => g,
        _ => {
            return Some(if is_destination {
                format!("{} has no default gateway configured", pc.hostname)
            } else {
                "PC has no default gateway configured".to_string()
            });
        }
    };

    let gw_ip = gw.router_iface.ip.as_deref();
    let gw_mask = gw.router_iface.mask.as_deref();
    let in_subnet = match (gw_ip, gw_mask) {
        (Some(gi), Some(gm)) if !gi.is_empty() && !gm.is_empty() => same_subnet(ip, mask, gi, gm),
        _ => false,
    };
    if !in_subnet {
        let shown_gw = gw_ip.unwrap_or("?");
        return Some(if is_destination {
            format!(
                "gateway {shown_gw} is outside {} subnet ({ip}/{prefix})",
                pc.hostname
            )
        } else {
            format!("gateway {shown_gw} is outside host subnet ({ip}/{prefix})")
        });
    }

    let gw_ip_str = gw_ip.expect("checked in_subnet");
    if gateway != gw_ip_str {
        return Some(if is_destination {
            format!(
                "{} default gateway ({gateway}) does not match {gw_ip_str}",
                pc.hostname
            )
        } else {
            format!("default gateway {gateway} does not match {gw_ip_str}")
        });
    }

    None
}

fn validate_pc_ipv6_gateway(
    pc: &DeviceState,
    src_ip: &str,
    src_prefix: u8,
    gw: &PcGatewayInfo<'_>,
    is_destination: bool,
) -> Option<String> {
    let raw_gw = pc
        .pc
        .as_ref()
        .and_then(|p| p.ipv6_gateway.as_deref())
        .filter(|s| !s.is_empty());
    let Some(raw_gw) = raw_gw else {
        return Some(if is_destination {
            format!("{} has no IPv6 default gateway configured", pc.hostname)
        } else {
            "PC has no IPv6 default gateway configured".to_string()
        });
    };

    let pc_gw = normalize_ipv6(raw_gw).unwrap_or_else(|_| raw_gw.to_string());
    let Some(gw_ll) = effective_link_local(gw.router_iface) else {
        return Some(format!(
            "gateway interface {} on {} does not have IPv6 enabled",
            gw.router_iface.name, gw.router.hostname
        ));
    };

    let gw_globals: Vec<(&str, u8)> = gw
        .router_iface
        .ipv6_addresses
        .iter()
        .filter_map(|a| match a {
            Ipv6AddressEntry::Global {
                address, prefix, ..
            } => Some((address.as_str(), *prefix)),
            Ipv6AddressEntry::LinkLocal { .. } => None,
        })
        .collect();

    if is_ipv6_link_local(&pc_gw) {
        if pc_gw != gw_ll {
            return Some(if is_destination {
                format!(
                    "{} IPv6 default gateway ({pc_gw}) does not match link-local {gw_ll}",
                    pc.hostname
                )
            } else {
                format!("IPv6 default gateway {pc_gw} does not match link-local {gw_ll}")
            });
        }
        if !gw_globals.is_empty()
            && !gw_globals
                .iter()
                .any(|&(addr, pfx)| same_ipv6_subnet(src_ip, src_prefix, addr, pfx))
        {
            return Some(format!(
                "global prefix on {} does not match {src_ip}/{src_prefix}",
                gw.router_iface.name
            ));
        }
        return None;
    }

    let subnet_match = gw_globals
        .iter()
        .find(|&&(addr, pfx)| same_ipv6_subnet(src_ip, src_prefix, addr, pfx));
    let Some(&(match_addr, _)) = subnet_match else {
        return Some(if is_destination {
            format!(
                "gateway {pc_gw} is outside {} subnet ({src_ip}/{src_prefix})",
                pc.hostname
            )
        } else {
            format!("gateway {pc_gw} is outside host subnet ({src_ip}/{src_prefix})")
        });
    };
    if match_addr != pc_gw {
        return Some(if is_destination {
            format!(
                "{} IPv6 default gateway ({pc_gw}) does not match {match_addr}",
                pc.hostname
            )
        } else {
            format!("IPv6 default gateway {pc_gw} does not match {match_addr}")
        });
    }

    None
}

fn fail_trace(hops: Vec<String>, reason: impl Into<String>) -> PacketTraceResult {
    PacketTraceResult {
        reachable: false,
        hops,
        reason: Some(reason.into()),
        nat_translated: None,
    }
}

pub fn simulate_packet(
    network: &mut NetworkState,
    from_device_id: &str,
    dst_ip: &str,
    options: PacketTraceOptions,
) -> PacketTraceResult {
    let derived = recompute_topology(network);
    if dst_ip.contains(':') {
        if !is_valid_ipv6(dst_ip) {
            return fail_trace(Vec::new(), "invalid IPv6 address");
        }
        let normalized = normalize_ipv6(dst_ip).expect("validated IPv6");
        return simulate_ipv6_packet(network, &derived, from_device_id, &normalized);
    }

    let protocol = options.protocol;
    let Some(from_role) = network.devices.get(from_device_id).map(|d| d.role) else {
        return fail_trace(Vec::new(), "source device does not exist");
    };

    let src_ip: String;
    let mut current_router_id: String;
    let mut ingress_iface_name: Option<String> = None;
    let mut hops: Vec<String> = Vec::new();

    if from_role == DeviceRole::Pc {
        let Some(lease) = derived.dhcp_leases.get(from_device_id) else {
            return fail_trace(Vec::new(), "PC has no IP address configured");
        };
        if !lease.ok {
            return fail_trace(
                Vec::new(),
                lease
                    .reason
                    .clone()
                    .unwrap_or_else(|| "PC has no IP address configured".to_string()),
            );
        }
        src_ip = lease.ip.clone();

        // Same-subnet L2 PC-to-PC reachability (works even without a router)
        let dst_pc_id = network
            .devices
            .values()
            .find(|d| {
                d.role == DeviceRole::Pc
                    && d.id != from_device_id
                    && derived
                        .dhcp_leases
                        .get(&d.id)
                        .is_some_and(|l| l.ok && l.ip == dst_ip)
            })
            .map(|d| d.id.clone());

        if let Some(dst_pc_id) = dst_pc_id {
            let dst_mask = &derived.dhcp_leases[&dst_pc_id].mask;
            if same_subnet(&src_ip, &lease.mask, dst_ip, dst_mask) {
                if can_reach_l2_pc(network, &derived.links, from_device_id, &dst_pc_id) {
                    return PacketTraceResult {
                        reachable: true,
                        hops: vec![dst_ip.to_string()],
                        reason: None,
                        nat_translated: None,
                    };
                }
                return fail_trace(
                    Vec::new(),
                    "no Layer 2 connectivity between hosts (check VLANs / trunk / native VLAN)",
                );
            }
        }

        if lease.gateway.as_deref().is_none_or(str::is_empty) {
            return fail_trace(Vec::new(), "PC has no default gateway configured");
        }
        let Some(gw) =
            find_pc_gateway(network, &derived.links, from_device_id, AddressFamily::Ipv4)
        else {
            return fail_trace(Vec::new(), "no L2 link to gateway");
        };
        let from_dev = &network.devices[from_device_id];
        if let Some(err) = validate_pc_ipv4_gateway(
            from_dev,
            &src_ip,
            &lease.mask,
            lease.gateway.as_deref(),
            &gw,
            false,
        ) {
            return fail_trace(Vec::new(), err);
        }

        current_router_id = gw.router.id.clone();
        ingress_iface_name = Some(gw.router_iface.name.clone());
    } else {
        let from_dev = &network.devices[from_device_id];
        let from_routes = derived
            .routes
            .get(from_device_id)
            .map(Vec::as_slice)
            .unwrap_or(&[]);
        let init_route = longest_prefix_route(from_routes, dst_ip);
        let route_out_ip = init_route
            .and_then(|r| from_dev.interfaces.get(&r.out_interface))
            .filter(|i| {
                i.admin_up
                    && i.ip.as_deref().is_some_and(|s| !s.is_empty())
                    && is_interface_phys_up(network, &derived.links, from_dev, i)
            })
            .and_then(|i| i.ip.clone());
        let first_phys_up = from_dev
            .interfaces
            .values()
            .find(|i| {
                i.admin_up
                    && i.ip.as_deref().is_some_and(|s| !s.is_empty())
                    && is_interface_phys_up(network, &derived.links, from_dev, i)
            })
            .and_then(|i| i.ip.clone());
        let first_admin_up = from_dev
            .interfaces
            .values()
            .find(|i| i.admin_up && i.ip.as_deref().is_some_and(|s| !s.is_empty()))
            .and_then(|i| i.ip.clone());

        let Some(chosen_ip) = route_out_ip.or(first_phys_up).or(first_admin_up) else {
            return fail_trace(Vec::new(), "no active IP interface");
        };
        src_ip = chosen_ip;
        current_router_id = from_device_id.to_string();
    }

    let mut effective_src_ip = src_ip;
    let mut nat_translated = false;
    let mut visited_routers: HashSet<String> = HashSet::new();

    for _ttl in 0..16 {
        if !visited_routers.insert(current_router_id.clone()) {
            return fail_trace(hops, "routing loop detected");
        }

        // Check inbound ACL on ingress interface
        if let Some(in_if_name) = ingress_iface_name.as_deref() {
            let acl_in_id = network
                .devices
                .get(&current_router_id)
                .and_then(|d| d.interfaces.get(in_if_name))
                .and_then(|i| i.access_group_in.clone());
            if let Some(acl_id) = acl_in_id {
                let router = network.devices.get_mut(&current_router_id).unwrap();
                let hostname = router.hostname.clone();
                if let Some(acl) = router.acls.get_mut(&acl_id) {
                    if !evaluate_acl(acl, &effective_src_ip, dst_ip, protocol, options.dst_port) {
                        return fail_trace(
                            hops,
                            format!("blocked by ACL {acl_id} (in) on {hostname} {in_if_name}"),
                        );
                    }
                }
            }
        }

        // Is destination an IP on current router?
        let is_local_match = network.devices[&current_router_id]
            .interfaces
            .values()
            .any(|i| i.admin_up && i.ip.as_deref() == Some(dst_ip));
        if is_local_match {
            hops.push(dst_ip.to_string());
            if current_router_id != from_device_id {
                let cur_routes = derived
                    .routes
                    .get(&current_router_id)
                    .map(Vec::as_slice)
                    .unwrap_or(&[]);
                if longest_prefix_route(cur_routes, &effective_src_ip).is_none() {
                    let hostname = &network.devices[&current_router_id].hostname;
                    return fail_trace(
                        hops,
                        format!("{hostname} has no return route to {effective_src_ip}"),
                    );
                }
            }
            return PacketTraceResult {
                reachable: true,
                hops,
                reason: None,
                nat_translated: Some(nat_translated),
            };
        }

        // Lookup route on current router
        let cur_routes = derived
            .routes
            .get(&current_router_id)
            .map(Vec::as_slice)
            .unwrap_or(&[]);
        let Some(route) = longest_prefix_route(cur_routes, dst_ip) else {
            let hostname = &network.devices[&current_router_id].hostname;
            return fail_trace(hops, format!("{hostname} has no route to {dst_ip}"));
        };

        let out_if_name = route.out_interface.clone();
        let (out_admin_up, acl_out_id, out_nat_dir, out_ip) = {
            let cur_dev = &network.devices[&current_router_id];
            match cur_dev.interfaces.get(&out_if_name) {
                Some(oif) => (
                    oif.admin_up,
                    oif.access_group_out.clone(),
                    oif.nat_direction,
                    oif.ip.clone(),
                ),
                None => (false, None, None, None),
            }
        };
        if !out_admin_up {
            let hostname = &network.devices[&current_router_id].hostname;
            return fail_trace(
                hops,
                format!("outbound interface {out_if_name} is down on {hostname}"),
            );
        }

        // Check outbound ACL
        if let Some(acl_id) = acl_out_id {
            let router = network.devices.get_mut(&current_router_id).unwrap();
            let hostname = router.hostname.clone();
            if let Some(acl) = router.acls.get_mut(&acl_id) {
                if !evaluate_acl(acl, &effective_src_ip, dst_ip, protocol, options.dst_port) {
                    return fail_trace(
                        hops,
                        format!("blocked by ACL {acl_id} (out) on {hostname} {out_if_name}"),
                    );
                }
            }
        }

        // Check NAT overload translation (inside -> outside)
        let ingress_is_inside = ingress_iface_name.as_deref().is_some_and(|in_name| {
            network.devices[&current_router_id]
                .interfaces
                .get(in_name)
                .is_some_and(|i| i.nat_direction == Some(NatDirection::Inside))
        });
        let nat_acl_id = network.devices[&current_router_id]
            .nat_overload
            .as_ref()
            .filter(|nat| {
                ingress_is_inside
                    && out_nat_dir == Some(NatDirection::Outside)
                    && nat.out_interface == out_if_name
                    && out_ip.as_deref().is_some_and(|s| !s.is_empty())
            })
            .map(|nat| nat.acl.clone());

        if let (Some(nat_acl_id), Some(out_ip_str)) = (nat_acl_id, out_ip.as_deref()) {
            let matched = {
                let router = network.devices.get_mut(&current_router_id).unwrap();
                router.acls.get_mut(&nat_acl_id).is_some_and(|acl| {
                    evaluate_acl(acl, &effective_src_ip, dst_ip, protocol, options.dst_port)
                })
            };
            if matched {
                let port = 1024 + (network.nat_translations.len() % 50000);
                network.nat_translations.push(NatTranslation {
                    protocol,
                    inside_local: format!("{effective_src_ip}:{port}"),
                    inside_global: format!("{out_ip_str}:{port}"),
                    outside_local: dst_ip.to_string(),
                    outside_global: dst_ip.to_string(),
                });
                effective_src_ip = out_ip_str.to_string();
                nat_translated = true;
            }
        }

        // If connected route, check if destination is a PC on this LAN/VLAN
        if route.code == RouteCode::C {
            let dst_pc_id = network
                .devices
                .values()
                .find(|d| {
                    d.role == DeviceRole::Pc
                        && derived
                            .dhcp_leases
                            .get(&d.id)
                            .is_some_and(|l| l.ok && l.ip == dst_ip)
                })
                .map(|d| d.id.clone());

            if let Some(dst_pc_id) = dst_pc_id {
                if let Some(dst_gw) =
                    find_pc_gateway(network, &derived.links, &dst_pc_id, AddressFamily::Ipv4)
                {
                    if dst_gw.router.id == current_router_id
                        && dst_gw.router_iface.name == out_if_name
                    {
                        if current_router_id != from_device_id {
                            let cur_routes = derived
                                .routes
                                .get(&current_router_id)
                                .map(Vec::as_slice)
                                .unwrap_or(&[]);
                            if longest_prefix_route(cur_routes, &effective_src_ip).is_none() {
                                let hostname = &network.devices[&current_router_id].hostname;
                                return fail_trace(
                                    hops,
                                    format!("{hostname} has no return route to {effective_src_ip}"),
                                );
                            }
                        }
                        let dst_lease = &derived.dhcp_leases[&dst_pc_id];
                        let dst_pc = &network.devices[&dst_pc_id];
                        if current_router_id != from_device_id
                            || !same_subnet(
                                &effective_src_ip,
                                &dst_lease.mask,
                                &dst_lease.ip,
                                &dst_lease.mask,
                            )
                        {
                            if let Some(err) = validate_pc_ipv4_gateway(
                                dst_pc,
                                &dst_lease.ip,
                                &dst_lease.mask,
                                dst_lease.gateway.as_deref(),
                                &dst_gw,
                                true,
                            ) {
                                return fail_trace(hops, err);
                            }
                        }
                        hops.push(dst_ip.to_string());
                        return PacketTraceResult {
                            reachable: true,
                            hops,
                            reason: None,
                            nat_translated: Some(nat_translated),
                        };
                    }
                }
            }
        }

        // Forward to next-hop router
        let target_hop_ip = route.next_hop.as_deref().unwrap_or(dst_ip);
        let parent_out_name = out_if_name.split('.').next().unwrap_or(&out_if_name);
        let cur_hostname = network.devices[&current_router_id].hostname.clone();

        let Some(peer) = peer_of(network, &current_router_id, parent_out_name) else {
            return fail_trace(
                hops,
                format!("link down on {cur_hostname} {parent_out_name}"),
            );
        };
        if !derived.links.get(&peer.link.id).is_some_and(|l| l.up) {
            return fail_trace(
                hops,
                format!("link down on {cur_hostname} {parent_out_name}"),
            );
        }
        if peer.peer_device.role != DeviceRole::Router {
            return fail_trace(
                hops,
                format!("destination {dst_ip} unreachable from {cur_hostname}"),
            );
        }
        if route.next_hop.is_some() && peer.peer_iface.ip.as_deref() != Some(target_hop_ip) {
            return fail_trace(
                hops,
                format!(
                    "next-hop {target_hop_ip} did not respond to ARP on {cur_hostname} {out_if_name}"
                ),
            );
        }
        if let Some(out_ip_str) = out_ip.as_deref() {
            if !out_ip_str.is_empty() && peer.peer_iface.ip.as_deref() == Some(out_ip_str) {
                return fail_trace(
                    hops,
                    format!(
                        "duplicate IP {out_ip_str} between {cur_hostname} and {}",
                        peer.peer_device.hostname
                    ),
                );
            }
        }

        let hop_label = peer
            .peer_iface
            .ip
            .clone()
            .unwrap_or_else(|| peer.peer_device.hostname.clone());
        let next_router_id = peer.peer_device.id.clone();
        let next_ingress_name = peer.peer_iface.name.clone();

        hops.push(hop_label);
        current_router_id = next_router_id;
        ingress_iface_name = Some(next_ingress_name);
    }

    fail_trace(hops, "TTL exceeded")
}

fn iface_has_ipv6(iface: &InterfaceConfig, addr: &str) -> bool {
    let has_configured = iface.ipv6_addresses.iter().any(|a| match a {
        Ipv6AddressEntry::Global { address, .. } | Ipv6AddressEntry::LinkLocal { address } => {
            address == addr
        }
    });
    if has_configured {
        return true;
    }
    effective_link_local(iface).as_deref() == Some(addr)
}

fn simulate_ipv6_packet(
    network: &NetworkState,
    derived: &DerivedNetwork,
    from_device_id: &str,
    dst_ip: &str,
) -> PacketTraceResult {
    let Some(from_dev) = network.devices.get(from_device_id) else {
        return fail_trace(Vec::new(), "source device does not exist");
    };

    let src_ip: String;
    let mut current_router: &DeviceState;
    let mut hops: Vec<String> = Vec::new();

    if from_dev.role == DeviceRole::Pc {
        let Some(pc_cfg) = &from_dev.pc else {
            return fail_trace(Vec::new(), "PC has no IPv6 address configured");
        };
        let (Some(raw_ipv6), Some(src_prefix)) = (pc_cfg.ipv6.as_deref(), pc_cfg.ipv6_prefix)
        else {
            return fail_trace(Vec::new(), "PC has no IPv6 address configured");
        };
        if raw_ipv6.is_empty() {
            return fail_trace(Vec::new(), "PC has no IPv6 address configured");
        }
        src_ip = normalize_ipv6(raw_ipv6).unwrap_or_else(|_| raw_ipv6.to_string());

        let dst_pc = network.devices.values().find(|d| {
            d.role == DeviceRole::Pc
                && d.id != from_dev.id
                && d.pc.as_ref().is_some_and(|p| {
                    p.ipv6_prefix.is_some()
                        && p.ipv6
                            .as_deref()
                            .and_then(|v| normalize_ipv6(v).ok())
                            .as_deref()
                            == Some(dst_ip)
                })
        });
        if let Some(dst_pc) = dst_pc {
            let dst_prefix = dst_pc.pc.as_ref().unwrap().ipv6_prefix.unwrap();
            if same_ipv6_subnet(&src_ip, src_prefix, dst_ip, dst_prefix) {
                if can_reach_l2_pc(network, &derived.links, &from_dev.id, &dst_pc.id) {
                    return PacketTraceResult {
                        reachable: true,
                        hops: vec![dst_ip.to_string()],
                        reason: None,
                        nat_translated: None,
                    };
                }
                return fail_trace(
                    Vec::new(),
                    "no Layer 2 connectivity between hosts (check VLANs / trunk / native VLAN)",
                );
            }
        }

        let Some(gw) = find_pc_gateway(network, &derived.links, &from_dev.id, AddressFamily::Ipv6)
        else {
            if pc_cfg.ipv6_gateway.as_deref().is_none_or(str::is_empty) {
                return fail_trace(Vec::new(), "PC has no IPv6 default gateway configured");
            }
            return fail_trace(Vec::new(), "no L2 link to IPv6 gateway");
        };
        if let Some(err) = validate_pc_ipv6_gateway(from_dev, &src_ip, src_prefix, &gw, false) {
            return fail_trace(Vec::new(), err);
        }

        current_router = gw.router;
    } else {
        let mut picked: Option<String> = None;
        let from_routes = derived
            .ipv6_routes
            .get(&from_dev.id)
            .map(Vec::as_slice)
            .unwrap_or(&[]);
        if let Some(init_route) = longest_ipv6_prefix_route(from_routes, dst_ip) {
            if let Some(route_out_if) = from_dev.interfaces.get(&init_route.out_interface) {
                if route_out_if.admin_up
                    && is_interface_phys_up(network, &derived.links, from_dev, route_out_if)
                {
                    picked = route_out_if.ipv6_addresses.iter().find_map(|a| match a {
                        Ipv6AddressEntry::Global { address, .. } => Some(address.clone()),
                        Ipv6AddressEntry::LinkLocal { .. } => None,
                    });
                }
            }
        }
        if picked.is_none() {
            for iface in from_dev.interfaces.values() {
                if !iface.admin_up
                    || !is_interface_phys_up(network, &derived.links, from_dev, iface)
                {
                    continue;
                }
                if let Some(g) = iface.ipv6_addresses.iter().find_map(|a| match a {
                    Ipv6AddressEntry::Global { address, .. } => Some(address.clone()),
                    Ipv6AddressEntry::LinkLocal { .. } => None,
                }) {
                    picked = Some(g);
                    break;
                }
            }
        }
        if picked.is_none() {
            for iface in from_dev.interfaces.values() {
                if !iface.admin_up {
                    continue;
                }
                if let Some(g) = iface.ipv6_addresses.iter().find_map(|a| match a {
                    Ipv6AddressEntry::Global { address, .. } => Some(address.clone()),
                    Ipv6AddressEntry::LinkLocal { .. } => None,
                }) {
                    picked = Some(g);
                    break;
                }
            }
        }
        if picked.is_none() {
            for iface in from_dev.interfaces.values() {
                if !iface.admin_up {
                    continue;
                }
                if let Some(ll) = effective_link_local(iface) {
                    picked = Some(ll);
                    break;
                }
            }
        }
        let Some(chosen) = picked else {
            return fail_trace(Vec::new(), "no active IPv6 interface");
        };
        src_ip = chosen;
        current_router = from_dev;
    }

    let mut visited_routers: HashSet<&str> = HashSet::new();

    for ttl in 0..16 {
        if !visited_routers.insert(current_router.id.as_str()) {
            return fail_trace(hops, "IPv6 routing loop detected");
        }

        let local_match = current_router.interfaces.values().any(|i| {
            if !i.admin_up {
                return false;
            }
            if ttl > 0 && is_ipv6_link_local(dst_ip) {
                return false;
            }
            iface_has_ipv6(i, dst_ip)
        });
        if local_match {
            hops.push(dst_ip.to_string());
            if current_router.id != from_dev.id && !is_ipv6_link_local(&src_ip) {
                let cur_routes = derived
                    .ipv6_routes
                    .get(&current_router.id)
                    .map(Vec::as_slice)
                    .unwrap_or(&[]);
                let Some(return_route) = longest_ipv6_prefix_route(cur_routes, &src_ip) else {
                    return fail_trace(
                        hops,
                        format!(
                            "{} has no return route to {src_ip}",
                            current_router.hostname
                        ),
                    );
                };
                if return_route.code != RouteCode::C && !current_router.ipv6_unicast_routing {
                    return fail_trace(
                        hops,
                        format!(
                            "{} does not have ipv6 unicast-routing enabled",
                            current_router.hostname
                        ),
                    );
                }
            }
            return PacketTraceResult {
                reachable: true,
                hops,
                reason: None,
                nat_translated: None,
            };
        }

        let cur_routes = derived
            .ipv6_routes
            .get(&current_router.id)
            .map(Vec::as_slice)
            .unwrap_or(&[]);
        let Some(route) = longest_ipv6_prefix_route(cur_routes, dst_ip) else {
            return fail_trace(
                hops,
                format!("{} has no IPv6 route to {dst_ip}", current_router.hostname),
            );
        };

        if (current_router.id != from_dev.id || route.code != RouteCode::C)
            && !current_router.ipv6_unicast_routing
        {
            return fail_trace(
                hops,
                format!(
                    "{} does not have ipv6 unicast-routing enabled",
                    current_router.hostname
                ),
            );
        }

        let Some(out_iface) = current_router.interfaces.get(&route.out_interface) else {
            return fail_trace(
                hops,
                format!(
                    "outbound interface {} is down on {}",
                    route.out_interface, current_router.hostname
                ),
            );
        };
        if !out_iface.admin_up {
            return fail_trace(
                hops,
                format!(
                    "outbound interface {} is down on {}",
                    route.out_interface, current_router.hostname
                ),
            );
        }

        if route.code == RouteCode::C {
            let dst_pc = network.devices.values().find(|d| {
                d.role == DeviceRole::Pc
                    && d.pc.as_ref().is_some_and(|p| {
                        p.ipv6
                            .as_deref()
                            .and_then(|v| normalize_ipv6(v).ok())
                            .as_deref()
                            == Some(dst_ip)
                    })
            });
            if let Some(dst_pc) = dst_pc {
                if let Some(dst_gw) =
                    find_pc_gateway(network, &derived.links, &dst_pc.id, AddressFamily::Ipv6)
                {
                    if dst_gw.router.id == current_router.id
                        && dst_gw.router_iface.name == out_iface.name
                    {
                        if current_router.id != from_dev.id && !is_ipv6_link_local(&src_ip) {
                            let Some(return_route) = longest_ipv6_prefix_route(cur_routes, &src_ip)
                            else {
                                return fail_trace(
                                    hops,
                                    format!(
                                        "{} has no return route to {src_ip}",
                                        current_router.hostname
                                    ),
                                );
                            };
                            if return_route.code != RouteCode::C
                                && !current_router.ipv6_unicast_routing
                            {
                                return fail_trace(
                                    hops,
                                    format!(
                                        "{} does not have ipv6 unicast-routing enabled",
                                        current_router.hostname
                                    ),
                                );
                            }
                        }
                        if let Some(dst_prefix) = dst_pc.pc.as_ref().and_then(|p| p.ipv6_prefix) {
                            if current_router.id != from_dev.id
                                || !same_ipv6_subnet(&src_ip, dst_prefix, dst_ip, dst_prefix)
                            {
                                if let Some(err) = validate_pc_ipv6_gateway(
                                    dst_pc, dst_ip, dst_prefix, &dst_gw, true,
                                ) {
                                    return fail_trace(hops, err);
                                }
                            }
                        }
                        hops.push(dst_ip.to_string());
                        return PacketTraceResult {
                            reachable: true,
                            hops,
                            reason: None,
                            nat_translated: None,
                        };
                    }
                }
            }
        }

        let parent_out_name = out_iface.name.split('.').next().unwrap_or(&out_iface.name);
        let Some(peer) = peer_of(network, &current_router.id, parent_out_name) else {
            return fail_trace(
                hops,
                format!("link down on {} {parent_out_name}", current_router.hostname),
            );
        };
        if !derived.links.get(&peer.link.id).is_some_and(|l| l.up) {
            return fail_trace(
                hops,
                format!("link down on {} {parent_out_name}", current_router.hostname),
            );
        }
        if peer.peer_device.role != DeviceRole::Router {
            return fail_trace(
                hops,
                format!(
                    "destination {dst_ip} unreachable from {}",
                    current_router.hostname
                ),
            );
        }

        let Some(peer_ll) = effective_link_local(peer.peer_iface) else {
            return fail_trace(
                hops,
                format!(
                    "{} {} does not have IPv6 enabled",
                    peer.peer_device.hostname, peer.peer_iface.name
                ),
            );
        };

        if let Some(nh) = route.next_hop.as_deref() {
            if !iface_has_ipv6(peer.peer_iface, nh) {
                return fail_trace(
                    hops,
                    format!(
                        "next-hop {nh} did not respond to NDP on {} {}",
                        current_router.hostname, out_iface.name
                    ),
                );
            }
        }

        hops.push(route.next_hop.clone().unwrap_or(peer_ll));
        current_router = peer.peer_device;
    }

    fail_trace(hops, "Hop Limit exceeded")
}
