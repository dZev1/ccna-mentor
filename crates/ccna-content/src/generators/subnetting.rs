use std::collections::HashSet;

use ccna_core::content::QuestionType;
use ccna_core::ipv4::{self, HostCountOptions, Ipv4Cidr};
use ccna_core::quizgen::{build_options, GenerateContext, GeneratedQuestion, QuestionGenerator};

use super::addressing::random_private_cidr;

const OPTION_COUNT: usize = 4;

pub struct SubnetNetworkGenerator;

pub const SUBNET_NETWORK_GENERATOR: SubnetNetworkGenerator = SubnetNetworkGenerator;

impl QuestionGenerator for SubnetNetworkGenerator {
    fn id(&self) -> &str {
        "gen-subnet-network"
    }

    fn kind(&self) -> QuestionType {
        QuestionType::Single
    }

    fn min_difficulty(&self) -> u8 {
        2
    }

    fn max_difficulty(&self) -> u8 {
        4
    }

    fn generate(&self, ctx: &mut GenerateContext<'_>) -> GeneratedQuestion {
        let prefix = ctx.difficulty * 4 + 8;
        let host_bits = 32 - prefix;
        let size = 1u64 << host_bits;
        let private = random_private_cidr(ctx, prefix);
        let network = private.network;
        let host_offset = ctx.rng.int(1, (size - 1).max(2) as i64) as u32;
        let host = network.wrapping_add(host_offset);
        let nw_text = ipv4::format_ipv4(network);
        let broadcast = network.wrapping_add((size - 1) as u32);
        let wrong = vec![
            ipv4::format_ipv4(broadcast),
            ipv4::format_ipv4(host),
            ipv4::format_ipv4(broadcast.wrapping_add(1)),
            ipv4::format_ipv4(network.wrapping_sub(1)),
        ];
        let built = build_options(
            ctx.rng,
            std::slice::from_ref(&nw_text),
            &wrong,
            Some(OPTION_COUNT),
        )
        .expect("subnet-network builds valid options");

        GeneratedQuestion {
            generator_id: "gen-subnet-network".to_string(),
            topic_id: ctx.topic_id.to_string(),
            kind: QuestionType::Single,
            stem: format!(
                "Host {} uses prefix /{prefix}. What is the network address of its subnet?",
                ipv4::format_ipv4(host)
            ),
            options: built.options,
            correct: built.correct,
            explanation: format!(
                "The block is 2^{host_bits} addresses with the first {} bits fixed; the network is {nw_text}/{prefix}.",
                32 - host_bits
            ),
            difficulty: ctx.difficulty,
            tags: vec![
                "subnet".to_string(),
                "network-address".to_string(),
                "ipv4".to_string(),
            ],
        }
    }
}

pub struct SubnetBroadcastGenerator;

pub const SUBNET_BROADCAST_GENERATOR: SubnetBroadcastGenerator = SubnetBroadcastGenerator;

impl QuestionGenerator for SubnetBroadcastGenerator {
    fn id(&self) -> &str {
        "gen-subnet-broadcast"
    }

    fn kind(&self) -> QuestionType {
        QuestionType::Single
    }

    fn min_difficulty(&self) -> u8 {
        2
    }

    fn max_difficulty(&self) -> u8 {
        4
    }

