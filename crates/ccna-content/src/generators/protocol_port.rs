use ccna_core::content::{QuestionOption, QuestionType};
use ccna_core::quizgen::{option_id_at, GenerateContext, GeneratedQuestion, QuestionGenerator};

#[derive(Clone, Copy, PartialEq, Eq)]
struct ServiceEntry {
    service: &'static str,
    port: u16,
    transport: &'static str,
    note: &'static str,
}

const SERVICES: &[ServiceEntry] = &[
    ServiceEntry {
        service: "SSH",
        port: 22,
        transport: "TCP",
        note: "remote CLI over an encrypted channel",
    },
    ServiceEntry {
        service: "Telnet",
        port: 23,
        transport: "TCP",
        note: "remote CLI in clear text",
    },
    ServiceEntry {
        service: "SMTP",
        port: 25,
        transport: "TCP",
        note: "mail transfer between servers",
    },
    ServiceEntry {
        service: "HTTP",
        port: 80,
        transport: "TCP",
        note: "unencrypted web traffic",
    },
    ServiceEntry {
        service: "HTTPS",
        port: 443,
        transport: "TCP",
        note: "encrypted web traffic",
    },
    ServiceEntry {
        service: "DNS",
        port: 53,
        transport: "UDP",
        note: "name resolution, usually",
    },
    ServiceEntry {
        service: "DHCP server",
        port: 67,
        transport: "UDP",
        note: "the server port that sends DHCP Offer and ACK messages",
    },
    ServiceEntry {
        service: "DHCP client",
        port: 68,
        transport: "UDP",
        note: "the client port that sends DHCP Discover and Request messages",
    },
    ServiceEntry {
        service: "TFTP",
        port: 69,
        transport: "UDP",
        note: "lockstep transfers such as IOS images",
    },
    ServiceEntry {
        service: "NTP",
        port: 123,
        transport: "UDP",
        note: "time synchronisation",
    },
    ServiceEntry {
        service: "SNMP",
        port: 161,
        transport: "UDP",
        note: "management polling",
    },
    ServiceEntry {
        service: "SNMP trap",
        port: 162,
        transport: "UDP",
        note: "asynchronous notifications",
    },
    ServiceEntry {
        service: "SMB",
        port: 445,
        transport: "TCP",
        note: "Windows file and printer sharing",
    },
    ServiceEntry {
        service: "POP3",
        port: 110,
        transport: "TCP",
        note: "mail retrieval",
    },
    ServiceEntry {
        service: "NFS",
        port: 2049,
        transport: "TCP",
        note: "Unix file sharing",
    },
    ServiceEntry {
        service: "RDP",
        port: 3389,
        transport: "TCP",
        note: "Windows remote desktop",
    },
];

#[derive(Clone, Copy)]
struct ServiceGroup {
    label: &'static str,
    transport: &'static str,
    services: &'static [&'static str],
}

const SERVICE_GROUPS: &[ServiceGroup] = &[
    ServiceGroup {
        label: "web and mail",
        transport: "TCP",
        services: &["HTTP", "HTTPS", "SMTP", "POP3"],
    },
    ServiceGroup {
        label: "remote command line",
        transport: "TCP",
        services: &["SSH", "Telnet"],
    },
    ServiceGroup {
        label: "file sharing",
        transport: "TCP",
        services: &["SMB", "NFS"],
    },
    ServiceGroup {
        label: "name resolution, time and management",
        transport: "UDP",
        services: &["DNS", "NTP", "SNMP", "SNMP trap"],
    },
    ServiceGroup {
        label: "address assignment and image transfer",
        transport: "UDP",
        services: &["DHCP server", "DHCP client", "TFTP"],
    },
];

pub struct ProtocolPortGenerator;

pub const PROTOCOL_PORT_GENERATOR: ProtocolPortGenerator = ProtocolPortGenerator;

impl QuestionGenerator for ProtocolPortGenerator {
    fn id(&self) -> &str {
        "gen-protocol-port"
    }

    fn kind(&self) -> QuestionType {
        QuestionType::Single
    }

    fn min_difficulty(&self) -> u8 {
        1
    }

    fn max_difficulty(&self) -> u8 {
        3
    }

