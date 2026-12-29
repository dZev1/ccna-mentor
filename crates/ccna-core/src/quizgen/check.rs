use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};

use crate::content::issues::{find_duplicates, normalize_option_text, ValidationIssue};
use crate::content::schema::{is_option_id, QuestionType, Topic};
use crate::rng::create_rng;

use super::types::{GenerateContext, GeneratedQuestion, QuestionGenerator};

pub const DEFAULT_MIN_DISTINCT_STEMS: usize = 3;
pub const DEFAULT_VARIETY_DRAWS: usize = 8;
const DEFAULT_DIFFICULTIES: [u8; 5] = [1, 2, 3, 4, 5];

pub fn collect_generator_ids(topics: &[Topic]) -> Vec<String> {
    let set: BTreeSet<String> = topics
        .iter()
        .flat_map(|t| t.generator_ids.iter().cloned())
        .collect();
    set.into_iter().collect()
}

#[derive(Debug, Clone)]
pub struct DomainCoverageOptions {
    pub quota_by_domain: BTreeMap<String, usize>,
    pub draws: Option<usize>,
    pub scale: Option<f64>,
}

#[derive(Debug, Clone, Default)]
pub struct GeneratorCheckOptions {
    pub seeds_per_difficulty: Option<usize>,
    pub difficulties: Option<Vec<u8>>,
    pub min_distinct_stems_per_difficulty: Option<usize>,
    pub variety_draws: Option<usize>,
    pub domain_coverage: Option<DomainCoverageOptions>,
}

pub fn check_generators(
    topics: &[Topic],
    generators: &[&dyn QuestionGenerator],
    options: &GeneratorCheckOptions,
) -> Vec<ValidationIssue> {
    let mut issues = Vec::new();
    let by_id: HashMap<&str, &dyn QuestionGenerator> =
        generators.iter().map(|&g| (g.id(), g)).collect();
    let seeds_per_difficulty = options.seeds_per_difficulty.unwrap_or(4);
    let difficulties: Vec<u8> = options
        .difficulties
        .clone()
        .unwrap_or_else(|| DEFAULT_DIFFICULTIES.to_vec());
    let min_distinct_stems = options
        .min_distinct_stems_per_difficulty
        .unwrap_or(DEFAULT_MIN_DISTINCT_STEMS);
    let variety_draws = options
        .variety_draws
        .unwrap_or(DEFAULT_VARIETY_DRAWS)
        .max(min_distinct_stems);

    let gen_ids: Vec<String> = generators.iter().map(|g| g.id().to_string()).collect();
    for duplicate in find_duplicates(&gen_ids) {
        issues.push(ValidationIssue {
            path: "generators".to_string(),
            message: format!("duplicate generator id \"{duplicate}\""),
        });
    }

    for topic in topics {
        for id in &topic.generator_ids {
            if !by_id.contains_key(id.as_str()) {
                issues.push(ValidationIssue {
                    path: format!("topics.{}.generatorIds", topic.id),
                    message: format!("generator \"{id}\" is referenced but not registered"),
                });
            }
        }
    }

    let collected_ids = collect_generator_ids(topics);
    let referenced_ids: HashSet<&str> = collected_ids.iter().map(String::as_str).collect();
    for &generator in generators {
        if !referenced_ids.contains(generator.id()) {
            issues.push(ValidationIssue {
                path: format!("generators.{}", generator.id()),
                message: format!(
                    "generator \"{}\" is not referenced by any topic",
                    generator.id()
                ),
            });
        }
        if generator.min_difficulty() > generator.max_difficulty() {
            issues.push(ValidationIssue {
                path: format!("generators.{}", generator.id()),
                message: "minDifficulty is greater than maxDifficulty".to_string(),
            });
        }
    }

    for id in &collected_ids {
        let Some(&generator) = by_id.get(id.as_str()) else {
            continue;
        };
        let Some(topic) = topics.iter().find(|t| t.generator_ids.contains(id)) else {
            continue;
        };

        for &difficulty in &difficulties {
            if difficulty < generator.min_difficulty() || difficulty > generator.max_difficulty() {
                continue;
            }
            for run in 0..seeds_per_difficulty {
                let seed = format!("{id}:{difficulty}:{run}");
                issues.extend(run_once(generator, topic, difficulty, &seed));
            }
            issues.extend(check_variety(
                generator,
                topic,
                difficulty,
                variety_draws,
                min_distinct_stems,
            ));
        }
    }

    if let Some(coverage) = &options.domain_coverage {
        issues.extend(check_domain_coverage(topics, &by_id, coverage));
    }

    issues
}

