use std::collections::{BTreeMap, HashSet, VecDeque};

use crate::ios_names::{effective_link_local, ip_in_cidr, ipv4_to_int, ipv6_in_cidr};
use crate::types::{
    DerivedLinkStatus, DerivedRoute, DeviceRole, DeviceState, InterfaceConfig, NetworkState,
    SwitchportMode, TopologyLink,
};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AddressFamily {
    Ipv4,
    Ipv6,
}

pub struct PeerInfo<'a> {
    pub link: &'a TopologyLink,
    pub peer_device: &'a DeviceState,
    pub peer_iface: &'a InterfaceConfig,
}

pub struct PcGatewayInfo<'a> {
    pub router: &'a DeviceState,
    pub router_iface: &'a InterfaceConfig,
    pub vlan: u16,
}

fn highest_ipv4_router_id(device: &DeviceState) -> Option<String> {
    let mut best_loop: Option<(u32, &str)> = None;
    let mut best_phys: Option<(u32, &str)> = None;

    for iface in device.interfaces.values() {
        let Some(ip) = iface.ip.as_deref() else {
            continue;
        };
        if !iface.admin_up || ip.is_empty() {
            continue;
        }
        let Ok(num) = ipv4_to_int(ip) else {
            continue;
        };
        if iface.name.starts_with("Loopback") {
            if best_loop.is_none_or(|(best, _)| num > best) {
                best_loop = Some((num, ip));
            }
        } else if best_phys.is_none_or(|(best, _)| num > best) {
            best_phys = Some((num, ip));
        }
    }

    best_loop.or(best_phys).map(|(_, ip)| ip.to_string())
}

pub fn router_id_of(device: &DeviceState) -> String {
    device
        .ospf
        .as_ref()
        .and_then(|o| o.router_id.clone())
        .or_else(|| highest_ipv4_router_id(device))
        .unwrap_or_else(|| "0.0.0.1".to_string())
}

pub fn ospfv3_router_id_of(device: &DeviceState) -> Option<String> {
    device
        .ospfv3
        .as_ref()
        .and_then(|o| o.router_id.clone())
        .or_else(|| highest_ipv4_router_id(device))
}

pub fn is_interface_phys_up(
    network: &NetworkState,
    links: &BTreeMap<String, DerivedLinkStatus>,
    device: &DeviceState,
    iface: &InterfaceConfig,
) -> bool {
    let is_subif = iface.name.contains('.');
    let is_virtual =
        iface.name.starts_with("Loopback") || iface.name.starts_with("Vlan") || is_subif;
    let parent_name = if is_subif {
        iface.name.split('.').next().unwrap_or(&iface.name)
    } else {
        &iface.name
    };
    let peer = peer_of(network, &device.id, parent_name);
    let link_up = match peer {
        None => true,
        Some(p) => links.get(&p.link.id).is_some_and(|l| l.up),
    };

    if is_virtual {
        if is_subif {
            device
                .interfaces
                .get(parent_name)
                .is_some_and(|p| p.admin_up)
                && link_up
        } else {
            true
        }
    } else {
        link_up
    }
}

pub fn evaluate_link(network: &NetworkState, link: &TopologyLink) -> DerivedLinkStatus {
    let dev_a = network.devices.get(&link.a.device);
    let dev_b = network.devices.get(&link.b.device);
    let if_a = dev_a.and_then(|d| d.interfaces.get(&link.a.iface));
    let if_b = dev_b.and_then(|d| d.interfaces.get(&link.b.iface));

    let (Some(dev_a), Some(dev_b), Some(if_a), Some(if_b)) = (dev_a, dev_b, if_a, if_b) else {
        return DerivedLinkStatus {
            link_id: link.id.clone(),
            up: false,
            issues: vec!["interface not found".to_string()],
        };
    };

    let mut issues = Vec::new();
    if !if_a.admin_up {
        issues.push(format!("{} {} is shutdown", dev_a.hostname, if_a.name));
    }
    if !if_b.admin_up {
        issues.push(format!("{} {} is shutdown", dev_b.hostname, if_b.name));
    }

    if dev_a.role == DeviceRole::Switch && dev_b.role == DeviceRole::Switch {
        let mode_a = if_a.switchport_mode.unwrap_or(SwitchportMode::Access);
        let mode_b = if_b.switchport_mode.unwrap_or(SwitchportMode::Access);
        if mode_a != mode_b {
            issues.push(format!("switchport mode mismatch ({mode_a} vs {mode_b})"));
        } else if mode_a == SwitchportMode::Trunk {
            let nat_a = if_a.trunk_native_vlan.unwrap_or(1);
            let nat_b = if_b.trunk_native_vlan.unwrap_or(1);
            if nat_a != nat_b {
                issues.push(format!("native VLAN mismatch ({nat_a} vs {nat_b})"));
            }
        }
    }

    if dev_a.role == DeviceRole::Router && dev_b.role == DeviceRole::Router {
        if let (Some(ip_a), Some(ip_b)) = (if_a.ip.as_deref(), if_b.ip.as_deref()) {
            if !ip_a.is_empty() && ip_a == ip_b {
                issues.push(format!("duplicate IP {ip_a} on link"));
            }
        }
    }

    let up = if_a.admin_up && if_b.admin_up;
    DerivedLinkStatus {
        link_id: link.id.clone(),
        up,
        issues,
    }
}

