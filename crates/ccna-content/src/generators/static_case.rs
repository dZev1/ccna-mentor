use ccna_core::content::QuestionType;
use ccna_core::quizgen::{build_options, GenerateContext, GeneratedQuestion, QuestionGenerator};

pub struct StaticCaseSpec {
    pub stem: &'static str,
    pub correct: &'static str,
    pub wrong: &'static [&'static str],
    pub explanation: &'static str,
}

pub struct DynamicCase {
    pub stem: String,
    pub correct: String,
    pub wrong: Vec<String>,
    pub explanation: String,
}

pub enum CaseSource {
    Static(&'static [StaticCaseSpec]),
    Dynamic(fn(&mut GenerateContext<'_>) -> Vec<DynamicCase>),
}

/// Single-choice generator backed by either a fixed slice or context-parameterized
/// cases, matching `createStaticCaseGenerator` in `packages/content/src/generators/static-case.ts`.
pub struct StaticCaseGenerator {
    pub id: &'static str,
    pub min_difficulty: u8,
    pub max_difficulty: u8,
    pub tags: &'static [&'static str],
    pub option_count: usize,
    pub cases: CaseSource,
}

impl QuestionGenerator for StaticCaseGenerator {
    fn id(&self) -> &str {
        self.id
    }

    fn kind(&self) -> QuestionType {
        QuestionType::Single
    }

    fn min_difficulty(&self) -> u8 {
        self.min_difficulty
    }

    fn max_difficulty(&self) -> u8 {
        self.max_difficulty
    }

    fn generate(&self, ctx: &mut GenerateContext<'_>) -> GeneratedQuestion {
        let (stem, correct, wrong, explanation) = match self.cases {
            CaseSource::Static(cases) => {
                let entry = ctx
                    .rng
                    .pick(cases)
                    .expect("static case generator requires non-empty cases");
                let wrong: Vec<String> = entry.wrong.iter().map(|&s| s.to_string()).collect();
                (
                    entry.stem.to_string(),
                    entry.correct.to_string(),
                    wrong,
                    entry.explanation.to_string(),
                )
            }
            CaseSource::Dynamic(build_cases) => {
                let mut cases = build_cases(ctx);
                assert!(
                    !cases.is_empty(),
                    "dynamic case generator requires non-empty cases"
                );
                let idx = ctx.rng.int(0, cases.len() as i64) as usize;
                let entry = cases.swap_remove(idx);
                (entry.stem, entry.correct, entry.wrong, entry.explanation)
            }
        };

        let built = build_options(ctx.rng, &[correct], &wrong, Some(self.option_count))
            .expect("static case generator builds valid options");

        GeneratedQuestion {
            generator_id: self.id.to_string(),
            topic_id: ctx.topic_id.to_string(),
            kind: QuestionType::Single,
            stem,
            options: built.options,
            correct: built.correct,
            explanation,
            difficulty: ctx.difficulty,
            tags: self.tags.iter().map(|&t| t.to_string()).collect(),
        }
    }
}