    fn generate(&self, ctx: &mut GenerateContext<'_>) -> GeneratedQuestion {
        let prefix = ctx.difficulty * 4 + 8;
        let private = random_private_cidr(ctx, prefix);
        let parsed = ipv4::parse_cidr(&private.cidr).expect("generated CIDR parses");
        let broadcast = ipv4::broadcast_address(parsed)
            .expect("valid CIDR broadcast")
            .address;
        let nw = ipv4::network_address(parsed)
            .expect("valid CIDR network")
            .address;
        let block_size = ipv4::cidr_size(prefix).expect("valid prefix size") as u32;
        let broadcast_text = ipv4::format_ipv4(broadcast);
        let wrong = vec![
            ipv4::format_ipv4(nw),
            ipv4::format_ipv4(broadcast.wrapping_add(1)),
            ipv4::format_ipv4(nw.wrapping_sub(1)),
            ipv4::format_ipv4(broadcast.wrapping_add(block_size)),
        ];
        let built = build_options(
            ctx.rng,
            std::slice::from_ref(&broadcast_text),
            &wrong,
            Some(OPTION_COUNT),
        )
        .expect("subnet-broadcast builds valid options");

        GeneratedQuestion {
            generator_id: "gen-subnet-broadcast".to_string(),
            topic_id: ctx.topic_id.to_string(),
            kind: QuestionType::Single,
            stem: format!(
                "What is the directed broadcast address of {}?",
                private.cidr
            ),
            options: built.options,
            correct: built.correct,
            explanation: format!(
                "The broadcast is the last address of the block, one below the next network: {broadcast_text}."
            ),
            difficulty: ctx.difficulty,
            tags: vec![
                "subnet".to_string(),
                "broadcast".to_string(),
                "ipv4".to_string(),
            ],
        }
    }
}

pub struct SubnetHostCountGenerator;

pub const SUBNET_HOST_COUNT_GENERATOR: SubnetHostCountGenerator = SubnetHostCountGenerator;

impl QuestionGenerator for SubnetHostCountGenerator {
    fn id(&self) -> &str {
        "gen-subnet-host-count"
    }

    fn kind(&self) -> QuestionType {
        QuestionType::Single
    }

    fn min_difficulty(&self) -> u8 {
        2
    }

    fn max_difficulty(&self) -> u8 {
        3
    }

    fn generate(&self, ctx: &mut GenerateContext<'_>) -> GeneratedQuestion {
        let prefix = if ctx.difficulty == 2 {
            *ctx.rng.pick(&[22u8, 23, 24, 25]).expect("non-empty")
        } else {
            *ctx.rng.pick(&[26u8, 27, 28, 29]).expect("non-empty")
        };
        let host_bits = 32 - prefix;
        let private = random_private_cidr(ctx, prefix);
        let parsed = ipv4::parse_cidr(&private.cidr).expect("generated CIDR parses");
        let usable = ipv4::usable_addresses(parsed, HostCountOptions::default())
            .expect("valid usable addresses");
        let total = ipv4::total_addresses(parsed).expect("valid total addresses");
        let wrong = vec![
            total.to_string(),
            (usable - 1).to_string(),
            (total + 1).to_string(),
            (usable * 2).to_string(),
        ];
        let built = build_options(ctx.rng, &[usable.to_string()], &wrong, Some(OPTION_COUNT))
            .expect("subnet-host-count builds valid options");

        GeneratedQuestion {
            generator_id: "gen-subnet-host-count".to_string(),
            topic_id: ctx.topic_id.to_string(),
            kind: QuestionType::Single,
            stem: format!(
                "How many usable host addresses does {} provide?",
                private.cidr
            ),
            options: built.options,
            correct: built.correct,
            explanation: format!(
                "Subnet {} has {total} addresses total; removing network and broadcast leaves {usable} usable hosts (2^{host_bits} - 2).",
                private.cidr
            ),
            difficulty: ctx.difficulty,
            tags: vec![
                "subnet".to_string(),
                "host-count".to_string(),
                "ipv4".to_string(),
            ],
        }
    }
}

pub struct SubnetMaskGenerator;

pub const SUBNET_MASK_GENERATOR: SubnetMaskGenerator = SubnetMaskGenerator;

