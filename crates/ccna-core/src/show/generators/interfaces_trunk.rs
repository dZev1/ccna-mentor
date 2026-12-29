use std::collections::HashMap;

use crate::rng::Rng;
use crate::show::registry::ShowError;
use crate::show::types::RawShowScenario;

use super::shared::take_three_distinct;

struct TrunkPortData {
    port: &'static str,
    mode: &'static str,
    encapsulation: &'static str,
    native_vlan: u32,
    allow_all: bool,
    allowed: Vec<u32>,
    active: Vec<u32>,
    forwarding: Vec<u32>,
}

const SWITCH_NAMES: [&str; 5] = ["SW1", "SW2", "SW-DIST1", "SW-CORE1", "SW-ACC1"];
const TRUNK_PORTS: [&str; 5] = ["Gi0/1", "Gi0/2", "Gi0/24", "Fa0/24", "Po1"];
const VLAN_POOL: [u32; 10] = [10, 20, 30, 40, 50, 60, 70, 80, 99, 100];

fn format_vlan_list(vlans: &[u32]) -> String {
    let mut sorted = vlans.to_vec();
    sorted.sort_unstable();
    if sorted.is_empty() {
        return "none".to_string();
    }
    sorted
        .iter()
        .map(u32::to_string)
        .collect::<Vec<_>>()
        .join(",")
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Variant {
    NativeVlan,
    BlockedVlan,
    EffectiveStatus,
    InactiveVlan,
}

pub fn generate_interfaces_trunk_scenario(
    rng: &mut Rng,
    difficulty: u8,
) -> Result<RawShowScenario, ShowError> {
    let hostname = *rng.pick(&SWITCH_NAMES).expect("non-empty");
    let port_count = if difficulty <= 2 { 2 } else { 3 };
    let selected_ports = rng
        .sample(&TRUNK_PORTS, port_count)
        .map_err(|e| ShowError(e.to_string()))?;
    let mut base_vlans = rng
        .sample(&VLAN_POOL, 6)
        .map_err(|e| ShowError(e.to_string()))?;
    base_vlans.sort_unstable();

    let trunks: Vec<TrunkPortData> = selected_ports
        .iter()
        .enumerate()
        .map(|(idx, &port)| {
            let mode = if idx == 0 {
                "on"
            } else {
                *rng.pick(&["on", "desirable", "auto"]).expect("non-empty")
            };
            let encapsulation = if mode == "on" { "802.1q" } else { "n-802.1q" };

            let mut port_vlans = Vec::with_capacity(base_vlans.len() + 1);
            port_vlans.push(1);
            port_vlans.extend_from_slice(&base_vlans);

            let native_vlan = if difficulty == 1 && idx > 0 {
                1
            } else {
                let choices = [
                    1,
                    base_vlans.last().copied().unwrap_or(99),
                    base_vlans.first().copied().unwrap_or(10),
                ];
                *rng.pick(&choices).expect("non-empty")
            };

            let non_native: Vec<u32> = port_vlans
                .iter()
                .copied()
                .filter(|&v| v != native_vlan)
                .collect();
            let shuffled_non_native = rng.shuffle(&non_native);
            let disallowed_vlan = shuffled_non_native.first().copied();
            let inactive_vlan = shuffled_non_native.get(1).copied();
            let blocked_vlan = shuffled_non_native.get(2).copied();

            let allow_all = idx > 0 && rng.bool(0.35);
            let allowed = if allow_all {
                port_vlans
            } else {
                let mut v: Vec<u32> = port_vlans
                    .into_iter()
                    .filter(|&x| Some(x) != disallowed_vlan)
                    .collect();
                v.sort_unstable();
                v
            };
            let mut active: Vec<u32> = allowed
                .iter()
                .copied()
                .filter(|&x| Some(x) != inactive_vlan)
                .collect();
            active.sort_unstable();
            let mut forwarding: Vec<u32> = active
                .iter()
                .copied()
                .filter(|&x| Some(x) != blocked_vlan)
                .collect();
            forwarding.sort_unstable();

            TrunkPortData {
                port,
                mode,
                encapsulation,
                native_vlan,
                allow_all,
                allowed,
                active,
                forwarding,
            }
        })
        .collect();

    let mut lines: Vec<String> = Vec::new();
    let mut status_line_by_port: HashMap<&'static str, usize> = HashMap::new();
    let mut allowed_line_by_port: HashMap<&'static str, usize> = HashMap::new();
    let mut active_line_by_port: HashMap<&'static str, usize> = HashMap::new();
    let mut forwarding_line_by_port: HashMap<&'static str, usize> = HashMap::new();

    lines.push("Port        Mode             Encapsulation  Status        Native vlan".to_string());
    for t in &trunks {
        lines.push(format!(
            "{:<12}{:<17}{:<15}{:<14}{}",
            t.port, t.mode, t.encapsulation, "trunking", t.native_vlan
        ));
        status_line_by_port.insert(t.port, lines.len());
    }

    lines.push(String::new());
    lines.push("Port        Vlans allowed on trunk".to_string());
    for t in &trunks {
        let list = if t.allow_all {
            "1-4094".to_string()
        } else {
            format_vlan_list(&t.allowed)
        };
        lines.push(format!("{:<12}{}", t.port, list));
        allowed_line_by_port.insert(t.port, lines.len());
    }

    lines.push(String::new());
    lines.push("Port        Vlans allowed and active in management domain".to_string());
    for t in &trunks {
        lines.push(format!("{:<12}{}", t.port, format_vlan_list(&t.active)));
        active_line_by_port.insert(t.port, lines.len());
    }

    lines.push(String::new());
    lines.push("Port        Vlans in spanning tree forwarding state and not pruned".to_string());
    for t in &trunks {
        lines.push(format!("{:<12}{}", t.port, format_vlan_list(&t.forwarding)));
        forwarding_line_by_port.insert(t.port, lines.len());
    }

    let target = rng.pick(&trunks).expect("non-empty trunks");
    let blocked_vlans: Vec<u32> = target
        .active
        .iter()
        .copied()
        .filter(|v| !target.forwarding.contains(v))
        .collect();
    let inactive_vlans: Vec<u32> = target
        .allowed
        .iter()
        .copied()
        .filter(|v| !target.active.contains(v))
        .collect();
    let mut all_vlans = Vec::with_capacity(base_vlans.len() + 1);
    all_vlans.push(1);
    all_vlans.extend_from_slice(&base_vlans);
    let disallowed_vlans: Vec<u32> = all_vlans
        .iter()
        .copied()
        .filter(|v| !target.allow_all && !target.allowed.contains(v))
        .collect();

    let mut variants = vec![Variant::NativeVlan];
    if !blocked_vlans.is_empty() {
        variants.push(Variant::BlockedVlan);
    }
    if difficulty >= 2 {
        variants.push(Variant::EffectiveStatus);
    }
    if difficulty >= 3 && !inactive_vlans.is_empty() {
        variants.push(Variant::InactiveVlan);
    }

    let variant = *rng.pick(&variants).expect("non-empty variants");

    if variant == Variant::NativeVlan {
        let correct_answer = format!("VLAN {}", target.native_vlan);
        let other_vlans: Vec<String> = all_vlans
            .iter()
            .copied()
            .filter(|&v| v != target.native_vlan)
            .map(|v| format!("VLAN {v}"))
            .collect();
        let shuffled_others = rng.shuffle(&other_vlans);
        let distractors =
            take_three_distinct(&correct_answer, &shuffled_others, "interfaces-trunk")?;
        return Ok(RawShowScenario {
            domain_id: "2.0",
            device_prompt: format!("{hostname}#"),
            command: "show interfaces trunk".to_string(),
            output: lines,
            context: Some(format!(
                "Trama Ethernet sin etiqueta 802.1Q entrante por {}",
                target.port
            )),
            question: format!(
                "¿A qué VLAN asociará {hostname} una trama sin etiqueta 802.1Q que entre por {}?",
                target.port
            ),
            correct_answer,
            distractors,
            explanation: format!(
                "En la primera sección de `show interfaces trunk`, el puerto {} tiene configurada la Native VLAN {}. Las tramas sin etiqueta 802.1Q en un trunk pertenecen a la VLAN nativa.",
                target.port, target.native_vlan
            ),
            highlight_lines: vec![status_line_by_port.get(target.port).copied().unwrap_or(2)],
        });
    }

    if variant == Variant::BlockedVlan {
        if let Some(&blocked) = blocked_vlans.first() {
            let correct_answer = format!("VLAN {blocked}");
            let mut candidates: Vec<String> = Vec::new();
            candidates.extend(target.forwarding.iter().map(|v| format!("VLAN {v}")));
            candidates.extend(inactive_vlans.iter().map(|v| format!("VLAN {v}")));
            candidates.extend(disallowed_vlans.iter().map(|v| format!("VLAN {v}")));
            let distractors =
                take_three_distinct(&correct_answer, &candidates, "interfaces-trunk")?;
            return Ok(RawShowScenario {
                domain_id: "2.0",
                device_prompt: format!("{hostname}#"),
                command: "show interfaces trunk".to_string(),
                output: lines,
                context: None,
                question: format!(
                    "En el trunk {}, ¿qué VLAN está permitida y activa pero NO está en estado STP forwarding?",
                    target.port
                ),
                correct_answer,
                distractors,
                explanation: format!(
                    "La VLAN {blocked} aparece en \"Vlans allowed and active in management domain\" para {}, pero falta en \"Vlans in spanning tree forwarding state and not pruned\", lo que indica bloqueo STP o poda VTP.",
                    target.port
                ),
                highlight_lines: vec![
                    active_line_by_port.get(target.port).copied().unwrap_or(1),
                    forwarding_line_by_port
                        .get(target.port)
                        .copied()
                        .unwrap_or(1),
                ],
            });
        }
    }

    if variant == Variant::InactiveVlan {
        if let Some(&inactive) = inactive_vlans.first() {
            let correct_answer = format!("VLAN {inactive}");
            let mut candidates: Vec<String> = Vec::new();
            candidates.extend(target.forwarding.iter().map(|v| format!("VLAN {v}")));
            candidates.extend(blocked_vlans.iter().map(|v| format!("VLAN {v}")));
            candidates.extend(disallowed_vlans.iter().map(|v| format!("VLAN {v}")));
            let distractors =
                take_three_distinct(&correct_answer, &candidates, "interfaces-trunk")?;
            return Ok(RawShowScenario {
                domain_id: "2.0",
                device_prompt: format!("{hostname}#"),
                command: "show interfaces trunk".to_string(),
                output: lines,
                context: None,
                question: format!(
                    "En el trunk {}, ¿qué VLAN está permitida en la lista del trunk pero NO está activa en el switch?",
                    target.port
                ),
                correct_answer,
                distractors,
                explanation: format!(
                    "La VLAN {inactive} figura en \"Vlans allowed on trunk\" para {}, pero no aparece en \"Vlans allowed and active in management domain\" porque no está creada o activa en la base local de VLANs.",
                    target.port
                ),
                highlight_lines: vec![
                    allowed_line_by_port.get(target.port).copied().unwrap_or(1),
                    active_line_by_port.get(target.port).copied().unwrap_or(1),
                ],
            });
        }
    }

    let mut probe_candidates: Vec<u32> = Vec::new();
    if let Some(&v) = blocked_vlans.first() {
        probe_candidates.push(v);
    }
    if let Some(&v) = inactive_vlans.first() {
        probe_candidates.push(v);
    }
    if let Some(&v) = disallowed_vlans.first() {
        probe_candidates.push(v);
    }
    if let Some(&v) = target.forwarding.first() {
        probe_candidates.push(v);
    }

    let probe_vlan = *rng.pick(&probe_candidates).expect("non-empty probe");
    let in_allowed = target.allow_all || target.allowed.contains(&probe_vlan);
    let in_active = target.active.contains(&probe_vlan);
    let in_forwarding = target.forwarding.contains(&probe_vlan);

    let status_forwarding = "Permitida, activa y reenviando tráfico normalmente (STP forwarding)";
    let status_blocked = "Permitida y activa, pero bloqueada por STP o podada (no reenvía tráfico)";
    let status_inactive = "Permitida en el trunk, pero inexistente o inactiva en la base de VLANs";
    let status_disallowed = "Filtrada: no está incluida en la lista de VLANs permitidas del trunk";

    let correct_answer = if !in_allowed {
        status_disallowed
    } else if !in_active {
        status_inactive
    } else if !in_forwarding {
        status_blocked
    } else {
        status_forwarding
    }
    .to_string();

    let pool = vec![
        status_forwarding.to_string(),
        status_blocked.to_string(),
        status_inactive.to_string(),
        status_disallowed.to_string(),
    ];
    let distractors = take_three_distinct(&correct_answer, &pool, "interfaces-trunk")?;

    let explanation = if !in_allowed {
        format!(
            "La VLAN {probe_vlan} no aparece en \"Vlans allowed on trunk\" en {}, por lo que el trunk filtra ese tráfico.",
            target.port
        )
    } else if !in_active {
        format!(
            "La VLAN {probe_vlan} está permitida en {}, pero no figura en \"Vlans allowed and active in management domain\" (no existe o está suspendida).",
            target.port
        )
    } else if !in_forwarding {
        format!(
            "La VLAN {probe_vlan} está permitida y activa en {}, pero no figura en \"Vlans in spanning tree forwarding state and not pruned\", por lo que no reenvía tráfico.",
            target.port
        )
    } else {
        format!(
            "La VLAN {probe_vlan} supera las tres listas en {} (allowed, active y STP forwarding), por lo que reenvía tráfico normalmente.",
            target.port
        )
    };

    Ok(RawShowScenario {
        domain_id: "2.0",
        device_prompt: format!("{hostname}#"),
        command: "show interfaces trunk".to_string(),
        output: lines,
        context: Some(format!(
            "Evaluación de tráfico etiquetado VLAN {probe_vlan} en {}",
            target.port
        )),
        question: format!(
            "¿Cuál es el estado efectivo de la VLAN {probe_vlan} en el puerto trunk {}?",
            target.port
        ),
        correct_answer,
        distractors,
        explanation,
        highlight_lines: vec![
            allowed_line_by_port.get(target.port).copied().unwrap_or(1),
            active_line_by_port.get(target.port).copied().unwrap_or(1),
            forwarding_line_by_port
                .get(target.port)
                .copied()
                .unwrap_or(1),
        ],
    })
}
