use crate::cli::shared::{invalid_at, match_keyword, KeywordMatch};
use crate::ios_names::{is_valid_ipv4, is_valid_wildcard, normalize_interface_name};
use crate::types::{CliMode, DeviceState, OspfNetworkStatement};

pub fn run_router_ospf_config(device: &mut DeviceState, tokens: &[&str], raw: &str) -> Vec<String> {
    let Some(ospf) = device.ospf.as_mut() else {
        device.cli_mode = CliMode::GlobalConfig;
        return vec!["% No active OSPF context".to_string()];
    };

    let negated = tokens[0].eq_ignore_ascii_case("no");
    let args = if negated { &tokens[1..] } else { tokens };
    let offset = usize::from(negated);
    if args.is_empty() {
        return vec!["% Incomplete command.".to_string()];
    }

    let matched = match match_keyword(
        args[0],
        &["network", "router-id", "passive-interface", "auto-cost"],
    ) {
        KeywordMatch::Ok(v) => v,
        KeywordMatch::Ambiguous(_) => return vec![format!("% Ambiguous command: \"{raw}\"")],
        KeywordMatch::None => return invalid_at(raw, offset),
    };

    match matched {
        "router-id" => {
            if negated {
                ospf.router_id = None;
                return Vec::new();
            }
            let Some(&rid) = args.get(1) else {
                return invalid_at(raw, offset + 1);
            };
            if !is_valid_ipv4(rid) {
                return invalid_at(raw, offset + 1);
            }
            ospf.router_id = Some(rid.to_string());
            Vec::new()
        }
        "passive-interface" => {
            if args.len() < 2 {
                return vec!["% Incomplete command.".to_string()];
            }
            let raw_if = args[1..].join("");
            let Some(canonical) = normalize_interface_name(&raw_if) else {
                return invalid_at(raw, offset + 1);
            };
            if negated {
                ospf.passive_interfaces.retain(|p| p != &canonical);
            } else if !ospf.passive_interfaces.contains(&canonical) {
                ospf.passive_interfaces.push(canonical);
            }
            Vec::new()
        }
        "auto-cost" => {
            if negated {
                ospf.reference_bandwidth = 100;
                return Vec::new();
            }
            if args.len() < 3
                || !matches!(
                    match_keyword(args[1], &["reference-bandwidth"]),
                    KeywordMatch::Ok(_)
                )
            {
                return invalid_at(raw, offset + 1);
            }
            let Ok(mbps) = args[2].parse::<u32>() else {
                return invalid_at(raw, offset + 2);
            };
            if !(1..=4_294_967).contains(&mbps) {
                return invalid_at(raw, offset + 2);
            }
            ospf.reference_bandwidth = mbps;
            Vec::new()
        }
        "network" => {
            if args.len() < 5 {
                return vec!["% Incomplete command.".to_string()];
            }
            let net = args[1];
            let wc = args[2];
            if !is_valid_ipv4(net) {
                return invalid_at(raw, offset + 1);
            }
            if !is_valid_wildcard(wc) {
                return invalid_at(raw, offset + 2);
            }
            if !matches!(match_keyword(args[3], &["area"]), KeywordMatch::Ok(_)) {
                return invalid_at(raw, offset + 3);
            }
            let Ok(area) = args[4].parse::<u32>() else {
                return invalid_at(raw, offset + 4);
            };

            if negated {
                ospf.networks
                    .retain(|n| !(n.network == net && n.wildcard == wc && n.area == area));
                return Vec::new();
            }
            let exists = ospf
                .networks
                .iter()
                .any(|n| n.network == net && n.wildcard == wc && n.area == area);
            if !exists {
                ospf.networks.push(OspfNetworkStatement {
                    network: net.to_string(),
                    wildcard: wc.to_string(),
                    area,
                });
            }
            Vec::new()
        }
        _ => invalid_at(raw, offset),
    }
}

pub fn run_router_ospfv3_config(
    device: &mut DeviceState,
    tokens: &[&str],
    raw: &str,
) -> Vec<String> {
    let Some(ospfv3) = device.ospfv3.as_mut() else {
        device.cli_mode = CliMode::GlobalConfig;
        return vec!["% No active OSPFv3 context".to_string()];
    };

    let negated = tokens[0].eq_ignore_ascii_case("no");
    let args = if negated { &tokens[1..] } else { tokens };
    let offset = usize::from(negated);
    if args.is_empty() {
        return vec!["% Incomplete command.".to_string()];
    }

    let matched = match match_keyword(args[0], &["router-id", "passive-interface", "auto-cost"]) {
        KeywordMatch::Ok(v) => v,
        KeywordMatch::Ambiguous(_) => return vec![format!("% Ambiguous command: \"{raw}\"")],
        KeywordMatch::None => return invalid_at(raw, offset),
    };

    match matched {
        "router-id" => {
            if negated {
                ospfv3.router_id = None;
                return Vec::new();
            }
            let Some(&rid) = args.get(1) else {
                return invalid_at(raw, offset + 1);
            };
            if !is_valid_ipv4(rid) {
                return invalid_at(raw, offset + 1);
            }
            ospfv3.router_id = Some(rid.to_string());
            Vec::new()
        }
        "passive-interface" => {
            if args.len() < 2 {
                return vec!["% Incomplete command.".to_string()];
            }
            let raw_if = args[1..].join("");
            let Some(canonical) = normalize_interface_name(&raw_if) else {
                return invalid_at(raw, offset + 1);
            };
            if negated {
                ospfv3.passive_interfaces.retain(|p| p != &canonical);
            } else if !ospfv3.passive_interfaces.contains(&canonical) {
                ospfv3.passive_interfaces.push(canonical);
            }
            Vec::new()
        }
        "auto-cost" => {
            if negated {
                ospfv3.reference_bandwidth = 100;
                return Vec::new();
            }
            if args.len() < 3
                || !matches!(
                    match_keyword(args[1], &["reference-bandwidth"]),
                    KeywordMatch::Ok(_)
                )
            {
                return invalid_at(raw, offset + 1);
            }
            let Ok(mbps) = args[2].parse::<u32>() else {
                return invalid_at(raw, offset + 2);
            };
            if !(1..=4_294_967).contains(&mbps) {
                return invalid_at(raw, offset + 2);
            }
            ospfv3.reference_bandwidth = mbps;
            Vec::new()
        }
        _ => invalid_at(raw, offset),
    }
}