impl QuestionGenerator for SubnetMaskGenerator {
    fn id(&self) -> &str {
        "gen-subnet-mask-from-prefix"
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
        let prefix = ctx.rng.int(8, 31) as u8;
        let correct = ipv4::format_mask(prefix).expect("valid prefix mask");
        let p = i32::from(prefix);
        let wrong: Vec<String> = [p - 1, p + 1, p + 2, p - 2]
            .into_iter()
            .filter(|&candidate| (1..=32).contains(&candidate) && candidate != p)
            .map(|candidate| ipv4::format_mask(candidate as u8).expect("valid candidate mask"))
            .collect();
        let built = build_options(
            ctx.rng,
            std::slice::from_ref(&correct),
            &wrong,
            Some(OPTION_COUNT),
        )
        .expect("subnet-mask builds valid options");

        GeneratedQuestion {
            generator_id: "gen-subnet-mask-from-prefix".to_string(),
            topic_id: ctx.topic_id.to_string(),
            kind: QuestionType::Single,
            stem: format!("Which dotted-decimal subnet mask corresponds to a /{prefix} prefix?"),
            options: built.options,
            correct: built.correct,
            explanation: format!(
                "A /{prefix} prefix has {prefix} leading 1-bits, giving the mask {correct}."
            ),
            difficulty: ctx.difficulty,
            tags: vec!["subnet".to_string(), "mask".to_string(), "ipv4".to_string()],
        }
    }
}

pub struct SubnetWildcardGenerator;

pub const SUBNET_WILDCARD_GENERATOR: SubnetWildcardGenerator = SubnetWildcardGenerator;

impl QuestionGenerator for SubnetWildcardGenerator {
    fn id(&self) -> &str {
        "gen-subnet-wildcard"
    }

    fn kind(&self) -> QuestionType {
        QuestionType::Single
    }

    fn min_difficulty(&self) -> u8 {
        2
    }

    fn max_difficulty(&self) -> u8 {
        4
    }

    fn generate(&self, ctx: &mut GenerateContext<'_>) -> GeneratedQuestion {
        let prefix = ctx.rng.int(16, 30) as u8;
        let correct = ipv4::format_wildcard(prefix).expect("valid wildcard");
        let mask = ipv4::format_mask(prefix).expect("valid mask");
        let wrong = vec![
            mask.clone(),
            ipv4::format_wildcard(prefix - 1).expect("valid prefix - 1 wildcard"),
            ipv4::format_wildcard(prefix + 1).expect("valid prefix + 1 wildcard"),
        ];
        let built = build_options(
            ctx.rng,
            std::slice::from_ref(&correct),
            &wrong,
            Some(OPTION_COUNT),
        )
        .expect("subnet-wildcard builds valid options");

        GeneratedQuestion {
            generator_id: "gen-subnet-wildcard".to_string(),
            topic_id: ctx.topic_id.to_string(),
            kind: QuestionType::Single,
            stem: format!(
                "What wildcard mask would an access list use to match hosts in the /{prefix} range?"
            ),
            options: built.options,
            correct: built.correct,
            explanation: format!(
                "The wildcard is the inverse of the mask: for /{prefix} it is {correct} (the mask is {mask})."
            ),
            difficulty: ctx.difficulty,
            tags: vec![
                "subnet".to_string(),
                "wildcard".to_string(),
                "acos".to_string(),
                "ipv4".to_string(),
            ],
        }
    }
}

const FLSM_PARENT_PREFIXES: &[u8] = &[21, 22, 23, 24];
const FLSM_SPLITS: &[u64] = &[2, 4, 8, 16];

pub struct FlsmGenerator;

pub const FLSM_GENERATOR: FlsmGenerator = FlsmGenerator;

impl QuestionGenerator for FlsmGenerator {
    fn id(&self) -> &str {
        "gen-subnet-flsm"
    }

    fn kind(&self) -> QuestionType {
        QuestionType::Single
    }

    fn min_difficulty(&self) -> u8 {
        3
    }

    fn max_difficulty(&self) -> u8 {
        4
    }

