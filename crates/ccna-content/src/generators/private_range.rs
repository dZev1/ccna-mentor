use ccna_core::content::{QuestionOption, QuestionType};
use ccna_core::quizgen::{option_id_at, GenerateContext, GeneratedQuestion, QuestionGenerator};

use super::format_en_us_number;

#[derive(Clone, Copy)]
struct PrivateRange {
    cidr: &'static str,
    label: &'static str,
    capacity: u64,
}

const PRIVATE_RANGES: &[PrivateRange] = &[
    PrivateRange {
        cidr: "10.0.0.0/8",
        label: "class A private",
        capacity: 16_777_216,
    },
    PrivateRange {
        cidr: "172.16.0.0/12",
        label: "class B private",
        capacity: 1_048_576,
    },
    PrivateRange {
        cidr: "192.168.0.0/16",
        label: "class C private",
        capacity: 65_536,
    },
    PrivateRange {
        cidr: "127.0.0.0/8",
        label: "loopback",
        capacity: 16_777_216,
    },
    PrivateRange {
        cidr: "169.254.0.0/16",
        label: "link local",
        capacity: 65_536,
    },
    PrivateRange {
        cidr: "100.64.0.0/10",
        label: "carrier grade NAT",
        capacity: 4_194_304,
    },
];

fn first_host(cidr: &str) -> &str {
    cidr.split('/').next().unwrap_or(cidr)
}

pub struct PrivateRangeGenerator;

pub const PRIVATE_RANGE_GENERATOR: PrivateRangeGenerator = PrivateRangeGenerator;

impl QuestionGenerator for PrivateRangeGenerator {
    fn id(&self) -> &str {
        "gen-private-range"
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
        let range = *ctx
            .rng
            .pick(PRIVATE_RANGES)
            .expect("PRIVATE_RANGES is non-empty");
        let pool: Vec<PrivateRange> = PRIVATE_RANGES
            .iter()
            .copied()
            .filter(|r| r.cidr != range.cidr)
            .collect();
        let others = ctx
            .rng
            .sample(&pool, 3)
            .expect("at least 3 other private ranges");
        let mut combined = Vec::with_capacity(1 + others.len());
        combined.push(range);
        combined.extend(others);
        let options = ctx.rng.shuffle(&combined);
        let correct_index = options
            .iter()
            .position(|r| r.cidr == range.cidr)
            .expect("correct range is in shuffled options");

        GeneratedQuestion {
            generator_id: "gen-private-range".to_string(),
            topic_id: ctx.topic_id.to_string(),
            kind: QuestionType::Single,
            stem: format!(
                "Which prefix summarises the {} address range?",
                range.label
            ),
            options: options
                .iter()
                .enumerate()
                .map(|(index, r)| QuestionOption {
                    id: option_id_at(index).expect("valid option id").to_string(),
                    text: r.cidr.to_string(),
                })
                .collect(),
            correct: vec![option_id_at(correct_index)
                .expect("valid correct option id")
                .to_string()],
            explanation: format!(
                "The {} range is {}, covering {} addresses. Hosts configured with an address inside it use {} as the network reference.",
                range.label,
                range.cidr,
                format_en_us_number(range.capacity),
                first_host(range.cidr)
            ),
            difficulty: ctx.difficulty,
            tags: vec![
                "addressing".to_string(),
                "private".to_string(),
                "rfc1918".to_string(),
            ],
        }
    }
}

pub struct PrivateRangeCountGenerator;

pub const PRIVATE_RANGE_COUNT_GENERATOR: PrivateRangeCountGenerator = PrivateRangeCountGenerator;

impl QuestionGenerator for PrivateRangeCountGenerator {
    fn id(&self) -> &str {
        "gen-private-range-size"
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
        let range = *ctx
            .rng
            .pick(PRIVATE_RANGES)
            .expect("PRIVATE_RANGES is non-empty");
        let host_bits = range.capacity.trailing_zeros() as i32;
        let correct_text = format_en_us_number(range.capacity);
        let wrong: Vec<String> = [host_bits - 1, host_bits + 1, host_bits - 2]
            .into_iter()
            .filter(|&bits| (0..=32).contains(&bits))
            .map(|bits| format_en_us_number(1u64 << bits))
            .collect();
        let mut combined = Vec::with_capacity(1 + wrong.len());
        combined.push(correct_text.clone());
        combined.extend(wrong);
        let options = ctx.rng.shuffle(&combined);
        let correct_index = options
            .iter()
            .position(|text| text == &correct_text)
            .expect("correct count is in shuffled options");

        GeneratedQuestion {
            generator_id: "gen-private-range-size".to_string(),
            topic_id: ctx.topic_id.to_string(),
            kind: QuestionType::Single,
            stem: format!(
                "Approximately how many addresses does {} contain?",
                range.cidr
            ),
            options: options
                .iter()
                .enumerate()
                .map(|(index, text)| QuestionOption {
                    id: option_id_at(index).expect("valid option id").to_string(),
                    text: text.clone(),
                })
                .collect(),
            correct: vec![option_id_at(correct_index)
                .expect("valid correct option id")
                .to_string()],
            explanation: format!(
                "{} is the {} range: a /{} leaves {} host bits, so 2^{} = {} addresses. The prefix length determines the size, not the label.",
                range.cidr,
                range.label,
                32 - host_bits,
                host_bits,
                host_bits,
                correct_text
            ),
            difficulty: ctx.difficulty,
            tags: vec![
                "addressing".to_string(),
                "subnetting".to_string(),
                "private".to_string(),
            ],
        }
    }
}
