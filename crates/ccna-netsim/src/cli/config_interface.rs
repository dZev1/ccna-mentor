use std::collections::BTreeSet;

use crate::cli::shared::{invalid_at, is_safe_record_key, match_keyword, KeywordMatch};
use crate::ios_names::{
    compute_eui64_address, is_ipv6_link_local, is_valid_ipv4, is_valid_ipv6, is_valid_subnet_mask,
    normalize_ipv6, parse_ipv6_prefix, parse_vlan_list,
};
use crate::state::{create_interface, mac_for_interface_name};
use crate::types::{
    ChannelGroupConfig, CliMode, DeviceRole, DeviceState, EtherChannelMode, InterfaceConfig,
    InterfaceOspfv3Config, Ipv6AddressEntry, NatDirection, OspfNetworkType, PortSecurityConfig,
    PortSecurityViolation, SwitchportMode, VlanConfig,
};

pub fn run_interface_config(device: &mut DeviceState, tokens: &[&str], raw: &str) -> Vec<String> {
    let Some(if_name) = device.cli_context.clone() else {
        device.cli_mode = CliMode::GlobalConfig;
        return vec!["% No active interface context".to_string()];
    };
    if !device.interfaces.contains_key(&if_name) {
        device.cli_mode = CliMode::GlobalConfig;
        return vec!["% No active interface context".to_string()];
    }

    let negated = tokens[0].eq_ignore_ascii_case("no");
    let args = if negated { &tokens[1..] } else { tokens };
    let offset = usize::from(negated);
    if args.is_empty() {
        return vec!["% Incomplete command.".to_string()];
    }

    let candidates = [
        "ip",
        "ipv6",
        "shutdown",
        "description",
        "encapsulation",
        "switchport",
        "spanning-tree",
        "channel-group",
    ];
    let matched = match match_keyword(args[0], &candidates) {
        KeywordMatch::Ok(v) => v,
        KeywordMatch::Ambiguous(_) => return vec![format!("% Ambiguous command: \"{raw}\"")],
        KeywordMatch::None => return invalid_at(raw, offset),
    };

    match matched {
        "shutdown" => {
            device.interfaces.get_mut(&if_name).unwrap().admin_up = negated;
            Vec::new()
        }
        "description" => {
            let iface = device.interfaces.get_mut(&if_name).unwrap();
            iface.description = if negated {
                None
            } else {
                Some(args[1..].join(" "))
            };
            Vec::new()
        }
        "encapsulation" => {
            if args.len() < 3 {
                return vec!["% Incomplete command.".to_string()];
            }
            if !matches!(match_keyword(args[1], &["dot1q"]), KeywordMatch::Ok(_)) {
                return invalid_at(raw, offset + 1);
            }
            let Ok(vlan) = args[2].parse::<u16>() else {
                return invalid_at(raw, offset + 2);
            };
            if !(1..=4094).contains(&vlan) {
                return invalid_at(raw, offset + 2);
            }
            device
                .interfaces
                .get_mut(&if_name)
                .unwrap()
                .encapsulation_dot1q = if negated { None } else { Some(vlan) };
            Vec::new()
        }
        "switchport" => {
            run_switchport_config(device, &if_name, &args[1..], negated, raw, offset + 1)
        }
        "spanning-tree" => {
            if args.len() < 2 {
                return vec!["% Incomplete command.".to_string()];
            }
            let st = match match_keyword(args[1], &["portfast", "bpduguard"]) {
                KeywordMatch::Ok(v) => v,
                _ => return invalid_at(raw, offset + 1),
            };
            let iface = device.interfaces.get_mut(&if_name).unwrap();
            if st == "portfast" {
                iface.spanning_tree_portfast = Some(!negated);
                return Vec::new();
            }
            if let Some(&sub) = args.get(2) {
                if !matches!(
                    match_keyword(sub, &["enable", "disable"]),
                    KeywordMatch::Ok(_)
                ) {
                    return invalid_at(raw, offset + 2);
                }
            }
            let disable = args
                .get(2)
                .is_some_and(|s| s.to_ascii_lowercase().starts_with("dis"));
            iface.spanning_tree_bpdu_guard = Some(!negated && !disable);
            Vec::new()
        }
        "channel-group" => {
            if negated {
                device.interfaces.get_mut(&if_name).unwrap().channel_group = None;
                return Vec::new();
            }
            if args.len() < 4 {
                return vec!["% Incomplete command.".to_string()];
            }
            let Ok(id) = args[1].parse::<u32>() else {
                return invalid_at(raw, offset + 1);
            };
            if !(1..=48).contains(&id) {
                return invalid_at(raw, offset + 1);
            }
            if !matches!(match_keyword(args[2], &["mode"]), KeywordMatch::Ok(_)) {
                return invalid_at(raw, offset + 2);
            }
            let mode =
                match match_keyword(args[3], &["active", "passive", "desirable", "auto", "on"]) {
                    KeywordMatch::Ok("active") => EtherChannelMode::Active,
                    KeywordMatch::Ok("passive") => EtherChannelMode::Passive,
                    KeywordMatch::Ok("desirable") => EtherChannelMode::Desirable,
                    KeywordMatch::Ok("auto") => EtherChannelMode::Auto,
                    KeywordMatch::Ok("on") => EtherChannelMode::On,
                    _ => return invalid_at(raw, offset + 3),
                };
            device.interfaces.get_mut(&if_name).unwrap().channel_group =
                Some(ChannelGroupConfig { id, mode });
            let po_name = format!("Port-channel{id}");
            if !device.interfaces.contains_key(&po_name) {
                let po_iface = create_interface(&po_name, device.role, None);
                device.interfaces.insert(po_name, po_iface);
            }
            Vec::new()
        }
        "ip" => {
            let iface = device.interfaces.get_mut(&if_name).unwrap();
            run_interface_ip_config(iface, &args[1..], negated, raw, offset + 1)
        }
        "ipv6" => {
            let dev_id = device.id.clone();
            let iface = device.interfaces.get_mut(&if_name).unwrap();
            run_interface_ipv6_config(&dev_id, iface, &args[1..], negated, raw, offset + 1)
        }
        _ => invalid_at(raw, offset),
    }
}