fn check_domain_coverage(
    topics: &[Topic],
    by_id: &HashMap<&str, &dyn QuestionGenerator>,
    domain_coverage: &DomainCoverageOptions,
) -> Vec<ValidationIssue> {
    let mut issues = Vec::new();
    let draws = domain_coverage.draws.unwrap_or(DEFAULT_VARIETY_DRAWS);
    let scale = domain_coverage.scale.unwrap_or(1.0);

    for (domain_id, &quota) in &domain_coverage.quota_by_domain {
        let needed = ((quota as f64) * scale).ceil() as usize;
        let mut stems = HashSet::<String>::new();

        for topic in topics.iter().filter(|t| &t.domain_id == domain_id) {
            for id in &topic.generator_ids {
                let Some(&generator) = by_id.get(id.as_str()) else {
                    continue;
                };
                for run in 0..draws {
                    let seed = format!("{id}:coverage:{domain_id}:{run}");
                    let mut rng = create_rng(&seed);
                    let mut ctx = GenerateContext {
                        rng: &mut rng,
                        difficulty: generator.min_difficulty(),
                        topic_id: &topic.id,
                        domain_id: &topic.domain_id,
                    };
                    stems.insert(generator.generate(&mut ctx).stem);
                }
            }
        }

        if stems.len() < needed {
            issues.push(ValidationIssue {
                path: format!("domains.{domain_id}"),
                message: format!(
                    "only {} distinct stems available but the exam needs {needed} for quota {quota}",
                    stems.len()
                ),
            });
        }
    }

    issues
}

fn check_variety(
    generator: &dyn QuestionGenerator,
    topic: &Topic,
    difficulty: u8,
    draws: usize,
    min_distinct_stems: usize,
) -> Vec<ValidationIssue> {
    if min_distinct_stems == 0 {
        return Vec::new();
    }

    let mut stems = HashSet::<String>::new();
    for run in 0..draws {
        let seed = format!("{}:variety:{difficulty}:{run}", generator.id());
        let mut rng = create_rng(&seed);
        let mut ctx = GenerateContext {
            rng: &mut rng,
            difficulty,
            topic_id: &topic.id,
            domain_id: &topic.domain_id,
        };
        stems.insert(generator.generate(&mut ctx).stem);
    }

    if stems.len() >= min_distinct_stems {
        return Vec::new();
    }

    vec![ValidationIssue {
        path: format!("generators.{}", generator.id()),
        message: format!(
            "only {} distinct stems across {draws} draws at difficulty {difficulty} (needs {min_distinct_stems})",
            stems.len()
        ),
    }]
}

fn validate_schema(question: &GeneratedQuestion, path: &str) -> Vec<ValidationIssue> {
    let mut issues = Vec::new();
    if question.generator_id.is_empty() {
        issues.push(ValidationIssue {
            path: format!("{path}.generatorId"),
            message: "generatorId must not be empty".to_string(),
        });
    }
    if question.topic_id.is_empty() {
        issues.push(ValidationIssue {
            path: format!("{path}.topicId"),
            message: "topicId must not be empty".to_string(),
        });
    }
    if question.stem.is_empty() {
        issues.push(ValidationIssue {
            path: format!("{path}.stem"),
            message: "stem must not be empty".to_string(),
        });
    }
    if !(2..=6).contains(&question.options.len()) {
        issues.push(ValidationIssue {
            path: format!("{path}.options"),
            message: format!(
                "options must have between 2 and 6 items, found {}",
                question.options.len()
            ),
        });
    }
    for (i, opt) in question.options.iter().enumerate() {
        if !is_option_id(&opt.id) {
            issues.push(ValidationIssue {
                path: format!("{path}.options.{i}.id"),
                message: format!("invalid option id \"{}\"", opt.id),
            });
        }
        if opt.text.is_empty() {
            issues.push(ValidationIssue {
                path: format!("{path}.options.{i}.text"),
                message: "option text must not be empty".to_string(),
            });
        }
    }
    if question.correct.is_empty() {
        issues.push(ValidationIssue {
            path: format!("{path}.correct"),
            message: "correct must have at least 1 option id".to_string(),
        });
    }
    for (i, id) in question.correct.iter().enumerate() {
        if !is_option_id(id) {
            issues.push(ValidationIssue {
                path: format!("{path}.correct.{i}"),
                message: format!("invalid correct option id \"{id}\""),
            });
        }
    }
    if question.explanation.is_empty() {
        issues.push(ValidationIssue {
            path: format!("{path}.explanation"),
            message: "explanation must not be empty".to_string(),
        });
    }
    if !(1..=5).contains(&question.difficulty) {
        issues.push(ValidationIssue {
            path: format!("{path}.difficulty"),
            message: format!("difficulty must be 1..=5, found {}", question.difficulty),
        });
    }
    for (i, tag) in question.tags.iter().enumerate() {
        if tag.is_empty() {
            issues.push(ValidationIssue {
                path: format!("{path}.tags.{i}"),
                message: "tag must not be empty".to_string(),
            });
        }
    }
    issues
}

