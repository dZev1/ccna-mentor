use crate::cli::config_acl::parse_standard_acl_entry;
use crate::cli::shared::{invalid_at, is_safe_record_key, match_keyword, KeywordMatch};
use crate::ios_names::{
    ipv6_network_of, is_ipv6_link_local, is_valid_ipv4, is_valid_ipv6, is_valid_subnet_mask,
    normalize_interface_name, normalize_ipv6, parse_ipv6_prefix,
};
use crate::state::{create_interface, mac_for_interface_name};
use crate::types::{
    AclConfig, AclKind, CliMode, DeviceRole, DeviceState, DhcpExcludedRange, DhcpPoolConfig,
    Ipv6StaticRoute, LineConfig, NatOverloadConfig, OspfConfig, Ospfv3Config, StaticRoute, StpMode,
    UserAccount, VlanConfig,
};

pub fn run_global_config(device: &mut DeviceState, tokens: &[&str], raw: &str) -> Vec<String> {
    let negated = tokens[0].eq_ignore_ascii_case("no");
    let args = if negated { &tokens[1..] } else { tokens };
    let offset = usize::from(negated);
    if args.is_empty() {
        return vec!["% Incomplete command.".to_string()];
    }

    let candidates = [
        "hostname",
        "interface",
        "ip",
        "ipv6",
        "router",
        "vlan",
        "spanning-tree",
        "access-list",
        "enable",
        "username",
        "service",
        "crypto",
        "banner",
        "line",
    ];
    let matched = match match_keyword(args[0], &candidates) {
        KeywordMatch::Ok(v) => v,
        KeywordMatch::Ambiguous(_) => return vec![format!("% Ambiguous command: \"{raw}\"")],
        KeywordMatch::None => return invalid_at(raw, offset),
    };

    match matched {
        "hostname" => {
            if negated {
                device.hostname = if device.role == DeviceRole::Switch {
                    "Switch".to_string()
                } else {
                    "Router".to_string()
                };
                return Vec::new();
            }
            let Some(&name) = args.get(1) else {
                return vec!["% Incomplete command.".to_string()];
            };
            device.hostname = name.to_string();
            Vec::new()
        }
        "enable" => {
            if args.len() < 2 {
                return vec!["% Incomplete command.".to_string()];
            }
            if !matches!(match_keyword(args[1], &["secret"]), KeywordMatch::Ok(_)) {
                return invalid_at(raw, offset + 1);
            }
            if negated {
                device.enable_secret = None;
                return Vec::new();
            }
            if args.len() < 3 {
                return vec!["% Incomplete command.".to_string()];
            }
            device.enable_secret = Some(args[2..].join(" "));
            Vec::new()
        }
        "service" => {
            if args.len() < 2 {
                return vec!["% Incomplete command.".to_string()];
            }
            if !matches!(
                match_keyword(args[1], &["password-encryption"]),
                KeywordMatch::Ok(_)
            ) {
                return invalid_at(raw, offset + 1);
            }
            device.service_password_encryption = !negated;
            Vec::new()
        }
        "username" => {
            let Some(&uname) = args.get(1) else {
                return vec!["% Incomplete command.".to_string()];
            };
            if !is_safe_record_key(uname) {
                return invalid_at(raw, offset + 1);
            }
            if negated {
                device.users.remove(uname);
                return Vec::new();
            }
            if args.len() < 4 {
                return vec!["% Incomplete command.".to_string()];
            }
            if !matches!(
                match_keyword(args[2], &["secret", "password"]),
                KeywordMatch::Ok(_)
            ) {
                return invalid_at(raw, offset + 2);
            }
            device.users.insert(
                uname.to_string(),
                UserAccount {
                    secret: args[3..].join(" "),
                },
            );
            Vec::new()
        }
        "banner" => {
            if args.len() < 2 {
                return vec!["% Incomplete command.".to_string()];
            }
            if !matches!(match_keyword(args[1], &["motd"]), KeywordMatch::Ok(_)) {
                return invalid_at(raw, offset + 1);
            }
            if negated {
                device.banner_motd = None;
                return Vec::new();
            }
            let rest = args[2..].join(" ");
            if rest.is_empty() {
                return vec!["% Incomplete command.".to_string()];
            }
            let Some(delim) = rest.chars().next() else {
                return vec!["% Incomplete command.".to_string()];
            };
            let after_first = &rest[delim.len_utf8()..];
            let motd = match after_first.find(delim) {
                Some(end_idx) => after_first[..end_idx].to_string(),
                None => rest,
            };
            device.banner_motd = Some(motd);
            Vec::new()
        }
        "crypto" => {
            // crypto key generate rsa [modulus <bits>]
            if args.len() < 4 {
                return vec!["% Incomplete command.".to_string()];
            }
            if !matches!(match_keyword(args[1], &["key"]), KeywordMatch::Ok(_))
                || !matches!(match_keyword(args[2], &["generate"]), KeywordMatch::Ok(_))
                || !matches!(match_keyword(args[3], &["rsa"]), KeywordMatch::Ok(_))
            {
                return invalid_at(raw, offset + 1);
            }
            if !device.domain_name.as_ref().is_some_and(|d| !d.is_empty()) {
                return vec!["% Please define a domain-name first.".to_string()];
            }
            let mut bits = 1024u32;
            if let Some(mod_idx) = args
                .iter()
                .position(|a| a.to_ascii_lowercase().starts_with("mod"))
            {
                if let Some(&val_str) = args.get(mod_idx + 1) {
                    let Ok(parsed) = val_str.parse::<u32>() else {
                        return invalid_at(raw, offset + mod_idx + 1);
                    };
                    if parsed < 512 {
                        return invalid_at(raw, offset + mod_idx + 1);
                    }
                    bits = parsed;
                }
            }
            device.rsa_key_bits = Some(bits);
            vec![format!("[OK - {bits} bit RSA keys generated]")]
        }
        "interface" => {
            if args.len() < 2 {
                return vec!["% Incomplete command.".to_string()];
            }
            let raw_name = args[1..].join("");
            let Some(canonical) = normalize_interface_name(&raw_name) else {
                return invalid_at(raw, offset + 1);
            };
            if negated {
                if canonical.starts_with("Loopback")
                    || canonical.starts_with("Vlan")
                    || canonical.contains('.')
                {
                    device.interfaces.remove(&canonical);
                    return Vec::new();
                }
                return vec!["% Physical interfaces cannot be deleted".to_string()];
            }
            if !device.interfaces.contains_key(&canonical) {
                if canonical.starts_with("Loopback")
                    || canonical.starts_with("Vlan")
                    || canonical.starts_with("Port-channel")
                    || canonical.contains('.')
                {
                    let mac = mac_for_interface_name(&device.id, &canonical);
                    let iface = create_interface(&canonical, device.role, Some(mac));
                    device.interfaces.insert(canonical.clone(), iface);
                } else {
                    return vec![format!(
                        "% Interface {canonical} does not exist on {}",
                        device.hostname
                    )];
                }
            }
            device.cli_mode = if canonical.contains('.') {
                CliMode::SubifConfig
            } else {
                CliMode::IfConfig
            };
            device.cli_context = Some(canonical);
            Vec::new()
        }
        "vlan" => {
            let Ok(id) = args.get(1).copied().unwrap_or("").parse::<u16>() else {
                return invalid_at(raw, offset + 1);
            };
            if !(1..=4094).contains(&id) {
                return invalid_at(raw, offset + 1);
            }
            if negated {
                if id == 1 {
                    return vec!["% Default VLAN 1 may not be deleted.".to_string()];
                }
                device.vlans.remove(&id);
                return Vec::new();
            }
            device.vlans.entry(id).or_insert_with(|| VlanConfig {
                id,
                name: format!("VLAN{id:04}"),
            });
            device.cli_mode = CliMode::VlanConfig;
            device.cli_context = Some(id.to_string());
            Vec::new()
        }
        "spanning-tree" => {
            let Some(stp) = device.stp.as_mut() else {
                return vec!["% Spanning-tree is only available on switches".to_string()];
            };
            if args.len() < 3 {
                return vec!["% Incomplete command.".to_string()];
            }
            let sub = match match_keyword(args[1], &["mode", "vlan"]) {
                KeywordMatch::Ok(v) => v,
                _ => return invalid_at(raw, offset + 1),
            };
            if sub == "mode" {
                let mode = match match_keyword(args[2], &["pvst", "rapid-pvst"]) {
                    KeywordMatch::Ok("pvst") => StpMode::Pvst,
                    KeywordMatch::Ok("rapid-pvst") => StpMode::RapidPvst,
                    _ => return invalid_at(raw, offset + 2),
                };
                stp.mode = mode;
                return Vec::new();
            }
            // spanning-tree vlan <id> priority <n> | root primary|secondary
            let Ok(vlan_id) = args[2].parse::<u16>() else {
                return invalid_at(raw, offset + 2);
            };
            if !(1..=4094).contains(&vlan_id) {
                return invalid_at(raw, offset + 2);
            }
            if negated {
                stp.priorities.remove(&vlan_id);
                return Vec::new();
            }
            if args.len() < 5 {
                return vec!["% Incomplete command.".to_string()];
            }
            let action = match match_keyword(args[3], &["priority", "root"]) {
                KeywordMatch::Ok(v) => v,
                _ => return invalid_at(raw, offset + 3),
            };
            if action == "priority" {
                let Ok(prio) = args[4].parse::<u32>() else {
                    return vec![
                        "% Bridge Priority must be in increments of 4096 (0..61440).".to_string(),
                    ];
                };
                if prio > 61440 || prio % 4096 != 0 {
                    return vec![
                        "% Bridge Priority must be in increments of 4096 (0..61440).".to_string(),
                    ];
                }
                stp.priorities.insert(vlan_id, prio);
                return Vec::new();
            }
            let prio = match match_keyword(args[4], &["primary", "secondary"]) {
                KeywordMatch::Ok("primary") => 24576,
                KeywordMatch::Ok("secondary") => 28672,
                _ => return invalid_at(raw, offset + 4),
            };
            stp.priorities.insert(vlan_id, prio);
            Vec::new()
        }
        "router" => {
            if args.len() < 3 {
                return vec!["% Incomplete command.".to_string()];
            }
            if !matches!(match_keyword(args[1], &["ospf"]), KeywordMatch::Ok(_)) {
                return invalid_at(raw, offset + 1);
            }
            let Ok(pid) = args[2].parse::<u32>() else {
                return invalid_at(raw, offset + 2);
            };
            if !(1..=65535).contains(&pid) {
                return invalid_at(raw, offset + 2);
            }
            if negated {
                device.ospf = None;
                return Vec::new();
            }
            if device.ospf.as_ref().is_none_or(|o| o.process_id != pid) {
                device.ospf = Some(OspfConfig {
                    process_id: pid,
                    router_id: None,
                    reference_bandwidth: 100,
                    passive_interfaces: Vec::new(),
                    networks: Vec::new(),
                });
            }
            device.cli_mode = CliMode::RouterOspf;
            device.cli_context = Some(pid.to_string());
            Vec::new()
        }
        "access-list" => {
            // Standard numbered ACL: access-list <1-99> permit|deny <src> [wc]
            let Ok(acl_num) = args.get(1).copied().unwrap_or("").parse::<u16>() else {
                return invalid_at(raw, offset + 1);
            };
            if !(1..=99).contains(&acl_num) {
                return invalid_at(raw, offset + 1);
            }
            let acl_id = acl_num.to_string();
            if negated {
                device.acls.remove(&acl_id);
                return Vec::new();
            }
            if let Some(existing) = device.acls.get(&acl_id) {
                if existing.kind != AclKind::Standard {
                    return vec![format!(
                        "% ACL \"{acl_id}\" already exists as {}",
                        existing.kind
                    )];
                }
            }
            let Some(entry) = parse_standard_acl_entry(&args[2..]) else {
                return invalid_at(raw, offset + 2);
            };
            let acl = device
                .acls
                .entry(acl_id.clone())
                .or_insert_with(|| AclConfig {
                    id: acl_id,
                    kind: AclKind::Standard,
                    entries: Vec::new(),
                });
            acl.entries.push(entry);
            Vec::new()
        }
        "line" => {
            if args.len() < 3 {
                return vec!["% Incomplete command.".to_string()];
            }
            let line_type = match match_keyword(args[1], &["console", "vty"]) {
                KeywordMatch::Ok(v) => v,
                _ => return invalid_at(raw, offset + 1),
            };
            let Ok(start_line) = args[2].parse::<u32>() else {
                return invalid_at(raw, offset + 2);
            };
            let key = if line_type == "console" {
                if start_line != 0 || args.len() > 3 {
                    return invalid_at(raw, offset + 2);
                }
                "console 0".to_string()
            } else {
                if args.len() > 4 {
                    return invalid_at(raw, offset + 4);
                }
                let end_line = match args.get(3) {
                    Some(tok) => {
                        let Ok(val) = tok.parse::<u32>() else {
                            return invalid_at(raw, offset + 3);
                        };
                        val
                    }
                    None => start_line,
                };
                if end_line < start_line {
                    return invalid_at(raw, offset + 3);
                }
                format!("vty {start_line} {end_line}")
            };
            if !is_safe_record_key(&key) {
                return invalid_at(raw, offset + 2);
            }
            device
                .lines
                .entry(key.clone())
                .or_insert_with(|| LineConfig {
                    name: key.clone(),
                    login_local: false,
                    password: None,
                    transport_input: vec!["all".to_string()],
                });
            device.cli_mode = CliMode::LineConfig;
            device.cli_context = Some(key);
            Vec::new()
        }
        "ip" => run_global_ip_config(device, &args[1..], negated, raw, offset + 1),
        "ipv6" => run_global_ipv6_config(device, &args[1..], negated, raw, offset + 1),
        _ => invalid_at(raw, offset),
    }
}