pub fn peer_of<'a>(
    network: &'a NetworkState,
    device_id: &str,
    iface_name: &str,
) -> Option<PeerInfo<'a>> {
    for link in &network.links {
        if link.a.device == device_id && link.a.iface == iface_name {
            if let Some(peer_device) = network.devices.get(&link.b.device) {
                if let Some(peer_iface) = peer_device.interfaces.get(&link.b.iface) {
                    return Some(PeerInfo {
                        link,
                        peer_device,
                        peer_iface,
                    });
                }
            }
        }
        if link.b.device == device_id && link.b.iface == iface_name {
            if let Some(peer_device) = network.devices.get(&link.a.device) {
                if let Some(peer_iface) = peer_device.interfaces.get(&link.a.iface) {
                    return Some(PeerInfo {
                        link,
                        peer_device,
                        peer_iface,
                    });
                }
            }
        }
    }
    None
}

pub fn find_device_by_ip<'a>(network: &'a NetworkState, ip: &str) -> Option<&'a DeviceState> {
    for dev in network.devices.values() {
        for iface in dev.interfaces.values() {
            if iface.admin_up && iface.ip.as_deref() == Some(ip) {
                return Some(dev);
            }
        }
    }
    None
}

pub fn has_route_to(device_routes: &[DerivedRoute], dst_ip: &str) -> bool {
    longest_prefix_route(device_routes, dst_ip).is_some()
}

pub fn longest_prefix_route<'a>(
    device_routes: &'a [DerivedRoute],
    dst_ip: &str,
) -> Option<&'a DerivedRoute> {
    let mut best: Option<&DerivedRoute> = None;
    for route in device_routes {
        if !ip_in_cidr(dst_ip, &route.network, route.prefix) {
            continue;
        }
        if best.is_none_or(|b| {
            route.prefix > b.prefix || (route.prefix == b.prefix && route.ad < b.ad)
        }) {
            best = Some(route);
        }
    }
    best
}

pub fn longest_ipv6_prefix_route<'a>(
    device_routes: &'a [DerivedRoute],
    dst_ip: &str,
) -> Option<&'a DerivedRoute> {
    let mut best: Option<&DerivedRoute> = None;
    for route in device_routes {
        if !ipv6_in_cidr(dst_ip, &route.network, route.prefix) {
            continue;
        }
        if best.is_none_or(|b| {
            route.prefix > b.prefix || (route.prefix == b.prefix && route.ad < b.ad)
        }) {
            best = Some(route);
        }
    }
    best
}

fn has_family_address(iface: &InterfaceConfig, family: AddressFamily) -> bool {
    match family {
        AddressFamily::Ipv6 => effective_link_local(iface).is_some(),
        AddressFamily::Ipv4 => {
            iface.ip.as_deref().is_some_and(|s| !s.is_empty())
                && iface.mask.as_deref().is_some_and(|s| !s.is_empty())
        }
    }
}

pub fn trunk_allows_vlan(iface: &InterfaceConfig, vlan: u16) -> bool {
    if iface.switchport_mode.unwrap_or(SwitchportMode::Access) != SwitchportMode::Trunk {
        return false;
    }
    match &iface.trunk_allowed_vlans {
        None => true,
        Some(allowed) => allowed.contains(&vlan),
    }
}

