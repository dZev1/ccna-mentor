use ccna_core::content::QuestionType;
use ccna_core::quizgen::{build_options, GenerateContext, GeneratedQuestion, QuestionGenerator};

use super::format_en_us_number;

#[derive(Clone, Copy)]
struct OspfLink {
    bandwidth: &'static str,
    kbps: u64,
    ref_mbps: u64,
    cost: &'static str,
}

const LINKS: &[OspfLink] = &[
    OspfLink {
        bandwidth: "64 kbps",
        kbps: 64,
        ref_mbps: 100,
        cost: "1562",
    },
    OspfLink {
        bandwidth: "1.544 Mbps (T1)",
        kbps: 1_544,
        ref_mbps: 100,
        cost: "64",
    },
    OspfLink {
        bandwidth: "10 Mbps",
        kbps: 10_000,
        ref_mbps: 100,
        cost: "10",
    },
    OspfLink {
        bandwidth: "100 Mbps",
        kbps: 100_000,
        ref_mbps: 100,
        cost: "1",
    },
    OspfLink {
        bandwidth: "1 Gbps",
        kbps: 1_000_000,
        ref_mbps: 100,
        cost: "1",
    },
    OspfLink {
        bandwidth: "100 Mbps",
        kbps: 100_000,
        ref_mbps: 1_000,
        cost: "10",
    },
    OspfLink {
        bandwidth: "1 Gbps",
        kbps: 1_000_000,
        ref_mbps: 10_000,
        cost: "10",
    },
    OspfLink {
        bandwidth: "10 Gbps",
        kbps: 10_000_000,
        ref_mbps: 10_000,
        cost: "1",
    },
];

const COST_CANDIDATES: &[&str] = &["1", "10", "64", "100", "1000", "1562"];

pub struct OspfCostGenerator;

pub const OSPF_COST_GENERATOR: OspfCostGenerator = OspfCostGenerator;

impl QuestionGenerator for OspfCostGenerator {
    fn id(&self) -> &str {
        "gen-ospf-cost"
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
        let link = *ctx.rng.pick(LINKS).expect("LINKS is non-empty");
        let wrong_pool: Vec<&str> = COST_CANDIDATES
            .iter()
            .copied()
            .filter(|&c| c != link.cost)
            .collect();
        let sampled_wrong: Vec<String> = ctx
            .rng
            .sample(&wrong_pool, 3)
            .expect("at least 3 wrong OSPF costs")
            .into_iter()
            .map(str::to_string)
            .collect();
        let built = build_options(ctx.rng, &[link.cost.to_string()], &sampled_wrong, Some(4))
            .expect("ospf-cost builds valid options");
        let ref_kbps = link.ref_mbps * 1_000;
        GeneratedQuestion {
            generator_id: "gen-ospf-cost".to_string(),
            topic_id: ctx.topic_id.to_string(),
            kind: QuestionType::Single,
            stem: format!(
                "A router runs OSPF (reference-bandwidth {} Mbps) on a {} link. What is its OSPF interface cost?",
                link.ref_mbps, link.bandwidth
            ),
            options: built.options,
            correct: built.correct,
            explanation: format!(
                "OSPF cost = floor({} kbps / {} kbps) with a minimum of 1 = {}.",
                format_en_us_number(ref_kbps),
                format_en_us_number(link.kbps),
                link.cost
            ),
            difficulty: ctx.difficulty,
            tags: vec![
                "ospf".to_string(),
                "cost".to_string(),
                "routing".to_string(),
                "d3".to_string(),
            ],
        }
    }
}
