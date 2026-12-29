use crate::ipv4::{contains_address, format_ipv4, ipv4_from_octets, network_address, Ipv4Cidr};
use crate::rng::Rng;
use crate::show::registry::ShowError;
use crate::show::types::RawShowScenario;

#[derive(Debug, Clone, PartialEq, Eq)]
struct RouteEntry {
    code: &'static str,
    cidr: Ipv4Cidr,
    ad: u32,
    metric: u32,
    next_hop: Option<String>,
    iface: &'static str,
    action_label: String,
}

const ROUTER_NAMES: [&str; 6] = ["R1", "R2", "R3", "R-EDGE", "R-CORE", "R-BRANCH"];
const INTERFACES: [&str; 6] = [
    "GigabitEthernet0/0",
    "GigabitEthernet0/1",
    "GigabitEthernet0/2",
    "GigabitEthernet0/3",
    "Serial0/0/0",
    "Serial0/0/1",
];

fn make_action_label(next_hop: Option<&str>, iface: &str) -> String {
    match next_hop {
        None => format!("Entregar directamente por {iface} (red conectada)"),
        Some(nh) => format!("Reenviar vía {nh} por {iface}"),
    }
}

fn format_route_line(entry: &RouteEntry) -> String {
    let prefix_text = format!("{}/{}", format_ipv4(entry.cidr.address), entry.cidr.prefix);
    let code_pad = format!("{:<4}", entry.code);
    match &entry.next_hop {
        None => format!(
            "{code_pad} {prefix_text} is directly connected, {}",
            entry.iface
        ),
        Some(nh) => format!(
            "{code_pad} {prefix_text} [{}/{}] via {nh}, {}",
            entry.ad, entry.metric, entry.iface
        ),
    }
}

fn solve_longest_prefix_match(routes: &[RouteEntry], dest_ip: u32) -> Option<usize> {
    let mut winner: Option<usize> = None;
    for (idx, route) in routes.iter().enumerate() {
        if !contains_address(route.cidr, dest_ip).unwrap_or(false) {
            continue;
        }
        let replace = match winner {
            None => true,
            Some(w_idx) => {
                let w = &routes[w_idx];
                route.cidr.prefix > w.cidr.prefix
                    || (route.cidr.prefix == w.cidr.prefix && route.ad < w.ad)
            }
        };
        if replace {
            winner = Some(idx);
        }
    }
    winner
}

fn pick_unique_distractors(
    correct: &str,
    candidates: &[String],
    fallback: &str,
) -> Result<[String; 3], ShowError> {
    let mut unique: Vec<String> = Vec::with_capacity(3);
    for item in candidates {
        if item == correct || unique.iter().any(|u| u == item) {
            continue;
        }
        unique.push(item.clone());
        if unique.len() == 3 {
            break;
        }
    }
    if unique.len() < 3 && fallback != correct && !unique.iter().any(|u| u == fallback) {
        unique.push(fallback.to_string());
    }
    unique.try_into().map_err(|_| {
        ShowError("ip-route generator could not build 3 unique distractors".to_string())
    })
}

