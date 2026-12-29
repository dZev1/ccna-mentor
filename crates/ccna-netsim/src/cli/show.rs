use crate::cli::shared::{invalid_at, match_keyword, KeywordMatch};
use crate::cli::trees::SHOW_TREE;
use crate::engine::recompute_topology;
use crate::render::{
    render_access_lists, render_dhcp_pools, render_ether_channel_summary, render_interfaces_trunk,
    render_ip_interface_brief, render_ip_route, render_ipv6_interface_brief, render_ipv6_protocols,
    render_ipv6_route, render_nat_translations, render_ospf_interface, render_ospf_neighbors,
    render_ospfv3_interface, render_ospfv3_neighbors, render_port_security, render_running_config,
    render_spanning_tree, render_vlan_brief,
};
use crate::types::{DeviceRole, NetworkState};

pub fn run_show_command(
    network: &NetworkState,
    device_id: &str,
    args: &[&str],
    raw: &str,
    is_privileged: bool,
) -> Vec<String> {
    if args.is_empty() {
        return vec!["% Incomplete command.".to_string()];
    }
    let candidates: Vec<&str> = SHOW_TREE.iter().map(|h| h.kw).collect();
    let first = match match_keyword(args[0], &candidates) {
        KeywordMatch::Ok(v) => v,
        KeywordMatch::Ambiguous(_) => return vec![format!("% Ambiguous command: \"{raw}\"")],
        KeywordMatch::None => return invalid_at(raw, 1),
    };

    let device = &network.devices[device_id];
    let derived = recompute_topology(network);

    match first {
        "running-config" => {
            if !is_privileged {
                return vec![
                    "% Invalid input detected at privileged level (use enable first).".to_string(),
                ];
            }
            render_running_config(device)
        }
        "startup-config" => {
            if !is_privileged {
                return vec![
                    "% Invalid input detected at privileged level (use enable first).".to_string(),
                ];
            }
            match &device.saved_config {
                Some(cfg) if !cfg.is_empty() => cfg.split('\n').map(str::to_string).collect(),
                _ => vec!["startup-config is not present".to_string()],
            }
        }
        "version" => vec![
            format!(
                "Cisco IOS Software, CCNA Mentor Virtual {}",
                if device.role == DeviceRole::Switch {
                    "Switch"
                } else {
                    "Router"
                }
            ),
            format!("{} uptime is 1 hour, 12 minutes", device.hostname),
            "Configuration register is 0x2102".to_string(),
        ],
        "vlan" => {
            if let Some(&sub) = args.get(1) {
                if !matches!(match_keyword(sub, &["brief"]), KeywordMatch::Ok(_)) {
                    return invalid_at(raw, 2);
                }
            }
            render_vlan_brief(device)
        }
        "interfaces" => {
            if let Some(&sub_tok) = args.get(1) {
                return match match_keyword(sub_tok, &["trunk", "status"]) {
                    KeywordMatch::Ok("trunk") => render_interfaces_trunk(device),
                    KeywordMatch::Ok("status") => {
                        render_ip_interface_brief(device, network, &derived)
                    }
                    _ => invalid_at(raw, 2),
                };
            }
            render_ip_interface_brief(device, network, &derived)
        }
        "etherchannel" => {
            if let Some(&sub) = args.get(1) {
                if !matches!(match_keyword(sub, &["summary"]), KeywordMatch::Ok(_)) {
                    return invalid_at(raw, 2);
                }
            }
            render_ether_channel_summary(device, &derived)
        }
        "spanning-tree" => render_spanning_tree(device, &derived),
        "access-lists" => render_access_lists(device),
        "port-security" => render_port_security(device),
        "ip" => {
            if args.len() < 2 {
                return vec!["% Incomplete command.".to_string()];
            }
            let ip_sub = match match_keyword(
                args[1],
                &[
                    "interface",
                    "route",
                    "ospf",
                    "protocols",
                    "access-lists",
                    "dhcp",
                    "nat",
                    "ssh",
                ],
            ) {
                KeywordMatch::Ok(v) => v,
                KeywordMatch::Ambiguous(_) => {
                    return vec![format!("% Ambiguous command: \"{raw}\"")]
                }
                KeywordMatch::None => return invalid_at(raw, 2),
            };
            match ip_sub {
                "interface" => {
                    if let Some(&sub) = args.get(2) {
                        if !matches!(match_keyword(sub, &["brief"]), KeywordMatch::Ok(_)) {
                            return invalid_at(raw, 3);
                        }
                    }
                    render_ip_interface_brief(device, network, &derived)
                }
                "route" => render_ip_route(device, &derived),
                "ospf" => {
                    let Some(&sub_tok) = args.get(2) else {
                        return render_ospf_neighbors(device, &derived);
                    };
                    match match_keyword(sub_tok, &["neighbor", "interface"]) {
                        KeywordMatch::Ok("neighbor") => render_ospf_neighbors(device, &derived),
                        KeywordMatch::Ok("interface") => render_ospf_interface(device),
                        KeywordMatch::Ambiguous(_) => {
                            vec![format!("% Ambiguous command: \"{raw}\"")]
                        }
                        _ => invalid_at(raw, 3),
                    }
                }
                "protocols" => {
                    let Some(ospf) = &device.ospf else {
                        return vec!["(no dynamic routing protocols configured)".to_string()];
                    };
                    let passive = if ospf.passive_interfaces.is_empty() {
                        "none".to_string()
                    } else {
                        ospf.passive_interfaces.join(", ")
                    };
                    let mut out = vec![
                        format!("Routing Protocol is \"ospf {}\"", ospf.process_id),
                        format!(
                            "  Router ID {}",
                            ospf.router_id.as_deref().unwrap_or("(auto)")
                        ),
                        format!(
                            "  Reference bandwidth unit is {} mbps",
                            ospf.reference_bandwidth
                        ),
                        format!("  Passive Interface(s): {passive}"),
                        "  Routing for Networks:".to_string(),
                    ];
                    for n in &ospf.networks {
                        out.push(format!("    {} {} area {}", n.network, n.wildcard, n.area));
                    }
                    out
                }
                "access-lists" => render_access_lists(device),
                "dhcp" => render_dhcp_pools(device),
                "nat" => render_nat_translations(network),
                "ssh" => {
                    let enabled = device.rsa_key_bits.is_some_and(|b| b > 0)
                        && device.domain_name.as_ref().is_some_and(|d| !d.is_empty());
                    vec![format!(
                        "SSH {}",
                        if enabled {
                            "Enabled - version 2.0"
                        } else {
                            "Disabled (set ip domain-name and crypto key generate rsa)"
                        }
                    )]
                }
                _ => invalid_at(raw, 2),
            }
        }
        "ipv6" => {
            if args.len() < 2 {
                return vec!["% Incomplete command.".to_string()];
            }
            let ipv6_sub =
                match match_keyword(args[1], &["interface", "route", "ospf", "protocols"]) {
                    KeywordMatch::Ok(v) => v,
                    KeywordMatch::Ambiguous(_) => {
                        return vec![format!("% Ambiguous command: \"{raw}\"")]
                    }
                    KeywordMatch::None => return invalid_at(raw, 2),
                };
            match ipv6_sub {
                "interface" => {
                    if let Some(&sub) = args.get(2) {
                        if !matches!(match_keyword(sub, &["brief"]), KeywordMatch::Ok(_)) {
                            return invalid_at(raw, 3);
                        }
                    }
                    render_ipv6_interface_brief(device, network, &derived)
                }
                "route" => render_ipv6_route(device, &derived),
                "ospf" => {
                    let Some(&sub_tok) = args.get(2) else {
                        return render_ospfv3_neighbors(device, &derived);
                    };
                    match match_keyword(sub_tok, &["neighbor", "interface"]) {
                        KeywordMatch::Ok("neighbor") => render_ospfv3_neighbors(device, &derived),
                        KeywordMatch::Ok("interface") => render_ospfv3_interface(device),
                        KeywordMatch::Ambiguous(_) => {
                            vec![format!("% Ambiguous command: \"{raw}\"")]
                        }
                        _ => invalid_at(raw, 3),
                    }
                }
                "protocols" => render_ipv6_protocols(device),
                _ => invalid_at(raw, 2),
            }
        }
        _ => invalid_at(raw, 1),
    }
}
