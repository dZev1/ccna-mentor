use std::cmp::Ordering;
use std::collections::{BTreeMap, BTreeSet, HashSet};

use crate::engine::helpers::{peer_of, trunk_allows_vlan};
use crate::types::{
    ChannelGroupConfig, DerivedEtherChannel, DerivedEtherChannelMember, DerivedLinkStatus,
    DerivedStpPort, DerivedStpSummary, DeviceRole, DeviceState, EtherChannelMemberFlag,
    EtherChannelMode, EtherChannelProtocol, InterfaceConfig, NetworkState, StpPortRole,
    StpPortState, SwitchportMode,
};

struct CompatResult {
    ok: bool,
    protocol: EtherChannelProtocol,
    reason: Option<String>,
}

fn is_lacp(mode: EtherChannelMode) -> bool {
    matches!(mode, EtherChannelMode::Active | EtherChannelMode::Passive)
}

fn is_pagp(mode: EtherChannelMode) -> bool {
    matches!(mode, EtherChannelMode::Desirable | EtherChannelMode::Auto)
}

fn ether_channel_compatible(a: &ChannelGroupConfig, b: &ChannelGroupConfig) -> CompatResult {
    if a.mode == EtherChannelMode::On && b.mode == EtherChannelMode::On {
        return CompatResult {
            ok: true,
            protocol: EtherChannelProtocol::On,
            reason: None,
        };
    }
    if a.mode == EtherChannelMode::On || b.mode == EtherChannelMode::On {
        return CompatResult {
            ok: false,
            protocol: EtherChannelProtocol::On,
            reason: Some(
                "mode \"on\" does not negotiate with LACP/PAgP on the remote end".to_string(),
            ),
        };
    }
    if is_lacp(a.mode) && is_lacp(b.mode) {
        if a.mode == EtherChannelMode::Passive && b.mode == EtherChannelMode::Passive {
            return CompatResult {
                ok: false,
                protocol: EtherChannelProtocol::Lacp,
                reason: Some("both sides are passive (at least one must be active)".to_string()),
            };
        }
        return CompatResult {
            ok: true,
            protocol: EtherChannelProtocol::Lacp,
            reason: None,
        };
    }
    if is_pagp(a.mode) && is_pagp(b.mode) {
        if a.mode == EtherChannelMode::Auto && b.mode == EtherChannelMode::Auto {
            return CompatResult {
                ok: false,
                protocol: EtherChannelProtocol::Pagp,
                reason: Some("both sides are auto (at least one must be desirable)".to_string()),
            };
        }
        return CompatResult {
            ok: true,
            protocol: EtherChannelProtocol::Pagp,
            reason: None,
        };
    }
    CompatResult {
        ok: false,
        protocol: if is_lacp(a.mode) {
            EtherChannelProtocol::Lacp
        } else {
            EtherChannelProtocol::Pagp
        },
        reason: Some(format!("incompatible protocol ({} vs {})", a.mode, b.mode)),
    }
}

pub fn compute_ether_channels(
    network: &NetworkState,
    links: &BTreeMap<String, DerivedLinkStatus>,
) -> BTreeMap<String, Vec<DerivedEtherChannel>> {
    let mut result = BTreeMap::new();

    for device in network.devices.values() {
        if device.role != DeviceRole::Switch {
            continue;
        }
        let mut groups: BTreeMap<u32, Vec<&InterfaceConfig>> = BTreeMap::new();
        for iface in device.interfaces.values() {
            if let Some(cg) = &iface.channel_group {
                groups.entry(cg.id).or_default().push(iface);
            }
        }

        let mut channels = Vec::new();
        for (group_id, ifaces) in groups {
            let mut protocol = EtherChannelProtocol::Lacp;
            let mut reason: Option<String> = None;
            let mut members = Vec::new();

            for iface in ifaces {
                let cg = iface
                    .channel_group
                    .as_ref()
                    .expect("grouped interface has channel_group");
                protocol = match cg.mode {
                    EtherChannelMode::On => EtherChannelProtocol::On,
                    EtherChannelMode::Desirable | EtherChannelMode::Auto => {
                        EtherChannelProtocol::Pagp
                    }
                    EtherChannelMode::Active | EtherChannelMode::Passive => {
                        EtherChannelProtocol::Lacp
                    }
                };

                let Some(peer) = peer_of(network, &device.id, &iface.name) else {
                    members.push(DerivedEtherChannelMember {
                        iface: iface.name.clone(),
                        flag: EtherChannelMemberFlag::D,
                    });
                    continue;
                };
                if !links.get(&peer.link.id).is_some_and(|l| l.up) {
                    members.push(DerivedEtherChannelMember {
                        iface: iface.name.clone(),
                        flag: EtherChannelMemberFlag::D,
                    });
                    continue;
                }
                let Some(peer_cg) = &peer.peer_iface.channel_group else {
                    members.push(DerivedEtherChannelMember {
                        iface: iface.name.clone(),
                        flag: EtherChannelMemberFlag::I,
                    });
                    reason = Some(format!(
                        "{} {} has no channel-group configured",
                        peer.peer_device.hostname, peer.peer_iface.name
                    ));
                    continue;
                };

                let compat = ether_channel_compatible(cg, peer_cg);
                protocol = compat.protocol;
                if compat.ok {
                    members.push(DerivedEtherChannelMember {
                        iface: iface.name.clone(),
                        flag: EtherChannelMemberFlag::P,
                    });
                } else {
                    members.push(DerivedEtherChannelMember {
                        iface: iface.name.clone(),
                        flag: EtherChannelMemberFlag::I,
                    });
                    reason = compat.reason;
                }
            }

            let up = members.iter().any(|m| m.flag == EtherChannelMemberFlag::P);
            channels.push(DerivedEtherChannel {
                group_id,
                protocol,
                up,
                members,
                reason,
            });
        }

        result.insert(device.id.clone(), channels);
    }

    result
}