pub fn generate_ip_route_scenario(
    rng: &mut Rng,
    difficulty: u8,
) -> Result<RawShowScenario, ShowError> {
    let hostname = *rng.pick(&ROUTER_NAMES).expect("non-empty router names");
    let use_172 = rng.bool(0.45);
    let first_octet: u8 = if use_172 { 172 } else { 10 };
    let second_octet: u8 = if use_172 {
        rng.int(16, 32) as u8
    } else {
        rng.int(10, 220) as u8
    };
    let third_octet: u8 = rng.int(1, 240) as u8;
    let quarter: u8 = *rng.pick(&[0u8, 64, 128, 192]).expect("non-empty");
    let other_quarter: u8 = if quarter == 0 { 64 } else { 0 };
    let block28: u8 = quarter + *rng.pick(&[0u8, 16, 32, 48]).expect("non-empty");
    let sibling_block28: u8 = if block28 == quarter {
        quarter + 16
    } else {
        quarter
    };

    let ifaces = rng
        .sample(&INTERFACES, 6)
        .map_err(|_| ShowError("insufficient interfaces for ip-route scenario".to_string()))?;
    let [if0, if1, if2, if3, if4, if5]: [&str; 6] = ifaces
        .try_into()
        .map_err(|_| ShowError("insufficient interfaces for ip-route scenario".to_string()))?;

    let transit_base = rng.int(1, 15);
    let nh =
        |rng: &mut Rng, index: i64| format!("192.168.{}.{}", transit_base + index, rng.int(2, 250));

    let nh0 = nh(rng, 0);
    let route16 = RouteEntry {
        code: if difficulty >= 4 { "D" } else { "O" },
        cidr: network_address(Ipv4Cidr {
            address: ipv4_from_octets(first_octet, second_octet, 0, 0),
            prefix: 16,
        })
        .expect("valid cidr"),
        ad: if difficulty >= 4 { 90 } else { 110 },
        metric: if difficulty >= 4 { 30_720 } else { 20 },
        action_label: make_action_label(Some(&nh0), if0),
        next_hop: Some(nh0),
        iface: if0,
    };

    let nh1 = nh(rng, 1);
    let route24 = RouteEntry {
        code: if difficulty >= 4 { "S" } else { "D" },
        cidr: network_address(Ipv4Cidr {
            address: ipv4_from_octets(first_octet, second_octet, third_octet, 0),
            prefix: 24,
        })
        .expect("valid cidr"),
        ad: if difficulty >= 4 { 1 } else { 90 },
        metric: if difficulty >= 4 { 0 } else { 28_160 },
        action_label: make_action_label(Some(&nh1), if1),
        next_hop: Some(nh1),
        iface: if1,
    };

    // Preserve exact TS evaluation order: code -> metric -> nextHop
    let route26_code = if difficulty >= 4 {
        "O"
    } else {
        *rng.pick(&["O", "S"]).expect("non-empty")
    };
    let route26_metric = rng.int(10, 65) as u32;
    let nh2 = nh(rng, 2);
    let route26 = RouteEntry {
        code: route26_code,
        cidr: network_address(Ipv4Cidr {
            address: ipv4_from_octets(first_octet, second_octet, third_octet, quarter),
            prefix: 26,
        })
        .expect("valid cidr"),
        ad: if route26_code == "S" { 1 } else { 110 },
        metric: if route26_code == "S" {
            0
        } else {
            route26_metric
        },
        action_label: make_action_label(Some(&nh2), if2),
        next_hop: Some(nh2),
        iface: if2,
    };

    let nh3 = nh(rng, 3);
    let route28 = RouteEntry {
        code: if difficulty >= 4 { "R" } else { "O" },
        cidr: network_address(Ipv4Cidr {
            address: ipv4_from_octets(first_octet, second_octet, third_octet, block28),
            prefix: 28,
        })
        .expect("valid cidr"),
        ad: if difficulty >= 4 { 120 } else { 110 },
        metric: if difficulty >= 4 { 2 } else { 15 },
        action_label: make_action_label(Some(&nh3), if3),
        next_hop: Some(nh3),
        iface: if3,
    };

    let route_connected = RouteEntry {
        code: "C",
        cidr: network_address(Ipv4Cidr {
            address: ipv4_from_octets(first_octet, second_octet, third_octet, other_quarter),
            prefix: 26,
        })
        .expect("valid cidr"),
        ad: 0,
        metric: 0,
        next_hop: None,
        iface: if4,
        action_label: make_action_label(None, if4),
    };

    let nh4 = nh(rng, 4);
    let default_next_hop = nh4.clone();
    let default_route = RouteEntry {
        code: "S*",
        cidr: Ipv4Cidr {
            address: 0,
            prefix: 0,
        },
        ad: 1,
        metric: 0,
        action_label: make_action_label(Some(&nh4), if5),
        next_hop: Some(nh4),
        iface: if5,
    };

    let mut raw_routes: Vec<RouteEntry> = vec![route16, route24];
    if difficulty >= 2 {
        raw_routes.push(route26);
    }
    if difficulty >= 3 {
        raw_routes.push(route28);
    }
    if difficulty >= 2 || rng.bool(0.5) {
        raw_routes.push(route_connected);
    }
    let include_default = difficulty <= 3 || rng.bool(0.75);
    if include_default {
        raw_routes.push(default_route);
    }

    let target_mode = rng.int(0, 5);
    let dest_ip = if difficulty == 1 {
        if target_mode == 0 && include_default {
            ipv4_from_octets(203, 0, 113, rng.int(10, 200) as u8)
        } else if target_mode <= 2 {
            ipv4_from_octets(
                first_octet,
                second_octet,
                third_octet,
                rng.int(1, 250) as u8,
            )
        } else {
            let other_third = ((i64::from(third_octet) + rng.int(2, 10)) % 250) as u8;
            ipv4_from_octets(
                first_octet,
                second_octet,
                other_third,
                rng.int(1, 250) as u8,
            )
        }
    } else if difficulty == 2 {
        if target_mode == 0 {
            ipv4_from_octets(
                first_octet,
                second_octet,
                third_octet,
                other_quarter + rng.int(2, 60) as u8,
            )
        } else if target_mode <= 2 {
            ipv4_from_octets(
                first_octet,
                second_octet,
                third_octet,
                quarter + rng.int(2, 60) as u8,
            )
        } else if target_mode == 3 {
            let third_in_24 = if quarter == 0 {
                130 + rng.int(1, 50) as u8
            } else {
                1 + rng.int(1, 50) as u8
            };
            ipv4_from_octets(first_octet, second_octet, third_octet, third_in_24)
        } else {
            ipv4_from_octets(198, 51, 100, rng.int(10, 200) as u8)
        }
    } else if target_mode == 0 {
        ipv4_from_octets(
            first_octet,
            second_octet,
            third_octet,
            block28 + rng.int(1, 14) as u8,
        )
    } else if target_mode == 1 {
        ipv4_from_octets(
            first_octet,
            second_octet,
            third_octet,
            sibling_block28 + rng.int(1, 14) as u8,
        )
    } else if target_mode == 2 {
        let host_outside_both_26 = if quarter == 0 || other_quarter == 0 {
            128 + rng.int(1, 60) as u8
        } else {
            rng.int(1, 60) as u8
        };
        ipv4_from_octets(first_octet, second_octet, third_octet, host_outside_both_26)
    } else if target_mode == 3 {
        ipv4_from_octets(
            first_octet,
            second_octet,
            third_octet,
            other_quarter + rng.int(2, 60) as u8,
        )
    } else {
        ipv4_from_octets(198, 51, 100, rng.int(5, 220) as u8)
    };

    let ordered_routes = rng.shuffle(&raw_routes);
    let winner_idx = solve_longest_prefix_match(&ordered_routes, dest_ip);

    let mut lines: Vec<String> = vec![
        "Codes: L - local, C - connected, S - static, R - RIP, M - mobile, B - BGP".to_string(),
        "       D - EIGRP, EX - EIGRP external, O - OSPF, IA - OSPF inter area".to_string(),
        "       * - candidate default, U - per-user static route, o - ODR".to_string(),
        String::new(),
        if include_default {
            format!("Gateway of last resort is {default_next_hop} to network 0.0.0.0")
        } else {
            "Gateway of last resort is not set".to_string()
        },
        String::new(),
    ];

    let mut winner_line = 5usize;
    for (idx, route) in ordered_routes.iter().enumerate() {
        lines.push(format_route_line(route));
        if winner_idx == Some(idx) {
            winner_line = lines.len();
        }
    }

    let drop_label = "Descartar el paquete (no hay ruta coincidente)";
    let correct_answer = match winner_idx {
        None => drop_label.to_string(),
        Some(idx) => ordered_routes[idx].action_label.clone(),
    };

    let distractor_pool: Vec<String> = ordered_routes
        .iter()
        .enumerate()
        .filter(|&(idx, _)| winner_idx != Some(idx))
        .map(|(_, r)| r.action_label.clone())
        .collect();

    let distractors = pick_unique_distractors(&correct_answer, &distractor_pool, drop_label)?;
    let dest_str = format_ipv4(dest_ip);

    let mut matching_routes: Vec<&RouteEntry> = ordered_routes
        .iter()
        .filter(|r| contains_address(r.cidr, dest_ip).unwrap_or(false))
        .collect();
    matching_routes.sort_by_key(|r| std::cmp::Reverse(r.cidr.prefix));

    let explanation = match winner_idx {
        None => format!(
            "Ninguna ruta de la tabla contiene a {dest_str} y no existe Gateway of last resort (0.0.0.0/0), por lo que {hostname} descarta el paquete."
        ),
        Some(idx) => {
            let winner = &ordered_routes[idx];
            if matching_routes.len() > 1 {
                let matched_list = matching_routes
                    .iter()
                    .map(|r| format!("{}/{}", format_ipv4(r.cidr.address), r.cidr.prefix))
                    .collect::<Vec<_>>()
                    .join(", ");
                format!(
                    "Varias rutas coinciden con {dest_str} ({matched_list}). IOS aplica Longest Prefix Match antes que la distancia administrativa (AD), por lo que gana {}/{} ({}, AD {}): {}.",
                    format_ipv4(winner.cidr.address),
                    winner.cidr.prefix,
                    winner.code,
                    winner.ad,
                    winner.action_label
                )
            } else {
                format!(
                    "La ruta más específica que contiene a {dest_str} es {}/{} ({}): {}.",
                    format_ipv4(winner.cidr.address),
                    winner.cidr.prefix,
                    winner.code,
                    winner.action_label
                )
            }
        }
    };

    Ok(RawShowScenario {
        domain_id: "3.0",
        device_prompt: format!("{hostname}#"),
        command: "show ip route".to_string(),
        output: lines,
        context: Some(format!("Paquete entrante con IP destino {dest_str}")),
        question: format!("¿Cómo reenviará {hostname} un paquete destinado a {dest_str}?"),
        correct_answer,
        distractors,
        explanation,
        highlight_lines: vec![winner_line],
    })
}
