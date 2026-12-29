use crate::rng::Rng;
use crate::show::registry::ShowError;
use crate::show::types::RawShowScenario;

use super::shared::take_three_distinct;

struct MacEntry {
    vlan: u32,
    mac: String,
    kind: &'static str,
    port: &'static str,
}

struct IncomingFrame {
    vlan: u32,
    src_mac: String,
    dst_mac: String,
    in_port: &'static str,
}

enum MacDecision {
    Unicast {
        out_port: &'static str,
        matched_index: usize,
    },
    Filter {
        matched_index: usize,
    },
    Broadcast,
    Flood,
}

const SWITCH_NAMES: [&str; 5] = ["SW1", "SW2", "SW-ACC1", "SW-DIST1", "SW-LAB"];
const PORTS: [&str; 7] = ["Gi0/1", "Gi0/2", "Gi0/3", "Gi0/4", "Fa0/5", "Fa0/6", "Po1"];
const BROADCAST_MAC: &str = "ffff.ffff.ffff";

fn make_mac(rng: &mut Rng, prefix: &str) -> String {
    let b1 = rng.int(0x10, 0xef) as u8;
    let b2 = rng.int(0x10, 0xef) as u8;
    let b3 = rng.int(0x10, 0xef) as u8;
    let b4 = rng.int(0x01, 0xfe) as u8;
    format!("{prefix}.{b1:02x}{b2:02x}.{b3:02x}{b4:02x}")
}

fn solve_mac_decision(entries: &[MacEntry], frame: &IncomingFrame) -> MacDecision {
    if frame.dst_mac == BROADCAST_MAC {
        return MacDecision::Broadcast;
    }

    for (i, entry) in entries.iter().enumerate() {
        if entry.vlan == frame.vlan && entry.mac == frame.dst_mac {
            if entry.port == frame.in_port {
                return MacDecision::Filter { matched_index: i };
            }
            return MacDecision::Unicast {
                out_port: entry.port,
                matched_index: i,
            };
        }
    }

    MacDecision::Flood
}

fn format_mac_entry(entry: &MacEntry) -> String {
    format!(
        "{:>4}    {:<18}{:<12}{}",
        entry.vlan, entry.mac, entry.kind, entry.port
    )
}

#[derive(Clone, Copy)]
enum CaseKind {
    Unicast,
    UnknownUnicast,
    Broadcast,
    SamePort,
    CrossVlan,
}