#[derive(Clone)]
struct BridgeId {
    prio: u32,
    mac: String,
    text: String,
}

impl BridgeId {
    fn of(sw: &DeviceState, vlan: u16) -> Self {
        let stp = sw.stp.as_ref().expect("switch has stp config");
        let prio = stp.priorities.get(&vlan).copied().unwrap_or(32768) + u32::from(vlan);
        let mac = stp.mac.clone();
        let text = format!("{prio}.{mac}");
        Self { prio, mac, text }
    }
}

fn compare_bid(a: &BridgeId, b: &BridgeId) -> Ordering {
    a.prio.cmp(&b.prio).then_with(|| a.mac.cmp(&b.mac))
}

struct LogicalStpPort<'a> {
    iface: String,
    peer_device: &'a DeviceState,
    peer_port_name: String,
    cost: u32,
}

struct BpduVector {
    cost: u32,
    sender_bid: BridgeId,
    sender_port: String,
    local_port: String,
}

fn compare_bpdu(a: &BpduVector, b: &BpduVector) -> Ordering {
    a.cost
        .cmp(&b.cost)
        .then_with(|| compare_bid(&a.sender_bid, &b.sender_bid))
        .then_with(|| a.sender_port.cmp(&b.sender_port))
        .then_with(|| a.local_port.cmp(&b.local_port))
}

