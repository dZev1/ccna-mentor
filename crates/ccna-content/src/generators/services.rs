use std::collections::HashMap;

use ccna_core::content::{QuestionOption, QuestionType};
use ccna_core::quizgen::{GenerateContext, GeneratedQuestion, QuestionGenerator};

use super::static_case::{CaseSource, DynamicCase, StaticCaseGenerator};

fn strings(slice: &[&str]) -> Vec<String> {
    slice.iter().map(|&s| s.to_string()).collect()
}

fn build_pat_overload_cases(ctx: &mut GenerateContext<'_>) -> Vec<DynamicCase> {
    let sessions = ctx.rng.int(50, 500);
    let pool_size = ctx.rng.int(2, 8);
    vec![
        DynamicCase {
            stem: format!(
                "A router performs PAT (overload) with a single public IPv4 address. Can {sessions} inside hosts reach the Internet at the same time?"
            ),
            correct: "Yes - many inside hosts share the public address using different source ports".to_string(),
            wrong: strings(&[
                "No - each inside host needs its own public address",
                "Only with a dedicated interface per host",
                "Only for DNS traffic; other hosts are blocked",
            ]),
            explanation: "PAT multiplexes many inside hosts onto one public address by rewriting the source port, so hundreds of hosts can share a single address (up to roughly 65,536 concurrent flows).".to_string(),
        },
        DynamicCase {
            stem: "With PAT, every flow from inside hosts must stay uniquely identifiable. Which value does the router rewrite to make that possible?".to_string(),
            correct: "The source port".to_string(),
            wrong: strings(&[
                "The destination port",
                "The source IP address only",
                "The IP TTL",
            ]),
            explanation: "Because the source IP is shared, PAT changes the source port for each flow so the return traffic can be mapped back to the right inside host.".to_string(),
        },
        DynamicCase {
            stem: "A single public IPv4 address is translated with PAT. Roughly how many simultaneous flows can it carry?".to_string(),
            correct: "About 65,536, limited by the source port range".to_string(),
            wrong: strings(&[
                "About 256, limited by the number of subnets",
                "Exactly 1, the address itself",
                "About 24, limited by the IPv4 header",
            ]),
            explanation: "The source port field holds 16 bits, so one public address supports on the order of 65,536 distinct port numbers and therefore that many concurrent translations.".to_string(),
        },
        DynamicCase {
            stem: format!(
                "An edge router has a dynamic NAT pool of {pool_size} public addresses configured with overload, while {} inside hosts must reach the Internet. How does the router handle all {} hosts?",
                pool_size * 4,
                pool_size * 4
            ),
            correct: "Once the pool addresses are in use, the router reuses them with PAT (overload) using different source ports".to_string(),
            wrong: strings(&[
                "The remaining hosts are denied Internet access",
                "The router doubles the pool addresses with PAT",
                "The hosts are translated with NAPT on the destination port",
            ]),
            explanation: format!(
                "Without overload, dynamic NAT can only translate {pool_size} hosts at a time and drops new flows when the pool is exhausted. Configuring the pool with overload enables PAT, reusing pool addresses with distinct source ports."
            ),
        },
        DynamicCase {
            stem: "An inside host at 192.168.1.10:51000 reaches a server and appears as 203.0.113.5:40001. Which address is the inside global address?".to_string(),
            correct: "203.0.113.5".to_string(),
            wrong: strings(&[
                "192.168.1.10",
                "The address of the server being reached",
                "The router inside interface address",
            ]),
            explanation: "The inside global address is how the inside host is seen by the outside world, which is the translated public address 203.0.113.5. 192.168.1.10 is the inside local address.".to_string(),
        },
        DynamicCase {
            stem: "A packet leaving the inside network keeps the destination IP of the remote server unchanged. Which statement is true about that destination address?".to_string(),
            correct: "It remains unchanged because source NAT (PAT) only rewrites the source IP and port".to_string(),
            wrong: strings(&[
                "It is always translated to the public pool address",
                "It is replaced by the inside global address",
                "It is translated only when the port changes",
            ]),
            explanation: "Source NAT rewrites the source address (and port, for PAT) while the destination address of the remote server stays as it is.".to_string(),
        },
    ]
}

pub const PAT_OVERLOAD_GENERATOR: StaticCaseGenerator = StaticCaseGenerator {
    id: "gen-nat-pat",
    min_difficulty: 2,
    max_difficulty: 3,
    tags: &["nat", "pat", "overload", "d4"],
    option_count: 4,
    cases: CaseSource::Dynamic(build_pat_overload_cases),
};