fn run_interface_ip_config(
    iface: &mut InterfaceConfig,
    args: &[&str],
    negated: bool,
    raw: &str,
    offset: usize,
) -> Vec<String> {
    if args.is_empty() {
        return vec!["% Incomplete command.".to_string()];
    }
    let ip_sub = match match_keyword(
        args[0],
        &[
            "address",
            "mtu",
            "helper-address",
            "nat",
            "access-group",
            "ospf",
        ],
    ) {
        KeywordMatch::Ok(v) => v,
        KeywordMatch::Ambiguous(_) => return vec![format!("% Ambiguous command: \"{raw}\"")],
        KeywordMatch::None => return invalid_at(raw, offset),
    };

    match ip_sub {
        "address" => {
            if negated {
                iface.ip = None;
                iface.mask = None;
                return Vec::new();
            }
            if args.len() < 3 {
                return vec!["% Incomplete command.".to_string()];
            }
            if !is_valid_ipv4(args[1]) {
                return invalid_at(raw, offset + 1);
            }
            if !is_valid_subnet_mask(args[2]) {
                return invalid_at(raw, offset + 2);
            }
            iface.ip = Some(args[1].to_string());
            iface.mask = Some(args[2].to_string());
            Vec::new()
        }
        "mtu" => {
            if negated {
                iface.mtu = 1500;
                return Vec::new();
            }
            let Ok(mtu) = args.get(1).copied().unwrap_or("").parse::<u32>() else {
                return invalid_at(raw, offset + 1);
            };
            if !(68..=9216).contains(&mtu) {
                return invalid_at(raw, offset + 1);
            }
            iface.mtu = mtu;
            Vec::new()
        }
        "helper-address" => {
            if negated {
                iface.helper_address = None;
                return Vec::new();
            }
            let Some(&ip) = args.get(1) else {
                return invalid_at(raw, offset + 1);
            };
            if !is_valid_ipv4(ip) {
                return invalid_at(raw, offset + 1);
            }
            iface.helper_address = Some(ip.to_string());
            Vec::new()
        }
        "nat" => {
            if negated {
                iface.nat_direction = None;
                return Vec::new();
            }
            let Some(&dir_tok) = args.get(1) else {
                return vec!["% Incomplete command.".to_string()];
            };
            let dir = match match_keyword(dir_tok, &["inside", "outside"]) {
                KeywordMatch::Ok("inside") => NatDirection::Inside,
                KeywordMatch::Ok("outside") => NatDirection::Outside,
                _ => return invalid_at(raw, offset + 1),
            };
            iface.nat_direction = Some(dir);
            Vec::new()
        }
        "access-group" => {
            if args.len() < 3 {
                return vec!["% Incomplete command.".to_string()];
            }
            let acl_id = args[1];
            if !is_safe_record_key(acl_id) {
                return invalid_at(raw, offset + 1);
            }
            match match_keyword(args[2], &["in", "out"]) {
                KeywordMatch::Ok("in") => {
                    iface.access_group_in = if negated {
                        None
                    } else {
                        Some(acl_id.to_string())
                    };
                    Vec::new()
                }
                KeywordMatch::Ok("out") => {
                    iface.access_group_out = if negated {
                        None
                    } else {
                        Some(acl_id.to_string())
                    };
                    Vec::new()
                }
                _ => invalid_at(raw, offset + 2),
            }
        }
        "ospf" => {
            if args.len() < 2 {
                return vec!["% Incomplete command.".to_string()];
            }
            // ip ospf <pid> area <area>
            if !args[1].is_empty() && args[1].bytes().all(|b| b.is_ascii_digit()) {
                if args.len() < 4
                    || !matches!(match_keyword(args[2], &["area"]), KeywordMatch::Ok(_))
                {
                    return invalid_at(raw, offset + 2);
                }
                let Ok(area) = args[3].parse::<u32>() else {
                    return invalid_at(raw, offset + 3);
                };
                iface.ospf_area = if negated { None } else { Some(area) };
                return Vec::new();
            }
            let ospf_sub = match match_keyword(
                args[1],
                &[
                    "network",
                    "hello-interval",
                    "dead-interval",
                    "cost",
                    "priority",
                ],
            ) {
                KeywordMatch::Ok(v) => v,
                _ => return invalid_at(raw, offset + 1),
            };
            if ospf_sub == "network" {
                if negated {
                    iface.ospf_network_type = Some(OspfNetworkType::Broadcast);
                    return Vec::new();
                }
                let nt = match match_keyword(
                    args.get(2).copied().unwrap_or(""),
                    &["broadcast", "point-to-point", "non-broadcast"],
                ) {
                    KeywordMatch::Ok("broadcast") => OspfNetworkType::Broadcast,
                    KeywordMatch::Ok("point-to-point") => OspfNetworkType::PointToPoint,
                    KeywordMatch::Ok("non-broadcast") => OspfNetworkType::NonBroadcast,
                    _ => return invalid_at(raw, offset + 2),
                };
                iface.ospf_network_type = Some(nt);
                return Vec::new();
            }
            let val_opt = args.get(2).and_then(|s| s.parse::<u32>().ok());
            match ospf_sub {
                "hello-interval" => {
                    if negated {
                        iface.ospf_hello_interval = Some(10);
                        iface.ospf_dead_interval = Some(40);
                        return Vec::new();
                    }
                    let Some(val) = val_opt.filter(|v| (1..=65535).contains(v)) else {
                        return invalid_at(raw, offset + 2);
                    };
                    iface.ospf_hello_interval = Some(val);
                    iface.ospf_dead_interval = Some(val * 4);
                    Vec::new()
                }
                "dead-interval" => {
                    if negated {
                        iface.ospf_dead_interval =
                            Some(iface.ospf_hello_interval.unwrap_or(10) * 4);
                        return Vec::new();
                    }
                    let Some(val) = val_opt.filter(|v| (1..=65535).contains(v)) else {
                        return invalid_at(raw, offset + 2);
                    };
                    iface.ospf_dead_interval = Some(val);
                    Vec::new()
                }
                "cost" => {
                    if negated {
                        iface.ospf_cost = None;
                        return Vec::new();
                    }
                    let Some(val) = val_opt.filter(|v| (1..=65535).contains(v)) else {
                        return invalid_at(raw, offset + 2);
                    };
                    iface.ospf_cost = Some(val);
                    Vec::new()
                }
                "priority" => {
                    if negated {
                        iface.ospf_priority = Some(1);
                        return Vec::new();
                    }
                    let Some(val) = val_opt.filter(|v| *v <= 255) else {
                        return invalid_at(raw, offset + 2);
                    };
                    iface.ospf_priority = Some(val);
                    Vec::new()
                }
                _ => invalid_at(raw, offset + 1),
            }
        }
        _ => invalid_at(raw, offset),
    }
}

