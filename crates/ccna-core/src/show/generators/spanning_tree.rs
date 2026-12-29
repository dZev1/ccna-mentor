use std::collections::HashMap;

use crate::rng::Rng;
use crate::show::registry::ShowError;
use crate::show::types::RawShowScenario;

use super::shared::take_three_distinct;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum StpRole {
    Root,
    Desg,
    Altn,
    Back,
}

impl StpRole {
    const fn code(self) -> &'static str {
        match self {
            Self::Root => "Root",
            Self::Desg => "Desg",
            Self::Altn => "Altn",
            Self::Back => "Back",
        }
    }

    const fn name(self) -> &'static str {
        match self {
            Self::Root => "Root",
            Self::Desg => "Designated",
            Self::Altn => "Alternate",
            Self::Back => "Backup",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum StpState {
    Fwd,
    Blk,
    #[allow(dead_code)]
    Lrn,
}

impl StpState {
    const fn code(self) -> &'static str {
        match self {
            Self::Fwd => "FWD",
            Self::Blk => "BLK",
            Self::Lrn => "LRN",
        }
    }

    const fn name(self) -> &'static str {
        match self {
            Self::Fwd => "Forwarding",
            Self::Blk => "Blocking",
            Self::Lrn => "Learning",
        }
    }
}

#[derive(Debug, Clone)]
struct StpPort {
    name: &'static str,
    full_name: &'static str,
    role: StpRole,
    state: StpState,
    cost: u32,
    prio_nbr: String,
    kind: &'static str,
}

#[derive(Clone, Copy)]
struct PortCandidate {
    name: &'static str,
    full_name: &'static str,
    cost: u32,
    kind: &'static str,
}

const SWITCH_NAMES: [&str; 6] = ["SW1", "SW2", "SW3", "SW-DIST1", "SW-ACC2", "SW-CORE"];
const VLANS: [u32; 8] = [1, 10, 20, 30, 40, 50, 99, 100];
const BASE_PRIORITIES: [u32; 9] = [4096, 8192, 12288, 16384, 20480, 24576, 28672, 32768, 36864];

const PORT_CANDIDATES: [PortCandidate; 6] = [
    PortCandidate {
        name: "Gi0/1",
        full_name: "GigabitEthernet0/1",
        cost: 4,
        kind: "P2p",
    },
    PortCandidate {
        name: "Gi0/2",
        full_name: "GigabitEthernet0/2",
        cost: 4,
        kind: "P2p",
    },
    PortCandidate {
        name: "Gi0/3",
        full_name: "GigabitEthernet0/3",
        cost: 4,
        kind: "P2p",
    },
    PortCandidate {
        name: "Gi0/4",
        full_name: "GigabitEthernet0/4",
        cost: 4,
        kind: "P2p Edge",
    },
    PortCandidate {
        name: "Fa0/1",
        full_name: "FastEthernet0/1",
        cost: 19,
        kind: "P2p",
    },
    PortCandidate {
        name: "Fa0/2",
        full_name: "FastEthernet0/2",
        cost: 19,
        kind: "P2p Edge",
    },
];

fn random_mac(rng: &mut Rng, prefix_byte: u8) -> String {
    let a = prefix_byte;
    let b = rng.int(0x10, 0xef) as u8;
    let c = rng.int(0x10, 0xef) as u8;
    let d = rng.int(0x10, 0xef) as u8;
    let e = rng.int(0x10, 0xef) as u8;
    let f = rng.int(0x01, 0xfe) as u8;
    format!("{a:02x}{b:02x}.{c:02x}{d:02x}.{e:02x}{f:02x}")
}