pub fn compute_stp(
    network: &NetworkState,
    links: &BTreeMap<String, DerivedLinkStatus>,
    ether_channels: Option<&BTreeMap<String, Vec<DerivedEtherChannel>>>,
) -> BTreeMap<String, Vec<DerivedStpSummary>> {
    let switches: Vec<&DeviceState> = network
        .devices
        .values()
        .filter(|d| d.role == DeviceRole::Switch && d.stp.is_some())
        .collect();
    let mut result: BTreeMap<String, Vec<DerivedStpSummary>> = BTreeMap::new();
    if switches.is_empty() {
        return result;
    }

    let owned_channels;
    let channels_by_switch = match ether_channels {
        Some(ec) => ec,
        None => {
            owned_channels = compute_ether_channels(network, links);
            &owned_channels
        }
    };

    let mut vlan_ids: BTreeSet<u16> = BTreeSet::new();
    vlan_ids.insert(1);
    for sw in &switches {
        for &id in sw.vlans.keys() {
            vlan_ids.insert(id);
        }
    }

    for sw in &switches {
        result.insert(sw.id.clone(), Vec::new());
    }

    let build_logical_ports = |sw: &DeviceState, vlan: u16| -> Vec<LogicalStpPort<'_>> {
        let mut logical = Vec::new();
        let mut bundled_ifaces: HashSet<String> = HashSet::new();
        let channels = channels_by_switch
            .get(&sw.id)
            .map(Vec::as_slice)
            .unwrap_or(&[]);

        for ch in channels {
            if !ch.up {
                continue;
            }
            let active_members: Vec<&DerivedEtherChannelMember> = ch
                .members
                .iter()
                .filter(|m| m.flag == EtherChannelMemberFlag::P)
                .collect();
            if active_members.is_empty() {
                continue;
            }

            let mut bundle_peer: Option<&DeviceState> = None;
            let mut peer_port_name: Option<String> = None;
            for m in &active_members {
                let Some(peer) = peer_of(network, &sw.id, &m.iface) else {
                    continue;
                };
                if !links.get(&peer.link.id).is_some_and(|l| l.up) {
                    continue;
                }
                if peer.peer_device.role != DeviceRole::Switch {
                    continue;
                }
                let Some(iface) = sw.interfaces.get(&m.iface) else {
                    continue;
                };
                if iface.switchport_mode.unwrap_or(SwitchportMode::Access) == SwitchportMode::Trunk
                    && (!trunk_allows_vlan(iface, vlan)
                        || !trunk_allows_vlan(peer.peer_iface, vlan))
                {
                    continue;
                }
                bundled_ifaces.insert(m.iface.clone());
                if bundle_peer.is_none() {
                    bundle_peer = Some(peer.peer_device);
                    let peer_channels = channels_by_switch
                        .get(&peer.peer_device.id)
                        .map(Vec::as_slice)
                        .unwrap_or(&[]);
                    let matching_peer_ch = peer_channels.iter().find(|pc| {
                        pc.up
                            && pc.members.iter().any(|pm| {
                                pm.flag == EtherChannelMemberFlag::P
                                    && pm.iface == peer.peer_iface.name
                            })
                    });
                    peer_port_name = Some(match matching_peer_ch {
                        Some(pc) => format!("Port-channel{}", pc.group_id),
                        None => peer.peer_iface.name.clone(),
                    });
                }
            }

            if let (Some(peer_dev), Some(peer_port)) = (bundle_peer, peer_port_name) {
                if peer_dev.vlans.contains_key(&vlan) {
                    let is_gig = active_members
                        .iter()
                        .any(|m| m.iface.starts_with("Gigabit"));
                    let cost = if active_members.len() >= 2 {
                        if is_gig {
                            3
                        } else {
                            12
                        }
                    } else if is_gig {
                        4
                    } else {
                        19
                    };
                    logical.push(LogicalStpPort {
                        iface: format!("Port-channel{}", ch.group_id),
                        peer_device: peer_dev,
                        peer_port_name: peer_port,
                        cost,
                    });
                }
            }
        }

        for iface in sw.interfaces.values() {
            if iface.name.starts_with("Vlan")
                || iface.name.starts_with("Loopback")
                || iface.name.starts_with("Port-channel")
                || bundled_ifaces.contains(&iface.name)
            {
                continue;
            }
            let Some(peer) = peer_of(network, &sw.id, &iface.name) else {
                continue;
            };
            if !links.get(&peer.link.id).is_some_and(|l| l.up) {
                continue;
            }
            let cost = if iface.name.starts_with("Gigabit") {
                4
            } else {
                19
            };

            if peer.peer_device.role != DeviceRole::Switch {
                logical.push(LogicalStpPort {
                    iface: iface.name.clone(),
                    peer_device: peer.peer_device,
                    peer_port_name: peer.peer_iface.name.clone(),
                    cost,
                });
                continue;
            }
            if !peer.peer_device.vlans.contains_key(&vlan) {
                continue;
            }
            if iface.switchport_mode.unwrap_or(SwitchportMode::Access) == SwitchportMode::Trunk
                && (!trunk_allows_vlan(iface, vlan) || !trunk_allows_vlan(peer.peer_iface, vlan))
            {
                continue;
            }

            let peer_channels = channels_by_switch
                .get(&peer.peer_device.id)
                .map(Vec::as_slice)
                .unwrap_or(&[]);
            let matching_peer_ch = peer_channels.iter().find(|pc| {
                pc.up
                    && pc.members.iter().any(|pm| {
                        pm.flag == EtherChannelMemberFlag::P && pm.iface == peer.peer_iface.name
                    })
            });
            let peer_port_name = match matching_peer_ch {
                Some(pc) => format!("Port-channel{}", pc.group_id),
                None => peer.peer_iface.name.clone(),
            };

            logical.push(LogicalStpPort {
                iface: iface.name.clone(),
                peer_device: peer.peer_device,
                peer_port_name,
                cost,
            });
        }

        logical.sort_by(|a, b| a.iface.cmp(&b.iface));
        logical
    };

    for vlan in vlan_ids {
        let mut candidates: Vec<&DeviceState> = switches
            .iter()
            .copied()
            .filter(|sw| sw.vlans.contains_key(&vlan))
            .collect();
        if candidates.is_empty() {
            continue;
        }

        candidates.sort_by(|a, b| compare_bid(&BridgeId::of(a, vlan), &BridgeId::of(b, vlan)));
        let root = candidates[0];
        let root_bid = BridgeId::of(root, vlan);

        let mut ports_by_switch: BTreeMap<&str, Vec<LogicalStpPort<'_>>> = BTreeMap::new();
        let mut candidate_by_id: BTreeMap<&str, &DeviceState> = BTreeMap::new();
        for &sw in &candidates {
            ports_by_switch.insert(&sw.id, build_logical_ports(sw, vlan));
            candidate_by_id.insert(&sw.id, sw);
        }

        // Dijkstra from Root Bridge to compute shortest Root Path Cost and Root Port per switch
        let mut root_cost: BTreeMap<String, u32> = BTreeMap::new();
        root_cost.insert(root.id.clone(), 0);
        let mut best_root_bpdu: BTreeMap<String, BpduVector> = BTreeMap::new();
        let mut settled: HashSet<String> = HashSet::new();

        while settled.len() < root_cost.len() {
            let mut cur_id: Option<String> = None;
            let mut cur_cost = u32::MAX;
            for (id, &c) in &root_cost {
                if !settled.contains(id) && c < cur_cost {
                    cur_cost = c;
                    cur_id = Some(id.clone());
                }
            }
            let Some(cur_id) = cur_id else {
                break;
            };
            settled.insert(cur_id.clone());

            let cur_sw = candidate_by_id[cur_id.as_str()];
            let cur_bid = BridgeId::of(cur_sw, vlan);

            if let Some(cur_ports) = ports_by_switch.get(cur_id.as_str()) {
                for p in cur_ports {
                    if p.peer_device.role != DeviceRole::Switch
                        || settled.contains(&p.peer_device.id)
                    {
                        continue;
                    }
                    let Some(peer_ports) = ports_by_switch.get(p.peer_device.id.as_str()) else {
                        continue;
                    };
                    let Some(peer_port) = peer_ports
                        .iter()
                        .find(|pp| pp.peer_device.id == cur_id && pp.iface == p.peer_port_name)
                    else {
                        continue;
                    };

                    let vec = BpduVector {
                        cost: cur_cost.saturating_add(peer_port.cost),
                        sender_bid: cur_bid.clone(),
                        sender_port: p.iface.clone(),
                        local_port: peer_port.iface.clone(),
                    };
                    let should_update = match best_root_bpdu.get(&p.peer_device.id) {
                        None => true,
                        Some(prev) => compare_bpdu(&vec, prev) == Ordering::Less,
                    };
                    if should_update {
                        root_cost.insert(p.peer_device.id.clone(), vec.cost);
                        best_root_bpdu.insert(p.peer_device.id.clone(), vec);
                    }
                }
            }
        }

        for &sw in &candidates {
            let my_bid = BridgeId::of(sw, vlan);
            let is_root = sw.id == root.id;
            let my_root_cost = root_cost.get(&sw.id).copied();
            let my_root_port = best_root_bpdu.get(&sw.id).map(|b| b.local_port.as_str());
            let mut ports = Vec::new();

            if let Some(sw_ports) = ports_by_switch.get(sw.id.as_str()) {
                for p in sw_ports {
                    if p.peer_device.role != DeviceRole::Switch || is_root {
                        ports.push(DerivedStpPort {
                            iface: p.iface.clone(),
                            role: StpPortRole::Desg,
                            state: StpPortState::Fwd,
                            cost: p.cost,
                        });
                        continue;
                    }
                    if my_root_port == Some(p.iface.as_str()) {
                        ports.push(DerivedStpPort {
                            iface: p.iface.clone(),
                            role: StpPortRole::Root,
                            state: StpPortState::Fwd,
                            cost: p.cost,
                        });
                        continue;
                    }

                    let peer_root_cost = root_cost.get(&p.peer_device.id).copied();
                    let peer_bid = BridgeId::of(p.peer_device, vlan);
                    let i_win = match (my_root_cost, peer_root_cost) {
                        (Some(mc), Some(pc)) if mc != pc => mc < pc,
                        (Some(_), None) => true,
                        (None, Some(_)) => false,
                        _ => match compare_bid(&my_bid, &peer_bid) {
                            Ordering::Less => true,
                            Ordering::Greater => false,
                            Ordering::Equal => p.iface < p.peer_port_name,
                        },
                    };
                    ports.push(DerivedStpPort {
                        iface: p.iface.clone(),
                        role: if i_win {
                            StpPortRole::Desg
                        } else {
                            StpPortRole::Altn
                        },
                        state: if i_win {
                            StpPortState::Fwd
                        } else {
                            StpPortState::Blk
                        },
                        cost: p.cost,
                    });
                }
            }

            result
                .entry(sw.id.clone())
                .or_default()
                .push(DerivedStpSummary {
                    vlan,
                    root_bridge_id: root_bid.text.clone(),
                    root_device_id: root.id.clone(),
                    is_root,
                    priority: my_bid.prio,
                    mac: my_bid.mac,
                    ports,
                });
        }
    }

    result
}