struct OrderedCase {
    stem: &'static str,
    items: [&'static str; 4],
    explanation: &'static str,
}

const DHCP_ORDERED_CASES: &[OrderedCase] = &[
    OrderedCase {
        stem: "Order the four DHCP messages a client exchanges to obtain a lease for the first time, from first to last.",
        items: ["Discover", "Offer", "Request", "Acknowledge"],
        explanation:
            "D-O-R-A: the client broadcasts a Discover, a server replies with an Offer, the client broadcasts a Request accepting one offer, and the server confirms with an Acknowledge.",
    },
    OrderedCase {
        stem: "A client on VLAN 20 has no local DHCP server, so its default gateway relays the exchange to a remote server. Order the four messages that cross that link, from first to last.",
        items: ["Discover", "Offer", "Request", "Acknowledge"],
        explanation:
            "The relay forwards the same D-O-R-A sequence. It sets giaddr so the server returns the offer to the relay, then unicasts the Offer and Acknowledge back to the client.",
    },
    OrderedCase {
        stem: "Order the four states a DHCP client moves through over the life of one lease, from first to last.",
        items: ["SELECTING", "BOUND", "RENEWING", "REBINDING"],
        explanation:
            "The client starts in SELECTING, becomes BOUND when it accepts an offer, enters RENEWING at 50% of the lease (T1) to unicast the server, and falls back to REBINDING at 87.5% (T2) to broadcast to any server.",
    },
    OrderedCase {
        stem: "Order the four steps of a recursive DNS lookup, from the moment a host resolves a name until it receives the answer.",
        items: [
            "The stub resolver queries its local DNS server",
            "The local DNS server queries a root server",
            "The root server refers to the TLD servers",
            "The authoritative server answers with the record",
        ],
        explanation:
            "The local DNS server walks the hierarchy for the client: root first, then the TLD servers, then the authoritative server that holds the record, and it caches the answer before replying to the stub.",
    },
    OrderedCase {
        stem: "A client holds a 24-hour lease that fails to renew at T1 before succeeding at T2. Order the four steps from first to last.",
        items: [
            "BOUND state with an active lease",
            "Unicast REQUEST at T1 (50% of lease) goes unanswered",
            "Broadcast REQUEST at T2 (87.5% of lease) in REBINDING",
            "ACK from a responding DHCP server",
        ],
        explanation:
            "While BOUND, the client enters RENEWING at T1 (50% of the lease) and unicasts a REQUEST to its original server. If no ACK arrives before T2 (87.5%), it enters REBINDING and broadcasts a REQUEST so any DHCP server on the segment can reply with an ACK.",
    },
    OrderedCase {
        stem: "Two DHCP servers share a segment. Order the four steps that occur when a client receives competing offers and completes a lease, from first to last.",
        items: [
            "Discover",
            "Offers arrive from both servers",
            "Request (naming the chosen server)",
            "Acknowledge",
        ],
        explanation:
            "Both servers answer the single Discover with an Offer. The client picks one offer and broadcasts a Request identifying the chosen server, which confirms the lease with an Acknowledge.",
    },
];

const ORDERED_IDS: [&str; 4] = ["a", "b", "c", "d"];

pub struct DhcpDoraGenerator;

pub const DHCP_DORA_GENERATOR: DhcpDoraGenerator = DhcpDoraGenerator;

impl QuestionGenerator for DhcpDoraGenerator {
    fn id(&self) -> &str {
        "gen-dhcp-dora"
    }

    fn kind(&self) -> QuestionType {
        QuestionType::Ordered
    }

    fn min_difficulty(&self) -> u8 {
        1
    }

    fn max_difficulty(&self) -> u8 {
        2
    }

    fn generate(&self, ctx: &mut GenerateContext<'_>) -> GeneratedQuestion {
        let entry = ctx
            .rng
            .pick(DHCP_ORDERED_CASES)
            .expect("DHCP_ORDERED_CASES is non-empty");
        let labels = ctx.rng.shuffle(&entry.items);
        let options: Vec<QuestionOption> = labels
            .iter()
            .enumerate()
            .map(|(index, &label)| QuestionOption {
                id: ORDERED_IDS[index].to_string(),
                text: label.to_string(),
            })
            .collect();
        let id_by_label: HashMap<&str, &str> = options
            .iter()
            .map(|o| (o.text.as_str(), o.id.as_str()))
            .collect();
        let correct: Vec<String> = entry
            .items
            .iter()
            .map(|&label| {
                (*id_by_label
                    .get(label)
                    .expect("ordered case option id must exist"))
                .to_string()
            })
            .collect();

        GeneratedQuestion {
            generator_id: "gen-dhcp-dora".to_string(),
            topic_id: ctx.topic_id.to_string(),
            kind: QuestionType::Ordered,
            stem: entry.stem.to_string(),
            options,
            correct,
            explanation: entry.explanation.to_string(),
            difficulty: ctx.difficulty,
            tags: vec!["dhcp".to_string(), "dora".to_string(), "d4".to_string()],
        }
    }
}