fn role_state_label(role: StpRole, state: StpState) -> String {
    format!(
        "{} / {} ({} {})",
        role.name(),
        state.name(),
        role.code(),
        state.code()
    )
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Variant {
    RootDetection,
    RootPort,
    BlockedPort,
    BasePriority,
    PortRoleState,
}

pub fn generate_spanning_tree_scenario(
    rng: &mut Rng,
    difficulty: u8,
) -> Result<RawShowScenario, ShowError> {
    let hostname = *rng.pick(&SWITCH_NAMES).expect("non-empty");
    let vlan = *rng.pick(&VLANS).expect("non-empty");
    let protocol = *rng.pick(&["rstp", "ieee"]).expect("non-empty");
    let is_local_root = rng.bool(if difficulty <= 2 { 0.3 } else { 0.25 });

    let root_base_index = rng.int(1, (BASE_PRIORITIES.len() - 2) as i64) as usize;
    let root_base = BASE_PRIORITIES
        .get(root_base_index)
        .copied()
        .unwrap_or(24576);
    let bridge_base = if is_local_root {
        root_base
    } else if rng.bool(0.75) {
        let idx = rng.int((root_base_index + 1) as i64, BASE_PRIORITIES.len() as i64) as usize;
        BASE_PRIORITIES.get(idx).copied().unwrap_or(32768)
    } else {
        root_base
    };

    let root_mac = random_mac(rng, 0x00);
    let bridge_mac = if is_local_root {
        root_mac.clone()
    } else {
        random_mac(rng, 0x0a)
    };

    let root_effective = root_base + vlan;
    let bridge_effective = bridge_base + vlan;

    let chosen_ports = rng
        .sample(&PORT_CANDIDATES, 4)
        .map_err(|e| ShowError(e.to_string()))?;
    let ports: Vec<StpPort> = chosen_ports
        .iter()
        .enumerate()
        .map(|(idx, p)| {
            let (role, state) = if !is_local_root && idx == 0 {
                (StpRole::Root, StpState::Fwd)
            } else if !is_local_root && idx == 1 {
                (StpRole::Altn, StpState::Blk)
            } else {
                (StpRole::Desg, StpState::Fwd)
            };
            StpPort {
                name: p.name,
                full_name: p.full_name,
                role,
                state,
                cost: p.cost,
                prio_nbr: format!("128.{}", idx + 1),
                kind: p.kind,
            }
        })
        .collect();

    let shuffled_ports = rng.shuffle(&ports);
    let root_port = shuffled_ports.iter().find(|p| p.role == StpRole::Root);
    let blocked_port = shuffled_ports.iter().find(|p| p.role == StpRole::Altn);
    let root_cost = match root_port {
        Some(rp) => rp.cost * (rng.int(1, 3) as u32),
        None => 0,
    };

    let vlan_header = format!("VLAN{vlan:04}");
    let mut lines: Vec<String> = vec![
        vlan_header,
        format!("  Spanning tree enabled protocol {protocol}"),
        format!("  Root ID    Priority    {root_effective}"),
        format!("             Address     {root_mac}"),
    ];
    let root_priority_line = 3usize;
    let root_status_line: usize;

    if is_local_root {
        lines.push("             This bridge is the root".to_string());
        root_status_line = lines.len();
        lines.push(
            "             Hello Time   2 sec  Max Age 20 sec  Forward Delay 15 sec".to_string(),
        );
    } else {
        let port_num = root_port
            .and_then(|rp| rp.prio_nbr.split('.').nth(1))
            .unwrap_or("1");
        let full_name = root_port
            .map(|rp| rp.full_name)
            .unwrap_or("GigabitEthernet0/1");
        lines.push(format!("             Cost        {root_cost}"));
        lines.push(format!("             Port        {port_num} ({full_name})"));
        root_status_line = lines.len();
        lines.push(
            "             Hello Time   2 sec  Max Age 20 sec  Forward Delay 15 sec".to_string(),
        );
    }

    lines.push(String::new());
    let bridge_priority_line = lines.len() + 1;
    lines.push(format!(
        "  Bridge ID  Priority    {bridge_effective}  (priority {bridge_base} sys-id-ext {vlan})"
    ));
    lines.push(format!("             Address     {bridge_mac}"));
    lines.push("             Hello Time   2 sec  Max Age 20 sec  Forward Delay 15 sec".to_string());
    lines.push("             Aging Time  300 sec".to_string());
    lines.push(String::new());
    lines.push("Interface           Role Sts Cost      Prio.Nbr Type".to_string());
    lines.push(
        "------------------- ---- --- --------- -------- --------------------------------"
            .to_string(),
    );

    let mut port_line_map: HashMap<&'static str, usize> = HashMap::new();
    for port in &shuffled_ports {
        let line = format!(
            "{:<20}{:<5}{:<4}{:<10}{:<9}{}",
            port.name,
            port.role.code(),
            port.state.code(),
            port.cost,
            port.prio_nbr,
            port.kind
        );
        lines.push(line);
        port_line_map.insert(port.name, lines.len());
    }

    let allowed_variants: &[Variant] = if is_local_root {
        if difficulty >= 3 {
            &[
                Variant::RootDetection,
                Variant::BasePriority,
                Variant::PortRoleState,
            ]
        } else {
            &[Variant::RootDetection, Variant::BasePriority]
        }
    } else if difficulty <= 2 {
        &[
            Variant::RootDetection,
            Variant::RootPort,
            Variant::BlockedPort,
            Variant::PortRoleState,
        ]
    } else {
        &[
            Variant::RootPort,
            Variant::BlockedPort,
            Variant::BasePriority,
            Variant::PortRoleState,
        ]
    };

    let variant = *rng.pick(allowed_variants).expect("non-empty");

    if variant == Variant::RootDetection {
        let root_port_name = root_port.map(|rp| rp.name).unwrap_or("Gi0/1");
        let correct_answer = if is_local_root {
            format!("Sí, {hostname} es el Root Bridge de la VLAN {vlan}")
        } else {
            format!("No, el Root Bridge tiene la MAC {root_mac} (alcanzado por {root_port_name})")
        };
        let other_mac = random_mac(rng, 0x0c);
        let pool = vec![
            format!("Sí, {hostname} es el Root Bridge de la VLAN {vlan}"),
            format!("No, el Root Bridge tiene la MAC {bridge_mac} (este switch es secundario)"),
            format!(
                "No, el Root Bridge tiene la MAC {other_mac} con prioridad {}",
                bridge_effective + 4096
            ),
            format!("No se ha elegido Root Bridge porque STP está deshabilitado en la VLAN {vlan}"),
        ];
        let distractors = take_three_distinct(&correct_answer, &pool, "spanning-tree")?;
        let explanation = if is_local_root {
            format!(
                "La línea \"This bridge is the root\" (y la igualdad entre Root ID y Bridge ID: {root_effective} / {root_mac}) confirma que {hostname} es el Root Bridge de la VLAN {vlan}."
            )
        } else {
            let rp_full = root_port.map(|rp| rp.full_name).unwrap_or("su Root Port");
            format!(
                "El Root ID ({root_effective} / {root_mac}) difiere del Bridge ID local ({bridge_effective} / {bridge_mac}), y el switch alcanza al Root por {rp_full} con coste {root_cost}."
            )
        };
        return Ok(RawShowScenario {
            domain_id: "2.0",
            device_prompt: format!("{hostname}#"),
            command: format!("show spanning-tree vlan {vlan}"),
            output: lines,
            context: None,
            question: format!("¿Es {hostname} el Root Bridge para la VLAN {vlan}?"),
            correct_answer,
            distractors,
            explanation,
            highlight_lines: vec![root_priority_line, root_status_line],
        });
    }

    if variant == Variant::RootPort {
        if let Some(rp) = root_port {
            let correct_answer = rp.name.to_string();
            let pool: Vec<String> = shuffled_ports.iter().map(|p| p.name.to_string()).collect();
            let distractors = take_three_distinct(&correct_answer, &pool, "spanning-tree")?;
            let port_line = port_line_map
                .get(rp.name)
                .copied()
                .unwrap_or(root_status_line);
            return Ok(RawShowScenario {
                domain_id: "2.0",
                device_prompt: format!("{hostname}#"),
                command: format!("show spanning-tree vlan {vlan}"),
                output: lines,
                context: None,
                question: format!(
                    "¿Qué interfaz de {hostname} funciona como Root Port en la VLAN {vlan}?"
                ),
                correct_answer,
                distractors,
                explanation: format!(
                    "{} aparece con rol Root y estado FWD (coste total al Root: {root_cost}), siendo el camino de menor coste hacia el Root Bridge.",
                    rp.name
                ),
                highlight_lines: vec![root_status_line, port_line],
            });
        }
    }

    if variant == Variant::BlockedPort {
        if let Some(bp) = blocked_port {
            let correct_answer = bp.name.to_string();
            let pool: Vec<String> = shuffled_ports.iter().map(|p| p.name.to_string()).collect();
            let distractors = take_three_distinct(&correct_answer, &pool, "spanning-tree")?;
            let port_line = port_line_map.get(bp.name).copied().unwrap_or(lines.len());
            return Ok(RawShowScenario {
                domain_id: "2.0",
                device_prompt: format!("{hostname}#"),
                command: format!("show spanning-tree vlan {vlan}"),
                output: lines,
                context: None,
                question: format!(
                    "¿Qué interfaz está bloqueada por STP para evitar bucles en la VLAN {vlan}?"
                ),
                correct_answer,
                distractors,
                explanation: format!(
                    "{} tiene rol Altn (Alternate) y estado BLK (Blocking), descartando tráfico de datos en la VLAN {vlan} para romper el bucle de capa 2.",
                    bp.name
                ),
                highlight_lines: vec![port_line],
            });
        }
    }

    if variant == Variant::BasePriority {
        let ask_root = !is_local_root && rng.bool(0.65);
        let target_effective = if ask_root {
            root_effective
        } else {
            bridge_effective
        };
        let target_base = if ask_root { root_base } else { bridge_base };
        let subject = if ask_root {
            "del Root Bridge".to_string()
        } else {
            format!("local de {hostname}")
        };
        let correct_answer = target_base.to_string();
        let pool = vec![
            target_effective.to_string(),
            (target_base + 4096).to_string(),
            target_base.saturating_sub(4096).to_string(),
            (if target_base == 32768 { 24576 } else { 32768 }).to_string(),
            vlan.to_string(),
        ];
        let distractors = take_three_distinct(&correct_answer, &pool, "spanning-tree")?;
        return Ok(RawShowScenario {
            domain_id: "2.0",
            device_prompt: format!("{hostname}#"),
            command: format!("show spanning-tree vlan {vlan}"),
            output: lines,
            context: None,
            question: format!(
                "¿Cuál es la prioridad base configurada (sin Extended System ID) {subject} para la VLAN {vlan}?"
            ),
            correct_answer,
            distractors,
            explanation: format!(
                "En PVST+/Rapid-PVST+, la prioridad mostrada ({target_effective}) es la suma de la prioridad base (múltiplo de 4096) más el sys-id-ext (VLAN {vlan}): {target_effective} - {vlan} = {target_base}."
            ),
            highlight_lines: vec![if ask_root {
                root_priority_line
            } else {
                bridge_priority_line
            }],
        });
    }

    let first_port = shuffled_ports.first().ok_or_else(|| {
        ShowError("spanning-tree generator requires at least one port".to_string())
    })?;
    let target_port = if let Some(bp) = blocked_port.filter(|_| rng.bool(0.5)) {
        bp
    } else if let Some(rp) = root_port.filter(|_| rng.bool(0.5)) {
        rp
    } else {
        first_port
    };
    let correct_answer = role_state_label(target_port.role, target_port.state);
    let pool = vec![
        role_state_label(StpRole::Root, StpState::Fwd),
        role_state_label(StpRole::Desg, StpState::Fwd),
        role_state_label(StpRole::Altn, StpState::Blk),
        role_state_label(StpRole::Back, StpState::Blk),
        role_state_label(StpRole::Desg, StpState::Blk),
    ];
    let distractors = take_three_distinct(&correct_answer, &pool, "spanning-tree")?;
    let port_line = port_line_map
        .get(target_port.name)
        .copied()
        .unwrap_or(lines.len());

    Ok(RawShowScenario {
        domain_id: "2.0",
        device_prompt: format!("{hostname}#"),
        command: format!("show spanning-tree vlan {vlan}"),
        output: lines,
        context: None,
        question: format!(
            "¿Qué rol y estado STP tiene la interfaz {} en la VLAN {vlan}?",
            target_port.name
        ),
        explanation: format!(
            "En la tabla de interfaces de VLAN {vlan}, {} figura como {} {} ({correct_answer}).",
            target_port.name,
            target_port.role.code(),
            target_port.state.code()
        ),
        correct_answer,
        distractors,
        highlight_lines: vec![port_line],
    })
}
