use crate::ipv4::{format_ipv4, ipv4_from_octets, wildcard_from_prefix};
use crate::rng::Rng;
use crate::show::registry::ShowError;
use crate::show::types::RawShowScenario;

use super::shared::take_three_distinct;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum AceAction {
    Permit,
    Deny,
}

impl AceAction {
    const fn as_str(self) -> &'static str {
        match self {
            Self::Permit => "permit",
            Self::Deny => "deny",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum AceProtocol {
    Tcp,
    Udp,
    Icmp,
    Ip,
}

impl AceProtocol {
    const fn as_str(self) -> &'static str {
        match self {
            Self::Tcp => "tcp",
            Self::Udp => "udp",
            Self::Icmp => "icmp",
            Self::Ip => "ip",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum PacketProtocol {
    Tcp,
    Udp,
    #[allow(dead_code)]
    Icmp,
}

impl PacketProtocol {
    const fn upper(self) -> &'static str {
        match self {
            Self::Tcp => "TCP",
            Self::Udp => "UDP",
            Self::Icmp => "ICMP",
        }
    }
}

#[derive(Debug, Clone, Copy)]
enum AceAddr {
    Any,
    Host(u32),
    Masked { net: u32, wildcard: u32 },
}

#[derive(Debug, Clone)]
struct Ace {
    seq: u32,
    action: AceAction,
    protocol: AceProtocol,
    src: AceAddr,
    dst: AceAddr,
    dst_port: Option<u16>,
}

#[derive(Debug, Clone, Copy)]
struct TestPacket {
    protocol: PacketProtocol,
    src_ip: u32,
    dst_ip: u32,
    dst_port: Option<u16>,
}

struct AclEvaluation<'a> {
    action: AceAction,
    matched_ace: Option<&'a Ace>,
    matched_index: Option<usize>,
}

const ROUTER_NAMES: [&str; 5] = ["R1", "R2", "R-EDGE", "R-BRANCH", "R-FW"];
const ACL_NAMES: [&str; 5] = [
    "BRANCH-IN",
    "DMZ-OUT",
    "EDGE-FILTER",
    "CORP-USERS-IN",
    "SERVERS-IN",
];

fn matches_addr(ip: u32, addr: AceAddr) -> bool {
    match addr {
        AceAddr::Any => true,
        AceAddr::Host(target) => ip == target,
        AceAddr::Masked { net, wildcard } => ((ip ^ net) & !wildcard) == 0,
    }
}

fn matches_protocol(packet_proto: PacketProtocol, rule_proto: AceProtocol) -> bool {
    matches!(
        (packet_proto, rule_proto),
        (_, AceProtocol::Ip)
            | (PacketProtocol::Tcp, AceProtocol::Tcp)
            | (PacketProtocol::Udp, AceProtocol::Udp)
            | (PacketProtocol::Icmp, AceProtocol::Icmp)
    )
}

fn evaluate_acl<'a>(aces: &'a [Ace], packet: &TestPacket) -> AclEvaluation<'a> {
    for (i, ace) in aces.iter().enumerate() {
        if !matches_protocol(packet.protocol, ace.protocol) {
            continue;
        }
        if !matches_addr(packet.src_ip, ace.src) {
            continue;
        }
        if !matches_addr(packet.dst_ip, ace.dst) {
            continue;
        }
        if ace.dst_port.is_some() && packet.dst_port != ace.dst_port {
            continue;
        }
        return AclEvaluation {
            action: ace.action,
            matched_ace: Some(ace),
            matched_index: Some(i),
        };
    }
    AclEvaluation {
        action: AceAction::Deny,
        matched_ace: None,
        matched_index: None,
    }
}

fn format_addr(addr: AceAddr) -> String {
    match addr {
        AceAddr::Any => "any".to_string(),
        AceAddr::Host(ip) => format!("host {}", format_ipv4(ip)),
        AceAddr::Masked { net, wildcard } => {
            format!("{} {}", format_ipv4(net), format_ipv4(wildcard))
        }
    }
}

fn port_keyword(port: u16) -> String {
    match port {
        80 => "www".to_string(),
        23 => "telnet".to_string(),
        53 => "domain".to_string(),
        _ => port.to_string(),
    }
}

fn format_ace_line(ace: &Ace) -> String {
    let base = format!(
        "    {} {} {} {} {}",
        ace.seq,
        ace.action.as_str(),
        ace.protocol.as_str(),
        format_addr(ace.src),
        format_addr(ace.dst)
    );
    match ace.dst_port {
        None => base,
        Some(port) => format!("{base} eq {}", port_keyword(port)),
    }
}