fn run_interface_ipv6_config(
    device_id: &str,
    iface: &mut InterfaceConfig,
    args: &[&str],
    negated: bool,
    raw: &str,
    offset: usize,
) -> Vec<String> {
    if args.is_empty() {
        return vec!["% Incomplete command.".to_string()];
    }
    let sub = match match_keyword(args[0], &["enable", "address", "mtu", "ospf"]) {
        KeywordMatch::Ok(v) => v,
        KeywordMatch::Ambiguous(_) => return vec![format!("% Ambiguous command: \"{raw}\"")],
        KeywordMatch::None => return invalid_at(raw, offset),
    };

    match sub {
        "enable" => {
            iface.ipv6_enabled = if negated { None } else { Some(true) };
            Vec::new()
        }
        "address" => {
            if negated {
                let Some(&addr_tok) = args.get(1) else {
                    iface.ipv6_addresses.clear();
                    return Vec::new();
                };
                if args.get(2).is_some_and(|t| {
                    matches!(match_keyword(t, &["link-local"]), KeywordMatch::Ok(_))
                }) {
                    if !is_valid_ipv6(addr_tok) {
                        return invalid_at(raw, offset + 1);
                    }
                    let Ok(norm) = normalize_ipv6(addr_tok) else {
                        return invalid_at(raw, offset + 1);
                    };
                    iface.ipv6_addresses.retain(|a| {
                        !matches!(a, Ipv6AddressEntry::LinkLocal { address } if address == &norm)
                    });
                    return Vec::new();
                }
                let Some((parsed_addr, parsed_prefix)) = parse_ipv6_prefix(addr_tok) else {
                    return invalid_at(raw, offset + 1);
                };
                let is_eui64 = args
                    .get(2)
                    .is_some_and(|t| matches!(match_keyword(t, &["eui-64"]), KeywordMatch::Ok(_)));
                let target_addr = if is_eui64 {
                    let mac = iface
                        .mac
                        .clone()
                        .unwrap_or_else(|| mac_for_interface_name(device_id, &iface.name));
                    match compute_eui64_address(&parsed_addr, parsed_prefix, &mac) {
                        Ok(a) => a,
                        Err(_) => return invalid_at(raw, offset + 1),
                    }
                } else {
                    parsed_addr
                };
                iface.ipv6_addresses.retain(|a| {
                    !matches!(
                        a,
                        Ipv6AddressEntry::Global { address, prefix, .. }
                        if address == &target_addr && *prefix == parsed_prefix
                    )
                });
                return Vec::new();
            }

            let Some(&addr_tok) = args.get(1) else {
                return vec!["% Incomplete command.".to_string()];
            };

            if args
                .get(2)
                .is_some_and(|t| matches!(match_keyword(t, &["link-local"]), KeywordMatch::Ok(_)))
            {
                if !is_valid_ipv6(addr_tok) {
                    return invalid_at(raw, offset + 1);
                }
                if !is_ipv6_link_local(addr_tok) {
                    return vec!["% Invalid link-local address (must be in FE80::/10)".to_string()];
                }
                let Ok(ll) = normalize_ipv6(addr_tok) else {
                    return invalid_at(raw, offset + 1);
                };
                iface
                    .ipv6_addresses
                    .retain(|a| !matches!(a, Ipv6AddressEntry::LinkLocal { .. }));
                iface
                    .ipv6_addresses
                    .push(Ipv6AddressEntry::LinkLocal { address: ll });
                return Vec::new();
            }

            let Some((parsed_addr, parsed_prefix)) = parse_ipv6_prefix(addr_tok) else {
                return invalid_at(raw, offset + 1);
            };

            if let Some(&opt) = args.get(2) {
                if !matches!(match_keyword(opt, &["eui-64"]), KeywordMatch::Ok(_)) {
                    return invalid_at(raw, offset + 2);
                }
                if parsed_prefix != 64 {
                    return vec!["% EUI-64 requires a /64 prefix".to_string()];
                }
                let mac = iface
                    .mac
                    .clone()
                    .unwrap_or_else(|| mac_for_interface_name(device_id, &iface.name));
                let Ok(computed) = compute_eui64_address(&parsed_addr, parsed_prefix, &mac) else {
                    return invalid_at(raw, offset + 1);
                };
                iface.ipv6_addresses.retain(|a| {
                    !matches!(
                        a,
                        Ipv6AddressEntry::Global { address, prefix, .. }
                        if address == &computed && *prefix == parsed_prefix
                    )
                });
                iface.ipv6_addresses.push(Ipv6AddressEntry::Global {
                    address: computed,
                    prefix: parsed_prefix,
                    eui64: Some(true),
                });
                return Vec::new();
            }

            let exists = iface.ipv6_addresses.iter().any(|a| {
                matches!(
                    a,
                    Ipv6AddressEntry::Global { address, prefix, .. }
                    if address == &parsed_addr && *prefix == parsed_prefix
                )
            });
            if !exists {
                iface.ipv6_addresses.push(Ipv6AddressEntry::Global {
                    address: parsed_addr,
                    prefix: parsed_prefix,
                    eui64: None,
                });
            }
            Vec::new()
        }
        "mtu" => {
            if negated {
                iface.mtu = 1500;
                return Vec::new();
            }
            let Ok(mtu) = args.get(1).copied().unwrap_or("").parse::<u32>() else {
                return invalid_at(raw, offset + 1);
            };
            if !(1280..=9216).contains(&mtu) {
                return invalid_at(raw, offset + 1);
            }
            iface.mtu = mtu;
            Vec::new()
        }
        "ospf" => {
            if args.len() < 2 {
                return vec!["% Incomplete command.".to_string()];
            }
            if !args[1].is_empty() && args[1].bytes().all(|b| b.is_ascii_digit()) {
                let Ok(pid) = args[1].parse::<u32>() else {
                    return invalid_at(raw, offset + 1);
                };
                if !(1..=65535).contains(&pid) {
                    return invalid_at(raw, offset + 1);
                }
                if args.len() < 4
                    || !matches!(match_keyword(args[2], &["area"]), KeywordMatch::Ok(_))
                {
                    return invalid_at(raw, offset + 2);
                }
                let Ok(area) = args[3].parse::<u32>() else {
                    return invalid_at(raw, offset + 3);
                };
                iface.ospfv3 = if negated {
                    None
                } else {
                    Some(InterfaceOspfv3Config {
                        process_id: pid,
                        area,
                    })
                };
                return Vec::new();
            }
            let ospf_sub = match match_keyword(
                args[1],
                &[
                    "network",
                    "hello-interval",
                    "dead-interval",
                    "cost",
                    "priority",
                ],
            ) {
                KeywordMatch::Ok(v) => v,
                _ => return invalid_at(raw, offset + 1),
            };
            if ospf_sub == "network" {
                if negated {
                    iface.ospfv3_network_type = Some(OspfNetworkType::Broadcast);
                    return Vec::new();
                }
                let nt = match match_keyword(
                    args.get(2).copied().unwrap_or(""),
                    &["broadcast", "point-to-point", "non-broadcast"],
                ) {
                    KeywordMatch::Ok("broadcast") => OspfNetworkType::Broadcast,
                    KeywordMatch::Ok("point-to-point") => OspfNetworkType::PointToPoint,
                    KeywordMatch::Ok("non-broadcast") => OspfNetworkType::NonBroadcast,
                    _ => return invalid_at(raw, offset + 2),
                };
                iface.ospfv3_network_type = Some(nt);
                return Vec::new();
            }
            let val_opt = args.get(2).and_then(|s| s.parse::<u32>().ok());
            match ospf_sub {
                "hello-interval" => {
                    if negated {
                        iface.ospfv3_hello_interval = Some(10);
                        iface.ospfv3_dead_interval = Some(40);
                        return Vec::new();
                    }
                    let Some(val) = val_opt.filter(|v| (1..=65535).contains(v)) else {
                        return invalid_at(raw, offset + 2);
                    };
                    iface.ospfv3_hello_interval = Some(val);
                    iface.ospfv3_dead_interval = Some(val * 4);
                    Vec::new()
                }
                "dead-interval" => {
                    if negated {
                        iface.ospfv3_dead_interval =
                            Some(iface.ospfv3_hello_interval.unwrap_or(10) * 4);
                        return Vec::new();
                    }
                    let Some(val) = val_opt.filter(|v| (1..=65535).contains(v)) else {
                        return invalid_at(raw, offset + 2);
                    };
                    iface.ospfv3_dead_interval = Some(val);
                    Vec::new()
                }
                "cost" => {
                    if negated {
                        iface.ospfv3_cost = None;
                        return Vec::new();
                    }
                    let Some(val) = val_opt.filter(|v| (1..=65535).contains(v)) else {
                        return invalid_at(raw, offset + 2);
                    };
                    iface.ospfv3_cost = Some(val);
                    Vec::new()
                }
                "priority" => {
                    if negated {
                        iface.ospfv3_priority = Some(1);
                        return Vec::new();
                    }
                    let Some(val) = val_opt.filter(|v| *v <= 255) else {
                        return invalid_at(raw, offset + 2);
                    };
                    iface.ospfv3_priority = Some(val);
                    Vec::new()
                }
                _ => invalid_at(raw, offset + 1),
            }
        }
        _ => invalid_at(raw, offset),
    }
}