fn run_global_ipv6_config(
    device: &mut DeviceState,
    args: &[&str],
    negated: bool,
    raw: &str,
    offset: usize,
) -> Vec<String> {
    if args.is_empty() {
        return vec!["% Incomplete command.".to_string()];
    }
    let sub = match match_keyword(args[0], &["unicast-routing", "route", "router"]) {
        KeywordMatch::Ok(v) => v,
        KeywordMatch::Ambiguous(_) => return vec![format!("% Ambiguous command: \"{raw}\"")],
        KeywordMatch::None => return invalid_at(raw, offset),
    };

    match sub {
        "unicast-routing" => {
            device.ipv6_unicast_routing = !negated;
            Vec::new()
        }
        "router" => {
            if args.len() < 3 {
                return vec!["% Incomplete command.".to_string()];
            }
            if !matches!(match_keyword(args[1], &["ospf"]), KeywordMatch::Ok(_)) {
                return invalid_at(raw, offset + 1);
            }
            let Ok(pid) = args[2].parse::<u32>() else {
                return invalid_at(raw, offset + 2);
            };
            if !(1..=65535).contains(&pid) {
                return invalid_at(raw, offset + 2);
            }
            if negated {
                device.ospfv3 = None;
                return Vec::new();
            }
            if device.ospfv3.as_ref().is_none_or(|o| o.process_id != pid) {
                device.ospfv3 = Some(Ospfv3Config {
                    process_id: pid,
                    router_id: None,
                    reference_bandwidth: 100,
                    passive_interfaces: Vec::new(),
                });
            }
            device.cli_mode = CliMode::RouterOspfv3;
            device.cli_context = Some(pid.to_string());
            Vec::new()
        }
        "route" => {
            if args.len() < 3 {
                return vec!["% Incomplete command.".to_string()];
            }
            let Some((addr, prefix)) = parse_ipv6_prefix(args[1]) else {
                return invalid_at(raw, offset + 1);
            };
            let Ok(prefix_net) = ipv6_network_of(&addr, prefix) else {
                return invalid_at(raw, offset + 1);
            };

            let mut out_interface: Option<String> = None;
            let mut next_hop: Option<String> = None;
            let mut idx = 2usize;

            if let Some(&tok) = args.get(idx) {
                if let Some(maybe_if) = normalize_interface_name(tok) {
                    out_interface = Some(maybe_if);
                    idx += 1;
                }
            }
            if let Some(&tok) = args.get(idx) {
                if is_valid_ipv6(tok) {
                    if let Ok(norm) = normalize_ipv6(tok) {
                        next_hop = Some(norm);
                        idx += 1;
                    }
                }
            }
            if out_interface.is_none() && next_hop.is_none() {
                return invalid_at(raw, offset + 2);
            }
            if let Some(nh) = &next_hop {
                if is_ipv6_link_local(nh) && out_interface.is_none() {
                    return vec!["% Interface required for link-local next-hop".to_string()];
                }
            }

            let mut ad = 1u16;
            if let Some(&tok) = args.get(idx) {
                let Ok(parsed_ad) = tok.parse::<u16>() else {
                    return invalid_at(raw, offset + idx);
                };
                if !(1..=255).contains(&parsed_ad) {
                    return invalid_at(raw, offset + idx);
                }
                ad = parsed_ad;
                idx += 1;
            }
            if args.get(idx).is_some() {
                return invalid_at(raw, offset + idx);
            }

            if negated {
                device.ipv6_static_routes.retain(|r| {
                    !(r.prefix == prefix_net
                        && r.prefix_length == prefix
                        && r.out_interface == out_interface
                        && r.next_hop == next_hop)
                });
                return Vec::new();
            }

            let exists = device.ipv6_static_routes.iter().any(|r| {
                r.prefix == prefix_net
                    && r.prefix_length == prefix
                    && r.out_interface == out_interface
                    && r.next_hop == next_hop
                    && r.ad == ad
            });
            if !exists {
                device.ipv6_static_routes.push(Ipv6StaticRoute {
                    prefix: prefix_net,
                    prefix_length: prefix,
                    next_hop,
                    out_interface,
                    ad,
                });
            }
            Vec::new()
        }
        _ => invalid_at(raw, offset),
    }
}

