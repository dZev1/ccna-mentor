use ccna_core::content::QuestionType;
use ccna_core::ipv4::{self, PrivateCidr};
use ccna_core::quizgen::{build_options, GenerateContext, GeneratedQuestion, QuestionGenerator};

fn octet_bits(value: i64) -> String {
    format!("{value:08b}")
}

pub struct BinaryDecimalGenerator;

pub const BINARY_DECIMAL_GENERATOR: BinaryDecimalGenerator = BinaryDecimalGenerator;

impl QuestionGenerator for BinaryDecimalGenerator {
    fn id(&self) -> &str {
        "gen-binary-decimal"
    }

    fn kind(&self) -> QuestionType {
        QuestionType::Single
    }

    fn min_difficulty(&self) -> u8 {
        1
    }

    fn max_difficulty(&self) -> u8 {
        2
    }

    fn generate(&self, ctx: &mut GenerateContext<'_>) -> GeneratedQuestion {
        let value = ctx.rng.int(0, 256);
        let wrong: Vec<String> = [
            value - 1,
            value + 1,
            value - 2,
            value + 2,
            value - 3,
            value + 3,
        ]
        .into_iter()
        .filter(|&n| (0..=255).contains(&n))
        .map(|n| n.to_string())
        .collect();
        let built = build_options(ctx.rng, &[value.to_string()], &wrong, Some(4))
            .expect("binary-decimal builds valid options");
        let bits = octet_bits(value);
        GeneratedQuestion {
            generator_id: "gen-binary-decimal".to_string(),
            topic_id: ctx.topic_id.to_string(),
            kind: QuestionType::Single,
            stem: format!("What is the decimal value of the binary octet {bits}?"),
            options: built.options,
            correct: built.correct,
            explanation: format!(
                "{bits} in binary is {value} in decimal: the enabled bits add up to {value}."
            ),
            difficulty: ctx.difficulty,
            tags: vec![
                "addressing".to_string(),
                "binary".to_string(),
                "conversion".to_string(),
            ],
        }
    }
}

#[derive(Clone, Copy)]
struct OsiFact {
    layer: &'static str,
    item: &'static str,
    pdu: &'static str,
}

const OSI_FACTS: &[OsiFact] = &[
    OsiFact {
        layer: "Layer 1 (Physical)",
        item: "electrical signals, cabling and bits on the wire",
        pdu: "bits",
    },
    OsiFact {
        layer: "Layer 2 (Data Link)",
        item: "MAC addressing, 802.1Q VLAN tagging and switches",
        pdu: "frame",
    },
    OsiFact {
        layer: "Layer 3 (Network)",
        item: "logical IP addressing, OSPF and packet routing",
        pdu: "packet",
    },
    OsiFact {
        layer: "Layer 4 (Transport)",
        item: "TCP/UDP port numbers, windowing and segmentation",
        pdu: "segment / datagram",
    },
    OsiFact {
        layer: "Layer 5 (Session)",
        item: "establishing, managing and terminating dialogues between hosts",
        pdu: "data",
    },
    OsiFact {
        layer: "Layer 6 (Presentation)",
        item: "data formatting, character encoding and TLS encryption",
        pdu: "data",
    },
    OsiFact {
        layer: "Layer 7 (Application)",
        item: "HTTP, DNS and SSH interfaces directly serving user applications",
        pdu: "data",
    },
];

pub struct OsiLayerGenerator;

pub const OSI_LAYER_GENERATOR: OsiLayerGenerator = OsiLayerGenerator;

impl QuestionGenerator for OsiLayerGenerator {
    fn id(&self) -> &str {
        "gen-osi-layer"
    }

    fn kind(&self) -> QuestionType {
        QuestionType::Single
    }

    fn min_difficulty(&self) -> u8 {
        1
    }

    fn max_difficulty(&self) -> u8 {
        2
    }

    fn generate(&self, ctx: &mut GenerateContext<'_>) -> GeneratedQuestion {
        let fact = *ctx.rng.pick(OSI_FACTS).expect("OSI_FACTS is non-empty");
        let others: Vec<OsiFact> = OSI_FACTS
            .iter()
            .copied()
            .filter(|f| f.layer != fact.layer)
            .collect();
        let wrong: Vec<String> = ctx
            .rng
            .sample(&others, 3)
            .expect("at least 3 other OSI layers")
            .into_iter()
            .map(|f| f.layer.to_string())
            .collect();
        let built = build_options(ctx.rng, &[fact.layer.to_string()], &wrong, Some(4))
            .expect("osi-layer builds valid options");
        GeneratedQuestion {
            generator_id: "gen-osi-layer".to_string(),
            topic_id: ctx.topic_id.to_string(),
            kind: QuestionType::Single,
            stem: format!(
                "Which OSI layer is responsible for {} (PDU: {})?",
                fact.item, fact.pdu
            ),
            options: built.options,
            correct: built.correct,
            explanation: format!(
                "The function \"{}\" belongs to {}, where the unit of exchange is {}.",
                fact.item, fact.layer, fact.pdu
            ),
            difficulty: ctx.difficulty,
            tags: vec!["osi".to_string(), "model".to_string(), "pdu".to_string()],
        }
    }
}

pub(crate) fn random_private_cidr(ctx: &mut GenerateContext<'_>, prefix: u8) -> PrivateCidr {
    ipv4::random_private_cidr(ctx.rng, prefix).expect("valid prefix for random_private_cidr")
}