    fn generate(&self, ctx: &mut GenerateContext<'_>) -> GeneratedQuestion {
        let parent_prefix = *ctx
            .rng
            .pick(FLSM_PARENT_PREFIXES)
            .expect("FLSM_PARENT_PREFIXES is non-empty");
        let splits = *ctx.rng.pick(FLSM_SPLITS).expect("FLSM_SPLITS is non-empty");
        let child_prefix = parent_prefix + splits.trailing_zeros() as u8;
        assert!(
            child_prefix <= 30,
            "splitting /{parent_prefix} in {splits} needs /{child_prefix}"
        );

        let private = random_private_cidr(ctx, parent_prefix);
        let parsed_parent = ipv4::parse_cidr(&private.cidr).expect("generated CIDR parses");
        let subnets = ipv4::split_into_equal(parsed_parent, splits).expect("valid FLSM split");
        let first_subnet = subnets[0];
        let usable = ipv4::usable_addresses(first_subnet, HostCountOptions::default())
            .expect("valid usable count");
        let total = ipv4::total_addresses(first_subnet).expect("valid total count");
        let parent_usable = ipv4::usable_addresses(parsed_parent, HostCountOptions::default())
            .expect("valid parent usable count");
        let correct = usable.to_string();
        let wrong = vec![
            total.to_string(),
            (total * splits).to_string(),
            parent_usable.to_string(),
            "254".to_string(),
            "126".to_string(),
            "64".to_string(),
            "32".to_string(),
        ];
        let built = build_options(
            ctx.rng,
            std::slice::from_ref(&correct),
            &wrong,
            Some(OPTION_COUNT),
        )
        .expect("flsm builds valid options");

        GeneratedQuestion {
            generator_id: "gen-subnet-flsm".to_string(),
            topic_id: ctx.topic_id.to_string(),
            kind: QuestionType::Single,
            stem: format!(
                "The block {} is split into {splits} equal subnets (FLSM). How many usable host addresses does each subnet carry?",
                private.cidr
            ),
            options: built.options,
            correct: built.correct,
            explanation: format!(
                "Splitting /{parent_prefix} into {splits} equal subnets gives /{child_prefix} subnets; each has 2^{} - 2 = {usable} usable hosts.",
                32 - child_prefix
            ),
            difficulty: ctx.difficulty,
            tags: vec![
                "subnet".to_string(),
                "flsm".to_string(),
                "ipv4".to_string(),
            ],
        }
    }
}

const SUMMARY_PARENT_PREFIXES: &[u8] = &[22, 23, 24];
const SUMMARY_BLOCKS: &[u64] = &[2, 4];

pub struct SummarizeGenerator;

pub const SUMMARIZE_GENERATOR: SummarizeGenerator = SummarizeGenerator;

impl QuestionGenerator for SummarizeGenerator {
    fn id(&self) -> &str {
        "gen-routing-summarize"
    }

    fn kind(&self) -> QuestionType {
        QuestionType::Single
    }

    fn min_difficulty(&self) -> u8 {
        3
    }

    fn max_difficulty(&self) -> u8 {
        5
    }

    fn generate(&self, ctx: &mut GenerateContext<'_>) -> GeneratedQuestion {
        let parent_prefix = *ctx
            .rng
            .pick(SUMMARY_PARENT_PREFIXES)
            .expect("SUMMARY_PARENT_PREFIXES is non-empty");
        let blocks = *ctx
            .rng
            .pick(SUMMARY_BLOCKS)
            .expect("SUMMARY_BLOCKS is non-empty");
        let private = random_private_cidr(ctx, parent_prefix);
        let parsed = ipv4::parse_cidr(&private.cidr).expect("generated CIDR parses");
        let children = ipv4::split_into_equal(parsed, blocks).expect("valid split");
        let summarized = ipv4::summarize(&children).expect("valid summarize");
        let summary = summarized[0];
        let first = children[0];
        let half = children[1];

        let size = ipv4::total_addresses(summary).expect("valid summary size") as u32;
        let correct = ipv4::format_cidr(summary).expect("format summary CIDR");
        let wrong = vec![
            ipv4::format_cidr(half).expect("format half CIDR"),
            ipv4::format_cidr(first).expect("format first CIDR"),
            ipv4::format_cidr(Ipv4Cidr {
                address: summary.address.wrapping_sub(size),
                prefix: summary.prefix,
            })
            .expect("format prev CIDR"),
            ipv4::format_cidr(Ipv4Cidr {
                address: summary.address.wrapping_add(size),
                prefix: summary.prefix,
            })
            .expect("format next CIDR"),
        ];
        let built = build_options(
            ctx.rng,
            std::slice::from_ref(&correct),
            &wrong,
            Some(OPTION_COUNT),
        )
        .expect("summarize builds valid options");

        let children_list = children
            .iter()
            .map(|&child| ipv4::format_cidr(child).expect("format child CIDR"))
            .collect::<Vec<_>>()
            .join(", ");

        GeneratedQuestion {
            generator_id: "gen-routing-summarize".to_string(),
            topic_id: ctx.topic_id.to_string(),
            kind: QuestionType::Single,
            stem: format!(
                "Router R1 knows routes to {children_list} through the same next hop. Which summarised network should R1 advertise?"
            ),
            options: built.options,
            correct: built.correct,
            explanation: format!(
                "The {blocks} blocks are contiguous and aligned inside {correct}, so the most specific route that covers all of them is {correct}."
            ),
            difficulty: ctx.difficulty,
            tags: vec![
                "routing".to_string(),
                "summarisation".to_string(),
                "ipv4".to_string(),
            ],
        }
    }
}