fn run_global_ip_config(
    device: &mut DeviceState,
    args: &[&str],
    negated: bool,
    raw: &str,
    offset: usize,
) -> Vec<String> {
    if args.is_empty() {
        return vec!["% Incomplete command.".to_string()];
    }
    let sub = match match_keyword(
        args[0],
        &["route", "domain-name", "dhcp", "nat", "access-list"],
    ) {
        KeywordMatch::Ok(v) => v,
        KeywordMatch::Ambiguous(_) => return vec![format!("% Ambiguous command: \"{raw}\"")],
        KeywordMatch::None => return invalid_at(raw, offset),
    };

    match sub {
        "domain-name" => {
            if negated {
                device.domain_name = None;
                return Vec::new();
            }
            let Some(&dom) = args.get(1) else {
                return vec!["% Incomplete command.".to_string()];
            };
            device.domain_name = Some(dom.to_string());
            Vec::new()
        }
        "route" => {
            if args.len() < 4 {
                return vec!["% Incomplete command.".to_string()];
            }
            let net = args[1];
            let mask = args[2];
            let nh_raw = args[3];
            if !is_valid_ipv4(net) {
                return invalid_at(raw, offset + 1);
            }
            if !is_valid_subnet_mask(mask) {
                return invalid_at(raw, offset + 2);
            }
            let next_hop = if is_valid_ipv4(nh_raw) {
                nh_raw.to_string()
            } else if let Some(canon) = normalize_interface_name(nh_raw) {
                canon
            } else {
                return invalid_at(raw, offset + 3);
            };
            let ad = match args.get(4) {
                Some(&tok) => {
                    let Ok(parsed) = tok.parse::<u16>() else {
                        return invalid_at(raw, offset + 4);
                    };
                    if !(1..=255).contains(&parsed) {
                        return invalid_at(raw, offset + 4);
                    }
                    parsed
                }
                None => 1,
            };

            if negated {
                device
                    .static_routes
                    .retain(|r| !(r.network == net && r.mask == mask && r.next_hop == next_hop));
                return Vec::new();
            }
            let exists = device.static_routes.iter().any(|r| {
                r.network == net && r.mask == mask && r.next_hop == next_hop && r.ad == ad
            });
            if !exists {
                device.static_routes.push(StaticRoute {
                    network: net.to_string(),
                    mask: mask.to_string(),
                    next_hop,
                    ad,
                });
            }
            Vec::new()
        }
        "dhcp" => {
            if args.len() < 3 {
                return vec!["% Incomplete command.".to_string()];
            }
            let dhcp_sub = match match_keyword(args[1], &["pool", "excluded-address"]) {
                KeywordMatch::Ok(v) => v,
                _ => return invalid_at(raw, offset + 1),
            };
            if dhcp_sub == "excluded-address" {
                let start = args[2];
                let end = args.get(3).copied();
                if !is_valid_ipv4(start) {
                    return invalid_at(raw, offset + 2);
                }
                if let Some(e) = end {
                    if !is_valid_ipv4(e) {
                        return invalid_at(raw, offset + 3);
                    }
                }
                if negated {
                    device.dhcp_excluded.retain(|e| {
                        !(e.start == start && (end.is_none() || e.end.as_deref() == end))
                    });
                    return Vec::new();
                }
                let end_owned = end.map(str::to_string);
                let exists = device
                    .dhcp_excluded
                    .iter()
                    .any(|e| e.start == start && e.end == end_owned);
                if !exists {
                    device.dhcp_excluded.push(DhcpExcludedRange {
                        start: start.to_string(),
                        end: end_owned,
                    });
                }
                return Vec::new();
            }
            let pool_name = args[2];
            if !is_safe_record_key(pool_name) {
                return invalid_at(raw, offset + 2);
            }
            if negated {
                device.dhcp_pools.remove(pool_name);
                return Vec::new();
            }
            device
                .dhcp_pools
                .entry(pool_name.to_string())
                .or_insert_with(|| DhcpPoolConfig {
                    name: pool_name.to_string(),
                    network: None,
                    mask: None,
                    default_router: None,
                    dns_server: None,
                });
            device.cli_mode = CliMode::DhcpConfig;
            device.cli_context = Some(pool_name.to_string());
            Vec::new()
        }
        "nat" => {
            // ip nat inside source list <acl> interface <if> overload
            if negated {
                device.nat_overload = None;
                return Vec::new();
            }
            if args.len() < 8 {
                return vec!["% Incomplete command.".to_string()];
            }
            let list_idx = args.iter().position(|a| a.eq_ignore_ascii_case("list"));
            let if_idx = args
                .iter()
                .position(|a| a.to_ascii_lowercase().starts_with("int"));
            let has_overload = args
                .iter()
                .any(|a| a.to_ascii_lowercase().starts_with("over"));
            let (Some(list_idx), Some(if_idx)) = (list_idx, if_idx) else {
                return invalid_at(raw, offset + 1);
            };
            if !has_overload {
                return invalid_at(raw, offset + 1);
            }
            let Some(&acl) = args.get(list_idx + 1) else {
                return invalid_at(raw, offset + list_idx + 1);
            };
            if !is_safe_record_key(acl) {
                return invalid_at(raw, offset + list_idx + 1);
            }
            let out_if = args
                .get(if_idx + 1)
                .and_then(|raw_if| normalize_interface_name(raw_if));
            let Some(out_if) = out_if else {
                return invalid_at(raw, offset + if_idx + 1);
            };
            device.nat_overload = Some(NatOverloadConfig {
                acl: acl.to_string(),
                out_interface: out_if,
            });
            Vec::new()
        }
        "access-list" => {
            if args.len() < 3 {
                return vec!["% Incomplete command.".to_string()];
            }
            let kind = match match_keyword(args[1], &["standard", "extended"]) {
                KeywordMatch::Ok("standard") => AclKind::Standard,
                KeywordMatch::Ok("extended") => AclKind::Extended,
                _ => return invalid_at(raw, offset + 1),
            };
            let name = args[2];
            if !is_safe_record_key(name) {
                return invalid_at(raw, offset + 2);
            }
            if negated {
                device.acls.remove(name);
                return Vec::new();
            }
            if let Some(existing) = device.acls.get(name) {
                if existing.kind != kind {
                    return vec![format!(
                        "% ACL \"{name}\" already exists as {}",
                        existing.kind
                    )];
                }
            } else {
                device.acls.insert(
                    name.to_string(),
                    AclConfig {
                        id: name.to_string(),
                        kind,
                        entries: Vec::new(),
                    },
                );
            }
            device.cli_mode = match kind {
                AclKind::Standard => CliMode::StdNacl,
                AclKind::Extended => CliMode::ExtNacl,
            };
            device.cli_context = Some(name.to_string());
            Vec::new()
        }
        _ => invalid_at(raw, offset),
    }
}