    fn generate(&self, ctx: &mut GenerateContext<'_>) -> GeneratedQuestion {
        let entry = *ctx.rng.pick(SERVICES).expect("SERVICES is non-empty");
        let pool: Vec<ServiceEntry> = SERVICES
            .iter()
            .copied()
            .filter(|s| s.service != entry.service)
            .collect();
        let distractors = ctx.rng.sample(&pool, 3).expect("at least 3 other services");
        let mut combined = Vec::with_capacity(4);
        combined.push(entry);
        combined.extend(distractors);
        let options = ctx.rng.shuffle(&combined);
        let correct_index = options
            .iter()
            .position(|s| s.service == entry.service)
            .expect("correct service is in shuffled options");

        GeneratedQuestion {
            generator_id: "gen-protocol-port".to_string(),
            topic_id: ctx.topic_id.to_string(),
            kind: QuestionType::Single,
            stem: format!(
                "Which transport protocol and port number belong to {}?",
                entry.service
            ),
            options: options
                .iter()
                .enumerate()
                .map(|(index, s)| QuestionOption {
                    id: option_id_at(index).expect("valid option id").to_string(),
                    text: format!("{} port {}", s.transport, s.port),
                })
                .collect(),
            correct: vec![option_id_at(correct_index)
                .expect("valid correct option id")
                .to_string()],
            explanation: format!(
                "{} uses {} port {}, which is {}.",
                entry.service, entry.transport, entry.port, entry.note
            ),
            difficulty: ctx.difficulty,
            tags: vec!["protocols".to_string(), "ports".to_string()],
        }
    }
}

pub struct ProtocolTransportGenerator;

pub const PROTOCOL_TRANSPORT_GENERATOR: ProtocolTransportGenerator = ProtocolTransportGenerator;

impl QuestionGenerator for ProtocolTransportGenerator {
    fn id(&self) -> &str {
        "gen-protocol-transport"
    }

    fn kind(&self) -> QuestionType {
        QuestionType::Multi
    }

    fn min_difficulty(&self) -> u8 {
        2
    }

    fn max_difficulty(&self) -> u8 {
        4
    }

    fn generate(&self, ctx: &mut GenerateContext<'_>) -> GeneratedQuestion {
        let group = *ctx
            .rng
            .pick(SERVICE_GROUPS)
            .expect("SERVICE_GROUPS is non-empty");
        let inside: Vec<ServiceEntry> = SERVICES
            .iter()
            .copied()
            .filter(|s| group.services.contains(&s.service))
            .collect();
        let outside: Vec<ServiceEntry> = SERVICES
            .iter()
            .copied()
            .filter(|s| !group.services.contains(&s.service) && s.transport != group.transport)
            .collect();

        assert!(
            inside.len() >= 2 && outside.len() >= 3,
            "service group {} cannot build a question",
            group.label
        );

        let chosen_correct = ctx.rng.sample(&inside, 2).expect("inside has >= 2");
        let chosen_wrong = ctx.rng.sample(&outside, 3).expect("outside has >= 3");
        let mut combined = Vec::with_capacity(5);
        combined.extend(chosen_correct.iter().copied());
        combined.extend(chosen_wrong);
        let options = ctx.rng.shuffle(&combined);

        let correct_ids: Vec<String> = chosen_correct
            .iter()
            .map(|s| {
                let idx = options
                    .iter()
                    .position(|o| o == s)
                    .expect("chosen correct service is in options");
                option_id_at(idx).expect("valid option id").to_string()
            })
            .collect();

        let service_summary = chosen_correct
            .iter()
            .map(|s| format!("{} (port {})", s.service, s.port))
            .collect::<Vec<_>>()
            .join(" and ");
        let transport_note = if group.transport == "TCP" {
            "TCP is connection oriented, so these all establish a session before exchanging data."
        } else {
            "UDP is connectionless, so these do not perform a handshake."
        };

        GeneratedQuestion {
            generator_id: "gen-protocol-transport".to_string(),
            topic_id: ctx.topic_id.to_string(),
            kind: QuestionType::Multi,
            stem: format!(
                "Which of the following {} services run over {}? Select all that apply.",
                group.label, group.transport
            ),
            options: options
                .iter()
                .enumerate()
                .map(|(index, s)| QuestionOption {
                    id: option_id_at(index).expect("valid option id").to_string(),
                    text: s.service.to_string(),
                })
                .collect(),
            correct: correct_ids,
            explanation: format!(
                "The {} services {} run over {}. {}",
                group.label, service_summary, group.transport, transport_note
            ),
            difficulty: ctx.difficulty,
            tags: vec![
                "protocols".to_string(),
                "tcp".to_string(),
                "udp".to_string(),
            ],
        }
    }
}