pub fn generate_mac_address_table_scenario(
    rng: &mut Rng,
    difficulty: u8,
) -> Result<RawShowScenario, ShowError> {
    let hostname = *rng.pick(&SWITCH_NAMES).expect("non-empty");
    let mut vlans = rng
        .sample(&[10u32, 20, 30, 40, 50], 3)
        .map_err(|_| ShowError("insufficient VLANs for mac-address-table scenario".to_string()))?;
    vlans.sort_unstable();
    let [vlan_a, vlan_b, vlan_c]: [u32; 3] = vlans
        .try_into()
        .map_err(|_| ShowError("insufficient VLANs for mac-address-table scenario".to_string()))?;

    let selected_ports = rng
        .sample(&PORTS, 6)
        .map_err(|_| ShowError("insufficient ports for mac-address-table scenario".to_string()))?;
    let [p0, p1, p2, p3, p4, p5]: [&str; 6] = selected_ports
        .try_into()
        .map_err(|_| ShowError("insufficient ports for mac-address-table scenario".to_string()))?;

    let mac_prefix = *rng
        .pick(&["0050", "001b", "aabb", "5000"])
        .expect("non-empty");
    let mut mac_list: Vec<String> = Vec::with_capacity(8);
    while mac_list.len() < 8 {
        let mac = make_mac(rng, mac_prefix);
        if !mac_list.contains(&mac) {
            mac_list.push(mac);
        }
    }
    let [m0, m1, m2, m3, m4, m5, m6, m7]: [String; 8] = mac_list.try_into().map_err(|_| {
        ShowError("insufficient MAC addresses for mac-address-table scenario".to_string())
    })?;

    let mut entries = vec![
        MacEntry {
            vlan: vlan_a,
            mac: m0.clone(),
            kind: "DYNAMIC",
            port: p0,
        },
        MacEntry {
            vlan: vlan_a,
            mac: m1.clone(),
            kind: "DYNAMIC",
            port: p1,
        },
        MacEntry {
            vlan: vlan_b,
            mac: m2.clone(),
            kind: "DYNAMIC",
            port: p2,
        },
        MacEntry {
            vlan: vlan_b,
            mac: m3,
            kind: if difficulty >= 3 { "STATIC" } else { "DYNAMIC" },
            port: p3,
        },
        MacEntry {
            vlan: vlan_c,
            mac: m4,
            kind: "DYNAMIC",
            port: p4,
        },
    ];
    if difficulty >= 2 {
        entries.push(MacEntry {
            vlan: vlan_c,
            mac: m5,
            kind: "DYNAMIC",
            port: p5,
        });
    }

    let allowed_cases: &[CaseKind] = if difficulty == 1 {
        &[
            CaseKind::Unicast,
            CaseKind::UnknownUnicast,
            CaseKind::Broadcast,
        ]
    } else if difficulty == 2 {
        &[
            CaseKind::Unicast,
            CaseKind::UnknownUnicast,
            CaseKind::Broadcast,
            CaseKind::SamePort,
        ]
    } else {
        &[
            CaseKind::Unicast,
            CaseKind::UnknownUnicast,
            CaseKind::Broadcast,
            CaseKind::SamePort,
            CaseKind::CrossVlan,
        ]
    };

    let chosen_case = *rng.pick(allowed_cases).expect("non-empty");
    let mut cross_vlan_entry_index: Option<usize> = None;

    let frame = match chosen_case {
        CaseKind::Unicast => IncomingFrame {
            vlan: vlan_a,
            src_mac: m6,
            dst_mac: m1,
            in_port: p0,
        },
        CaseKind::SamePort => IncomingFrame {
            vlan: vlan_a,
            src_mac: m6,
            dst_mac: m0,
            in_port: p0,
        },
        CaseKind::Broadcast => IncomingFrame {
            vlan: vlan_b,
            src_mac: m6,
            dst_mac: BROADCAST_MAC.to_string(),
            in_port: p2,
        },
        CaseKind::CrossVlan => {
            cross_vlan_entry_index = Some(2);
            IncomingFrame {
                vlan: vlan_a,
                src_mac: m6,
                dst_mac: m2,
                in_port: p0,
            }
        }
        CaseKind::UnknownUnicast => IncomingFrame {
            vlan: vlan_b,
            src_mac: m6,
            dst_mac: m7,
            in_port: p2,
        },
    };

    let decision = solve_mac_decision(&entries, &frame);

    let mut lines = vec![
        "          Mac Address Table".to_string(),
        "-------------------------------------------".to_string(),
        String::new(),
        "Vlan    Mac Address       Type        Ports".to_string(),
        "----    -----------       --------    -----".to_string(),
    ];
    for entry in &entries {
        lines.push(format_mac_entry(entry));
    }
    lines.push(format!(
        "Total Mac Addresses for this criterion: {}",
        entries.len()
    ));

    let header_line = 4usize;
    let entry_start_line = 6usize;

    let flood_in_vlan = format!(
        "Inundar (flood) por todos los puertos de la VLAN {} excepto {}",
        frame.vlan, frame.in_port
    );
    let flood_all_vlans = format!(
        "Inundar (flood) por todos los puertos del switch en todas las VLANs excepto {}",
        frame.in_port
    );
    let filter_label = format!(
        "Filtrar (descartar) la trama: la MAC destino ya está en {}",
        frame.in_port
    );

    let (correct_answer, highlight_lines, explanation) = match decision {
        MacDecision::Unicast {
            out_port,
            matched_index,
        } => (
            format!("Reenviar en unicast únicamente por {out_port}"),
            vec![entry_start_line + matched_index],
            format!(
                "La MAC destino {} está aprendida en la VLAN {} por {out_port} (distinto de {}), por lo que {hostname} la reenvía en unicast solo por {out_port}.",
                frame.dst_mac, frame.vlan, frame.in_port
            ),
        ),
        MacDecision::Filter { matched_index } => (
            filter_label.clone(),
            vec![entry_start_line + matched_index],
            format!(
                "La MAC destino {} en la VLAN {} reside en el mismo puerto de entrada ({}). El switch filtra (descarta) la trama para no devolverla por el mismo segmento.",
                frame.dst_mac, frame.vlan, frame.in_port
            ),
        ),
        MacDecision::Broadcast => (
            flood_in_vlan.clone(),
            vec![header_line],
            format!(
                "La dirección destino {BROADCAST_MAC} es broadcast de capa 2: {hostname} inunda la trama por todos los puertos activos de la VLAN {} excepto el puerto de entrada ({}).",
                frame.vlan, frame.in_port
            ),
        ),
        MacDecision::Flood => {
            let hl = match cross_vlan_entry_index {
                Some(idx) => vec![entry_start_line + idx],
                None => vec![header_line],
            };
            let expl = match cross_vlan_entry_index {
                Some(_) => format!(
                    "Aunque {} aparece en la VLAN {vlan_b} (puerto {p2}), las tablas MAC están aisladas por VLAN: en la VLAN {} es desconocida (unknown unicast), así que {hostname} inunda solo dentro de la VLAN {} excepto {}.",
                    frame.dst_mac, frame.vlan, frame.vlan, frame.in_port
                ),
                None => format!(
                    "La MAC destino {} no existe en la tabla para la VLAN {} (unknown unicast), por lo que {hostname} inunda la trama por todos los puertos de la VLAN {} excepto {}.",
                    frame.dst_mac, frame.vlan, frame.vlan, frame.in_port
                ),
            };
            (flood_in_vlan.clone(), hl, expl)
        }
    };

    let mut distractor_pool = vec![flood_in_vlan, flood_all_vlans, filter_label];
    for port in [p0, p1, p2, p3, p4] {
        if port != frame.in_port {
            distractor_pool.push(format!("Reenviar en unicast únicamente por {port}"));
        }
    }
    let distractors = take_three_distinct(&correct_answer, &distractor_pool, "mac-address-table")?;

    Ok(RawShowScenario {
        domain_id: "2.0",
        device_prompt: format!("{hostname}#"),
        command: "show mac address-table".to_string(),
        output: lines,
        context: Some(format!(
            "Trama entrante: VLAN {} · Src MAC {} · Dst MAC {} · Puerto {}",
            frame.vlan, frame.src_mac, frame.dst_mac, frame.in_port
        )),
        question: format!("¿Cómo reenviará {hostname} esta trama Ethernet?"),
        correct_answer,
        distractors,
        explanation,
        highlight_lines,
    })
}