pub fn run_vlan_config(device: &mut DeviceState, tokens: &[&str], raw: &str) -> Vec<String> {
    let id = device
        .cli_context
        .as_deref()
        .and_then(|s| s.parse::<u16>().ok());
    let Some(id) = id else {
        device.cli_mode = CliMode::GlobalConfig;
        return Vec::new();
    };
    let Some(vlan) = device.vlans.get_mut(&id) else {
        device.cli_mode = CliMode::GlobalConfig;
        return Vec::new();
    };

    let negated = tokens[0].eq_ignore_ascii_case("no");
    let args = if negated { &tokens[1..] } else { tokens };
    let offset = usize::from(negated);
    if args.is_empty() {
        return vec!["% Incomplete command.".to_string()];
    }
    if !matches!(match_keyword(args[0], &["name"]), KeywordMatch::Ok(_)) {
        return invalid_at(raw, offset);
    }
    if negated {
        vlan.name = format!("VLAN{id:04}");
        return Vec::new();
    }
    if args.len() < 2 {
        return vec!["% Incomplete command.".to_string()];
    }
    vlan.name = args[1..].join("_");
    Vec::new()
}

pub fn run_line_config(device: &mut DeviceState, tokens: &[&str], raw: &str) -> Vec<String> {
    let Some(ctx) = device.cli_context.clone() else {
        device.cli_mode = CliMode::GlobalConfig;
        return Vec::new();
    };
    let Some(line) = device.lines.get_mut(&ctx) else {
        device.cli_mode = CliMode::GlobalConfig;
        return Vec::new();
    };

    let negated = tokens[0].eq_ignore_ascii_case("no");
    let args = if negated { &tokens[1..] } else { tokens };
    let offset = usize::from(negated);
    if args.is_empty() {
        return vec!["% Incomplete command.".to_string()];
    }

    let matched = match match_keyword(args[0], &["login", "password", "transport"]) {
        KeywordMatch::Ok(v) => v,
        _ => return invalid_at(raw, offset),
    };
    if matched == "login" {
        if negated {
            line.login_local = false;
            return Vec::new();
        }
        if let Some(&sub) = args.get(1) {
            if !matches!(match_keyword(sub, &["local"]), KeywordMatch::Ok(_)) {
                return invalid_at(raw, offset + 1);
            }
        }
        line.login_local = true;
        return Vec::new();
    }
    if matched == "password" {
        line.password = if negated {
            None
        } else {
            Some(args[1..].join(" "))
        };
        return Vec::new();
    }
    // transport input ssh|telnet|all|none
    if args.len() < 3 || !matches!(match_keyword(args[1], &["input"]), KeywordMatch::Ok(_)) {
        return invalid_at(raw, offset + 1);
    }
    if negated {
        line.transport_input = vec!["all".to_string()];
        return Vec::new();
    }
    let mut protos = Vec::new();
    for &tok in &args[2..] {
        match match_keyword(tok, &["ssh", "telnet", "all", "none"]) {
            KeywordMatch::Ok(v) => protos.push(v.to_string()),
            _ => return invalid_at(raw, offset + 2),
        }
    }
    line.transport_input = protos;
    Vec::new()
}