fn outcome_label(action: AceAction, seq: Option<u32>) -> String {
    match seq {
        None => "Denegado por el deny ip any any implícito al final".to_string(),
        Some(s) => match action {
            AceAction::Permit => format!("Permitido por la secuencia {s}"),
            AceAction::Deny => format!("Denegado por la secuencia {s}"),
        },
    }
}

pub fn generate_access_lists_scenario(
    rng: &mut Rng,
    difficulty: u8,
) -> Result<RawShowScenario, ShowError> {
    let hostname = *rng.pick(&ROUTER_NAMES).expect("non-empty");
    let acl_name = *rng.pick(&ACL_NAMES).expect("non-empty");

    let src_b = rng.int(10, 90) as u8;
    let src_c = rng.int(1, 200) as u8;
    let dst_b = rng.int(16, 31) as u8;
    let dst_c = rng.int(10, 200) as u8;

    let srv_host_octet = rng.int(10, 30) as u8;
    let srv_ip = ipv4_from_octets(172, dst_b, dst_c, srv_host_octet);
    let dns_ip = ipv4_from_octets(172, dst_b, dst_c, srv_host_octet + 20);
    let other_dst_ip = ipv4_from_octets(172, dst_b, dst_c, srv_host_octet + 40);

    let tight_prefix: u8 = if difficulty <= 2 {
        24
    } else if difficulty == 3 {
        26
    } else {
        *rng.pick(&[26u8, 27, 28]).expect("non-empty")
    };
    let tight_size: i64 = 1i64 << (32 - tight_prefix);
    let tight_block_start = *rng.pick(&[0i64, tight_size]).expect("non-empty");
    let tight_wildcard = wildcard_from_prefix(tight_prefix).expect("valid prefix");

    let blocked_port: u16 = *rng.pick(&[22u16, 23]).expect("non-empty");
    let allowed_web_port: u16 = *rng.pick(&[80u16, 443]).expect("non-empty");
    let other_web_port: u16 = if allowed_web_port == 80 { 443 } else { 80 };

    let wc24 = wildcard_from_prefix(24).expect("valid prefix");
    let mut aces = vec![
        Ace {
            seq: 10,
            action: AceAction::Deny,
            protocol: AceProtocol::Tcp,
            src: AceAddr::Masked {
                net: ipv4_from_octets(10, src_b, src_c, (tight_block_start & 0xff) as u8),
                wildcard: tight_wildcard,
            },
            dst: AceAddr::Host(srv_ip),
            dst_port: Some(blocked_port),
        },
        Ace {
            seq: 20,
            action: AceAction::Permit,
            protocol: AceProtocol::Tcp,
            src: AceAddr::Masked {
                net: ipv4_from_octets(10, src_b, src_c, 0),
                wildcard: wc24,
            },
            dst: AceAddr::Masked {
                net: ipv4_from_octets(172, dst_b, dst_c, 0),
                wildcard: wc24,
            },
            dst_port: Some(allowed_web_port),
        },
        Ace {
            seq: 30,
            action: AceAction::Permit,
            protocol: AceProtocol::Udp,
            src: AceAddr::Masked {
                net: ipv4_from_octets(10, src_b, src_c, 0),
                wildcard: wc24,
            },
            dst: AceAddr::Host(dns_ip),
            dst_port: Some(53),
        },
        Ace {
            seq: 40,
            action: if difficulty >= 3 {
                AceAction::Permit
            } else {
                AceAction::Deny
            },
            protocol: if difficulty >= 3 {
                AceProtocol::Tcp
            } else {
                AceProtocol::Ip
            },
            src: AceAddr::Masked {
                net: ipv4_from_octets(10, src_b, src_c, 0),
                wildcard: wc24,
            },
            dst: AceAddr::Any,
            dst_port: if difficulty >= 3 {
                Some(blocked_port)
            } else {
                None
            },
        },
    ];

    let include_catch_all_permit = difficulty <= 2 && rng.bool(0.5);
    if include_catch_all_permit {
        aces.push(Ace {
            seq: 50,
            action: AceAction::Permit,
            protocol: AceProtocol::Icmp,
            src: AceAddr::Any,
            dst: AceAddr::Any,
            dst_port: None,
        });
    }

    let host_in_tight = ipv4_from_octets(
        10,
        src_b,
        src_c,
        ((tight_block_start + rng.int(1, tight_size - 1)) & 0xff) as u8,
    );
    let host_outside_tight = if tight_prefix == 24 {
        ipv4_from_octets(
            10,
            src_b,
            ((u32::from(src_c) + 1) % 250) as u8,
            rng.int(10, 200) as u8,
        )
    } else {
        let other_start = if tight_block_start == 0 {
            tight_size
        } else {
            0
        };
        ipv4_from_octets(
            10,
            src_b,
            src_c,
            ((other_start + rng.int(1, tight_size - 1)) & 0xff) as u8,
        )
    };

    let packet_choices = [
        TestPacket {
            protocol: PacketProtocol::Tcp,
            src_ip: host_in_tight,
            dst_ip: srv_ip,
            dst_port: Some(blocked_port),
        },
        TestPacket {
            protocol: PacketProtocol::Tcp,
            src_ip: host_in_tight,
            dst_ip: other_dst_ip,
            dst_port: Some(allowed_web_port),
        },
        TestPacket {
            protocol: PacketProtocol::Udp,
            src_ip: host_in_tight,
            dst_ip: dns_ip,
            dst_port: Some(53),
        },
        TestPacket {
            protocol: PacketProtocol::Tcp,
            src_ip: host_in_tight,
            dst_ip: dns_ip,
            dst_port: Some(53),
        },
        TestPacket {
            protocol: PacketProtocol::Tcp,
            src_ip: host_outside_tight,
            dst_ip: srv_ip,
            dst_port: Some(blocked_port),
        },
        TestPacket {
            protocol: PacketProtocol::Tcp,
            src_ip: host_in_tight,
            dst_ip: other_dst_ip,
            dst_port: Some(other_web_port),
        },
    ];

    let packet = *rng.pick(&packet_choices).expect("non-empty");
    let evaluation = evaluate_acl(&aces, &packet);

    let mut lines = Vec::with_capacity(aces.len() + 1);
    lines.push(format!("Extended IP access list {acl_name}"));
    for ace in &aces {
        lines.push(format_ace_line(ace));
    }

    let correct_answer = outcome_label(evaluation.action, evaluation.matched_ace.map(|a| a.seq));

    let mut distractor_pool = vec![outcome_label(AceAction::Deny, None)];
    for ace in &aces {
        distractor_pool.push(outcome_label(ace.action, Some(ace.seq)));
    }
    for ace in &aces {
        let flipped = match ace.action {
            AceAction::Permit => AceAction::Deny,
            AceAction::Deny => AceAction::Permit,
        };
        distractor_pool.push(outcome_label(flipped, Some(ace.seq)));
    }
    let distractors = take_three_distinct(&correct_answer, &distractor_pool, "access-lists")?;

    let port_suffix = match packet.dst_port {
        Some(p) => format!(":{p}"),
        None => String::new(),
    };
    let packet_summary = format!(
        "{} {} -> {}{}",
        packet.protocol.upper(),
        format_ipv4(packet.src_ip),
        format_ipv4(packet.dst_ip),
        port_suffix
    );
    let context = format!("Paquete entrante: {packet_summary}");

    let highlight_line = match evaluation.matched_index {
        Some(idx) => idx + 2,
        None => lines.len(),
    };

    let explanation = match evaluation.matched_ace {
        None => format!(
            "El paquete ({packet_summary}) se evalúa de arriba abajo sin coincidir con ninguna ACE explícita (por protocolo, dirección/wildcard o puerto), por lo que se aplica el `deny ip any any` implícito al final de {acl_name}."
        ),
        Some(ace) => {
            let eq_suffix = match ace.dst_port {
                Some(p) => format!(" eq {}", port_keyword(p)),
                None => String::new(),
            };
            format!(
                "Las ACLs se evalúan de arriba abajo y se detienen en la primera coincidencia. El paquete coincide con la secuencia {} ({} {} {} {}{}).",
                ace.seq,
                ace.action.as_str(),
                ace.protocol.as_str(),
                format_addr(ace.src),
                format_addr(ace.dst),
                eq_suffix
            )
        }
    };

    Ok(RawShowScenario {
        domain_id: "5.0",
        device_prompt: format!("{hostname}#"),
        command: "show access-lists".to_string(),
        output: lines,
        context: Some(context),
        question: format!(
            "Al evaluar este paquete contra la ACL {acl_name}, ¿qué decisión toma {hostname}?"
        ),
        correct_answer,
        distractors,
        explanation,
        highlight_lines: vec![highlight_line],
    })
}