pub fn find_pc_gateway<'a>(
    network: &'a NetworkState,
    links: &BTreeMap<String, DerivedLinkStatus>,
    pc_id: &str,
    family: AddressFamily,
) -> Option<PcGatewayInfo<'a>> {
    let pc = network.devices.get(pc_id)?;
    let pc_if = pc.interfaces.values().next()?;
    let first_hop = peer_of(network, pc_id, &pc_if.name)?;
    if !links.get(&first_hop.link.id).is_some_and(|l| l.up) {
        return None;
    }

    if first_hop.peer_device.role == DeviceRole::Router {
        return Some(PcGatewayInfo {
            router: first_hop.peer_device,
            router_iface: first_hop.peer_iface,
            vlan: 1,
        });
    }

    if first_hop.peer_device.role == DeviceRole::Switch {
        let vlan = first_hop.peer_iface.access_vlan.unwrap_or(1);
        if !first_hop.peer_device.vlans.contains_key(&vlan) {
            return None;
        }
        return bfs_router_for_vlan(network, links, &first_hop.peer_device.id, vlan, family);
    }

    None
}

fn bfs_router_for_vlan<'a>(
    network: &'a NetworkState,
    links: &BTreeMap<String, DerivedLinkStatus>,
    start_switch_id: &str,
    vlan: u16,
    family: AddressFamily,
) -> Option<PcGatewayInfo<'a>> {
    let mut visited = HashSet::new();
    visited.insert(start_switch_id.to_string());
    let mut queue = VecDeque::new();
    queue.push_back(start_switch_id.to_string());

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

            let mode = iface.switchport_mode.unwrap_or(SwitchportMode::Access);
            let carries_vlan = (mode == SwitchportMode::Access
                && iface.access_vlan.unwrap_or(1) == vlan)
                || (mode == SwitchportMode::Trunk && trunk_allows_vlan(iface, vlan));
            if !carries_vlan {
                continue;
            }

            if peer.peer_device.role == DeviceRole::Router {
                if mode == SwitchportMode::Trunk {
                    let subif_prefix = format!("{}.", peer.peer_iface.name);
                    if let Some(subif) = peer.peer_device.interfaces.values().find(|ri| {
                        ri.name.starts_with(&subif_prefix)
                            && ri.encapsulation_dot1q == Some(vlan)
                            && ri.admin_up
                            && has_family_address(ri, family)
                    }) {
                        return Some(PcGatewayInfo {
                            router: peer.peer_device,
                            router_iface: subif,
                            vlan,
                        });
                    }
                    if iface.trunk_native_vlan.unwrap_or(1) == vlan
                        && has_family_address(peer.peer_iface, family)
                    {
                        return Some(PcGatewayInfo {
                            router: peer.peer_device,
                            router_iface: peer.peer_iface,
                            vlan,
                        });
                    }
                } else if has_family_address(peer.peer_iface, family) {
                    return Some(PcGatewayInfo {
                        router: peer.peer_device,
                        router_iface: peer.peer_iface,
                        vlan,
                    });
                }
            } else if peer.peer_device.role == DeviceRole::Switch
                && !visited.contains(&peer.peer_device.id)
            {
                let peer_mode = peer
                    .peer_iface
                    .switchport_mode
                    .unwrap_or(SwitchportMode::Access);
                if mode == SwitchportMode::Trunk && peer_mode == SwitchportMode::Trunk {
                    let nat_a = iface.trunk_native_vlan.unwrap_or(1);
                    let nat_b = peer.peer_iface.trunk_native_vlan.unwrap_or(1);
                    if nat_a != nat_b {
                        continue;
                    }
                    if !trunk_allows_vlan(peer.peer_iface, vlan) {
                        continue;
                    }
                    visited.insert(peer.peer_device.id.clone());
                    queue.push_back(peer.peer_device.id.clone());
                } else if mode == SwitchportMode::Access
                    && peer_mode == SwitchportMode::Access
                    && peer.peer_iface.access_vlan.unwrap_or(1) == vlan
                {
                    visited.insert(peer.peer_device.id.clone());
                    queue.push_back(peer.peer_device.id.clone());
                }
            }
        }
    }

    None
}