struct RouteRule {
    cidr: &'static str,
    hop: &'static str,
}

struct RouteTableCase {
    routes: &'static [RouteRule],
    destination: &'static str,
    correct: &'static str,
    explanation: &'static str,
}

const ROUTE_TABLES: &[RouteTableCase] = &[
    RouteTableCase {
        routes: &[
            RouteRule { cidr: "0.0.0.0/0", hop: "10.0.0.1" },
            RouteRule { cidr: "10.1.1.0/24", hop: "10.0.0.2" },
            RouteRule { cidr: "10.1.1.128/25", hop: "10.0.0.3" },
        ],
        destination: "10.1.1.200",
        correct: "10.0.0.3",
        explanation:
            "10.1.1.200 matches 0.0.0.0/0, 10.1.1.0/24 and 10.1.1.128/25; the longest prefix is /25, so the next hop is 10.0.0.3.",
    },
    RouteTableCase {
        routes: &[
            RouteRule { cidr: "0.0.0.0/0", hop: "10.0.0.254" },
            RouteRule { cidr: "172.16.0.0/16", hop: "10.0.0.1" },
            RouteRule { cidr: "172.16.8.0/21", hop: "10.0.0.2" },
        ],
        destination: "172.16.10.9",
        correct: "10.0.0.2",
        explanation:
            "172.16.10.9 is inside both 172.16.0.0/16 and 172.16.8.0/21; the /21 is longest, so the next hop is 10.0.0.2.",
    },
    RouteTableCase {
        routes: &[
            RouteRule { cidr: "0.0.0.0/0", hop: "10.0.0.254" },
            RouteRule { cidr: "192.168.0.0/16", hop: "10.0.0.1" },
        ],
        destination: "192.168.55.1",
        correct: "10.0.0.1",
        explanation:
            "192.168.55.1 is within 192.168.0.0/16, whose prefix is longer than the default route, so the next hop is 10.0.0.1.",
    },
    RouteTableCase {
        routes: &[
            RouteRule { cidr: "0.0.0.0/0", hop: "10.0.0.1" },
            RouteRule { cidr: "10.20.0.0/16", hop: "10.0.0.2" },
            RouteRule { cidr: "10.20.30.0/24", hop: "10.0.0.3" },
            RouteRule { cidr: "10.20.30.64/26", hop: "10.0.0.4" },
        ],
        destination: "10.20.30.100",
        correct: "10.0.0.4",
        explanation:
            "10.20.30.100 falls inside 10.20.30.64/26 (range .64-.127), which is more specific than /24, /16 and /0.",
    },
    RouteTableCase {
        routes: &[
            RouteRule { cidr: "0.0.0.0/0", hop: "192.0.2.1" },
            RouteRule { cidr: "172.20.0.0/14", hop: "192.0.2.2" },
            RouteRule { cidr: "172.24.0.0/14", hop: "192.0.2.3" },
        ],
        destination: "172.22.5.10",
        correct: "192.0.2.2",
        explanation:
            "172.20.0.0/14 covers 172.20.0.0 through 172.23.255.255, so 172.22.5.10 matches /14 via 192.0.2.2.",
    },
    RouteTableCase {
        routes: &[
            RouteRule { cidr: "0.0.0.0/0", hop: "10.9.9.1" },
            RouteRule { cidr: "192.168.10.0/24", hop: "10.9.9.2" },
            RouteRule { cidr: "192.168.10.128/25", hop: "10.9.9.3" },
        ],
        destination: "192.168.10.45",
        correct: "10.9.9.2",
        explanation:
            "192.168.10.45 is outside the .128/25 block (.128-.255), so the longest matching prefix is 192.168.10.0/24 via 10.9.9.2.",
    },
    RouteTableCase {
        routes: &[
            RouteRule { cidr: "0.0.0.0/0", hop: "172.16.0.1" },
            RouteRule { cidr: "10.0.0.0/8", hop: "172.16.0.2" },
            RouteRule { cidr: "10.100.0.0/16", hop: "172.16.0.3" },
        ],
        destination: "192.168.1.50",
        correct: "172.16.0.1",
        explanation:
            "192.168.1.50 does not match 10.0.0.0/8 or 10.100.0.0/16, so it uses the default route 0.0.0.0/0 via 172.16.0.1.",
    },
    RouteTableCase {
        routes: &[
            RouteRule { cidr: "10.5.5.0/24", hop: "10.0.1.1" },
            RouteRule { cidr: "10.5.5.0/28", hop: "10.0.1.2" },
            RouteRule { cidr: "10.5.5.12/30", hop: "10.0.1.3" },
        ],
        destination: "10.5.5.14",
        correct: "10.0.1.3",
        explanation:
            "10.5.5.14 falls inside 10.5.5.12/30 (.12 to .15), which is the longest prefix (/30 > /28 > /24).",
    },
];