pub fn run_dhcp_pool_config(device: &mut DeviceState, tokens: &[&str], raw: &str) -> Vec<String> {
    let Some(ctx) = device.cli_context.clone() else {
        device.cli_mode = CliMode::GlobalConfig;
        return Vec::new();
    };
    let Some(pool) = device.dhcp_pools.get_mut(&ctx) else {
        device.cli_mode = CliMode::GlobalConfig;
        return Vec::new();
    };

    let negated = tokens[0].eq_ignore_ascii_case("no");
    let args = if negated { &tokens[1..] } else { tokens };
    let offset = usize::from(negated);
    if args.is_empty() {
        return vec!["% Incomplete command.".to_string()];
    }

    let matched = match match_keyword(args[0], &["network", "default-router", "dns-server"]) {
        KeywordMatch::Ok(v) => v,
        _ => return invalid_at(raw, offset),
    };

    if matched == "network" {
        if negated {
            pool.network = None;
            pool.mask = None;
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
        pool.network = Some(args[1].to_string());
        pool.mask = Some(args[2].to_string());
        return Vec::new();
    }
    if matched == "default-router" {
        if negated {
            pool.default_router = None;
            return Vec::new();
        }
        let Some(&ip) = args.get(1) else {
            return invalid_at(raw, offset + 1);
        };
        if !is_valid_ipv4(ip) {
            return invalid_at(raw, offset + 1);
        }
        pool.default_router = Some(ip.to_string());
        return Vec::new();
    }
    if negated {
        pool.dns_server = None;
        return Vec::new();
    }
    let Some(&ip) = args.get(1) else {
        return invalid_at(raw, offset + 1);
    };
    if !is_valid_ipv4(ip) {
        return invalid_at(raw, offset + 1);
    }
    pool.dns_server = Some(ip.to_string());
    Vec::new()
}
