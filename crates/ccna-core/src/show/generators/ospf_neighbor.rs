use std::collections::HashMap;

use crate::rng::Rng;
use crate::show::registry::ShowError;
use crate::show::types::RawShowScenario;

use super::shared::take_three_distinct;

#[derive(Debug, Clone)]
struct OspfNeighborRow {
    neighbor_id: String,
    pri: u32,
    state: &'static str,
    dead_time: String,
    address: String,
    iface: &'static str,
}

const ROUTER_NAMES: [&str; 6] = ["R1", "R2", "R3", "R-CORE1", "R-DIST2", "R-WAN"];

fn format_neighbor_row(row: &OspfNeighborRow) -> String {
    format!(
        "{:<16}{:>3}   {:<16}{:<12}{:<16}{}",
        row.neighbor_id, row.pri, row.state, row.dead_time, row.address, row.iface
    )
}

fn dead_timer(rng: &mut Rng) -> String {
    let sec = rng.int(30, 40);
    format!("00:00:{sec:02}")
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Variant {
    IdentifyDr,
    TwoWay,
    FullDash,
    Exstart,
    Init,
}

pub fn generate_ospf_neighbor_scenario(
    rng: &mut Rng,
    difficulty: u8,
) -> Result<RawShowScenario, ShowError> {
    let hostname = *rng.pick(&ROUTER_NAMES).expect("non-empty");
    let rid_prefix = *rng
        .pick(&["10.255.0", "192.168.255", "172.31.255"])
        .expect("non-empty");
    let rid_octets = rng
        .sample(&[2u32, 3, 4, 5, 6, 7, 8, 9], 6)
        .map_err(|_| ShowError("insufficient router IDs for ospf-neighbor scenario".to_string()))?;
    let [o0, o1, o2, o3, o4, _o5]: [u32; 6] = rid_octets
        .try_into()
        .map_err(|_| ShowError("insufficient router IDs for ospf-neighbor scenario".to_string()))?;

    let lan_sub = rng.int(10, 80);
    let p2p_sub = rng.int(100, 180);
    let trouble_sub = rng.int(190, 240);
    let broadcast_iface = *rng
        .pick(&["GigabitEthernet0/0", "GigabitEthernet0/1"])
        .expect("non-empty");
    let p2p_iface = *rng
        .pick(&["Serial0/0/0", "GigabitEthernet0/2"])
        .expect("non-empty");
    let trouble_iface = if p2p_iface == "Serial0/0/0" {
        "Serial0/0/1"
    } else {
        "GigabitEthernet0/3"
    };

    let dr_row = OspfNeighborRow {
        neighbor_id: format!("{rid_prefix}.{o0}"),
        pri: *rng.pick(&[1u32, 10, 100]).expect("non-empty"),
        state: "FULL/DR",
        dead_time: dead_timer(rng),
        address: format!("10.{lan_sub}.0.{o0}"),
        iface: broadcast_iface,
    };

    let bdr_row = OspfNeighborRow {
        neighbor_id: format!("{rid_prefix}.{o1}"),
        pri: *rng.pick(&[1u32, 5]).expect("non-empty"),
        state: "FULL/BDR",
        dead_time: dead_timer(rng),
        address: format!("10.{lan_sub}.0.{o1}"),
        iface: broadcast_iface,
    };

    let drother_pri = *rng.pick(&[0u32, 1]).expect("non-empty");
    let drother_state = if rng.bool(0.75) {
        "2WAY/DROTHER"
    } else {
        "FULL/DROTHER"
    };
    let drother_row = OspfNeighborRow {
        neighbor_id: format!("{rid_prefix}.{o2}"),
        pri: drother_pri,
        state: drother_state,
        dead_time: dead_timer(rng),
        address: format!("10.{lan_sub}.0.{o2}"),
        iface: broadcast_iface,
    };

    let p2p_row = OspfNeighborRow {
        neighbor_id: format!("{rid_prefix}.{o3}"),
        pri: 0,
        state: "FULL/-",
        dead_time: dead_timer(rng),
        address: format!("172.16.{p2p_sub}.2"),
        iface: p2p_iface,
    };

    let mut rows = vec![
        dr_row.clone(),
        bdr_row.clone(),
        drother_row.clone(),
        p2p_row.clone(),
    ];

    let trouble_row = if difficulty >= 3 {
        let trouble_state = if difficulty == 3 {
            "EXSTART/-"
        } else {
            *rng.pick(&["EXSTART/-", "INIT/-"]).expect("non-empty")
        };
        let row = OspfNeighborRow {
            neighbor_id: format!("{rid_prefix}.{o4}"),
            pri: 0,
            state: trouble_state,
            dead_time: dead_timer(rng),
            address: format!("172.16.{trouble_sub}.2"),
            iface: trouble_iface,
        };
        rows.push(row.clone());
        Some(row)
    } else {
        None
    };

    let ordered_rows = rng.shuffle(&rows);
    let mut lines: Vec<String> = vec![
        "Neighbor ID     Pri   State           Dead Time   Address         Interface".to_string(),
    ];
    let mut line_by_neighbor_id: HashMap<String, usize> = HashMap::new();
    for row in &ordered_rows {
        lines.push(format_neighbor_row(row));
        line_by_neighbor_id.insert(row.neighbor_id.clone(), lines.len());
    }

    let mut variants = vec![Variant::IdentifyDr, Variant::FullDash];
    if drother_row.state == "2WAY/DROTHER" {
        variants.push(Variant::TwoWay);
    }
    if trouble_row.as_ref().is_some_and(|r| r.state == "EXSTART/-") {
        variants.push(Variant::Exstart);
        if difficulty >= 4 {
            variants.push(Variant::Exstart);
        }
    }
    if trouble_row.as_ref().is_some_and(|r| r.state == "INIT/-") {
        variants.push(Variant::Init);
        if difficulty >= 4 {
            variants.push(Variant::Init);
        }
    }

    let variant = *rng.pick(&variants).expect("non-empty");

    if variant == Variant::IdentifyDr {
        let correct_answer = dr_row.neighbor_id.clone();
        let pool: Vec<String> = ordered_rows.iter().map(|r| r.neighbor_id.clone()).collect();
        let distractors = take_three_distinct(&correct_answer, &pool, "ospf-neighbor")?;
        return Ok(RawShowScenario {
            domain_id: "3.0",
            device_prompt: format!("{hostname}#"),
            command: "show ip ospf neighbor".to_string(),
            output: lines,
            context: None,
            question: format!(
                "¿Qué Neighbor ID actúa como Designated Router (DR) en el segmento {broadcast_iface}?"
            ),
            correct_answer,
            distractors,
            explanation: format!(
                "En la columna State, el vecino {} (IP {}) muestra FULL/DR en {broadcast_iface}, identificándolo como el DR del segmento.",
                dr_row.neighbor_id, dr_row.address
            ),
            highlight_lines: vec![line_by_neighbor_id
                .get(&dr_row.neighbor_id)
                .copied()
                .unwrap_or(2)],
        });
    }

    if variant == Variant::TwoWay {
        let correct_answer =
            "Comportamiento normal entre dos routers DROTHER en una red broadcast multiacceso"
                .to_string();
        let pool = vec![
            "Fallo por discrepancia de MTU entre las dos interfaces OSPF".to_string(),
            "Fallo de temporizadores Hello/Dead incompatibles entre ambos routers".to_string(),
            "La adyacencia está caída porque falta la elección de DR en el segmento".to_string(),
        ];
        let distractors = take_three_distinct(&correct_answer, &pool, "ospf-neighbor")?;
        return Ok(RawShowScenario {
            domain_id: "3.0",
            device_prompt: format!("{hostname}#"),
            command: "show ip ospf neighbor".to_string(),
            output: lines,
            context: None,
            question: format!(
                "El vecino {} aparece en estado 2WAY/DROTHER en {}. ¿Qué indica este estado?",
                drother_row.neighbor_id, drother_row.iface
            ),
            correct_answer,
            distractors,
            explanation: format!(
                "En redes broadcast multiacceso, dos routers DROTHER permanecen normalmente en 2WAY entre sí y solo alcanzan estado FULL con el DR ({}) y el BDR ({}).",
                dr_row.neighbor_id, bdr_row.neighbor_id
            ),
            highlight_lines: vec![line_by_neighbor_id
                .get(&drother_row.neighbor_id)
                .copied()
                .unwrap_or(2)],
        });
    }

    if variant == Variant::FullDash {
        let correct_answer =
            "Es un enlace punto a punto (point-to-point), donde OSPF no elige DR ni BDR"
                .to_string();
        let pool = vec![
            "El vecino tiene prioridad 0 y ha perdido la adyacencia con el DR".to_string(),
            "La interfaz está en modo passive-interface y no intercambia LSAs".to_string(),
            "Falta configurar el área OSPF en el vecino remoto".to_string(),
        ];
        let distractors = take_three_distinct(&correct_answer, &pool, "ospf-neighbor")?;
        return Ok(RawShowScenario {
            domain_id: "3.0",
            device_prompt: format!("{hostname}#"),
            command: "show ip ospf neighbor".to_string(),
            output: lines,
            context: None,
            question: format!(
                "El vecino {} figura como FULL/- en {}. ¿Por qué aparece un guion (-) en lugar de DR/BDR/DROTHER?",
                p2p_row.neighbor_id, p2p_row.iface
            ),
            correct_answer,
            distractors,
            explanation: format!(
                "El estado FULL/- indica adyacencia completa en una red tipo point-to-point ({}), donde no existe elección de DR/BDR y la columna de rol muestra \"-\".",
                p2p_row.iface
            ),
            highlight_lines: vec![line_by_neighbor_id
                .get(&p2p_row.neighbor_id)
                .copied()
                .unwrap_or(2)],
        });
    }

    if variant == Variant::Exstart {
        if let Some(tr) = &trouble_row {
            let correct_answer =
                "Discrepancia de MTU entre ambos extremos, que bloquea el intercambio DBD"
                    .to_string();
            let pool = vec![
                "Comportamiento normal en una red broadcast entre dos DROTHER".to_string(),
                "Los temporizadores Hello y Dead no coinciden en ambos extremos".to_string(),
                "El vecino pertenece a un número de área OSPF diferente".to_string(),
            ];
            let distractors = take_three_distinct(&correct_answer, &pool, "ospf-neighbor")?;
            return Ok(RawShowScenario {
                domain_id: "3.0",
                device_prompt: format!("{hostname}#"),
                command: "show ip ospf neighbor".to_string(),
                output: lines,
                context: None,
                question: format!(
                    "El vecino {} permanece atascado en estado EXSTART/- en {}. ¿Cuál es la causa más habitual?",
                    tr.neighbor_id, tr.iface
                ),
                correct_answer,
                distractors,
                explanation: "Quedarse atascado en EXSTART suele deberse a un mismatch de MTU entre las interfaces (el intercambio de paquetes DBD falla al verificar la MTU). Si fallaran los timers o el área, el vecino ni siquiera llegaría a EXSTART.".to_string(),
                highlight_lines: vec![line_by_neighbor_id.get(&tr.neighbor_id).copied().unwrap_or(2)],
            });
        }
    }

    let init_target = trouble_row.as_ref().unwrap_or(&p2p_row);
    let correct_answer =
        "Se reciben Hellos del vecino, pero este aún no incluye nuestro Router ID (comunicación unidireccional)"
            .to_string();
    let pool = vec![
        "La base de datos LSDB está completamente sincronizada entre ambos routers".to_string(),
        "Hay una discrepancia de MTU durante la fase de intercambio de paquetes DBD".to_string(),
        "Ambos routers son DROTHER en un segmento Ethernet multiacceso".to_string(),
    ];
    let distractors = take_three_distinct(&correct_answer, &pool, "ospf-neighbor")?;
    Ok(RawShowScenario {
        domain_id: "3.0",
        device_prompt: format!("{hostname}#"),
        command: "show ip ospf neighbor".to_string(),
        output: lines,
        context: None,
        question: format!(
            "El vecino {} figura en estado INIT/- en {}. ¿Qué significa este estado?",
            init_target.neighbor_id, init_target.iface
        ),
        correct_answer,
        distractors,
        explanation: format!(
            "En INIT, {hostname} ha recibido paquetes Hello desde {}, pero no ha visto su propio Router ID listado como vecino en esos Hellos (típico de fallo unidireccional o ACL bloqueando los Hellos de retorno).",
            init_target.neighbor_id
        ),
        highlight_lines: vec![line_by_neighbor_id
            .get(&init_target.neighbor_id)
            .copied()
            .unwrap_or(2)],
    })
}