fn question_type_str(kind: QuestionType) -> &'static str {
    match kind {
        QuestionType::Single => "single",
        QuestionType::Multi => "multi",
        QuestionType::Ordered => "ordered",
    }
}

fn run_once(
    generator: &dyn QuestionGenerator,
    topic: &Topic,
    difficulty: u8,
    seed: &str,
) -> Vec<ValidationIssue> {
    let path = format!("generators.{}[seed={seed}]", generator.id());
    let mut rng = create_rng(seed);
    let mut ctx = GenerateContext {
        rng: &mut rng,
        difficulty,
        topic_id: &topic.id,
        domain_id: &topic.domain_id,
    };
    let question = generator.generate(&mut ctx);

    let schema_issues = validate_schema(&question, &path);
    if !schema_issues.is_empty() {
        return schema_issues;
    }

    let mut issues = Vec::new();

    if question.difficulty != difficulty {
        issues.push(ValidationIssue {
            path: format!("{path}.difficulty"),
            message: format!(
                "asked for difficulty {difficulty} but produced {}",
                question.difficulty
            ),
        });
    }

    if question.topic_id != topic.id {
        issues.push(ValidationIssue {
            path: format!("{path}.topicId"),
            message: format!(
                "produced for topic \"{}\" but registered on \"{}\"",
                question.topic_id, topic.id
            ),
        });
    }

    if question.generator_id != generator.id() {
        issues.push(ValidationIssue {
            path: format!("{path}.generatorId"),
            message: format!(
                "produced \"{}\" but the generator id is \"{}\"",
                question.generator_id,
                generator.id()
            ),
        });
    }

    if question.kind != generator.kind() {
        issues.push(ValidationIssue {
            path: format!("{path}.type"),
            message: format!(
                "generator declares type \"{}\" but produced \"{}\"",
                question_type_str(generator.kind()),
                question_type_str(question.kind)
            ),
        });
    }

    let option_ids: HashSet<&str> = question.options.iter().map(|o| o.id.as_str()).collect();
    if option_ids.len() != question.options.len() {
        issues.push(ValidationIssue {
            path: format!("{path}.options"),
            message: "duplicate option ids".to_string(),
        });
    }

    let normalized_texts: Vec<String> = question
        .options
        .iter()
        .map(|o| normalize_option_text(&o.text))
        .collect();
    for duplicate in find_duplicates(&normalized_texts) {
        issues.push(ValidationIssue {
            path: format!("{path}.options"),
            message: format!("duplicate option text \"{duplicate}\""),
        });
    }

    if !find_duplicates(&question.correct).is_empty() {
        issues.push(ValidationIssue {
            path: format!("{path}.correct"),
            message: "the correct answer list has repeated ids".to_string(),
        });
    }

    for id in &question.correct {
        if !option_ids.contains(id.as_str()) {
            issues.push(ValidationIssue {
                path: format!("{path}.correct"),
                message: format!("\"{id}\" is correct but no such option exists"),
            });
        }
    }

    let correct_count = question
        .options
        .iter()
        .filter(|o| question.correct.contains(&o.id))
        .count();

    if question.kind == QuestionType::Single && correct_count != 1 {
        issues.push(ValidationIssue {
            path: format!("{path}.correct"),
            message: format!(
                "a \"single\" question needs exactly 1 correct option, found {correct_count}"
            ),
        });
    }

    if question.kind == QuestionType::Multi && correct_count < 2 {
        issues.push(ValidationIssue {
            path: format!("{path}.correct"),
            message: format!(
                "a \"multi\" question needs at least 2 correct options, found {correct_count}"
            ),
        });
    }

    if question.kind == QuestionType::Ordered && correct_count != question.options.len() {
        issues.push(ValidationIssue {
            path: format!("{path}.correct"),
            message: format!(
                "an \"ordered\" question must order all {} options, found {correct_count}",
                question.options.len()
            ),
        });
    }

    issues
}