fn run_switchport_config(
    device: &mut DeviceState,
    if_name: &str,
    args: &[&str],
    negated: bool,
    raw: &str,
    offset: usize,
) -> Vec<String> {
    if device.role != DeviceRole::Switch {
        return vec!["% Switchport commands only apply to switches".to_string()];
    }
    if args.is_empty() {
        return vec!["% Incomplete command.".to_string()];
    }

    let sub = match match_keyword(args[0], &["mode", "access", "trunk", "port-security"]) {
        KeywordMatch::Ok(v) => v,
        KeywordMatch::Ambiguous(_) => return vec![format!("% Ambiguous command: \"{raw}\"")],
        KeywordMatch::None => return invalid_at(raw, offset),
    };

    match sub {
        "mode" => {
            if negated {
                device.interfaces.get_mut(if_name).unwrap().switchport_mode =
                    Some(SwitchportMode::Access);
                return Vec::new();
            }
            let Some(&mode_tok) = args.get(1) else {
                return vec!["% Incomplete command.".to_string()];
            };
            let mode = match match_keyword(mode_tok, &["access", "trunk"]) {
                KeywordMatch::Ok("access") => SwitchportMode::Access,
                KeywordMatch::Ok("trunk") => SwitchportMode::Trunk,
                _ => return invalid_at(raw, offset + 1),
            };
            device.interfaces.get_mut(if_name).unwrap().switchport_mode = Some(mode);
            Vec::new()
        }
        "access" => {
            if args.len() < 3 || !matches!(match_keyword(args[1], &["vlan"]), KeywordMatch::Ok(_)) {
                return invalid_at(raw, offset + 1);
            }
            let Ok(vlan_id) = args[2].parse::<u16>() else {
                return invalid_at(raw, offset + 2);
            };
            if !(1..=4094).contains(&vlan_id) {
                return invalid_at(raw, offset + 2);
            }
            if negated {
                device.interfaces.get_mut(if_name).unwrap().access_vlan = Some(1);
                return Vec::new();
            }
            device.vlans.entry(vlan_id).or_insert_with(|| VlanConfig {
                id: vlan_id,
                name: format!("VLAN{vlan_id:04}"),
            });
            device.interfaces.get_mut(if_name).unwrap().access_vlan = Some(vlan_id);
            Vec::new()
        }
        "trunk" => {
            if args.len() < 3 {
                return vec!["% Incomplete command.".to_string()];
            }
            let tr_sub = match match_keyword(args[1], &["native", "allowed", "encapsulation"]) {
                KeywordMatch::Ok(v) => v,
                _ => return invalid_at(raw, offset + 1),
            };
            if tr_sub == "encapsulation" {
                return Vec::new();
            }
            let iface = device.interfaces.get_mut(if_name).unwrap();
            if tr_sub == "native" {
                if args.len() < 4
                    || !matches!(match_keyword(args[2], &["vlan"]), KeywordMatch::Ok(_))
                {
                    return invalid_at(raw, offset + 2);
                }
                let Ok(id) = args[3].parse::<u16>() else {
                    return invalid_at(raw, offset + 3);
                };
                if !(1..=4094).contains(&id) {
                    return invalid_at(raw, offset + 3);
                }
                iface.trunk_native_vlan = Some(if negated { 1 } else { id });
                return Vec::new();
            }
            // allowed vlan <list | add <list> | remove <list>>
            if args.len() < 4 || !matches!(match_keyword(args[2], &["vlan"]), KeywordMatch::Ok(_)) {
                return invalid_at(raw, offset + 2);
            }
            if negated {
                iface.trunk_allowed_vlans = None;
                return Vec::new();
            }
            let op = args[3].to_ascii_lowercase();
            if op == "all" {
                iface.trunk_allowed_vlans = None;
                return Vec::new();
            }
            if op == "add" || op == "remove" {
                let Some(&list_tok) = args.get(4) else {
                    return vec!["% Incomplete command.".to_string()];
                };
                let Some(list) = parse_vlan_list(list_tok) else {
                    return invalid_at(raw, offset + 4);
                };
                if op == "add" {
                    let Some(existing) = iface.trunk_allowed_vlans.as_ref() else {
                        return Vec::new();
                    };
                    let mut set: BTreeSet<u16> = existing.iter().copied().collect();
                    set.extend(list);
                    iface.trunk_allowed_vlans = Some(set.into_iter().collect());
                    return Vec::new();
                }
                let remove_set: BTreeSet<u16> = list.into_iter().collect();
                match &iface.trunk_allowed_vlans {
                    None => {
                        let remaining: Vec<u16> =
                            (1u16..=4094).filter(|v| !remove_set.contains(v)).collect();
                        iface.trunk_allowed_vlans = Some(remaining);
                    }
                    Some(existing) => {
                        let remaining: Vec<u16> = existing
                            .iter()
                            .copied()
                            .filter(|v| !remove_set.contains(v))
                            .collect();
                        iface.trunk_allowed_vlans = Some(remaining);
                    }
                }
                return Vec::new();
            }
            let Some(parsed) = parse_vlan_list(args[3]) else {
                return invalid_at(raw, offset + 3);
            };
            iface.trunk_allowed_vlans = Some(parsed);
            Vec::new()
        }
        "port-security" => {
            let iface = device.interfaces.get_mut(if_name).unwrap();
            let mut ps = iface.port_security.clone().unwrap_or(PortSecurityConfig {
                enabled: false,
                maximum: 1,
                violation: PortSecurityViolation::Shutdown,
                sticky: false,
            });
            if args.len() == 1 {
                if negated {
                    iface.port_security = None;
                } else {
                    ps.enabled = true;
                    iface.port_security = Some(ps);
                }
                return Vec::new();
            }
            let ps_sub = match match_keyword(args[1], &["maximum", "violation", "mac-address"]) {
                KeywordMatch::Ok(v) => v,
                _ => return invalid_at(raw, offset + 1),
            };
            if ps_sub == "maximum" {
                if negated {
                    ps.maximum = 1;
                    iface.port_security = Some(ps);
                    return Vec::new();
                }
                let Ok(max) = args.get(2).copied().unwrap_or("").parse::<u32>() else {
                    return invalid_at(raw, offset + 2);
                };
                if !(1..=132).contains(&max) {
                    return invalid_at(raw, offset + 2);
                }
                ps.maximum = max;
                iface.port_security = Some(ps);
                return Vec::new();
            }
            if ps_sub == "violation" {
                if negated {
                    ps.violation = PortSecurityViolation::Shutdown;
                    iface.port_security = Some(ps);
                    return Vec::new();
                }
                let violation = match match_keyword(
                    args.get(2).copied().unwrap_or(""),
                    &["shutdown", "restrict", "protect"],
                ) {
                    KeywordMatch::Ok("shutdown") => PortSecurityViolation::Shutdown,
                    KeywordMatch::Ok("restrict") => PortSecurityViolation::Restrict,
                    KeywordMatch::Ok("protect") => PortSecurityViolation::Protect,
                    _ => return invalid_at(raw, offset + 2),
                };
                ps.violation = violation;
                iface.port_security = Some(ps);
                return Vec::new();
            }
            if !matches!(
                match_keyword(args.get(2).copied().unwrap_or(""), &["sticky"]),
                KeywordMatch::Ok(_)
            ) {
                return invalid_at(raw, offset + 2);
            }
            ps.sticky = !negated;
            iface.port_security = Some(ps);
            Vec::new()
        }
        _ => invalid_at(raw, offset),
    }
}