pub struct LongestPrefixMatchGenerator;

pub const LONGEST_PREFIX_MATCH_GENERATOR: LongestPrefixMatchGenerator = LongestPrefixMatchGenerator;

impl QuestionGenerator for LongestPrefixMatchGenerator {
    fn id(&self) -> &str {
        "gen-routing-lp-match"
    }

    fn kind(&self) -> QuestionType {
        QuestionType::Single
    }

    fn min_difficulty(&self) -> u8 {
        3
    }

    fn max_difficulty(&self) -> u8 {
        5
    }

    fn generate(&self, ctx: &mut GenerateContext<'_>) -> GeneratedQuestion {
        let table = ctx
            .rng
            .pick(ROUTE_TABLES)
            .expect("ROUTE_TABLES is non-empty");
        let mut seen_hops = HashSet::new();
        let mut wrong: Vec<String> = Vec::new();
        for r in table.routes {
            if seen_hops.insert(r.hop) && r.hop != table.correct {
                wrong.push(r.hop.to_string());
            }
        }
        let hop_prefix: String = table
            .correct
            .split('.')
            .take(3)
            .collect::<Vec<_>>()
            .join(".");
        wrong.push("Packet is dropped (no matching route)".to_string());
        wrong.push(format!("{hop_prefix}.10"));
        wrong.push(format!("{hop_prefix}.253"));

        let built = build_options(
            ctx.rng,
            &[table.correct.to_string()],
            &wrong,
            Some(OPTION_COUNT),
        )
        .expect("lp-match builds valid options");

        let route_lines = table
            .routes
            .iter()
            .map(|r| format!("{} -> {}", r.cidr, r.hop))
            .collect::<Vec<_>>()
            .join("\n");

        GeneratedQuestion {
            generator_id: "gen-routing-lp-match".to_string(),
            topic_id: ctx.topic_id.to_string(),
            kind: QuestionType::Single,
            stem: format!(
                "R1 routes {}. Which next hop wins, considering the routing table below?\n{route_lines}",
                table.destination
            ),
            options: built.options,
            correct: built.correct,
            explanation: table.explanation.to_string(),
            difficulty: ctx.difficulty,
            tags: vec![
                "routing".to_string(),
                "longest-prefix".to_string(),
                "ipv4".to_string(),
            ],
        }
    }
}
